<?php
declare(strict_types=1);

/**
 * AuthController — Mobile Number + PIN/Password Login, Logout, Profile & PIN Change
 */

final class AuthController
{
    public static function login(): void
    {
        $data = App::body();
        $mobile = Auth::normalizeMobile((string)($data['mobile'] ?? ''));
        $pin    = trim((string)($data['pin'] ?? ''));

        if (!Auth::validateMobile($mobile) || strlen($pin) < 4) {
            App::error('Please enter a valid 10-digit mobile number and PIN (min 4 characters).', 400);
        }

        $pdo = App::db();
        // Allow sign-in using either primary mobile (Phone 1) or alternate mobile (Phone 2)
        $stmt = $pdo->prepare(
            "SELECT * FROM users
             WHERE mobile = ?
                OR (alt_phone IS NOT NULL AND alt_phone != ''
                    AND RIGHT(REPLACE(REPLACE(REPLACE(REPLACE(alt_phone, ' ', ''), '-', ''), '+', ''), '.', ''), 10) = ?)
             ORDER BY (mobile = ?) DESC
             LIMIT 1"
        );
        $stmt->execute([$mobile, $mobile, $mobile]);
        $user = $stmt->fetch();

        if (!$user) {
            App::error('Invalid mobile number or PIN.', 401);
        }
        if (($user['registration_status'] ?? 'APPROVED') === 'PENDING') {
            App::error('Your registration is awaiting Director or Admin approval.', 403);
        }
        if (($user['registration_status'] ?? 'APPROVED') === 'REJECTED') {
            App::error('Your registration request was not approved. Please contact HR/Admin.', 403);
        }
        if ((int)$user['is_active'] !== 1) {
            App::error('Your account is currently deactivated. Please contact Admin.', 403);
        }

        // Brute-force lockout check
        if (!empty($user['locked_until']) && strtotime($user['locked_until']) > time()) {
            App::error('Too many failed attempts. Please try again in a few minutes or contact Admin.', 429);
        }

        if (!Auth::verifyPin($pin, $user['pin_hash'])) {
            $cfg = App::config()['security'];
            $attempts = (int)$user['failed_attempts'] + 1;
            $max = (int)($cfg['max_login_attempts'] ?? 5);
            $lockUntil = null;
            if ($attempts >= $max) {
                $mins = (int)($cfg['lockout_minutes'] ?? 15);
                $lockUntil = date('Y-m-d H:i:s', time() + ($mins * 60));
                $attempts = 0;
            }
            $pdo->prepare('UPDATE users SET failed_attempts = ?, locked_until = ? WHERE id = ?')
                ->execute([$attempts, $lockUntil, (int)$user['id']]);
            App::error('Invalid mobile number or PIN.', 401);
        }

        $pdo->prepare('UPDATE users SET failed_attempts = 0, locked_until = NULL WHERE id = ?')
            ->execute([(int)$user['id']]);

        $token = Auth::createSession((int)$user['id']);
        $safeUser = Auth::currentUser();
        if (!$safeUser) {
            // Fallback when cookie not yet present in current request cycle
            $safeUser = [
                'id'              => (int)$user['id'],
                'emp_code'        => $user['emp_code'],
                'mobile'          => $user['mobile'],
                'full_name'       => $user['full_name'],
                'avatar_url'      => $user['avatar_url'] ?? null,
                'email'           => $user['email'],
                'work_email'      => $user['work_email'] ?? null,
                'department'      => $user['department'],
                'designation'     => $user['designation'],
                'role'            => $user['role'],
                'saturday_batch'  => $user['saturday_batch'],
                'joining_date'    => $user['joining_date'],
                'must_change_pin'   => (int)$user['must_change_pin'] === 1,
                'email_opt_in'      => (int)$user['email_opt_in'] === 1,
                'push_opt_in'       => (int)$user['push_opt_in'] === 1,
                'qs_role'           => (string)($user['qs_role'] ?? 'NONE'),
                'qs_can_view_costs' => (($user['qs_role'] ?? 'NONE') === 'DIRECTOR') || ((int)($user['qs_can_view_costs'] ?? 0) === 1),
            ];
        }

        App::json([
            'ok'       => true,
            'token'    => $token,
            'user'     => $safeUser,
            'balances' => LedgerService::getUserBalances((int)$user['id']),
            'settings' => App::settings(),
        ]);
    }

    /**
     * Public Self-Registration: Creates a PENDING account awaiting Director or Admin approval.
     */
    public static function register(): void
    {
        $data = App::body();
        $mobile      = Auth::normalizeMobile((string)($data['mobile'] ?? ''));
        $fullName    = trim((string)($data['full_name'] ?? ''));
        $email       = trim((string)($data['email'] ?? ''));
        $department  = trim((string)($data['department'] ?? 'General'));
        $designation = trim((string)($data['designation'] ?? ''));
        $pin         = trim((string)($data['pin'] ?? ''));

        if (!Auth::validateMobile($mobile)) {
            App::error('Please enter a valid 10-digit Indian mobile number.', 400);
        }
        if (strlen($fullName) < 2) {
            App::error('Please enter your full name.', 400);
        }
        if (strlen($pin) < 4 || strlen($pin) > 32) {
            App::error('Choose a PIN or password between 4 and 32 characters.', 400);
        }

        $pdo = App::db();
        // Basic anti-spam guard on unauthenticated self-registration
        $pendingTotal = (int)$pdo->query("SELECT COUNT(*) FROM users WHERE registration_status = 'PENDING'")->fetchColumn();
        if ($pendingTotal >= 25) {
            App::error('Too many pending registrations right now. Please contact HR/Admin directly.', 429);
        }
        $ip = App::clientIp();
        $ipStmt = $pdo->prepare(
            "SELECT COUNT(*) FROM audit_logs
             WHERE action = 'USER_SELF_REGISTERED' AND ip_address = ?
               AND created_at >= (NOW() - INTERVAL 1 HOUR)"
        );
        $ipStmt->execute([$ip]);
        if ((int)$ipStmt->fetchColumn() >= 5) {
            App::error('Too many registration attempts from this network. Please try again in an hour.', 429);
        }

        // Check both primary mobile (Phone 1) and alternate mobile (Phone 2)
        $dup = $pdo->prepare(
            "SELECT id, registration_status FROM users
             WHERE mobile = ?
                OR (alt_phone IS NOT NULL AND alt_phone != ''
                    AND RIGHT(REPLACE(REPLACE(REPLACE(REPLACE(alt_phone, ' ', ''), '-', ''), '+', ''), '.', ''), 10) = ?)
             LIMIT 1"
        );
        $dup->execute([$mobile, $mobile]);
        if ($existing = $dup->fetch()) {
            if ($existing['registration_status'] === 'PENDING') {
                App::error('A registration with this mobile number is already pending approval.', 409);
            }
            App::error('An account with this mobile number already exists. Please sign in.', 409);
        }

        $stmt = $pdo->prepare(
            'INSERT INTO users (mobile, pin_hash, full_name, work_email, department, designation, role, saturday_batch, joining_date, registration_status, must_change_pin, is_active)
             VALUES (?, ?, ?, ?, ?, ?, "EMPLOYEE", "BATCH_A", CURDATE(), "PENDING", 0, 0)'
        );
        $stmt->execute([
            $mobile,
            Auth::hashPin($pin),
            $fullName,
            $email !== '' ? $email : null,
            $department,
            $designation !== '' ? $designation : null,
        ]);
        $uid = (int)$pdo->lastInsertId();

        $approvers = NotificationService::userIdsByRoles(['DIRECTOR', 'ADMIN']);
        NotificationService::notifyUsers(
            $approvers,
            'REGISTRATION_PENDING',
            "New User Registration: {$fullName}",
            "{$fullName} ({$department}, Mobile: {$mobile}) requested access to AvengersAssemble. Please approve and assign their Saturday Batch.",
            '#/approvals'
        );

        App::audit(null, 'USER_SELF_REGISTERED', 'USER', $uid, null, ['mobile' => $mobile, 'full_name' => $fullName, 'department' => $department]);
        App::json([
            'ok'      => true,
            'message' => 'Registration submitted! A Director or Admin will approve your account shortly.',
        ], 201);
    }

    public static function logout(): void
    {
        Auth::destroySession();
        App::json(['ok' => true]);
    }

    public static function me(): void
    {
        $user = Auth::requireAuth();

        // Zero-cron automatic Jan 1 IST Calendar Year Carry-Forward & Annual Grant
        $settings = App::settings();
        $realYearIst = (int)(new DateTimeImmutable('now', new DateTimeZone('Asia/Kolkata')))->format('Y');
        while ($settings['current_active_year'] < $realYearIst) {
            $nextYear = $settings['current_active_year'] + 1;
            $cfRes = LedgerService::executeCarryForward($nextYear, 'CRON', null);
            if (empty($cfRes['skipped']) && !empty($cfRes['summaries'])) {
                foreach ($cfRes['summaries'] as $s) {
                    NotificationService::notifyUsers(
                        [$s['user_id']],
                        'CARRY_FORWARD_COMPLETED',
                        "Calendar Year {$nextYear} Balance Ready",
                        "Automatic Jan 1 carry-forward completed: {$s['pl_carried']} PL & {$s['co_carried']} CO carried forward, plus +{$s['pl_granted']} PL annual grant.",
                        '#/passbook',
                        true,
                        false
                    );
                }
            }
            $settings = App::settings();
        }

        $year = isset($_GET['year']) ? (int)$_GET['year'] : $settings['current_active_year'];
        $unreadStmt = App::db()->prepare('SELECT COUNT(*) FROM notifications WHERE user_id = ? AND is_read = 0');
        $unreadStmt->execute([$user['id']]);

        $unreadNoticeStmt = App::db()->prepare("SELECT COUNT(*) FROM notifications WHERE user_id = ? AND is_read = 0 AND event_type = 'ANNOUNCEMENT_PUBLISHED'");
        $unreadNoticeStmt->execute([$user['id']]);

        $pendingCounts = ['leaves' => 0, 'extra_work' => 0, 'registrations' => 0];
        if (in_array($user['role'], ['DIRECTOR', 'ADMIN'], true)) {
            $pendingCounts['leaves']        = (int)App::db()->query("SELECT COUNT(*) FROM leave_requests WHERE status = 'PENDING'")->fetchColumn();
            $pendingCounts['extra_work']    = (int)App::db()->query("SELECT COUNT(*) FROM extra_work_requests WHERE status = 'PENDING'")->fetchColumn();
            $pendingCounts['registrations'] = (int)App::db()->query("SELECT COUNT(*) FROM users WHERE registration_status = 'PENDING'")->fetchColumn();
        }

        $user['can_publish_notices'] = Auth::canPublishNotices($user);
        $myApps = class_exists('AppAccessController')
            ? AppAccessController::myAppsForUser(App::db(), (int)$user['id'])
            : [];

        App::json([
            'ok'             => true,
            'user'           => $user,
            'my_apps'        => $myApps,
            'balances'       => LedgerService::getUserBalances($user['id'], $year),
            'settings'       => $settings,
            'unread_notifs'  => (int)$unreadStmt->fetchColumn(),
            'unread_notices' => (int)$unreadNoticeStmt->fetchColumn(),
            'pending_counts' => $pendingCounts,
            'vapid_public'   => (App::config()['vapid']['enabled'] ?? false) ? (App::config()['vapid']['public_key'] ?? '') : '',
        ]);
    }

    public static function changePin(): void
    {
        $user = Auth::requireAuth();
        $data = App::body();
        $current = trim((string)($data['current_pin'] ?? ''));
        $newPin  = trim((string)($data['new_pin'] ?? ''));

        if (strlen($newPin) < 4 || strlen($newPin) > 32) {
            App::error('New PIN/Password must be between 4 and 32 characters.', 400);
        }

        $stmt = App::db()->prepare('SELECT pin_hash FROM users WHERE id = ?');
        $stmt->execute([$user['id']]);
        $hash = (string)$stmt->fetchColumn();

        if (!Auth::verifyPin($current, $hash)) {
            App::error('Current PIN is incorrect.', 400);
        }

        App::db()->prepare('UPDATE users SET pin_hash = ?, must_change_pin = 0 WHERE id = ?')
            ->execute([Auth::hashPin($newPin), $user['id']]);

        App::audit($user['id'], 'PIN_CHANGED', 'USER', $user['id'], null, null, 'User updated PIN');
        App::json(['ok' => true, 'message' => 'PIN updated successfully.']);
    }

    public static function updatePreferences(): void
    {
        $user = Auth::requireAuth();
        $data = App::body();
        $emailOpt = isset($data['email_opt_in']) ? ($data['email_opt_in'] ? 1 : 0) : ($user['email_opt_in'] ? 1 : 0);
        $pushOpt  = isset($data['push_opt_in']) ? ($data['push_opt_in'] ? 1 : 0) : ($user['push_opt_in'] ? 1 : 0);

        App::db()->prepare('UPDATE users SET email_opt_in = ?, push_opt_in = ? WHERE id = ?')
            ->execute([$emailOpt, $pushOpt, $user['id']]);

        App::json(['ok' => true, 'email_opt_in' => $emailOpt === 1, 'push_opt_in' => $pushOpt === 1]);
    }

    public static function updateProfile(): void
    {
        $user = Auth::requireAuth();
        if (!in_array($user['role'], ['DIRECTOR', 'ADMIN'], true)) {
            App::error('Profile details can be edited by Directors and Admin only. Please contact HR for changes.', 403);
        }
        $data = App::body();

        $fullName    = trim((string)($data['full_name'] ?? $user['full_name']));
        $email       = trim((string)($data['email'] ?? ($user['email'] ?? '')));
        $workEmail   = trim((string)($data['work_email'] ?? ($user['work_email'] ?? '')));
        $department  = trim((string)($data['department'] ?? $user['department']));
        $designation = trim((string)($data['designation'] ?? ($user['designation'] ?? '')));
        $dob         = trim((string)($data['date_of_birth'] ?? ($user['date_of_birth'] ?? '')));
        $anniv       = trim((string)($data['anniversary_date'] ?? ($user['anniversary_date'] ?? '')));
        $blood       = strtoupper(trim((string)($data['blood_group'] ?? ($user['blood_group'] ?? ''))));
        $qual        = trim((string)($data['qualification'] ?? ($user['qualification'] ?? '')));
        $altPhone    = trim((string)($data['alt_phone'] ?? ($user['alt_phone'] ?? '')));
        $address     = trim((string)($data['current_address'] ?? ($user['current_address'] ?? '')));
        $emName      = trim((string)($data['emergency_name'] ?? ($user['emergency_name'] ?? '')));
        $emRel       = trim((string)($data['emergency_relation'] ?? ($user['emergency_relation'] ?? '')));
        $emPhone     = trim((string)($data['emergency_phone'] ?? ($user['emergency_phone'] ?? '')));
        $pan         = strtoupper(trim((string)($data['pan_number'] ?? ($user['pan_number'] ?? ''))));
        $aadhaar     = trim((string)($data['aadhaar_number'] ?? ($user['aadhaar_number'] ?? '')));
        $license     = strtoupper(trim((string)($data['driving_license'] ?? ($user['driving_license'] ?? ''))));
        $passport    = strtoupper(trim((string)($data['passport_number'] ?? ($user['passport_number'] ?? ''))));
        $insurance   = trim((string)($data['insurance_details'] ?? ($user['insurance_details'] ?? '')));
        $bankName    = trim((string)($data['bank_name'] ?? ($user['bank_name'] ?? '')));
        $bankAcct    = trim((string)($data['bank_account_no'] ?? ($user['bank_account_no'] ?? '')));
        $bankIfsc    = strtoupper(trim((string)($data['bank_ifsc'] ?? ($user['bank_ifsc'] ?? ''))));
        $avatarUrl   = array_key_exists('avatar_url', $data) ? trim((string)$data['avatar_url']) : ($user['avatar_url'] ?? '');

        if (strlen($fullName) < 2) {
            App::error('Full name must be at least 2 characters.', 400);
        }
        if ($email !== '' && !filter_var($email, FILTER_VALIDATE_EMAIL)) {
            App::error('Please enter a valid personal email address.', 400);
        }
        if ($workEmail !== '' && !filter_var($workEmail, FILTER_VALIDATE_EMAIL)) {
            App::error('Please enter a valid work email address.', 400);
        }
        if ($dob !== '' && !preg_match('/^\d{4}-\d{2}-\d{2}$/', $dob)) {
            App::error('Date of birth must be YYYY-MM-DD.', 400);
        }
        if ($anniv !== '' && !preg_match('/^\d{4}-\d{2}-\d{2}$/', $anniv)) {
            App::error('Anniversary date must be YYYY-MM-DD.', 400);
        }
        if ($avatarUrl !== '') {
            $validData = (bool)preg_match('#^data:image/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$#i', $avatarUrl);
            $validHttp = (bool)preg_match('#^https?://#i', $avatarUrl);
            if ((!$validData && !$validHttp) || strlen($avatarUrl) > 300000) {
                App::error('Profile image must be a JPG, PNG, or WebP photo under 250KB.', 400);
            }
        }

        App::db()->prepare(
            'UPDATE users
             SET full_name = ?, avatar_url = ?, email = ?, work_email = ?, department = ?, designation = ?,
                 date_of_birth = ?, anniversary_date = ?, blood_group = ?, qualification = ?, alt_phone = ?, current_address = ?,
                 emergency_name = ?, emergency_relation = ?, emergency_phone = ?,
                 pan_number = ?, aadhaar_number = ?, driving_license = ?, passport_number = ?, insurance_details = ?,
                 bank_name = ?, bank_account_no = ?, bank_ifsc = ?
             WHERE id = ?'
        )->execute([
            $fullName,
            $avatarUrl !== '' ? $avatarUrl : null,
            $email !== '' ? $email : null,
            $workEmail !== '' ? $workEmail : null,
            $department !== '' ? $department : $user['department'],
            $designation !== '' ? $designation : null,
            $dob !== '' ? $dob : null,
            $anniv !== '' ? $anniv : null,
            $blood !== '' ? $blood : null,
            $qual !== '' ? $qual : null,
            $altPhone !== '' ? $altPhone : null,
            $address !== '' ? $address : null,
            $emName !== '' ? $emName : null,
            $emRel !== '' ? $emRel : null,
            $emPhone !== '' ? $emPhone : null,
            $pan !== '' ? $pan : null,
            $aadhaar !== '' ? $aadhaar : null,
            $license !== '' ? $license : null,
            $passport !== '' ? $passport : null,
            $insurance !== '' ? $insurance : null,
            $bankName !== '' ? $bankName : null,
            $bankAcct !== '' ? $bankAcct : null,
            $bankIfsc !== '' ? $bankIfsc : null,
            $user['id'],
        ]);

        App::audit($user['id'], 'PROFILE_UPDATED', 'USER', $user['id'], null, [
            'full_name' => $fullName, 'department' => $department, 'designation' => $designation,
        ]);

        App::json([
            'ok'      => true,
            'message' => 'Profile updated successfully.',
            'user'    => Auth::currentUser(),
        ]);
    }
}
