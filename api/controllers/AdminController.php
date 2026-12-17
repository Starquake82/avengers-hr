<?php
declare(strict_types=1);

/**
 * AdminController
 * - People, Roles, Saturday Batch (A/B) & PIN Reset
 * - Manual Balance Adjustments (mandatory reason + immutable ledger + employee notification)
 * - Company Settings & Holiday Calendar CRUD
 * - Auto Year-End Carry-Forward Preview & Manual Trigger
 * - Audit Logs & Payroll/Settlement CSV Exports
 * NOTE: Admin can NEVER approve leave applications (enforced in LeaveController::decide).
 */

final class AdminController
{
    public static function listUsers(): void
    {
        Auth::requireDirectorOrAdmin();
        $year = isset($_GET['year']) ? (int)$_GET['year'] : (int)date('Y');
        $users = App::db()->query(
            "SELECT id, emp_code, mobile, full_name, avatar_url, email, work_email, department, designation,
                    role, saturday_batch, employment_type, reporting_manager,
                    joining_date, exit_date, date_of_birth, anniversary_date, blood_group,
                    qualification, alt_phone, current_address,
                    emergency_name, emergency_relation, emergency_phone,
                    pan_number, aadhaar_number, driving_license, passport_number, insurance_details,
                    bank_name, bank_account_no, bank_ifsc,
                    uan_number, esic_number, docs_drive_url, hr_notes,
                    registration_status, must_change_pin, is_active, can_post_notices, qs_role, qs_can_view_costs, created_at
             FROM users
             WHERE registration_status = 'APPROVED' AND role != 'ADMIN'
             ORDER BY is_active DESC, (emp_code IS NULL OR emp_code = '') ASC, emp_code ASC, joining_date ASC, full_name ASC"
        )->fetchAll();

        foreach ($users as &$u) {
            $u['id']               = (int)$u['id'];
            $u['is_active']        = (int)$u['is_active'] === 1;
            $u['must_change_pin']  = (int)$u['must_change_pin'] === 1;
            $u['can_post_notices']  = (int)($u['can_post_notices'] ?? 0) === 1;
            $u['qs_role']           = (string)($u['qs_role'] ?? 'NONE');
            $u['qs_can_view_costs'] = ($u['qs_role'] === 'DIRECTOR') || ((int)($u['qs_can_view_costs'] ?? 0) === 1);
            $u['balances']          = LedgerService::getUserBalances($u['id'], $year);
        }
        unset($u);

        App::json(['ok' => true, 'users' => $users]);
    }

    public static function listRegistrations(): void
    {
        Auth::requireDirectorOrAdmin();
        $stmt = App::db()->query(
            "SELECT id, mobile, full_name, COALESCE(work_email, email) AS email, work_email, department, designation, registration_status, created_at
             FROM users
             WHERE registration_status = 'PENDING'
             ORDER BY created_at DESC"
        );
        $rows = $stmt->fetchAll();
        foreach ($rows as &$r) {
            $r['id'] = (int)$r['id'];
        }
        unset($r);
        App::json(['ok' => true, 'registrations' => $rows]);
    }

    /**
     * Directors OR Admin can approve or reject self-registered users.
     */
    public static function decideRegistration(int $id): void
    {
        $actor = Auth::requireDirectorOrAdmin();
        $data = App::body();
        $decision = strtoupper((string)($data['decision'] ?? 'APPROVED'));
        if (!in_array($decision, ['APPROVED', 'REJECTED'], true)) {
            App::error('Decision must be APPROVED or REJECTED.', 400);
        }

        $userRow = App::transaction(function (PDO $pdo) use ($id, $actor, $decision, $data) {
            $stmt = $pdo->prepare('SELECT * FROM users WHERE id = ? FOR UPDATE');
            $stmt->execute([$id]);
            $u = $stmt->fetch();
            if (!$u || $u['registration_status'] !== 'PENDING') {
                App::error('Pending registration not found.', 404);
            }

            if ($decision === 'REJECTED') {
                $pdo->prepare('UPDATE users SET registration_status = "REJECTED", is_active = 0 WHERE id = ?')->execute([$id]);
                App::audit($actor['id'], 'REGISTRATION_REJECTED', 'USER', $id, null, null, (string)($data['remark'] ?? 'Registration rejected'));
                return $u;
            }

            $role        = strtoupper((string)($data['role'] ?? 'EMPLOYEE'));
            $batch       = strtoupper((string)($data['saturday_batch'] ?? 'BATCH_A'));
            $empType     = strtoupper((string)($data['employment_type'] ?? 'PROBATION'));
            $empCode     = trim((string)($data['emp_code'] ?? ''));
            $joiningDate = (string)($data['joining_date'] ?? date('Y-m-d'));
            $openingPl   = isset($data['opening_pl']) && $data['opening_pl'] !== '' ? round((float)$data['opening_pl'], 2) : null;

            if (!in_array($role, ['EMPLOYEE', 'DIRECTOR', 'ADMIN'], true)) $role = 'EMPLOYEE';
            if (!in_array($batch, ['BATCH_A', 'BATCH_B', 'ALL_OFF', 'ALL_WORK'], true)) $batch = 'BATCH_A';
            if (!in_array($empType, ['FULL_TIME', 'PROBATION', 'CONTRACT', 'INTERN'], true)) $empType = 'PROBATION';
            if ($empType === 'INTERN') {
                $empCode = '';
            }

            $settings = App::settings();
            if ($openingPl === null) {
                if ($empType === 'INTERN') {
                    $openingPl = 0.0;
                } else {
                    $annual = (float)$settings['default_annual_pl'];
                    $joinMonth = (int)substr($joiningDate, 5, 2);
                    $remainingMonths = max(1, 13 - $joinMonth);
                    $openingPl = $settings['prorata_new_joiners'] ? (round(($annual / 12.0) * $remainingMonths * 2) / 2) : $annual;
                }
            }

            $pdo->prepare(
                'UPDATE users
                 SET emp_code = ?, role = ?, saturday_batch = ?, employment_type = ?, joining_date = ?, registration_status = "APPROVED", is_active = 1
                 WHERE id = ?'
            )->execute([$empCode !== '' ? $empCode : null, $role, $batch, $empType, $joiningDate, $id]);

            if ($openingPl != 0.0) {
                LedgerService::postEntry([
                    'user_id'         => $id,
                    'calendar_year'   => (int)date('Y'),
                    'bucket'          => 'PL',
                    'tx_type'         => 'OPENING_BALANCE',
                    'delta'           => $openingPl,
                    'reference_type'  => 'ADMIN',
                    'idempotency_key' => "reg_open_pl_u{$id}",
                    'reason'          => "Opening Paid Leave credited on registration approval by {$actor['full_name']}",
                    'created_by'      => $actor['id'],
                ]);
            }

            App::audit($actor['id'], 'REGISTRATION_APPROVED', 'USER', $id, null, [
                'role' => $role, 'saturday_batch' => $batch, 'opening_pl' => $openingPl,
            ]);
            return $u;
        });

        if ($decision === 'APPROVED') {
            NotificationService::notifyUsers(
                [$id],
                'REGISTRATION_APPROVED',
                'Welcome to AvengersAssemble!',
                "Your registration has been approved by {$actor['full_name']}. You can now sign in using your mobile number.",
                '#/dashboard'
            );
        }

        App::json(['ok' => true, 'message' => "Registration for {$userRow['full_name']} {$decision}."]);
    }

    /**
     * Directors OR Admin can add new users directly.
     */
    public static function createUser(): void
    {
        $admin = Auth::requireDirectorOrAdmin();
        $data = App::body();

        $mobile      = Auth::normalizeMobile((string)($data['mobile'] ?? ''));
        $fullName    = trim((string)($data['full_name'] ?? ''));
        $email       = trim((string)($data['email'] ?? ''));
        $workEmail   = trim((string)($data['work_email'] ?? ''));
        $empCode     = trim((string)($data['emp_code'] ?? ''));
        $department  = trim((string)($data['department'] ?? 'General'));
        $designation = trim((string)($data['designation'] ?? ''));
        $role        = strtoupper((string)($data['role'] ?? 'EMPLOYEE'));
        $batch       = strtoupper((string)($data['saturday_batch'] ?? 'BATCH_A'));
        $empType     = strtoupper((string)($data['employment_type'] ?? 'FULL_TIME'));
        $manager     = trim((string)($data['reporting_manager'] ?? ''));
        $joiningDate = (string)($data['joining_date'] ?? date('Y-m-d'));
        $dob         = trim((string)($data['date_of_birth'] ?? ''));
        $anniv       = trim((string)($data['anniversary_date'] ?? ''));
        $blood       = strtoupper(trim((string)($data['blood_group'] ?? '')));
        $qual        = trim((string)($data['qualification'] ?? ''));
        $altPhone    = trim((string)($data['alt_phone'] ?? ''));
        $address     = trim((string)($data['current_address'] ?? ''));
        $emName      = trim((string)($data['emergency_name'] ?? ''));
        $emRel       = trim((string)($data['emergency_relation'] ?? ''));
        $emPhone     = trim((string)($data['emergency_phone'] ?? ''));
        $pan         = strtoupper(trim((string)($data['pan_number'] ?? '')));
        $aadhaar     = trim((string)($data['aadhaar_number'] ?? ''));
        $license     = strtoupper(trim((string)($data['driving_license'] ?? '')));
        $passport    = strtoupper(trim((string)($data['passport_number'] ?? '')));
        $insurance   = trim((string)($data['insurance_details'] ?? ''));
        $bankName    = trim((string)($data['bank_name'] ?? ''));
        $bankAcct    = trim((string)($data['bank_account_no'] ?? ''));
        $bankIfsc    = strtoupper(trim((string)($data['bank_ifsc'] ?? '')));
        $uan         = trim((string)($data['uan_number'] ?? ''));
        $esic        = trim((string)($data['esic_number'] ?? ''));
        $driveUrl    = trim((string)($data['docs_drive_url'] ?? ''));
        $hrNotes     = trim((string)($data['hr_notes'] ?? ''));
        $avatarUrl   = trim((string)($data['avatar_url'] ?? ''));
        $canNotices  = !empty($data['can_post_notices']) ? 1 : 0;
        $qsRole      = strtoupper(trim((string)($data['qs_role'] ?? 'NONE')));
        if (!in_array($qsRole, ['NONE', 'VIEWER', 'GIFTING_TEAM', 'DIRECTOR'], true)) {
            $qsRole = 'NONE';
        }
        $qsCosts     = $qsRole === 'DIRECTOR' ? 1 : ($qsRole === 'GIFTING_TEAM' && !empty($data['qs_can_view_costs']) ? 1 : 0);
        $initialPin  = trim((string)($data['pin'] ?? '1234'));
        $openingPl   = isset($data['opening_pl']) && $data['opening_pl'] !== '' ? round((float)$data['opening_pl'], 2) : null;
        $openingCo   = isset($data['opening_co']) && $data['opening_co'] !== '' ? round((float)$data['opening_co'], 2) : 0.0;

        if (!in_array($empType, ['FULL_TIME', 'PROBATION', 'CONTRACT', 'INTERN'], true)) {
            $empType = 'FULL_TIME';
        }
        if ($empType === 'INTERN') {
            $empCode = '';
        }

        if (!Auth::validateMobile($mobile)) {
            App::error('Please enter a valid 10-digit Indian mobile number.', 400);
        }
        if (strlen($fullName) < 2) {
            App::error('Full name is required.', 400);
        }
        if (!in_array($role, ['EMPLOYEE', 'DIRECTOR', 'ADMIN'], true)) {
            App::error('Invalid role.', 400);
        }
        if (!in_array($batch, ['BATCH_A', 'BATCH_B', 'ALL_OFF', 'ALL_WORK'], true)) {
            App::error('Invalid Saturday batch.', 400);
        }
        if (strlen($initialPin) < 4) {
            App::error('Initial PIN must be at least 4 characters.', 400);
        }
        if ($avatarUrl !== '') {
            $validData = (bool)preg_match('#^data:image/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$#i', $avatarUrl);
            $validHttp = (bool)preg_match('#^https?://#i', $avatarUrl);
            if ((!$validData && !$validHttp) || strlen($avatarUrl) > 300000) {
                App::error('Profile image must be a JPG, PNG, or WebP photo under 250KB.', 400);
            }
        }

        $settings = App::settings();
        if ($openingPl === null) {
            if ($empType === 'INTERN') {
                $openingPl = 0.0;
            } else {
                // Pro-rata calculation if joining mid-year
                $annual = (float)$settings['default_annual_pl'];
                $joinYear = (int)substr($joiningDate, 0, 4);
                $curYear  = (int)date('Y');
                if ($settings['prorata_new_joiners'] && $joinYear === $curYear) {
                    $joinMonth = (int)substr($joiningDate, 5, 2);
                    $remainingMonths = max(1, 13 - $joinMonth);
                    $openingPl = round(($annual / 12.0) * $remainingMonths * 2) / 2; // round to nearest 0.5
                } else {
                    $openingPl = $annual;
                }
            }
        }

        $newId = App::transaction(function (PDO $pdo) use (
            $admin, $mobile, $fullName, $avatarUrl, $email, $workEmail, $empCode, $department, $designation,
            $role, $batch, $empType, $manager, $joiningDate, $dob, $anniv, $blood, $qual, $altPhone, $address,
            $emName, $emRel, $emPhone, $pan, $aadhaar, $license, $passport, $insurance,
            $bankName, $bankAcct, $bankIfsc, $uan, $esic, $driveUrl, $hrNotes, $canNotices, $qsRole, $qsCosts, $initialPin, $openingPl, $openingCo
        ) {
            $dup = $pdo->prepare('SELECT id FROM users WHERE mobile = ? LIMIT 1');
            $dup->execute([$mobile]);
            if ($dup->fetch()) {
                App::error("A user with mobile number {$mobile} already exists.", 409);
            }

            $stmt = $pdo->prepare(
                'INSERT INTO users (
                    emp_code, mobile, pin_hash, full_name, avatar_url, email, work_email, department, designation,
                    role, saturday_batch, employment_type, reporting_manager, joining_date,
                    date_of_birth, anniversary_date, blood_group, qualification, alt_phone, current_address,
                    emergency_name, emergency_relation, emergency_phone,
                    pan_number, aadhaar_number, driving_license, passport_number, insurance_details,
                    bank_name, bank_account_no, bank_ifsc, uan_number, esic_number,
                    docs_drive_url, hr_notes, can_post_notices, qs_role, qs_can_view_costs, must_change_pin, is_active
                 ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 1)'
            );
            $stmt->execute([
                $empCode !== '' ? $empCode : null,
                $mobile,
                Auth::hashPin($initialPin),
                $fullName,
                $avatarUrl !== '' ? $avatarUrl : null,
                $email !== '' ? $email : null,
                $workEmail !== '' ? $workEmail : null,
                $department,
                $designation !== '' ? $designation : null,
                $role,
                $batch,
                $empType,
                $manager !== '' ? $manager : null,
                $joiningDate,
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
                $uan !== '' ? $uan : null,
                $esic !== '' ? $esic : null,
                $driveUrl !== '' ? $driveUrl : null,
                $hrNotes !== '' ? $hrNotes : null,
                $canNotices,
                $qsRole,
                $qsCosts,
            ]);
            $uid = (int)$pdo->lastInsertId();
            $year = (int)date('Y');

            if ($role !== 'ADMIN' && $openingPl != 0.0) {
                LedgerService::postEntry([
                    'user_id'        => $uid,
                    'calendar_year'  => $year,
                    'bucket'         => 'PL',
                    'tx_type'        => 'OPENING_BALANCE',
                    'delta'          => $openingPl,
                    'reference_type' => 'ADMIN',
                    'reason'         => "Initial {$year} Paid Leave balance credited on onboarding",
                    'created_by'     => $admin['id'],
                ]);
            }
            if ($role !== 'ADMIN' && $openingCo != 0.0) {
                LedgerService::postEntry([
                    'user_id'        => $uid,
                    'calendar_year'  => $year,
                    'bucket'         => 'CO',
                    'tx_type'        => 'OPENING_BALANCE',
                    'delta'          => $openingCo,
                    'reference_type' => 'ADMIN',
                    'reason'         => 'Opening Comp-Off balance credited on onboarding',
                    'created_by'     => $admin['id'],
                ]);
            }

            App::audit($admin['id'], 'USER_CREATED', 'USER', $uid, null, [
                'mobile' => $mobile, 'full_name' => $fullName, 'role' => $role, 'saturday_batch' => $batch, 'opening_pl' => $openingPl,
            ]);

            return $uid;
        });

        App::json(['ok' => true, 'id' => $newId, 'message' => "User {$fullName} created successfully."], 201);
    }

    public static function updateUser(int $id): void
    {
        $actor = Auth::requireDirectorOrAdmin();
        $isAdmin = in_array($actor['role'], ['ADMIN', 'DIRECTOR'], true);
        $data = App::body();

        $stmt = App::db()->prepare('SELECT * FROM users WHERE id = ? LIMIT 1');
        $stmt->execute([$id]);
        $before = $stmt->fetch();
        if (!$before) {
            App::error('User not found.', 404);
        }

        $mobile      = isset($data['mobile']) ? Auth::normalizeMobile((string)$data['mobile']) : $before['mobile'];
        $fullName    = trim((string)($data['full_name'] ?? $before['full_name']));
        $email       = isset($data['email']) ? trim((string)$data['email']) : $before['email'];
        $workEmail   = array_key_exists('work_email', $data) ? trim((string)$data['work_email']) : ($before['work_email'] ?? '');
        $empCode     = isset($data['emp_code']) ? trim((string)$data['emp_code']) : $before['emp_code'];
        $department  = trim((string)($data['department'] ?? $before['department']));
        $designation = isset($data['designation']) ? trim((string)$data['designation']) : $before['designation'];
        $role        = $isAdmin ? strtoupper((string)($data['role'] ?? $before['role'])) : $before['role'];
        $batch       = strtoupper((string)($data['saturday_batch'] ?? $before['saturday_batch']));
        $empType     = strtoupper((string)($data['employment_type'] ?? ($before['employment_type'] ?? 'FULL_TIME')));
        $manager     = isset($data['reporting_manager']) ? trim((string)$data['reporting_manager']) : ($before['reporting_manager'] ?? '');
        $joiningDate = isset($data['joining_date']) && $data['joining_date'] !== '' ? (string)$data['joining_date'] : $before['joining_date'];
        $exitDate    = array_key_exists('exit_date', $data) ? trim((string)$data['exit_date']) : ($before['exit_date'] ?? '');
        $dob         = array_key_exists('date_of_birth', $data) ? trim((string)$data['date_of_birth']) : ($before['date_of_birth'] ?? '');
        $anniv       = array_key_exists('anniversary_date', $data) ? trim((string)$data['anniversary_date']) : ($before['anniversary_date'] ?? '');
        $blood       = array_key_exists('blood_group', $data) ? strtoupper(trim((string)$data['blood_group'])) : ($before['blood_group'] ?? '');
        $qual        = array_key_exists('qualification', $data) ? trim((string)$data['qualification']) : ($before['qualification'] ?? '');
        $altPhone    = array_key_exists('alt_phone', $data) ? trim((string)$data['alt_phone']) : ($before['alt_phone'] ?? '');
        $address     = array_key_exists('current_address', $data) ? trim((string)$data['current_address']) : ($before['current_address'] ?? '');
        $emName      = array_key_exists('emergency_name', $data) ? trim((string)$data['emergency_name']) : ($before['emergency_name'] ?? '');
        $emRel       = array_key_exists('emergency_relation', $data) ? trim((string)$data['emergency_relation']) : ($before['emergency_relation'] ?? '');
        $emPhone     = array_key_exists('emergency_phone', $data) ? trim((string)$data['emergency_phone']) : ($before['emergency_phone'] ?? '');
        $pan         = array_key_exists('pan_number', $data) ? strtoupper(trim((string)$data['pan_number'])) : ($before['pan_number'] ?? '');
        $aadhaar     = array_key_exists('aadhaar_number', $data) ? trim((string)$data['aadhaar_number']) : ($before['aadhaar_number'] ?? '');
        $license     = array_key_exists('driving_license', $data) ? strtoupper(trim((string)$data['driving_license'])) : ($before['driving_license'] ?? '');
        $passport    = array_key_exists('passport_number', $data) ? strtoupper(trim((string)$data['passport_number'])) : ($before['passport_number'] ?? '');
        $insurance   = array_key_exists('insurance_details', $data) ? trim((string)$data['insurance_details']) : ($before['insurance_details'] ?? '');
        $bankName    = array_key_exists('bank_name', $data) ? trim((string)$data['bank_name']) : ($before['bank_name'] ?? '');
        $bankAcct    = array_key_exists('bank_account_no', $data) ? trim((string)$data['bank_account_no']) : ($before['bank_account_no'] ?? '');
        $bankIfsc    = array_key_exists('bank_ifsc', $data) ? strtoupper(trim((string)$data['bank_ifsc'])) : ($before['bank_ifsc'] ?? '');
        $uan         = array_key_exists('uan_number', $data) ? trim((string)$data['uan_number']) : ($before['uan_number'] ?? '');
        $esic        = array_key_exists('esic_number', $data) ? trim((string)$data['esic_number']) : ($before['esic_number'] ?? '');
        $driveUrl    = array_key_exists('docs_drive_url', $data) ? trim((string)$data['docs_drive_url']) : ($before['docs_drive_url'] ?? '');
        $hrNotes     = array_key_exists('hr_notes', $data) ? trim((string)$data['hr_notes']) : ($before['hr_notes'] ?? '');
        $avatarUrl   = array_key_exists('avatar_url', $data) ? trim((string)$data['avatar_url']) : ($before['avatar_url'] ?? '');
        $canNotices  = array_key_exists('can_post_notices', $data) ? ($data['can_post_notices'] ? 1 : 0) : (int)($before['can_post_notices'] ?? 0);
        $qsRole      = array_key_exists('qs_role', $data) ? strtoupper(trim((string)$data['qs_role'])) : (string)($before['qs_role'] ?? 'NONE');
        if (!in_array($qsRole, ['NONE', 'VIEWER', 'GIFTING_TEAM', 'DIRECTOR'], true)) {
            $qsRole = 'NONE';
        }
        $qsCostsRaw  = array_key_exists('qs_can_view_costs', $data) ? (!empty($data['qs_can_view_costs']) ? 1 : 0) : (int)($before['qs_can_view_costs'] ?? 0);
        $qsCosts     = $qsRole === 'DIRECTOR' ? 1 : ($qsRole === 'GIFTING_TEAM' ? $qsCostsRaw : 0);
        $isActive    = ($isAdmin && isset($data['is_active'])) ? ($data['is_active'] ? 1 : 0) : (int)$before['is_active'];

        if (!Auth::validateMobile($mobile)) {
            App::error('Invalid 10-digit mobile number.', 400);
        }
        if (!in_array($role, ['EMPLOYEE', 'DIRECTOR', 'ADMIN'], true)) {
            App::error('Invalid role.', 400);
        }
        if (!in_array($batch, ['BATCH_A', 'BATCH_B', 'ALL_OFF', 'ALL_WORK'], true)) {
            App::error('Invalid Saturday batch.', 400);
        }
        if (!in_array($empType, ['FULL_TIME', 'PROBATION', 'CONTRACT', 'INTERN'], true)) {
            $empType = 'FULL_TIME';
        }
        if ($empType === 'INTERN') {
            $empCode = '';
        }
        if ($driveUrl !== '' && !preg_match('#^https?://#i', $driveUrl)) {
            App::error('Documents link must start with https://', 400);
        }
        if ($avatarUrl !== '') {
            $validData = (bool)preg_match('#^data:image/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$#i', $avatarUrl);
            $validHttp = (bool)preg_match('#^https?://#i', $avatarUrl);
            if ((!$validData && !$validHttp) || strlen($avatarUrl) > 300000) {
                App::error('Profile image must be a JPG, PNG, or WebP photo under 250KB.', 400);
            }
        }

        if ($id === $actor['id'] && $isActive === 0) {
            App::error('You cannot deactivate your own account.', 400);
        }

        $dup = App::db()->prepare('SELECT id FROM users WHERE mobile = ? AND id != ? LIMIT 1');
        $dup->execute([$mobile, $id]);
        if ($dup->fetch()) {
            App::error("Mobile {$mobile} is already assigned to another user.", 409);
        }

        App::db()->prepare(
            'UPDATE users
             SET emp_code = ?, mobile = ?, full_name = ?, avatar_url = ?, email = ?, work_email = ?, department = ?, designation = ?,
                 role = ?, saturday_batch = ?, employment_type = ?, reporting_manager = ?,
                 joining_date = ?, exit_date = ?, date_of_birth = ?, anniversary_date = ?, blood_group = ?,
                 qualification = ?, alt_phone = ?, current_address = ?,
                 emergency_name = ?, emergency_relation = ?, emergency_phone = ?,
                 pan_number = ?, aadhaar_number = ?, driving_license = ?, passport_number = ?, insurance_details = ?,
                 bank_name = ?, bank_account_no = ?, bank_ifsc = ?,
                 uan_number = ?, esic_number = ?, docs_drive_url = ?, hr_notes = ?, can_post_notices = ?, qs_role = ?, qs_can_view_costs = ?, is_active = ?
             WHERE id = ?'
        )->execute([
            $empCode !== '' ? $empCode : null,
            $mobile,
            $fullName,
            $avatarUrl !== '' ? $avatarUrl : null,
            $email !== '' ? $email : null,
            $workEmail !== '' ? $workEmail : null,
            $department,
            $designation !== '' ? $designation : null,
            $role,
            $batch,
            $empType,
            $manager !== '' ? $manager : null,
            $joiningDate,
            $exitDate !== '' ? $exitDate : null,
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
            $uan !== '' ? $uan : null,
            $esic !== '' ? $esic : null,
            $driveUrl !== '' ? $driveUrl : null,
            $hrNotes !== '' ? $hrNotes : null,
            $canNotices,
            $qsRole,
            $qsCosts,
            $isActive,
            $id,
        ]);

        if ($isActive === 0) {
            App::db()->prepare('DELETE FROM user_sessions WHERE user_id = ?')->execute([$id]);
        }

        App::audit($actor['id'], 'USER_UPDATED', 'USER', $id, [
            'mobile' => $before['mobile'], 'role' => $before['role'], 'saturday_batch' => $before['saturday_batch'], 'is_active' => (int)$before['is_active'],
        ], [
            'mobile' => $mobile, 'role' => $role, 'saturday_batch' => $batch, 'employment_type' => $empType, 'is_active' => $isActive,
        ]);

        App::json(['ok' => true, 'message' => 'Employee record updated successfully.']);
    }

    public static function resetPin(int $id): void
    {
        $admin = Auth::requireDirectorOrAdmin();
        $data = App::body();
        $newPin = trim((string)($data['new_pin'] ?? '1234'));
        if (strlen($newPin) < 4) {
            App::error('Temporary PIN must be at least 4 characters.', 400);
        }

        App::db()->prepare('UPDATE users SET pin_hash = ?, must_change_pin = 1, failed_attempts = 0, locked_until = NULL WHERE id = ?')
            ->execute([Auth::hashPin($newPin), $id]);
        App::db()->prepare('DELETE FROM user_sessions WHERE user_id = ?')->execute([$id]);

        App::audit($admin['id'], 'PIN_RESET_BY_ADMIN', 'USER', $id, null, null, 'Admin reset temporary PIN');
        NotificationService::notifyUsers([$id], 'PIN_RESET', 'Your Login PIN Was Reset', 'Admin has reset your login PIN. You will be asked to choose a new PIN after signing in.', '#/login', true, false);

        App::json(['ok' => true, 'message' => 'PIN reset successfully. User must change PIN on next login.']);
    }

    /**
     * Manual Balance Adjustment by Admin (mandatory reason, immutable ledger entry)
     */
    public static function adjustBalance(): void
    {
        $admin = Auth::requireDirectorOrAdmin();
        $data = App::body();

        $applyAll     = !empty($data['apply_all']) || strtoupper((string)($data['user_id'] ?? '')) === 'ALL';
        $rawUserIds   = is_array($data['user_ids'] ?? null) ? $data['user_ids'] : [];
        $singleUserId = !$applyAll ? (int)($data['user_id'] ?? 0) : 0;
        $bucket       = strtoupper((string)($data['bucket'] ?? 'PL'));
        $delta        = round((float)($data['delta'] ?? 0), 2);
        $reason       = trim((string)($data['reason'] ?? ''));
        $year         = (int)($data['calendar_year'] ?? date('Y'));

        if (!in_array($bucket, ['PL', 'CO'], true)) {
            App::error('Bucket must be PL (Paid Leave) or CO (Holiday Work).', 400);
        }
        if ($delta == 0.0) {
            App::error('Adjustment delta cannot be 0.', 400);
        }
        if (strlen($reason) < 4) {
            App::error('A clear reason is mandatory for manual balance adjustments.', 400);
        }

        $pdo = App::db();
        if ($applyAll) {
            $targets = $pdo->query(
                "SELECT id, full_name FROM users
                 WHERE is_active = 1 AND registration_status = 'APPROVED' AND role NOT IN ('ADMIN', 'DIRECTOR')
                 ORDER BY full_name ASC"
            )->fetchAll();
        } else {
            $ids = array_values(array_unique(array_filter(array_map('intval', $rawUserIds ?: ($singleUserId > 0 ? [$singleUserId] : [])))));
            if (!$ids) {
                App::error('Please select at least one employee.', 400);
            }
            $ph = implode(',', array_fill(0, count($ids), '?'));
            $stmt = $pdo->prepare("SELECT id, full_name FROM users WHERE id IN ({$ph}) AND role NOT IN ('ADMIN', 'DIRECTOR')");
            $stmt->execute($ids);
            $targets = $stmt->fetchAll();
        }

        if (!$targets) {
            App::error('No eligible employees found for balance adjustment.', 404);
        }

        $bucketLabel = $bucket === 'CO' ? 'HW' : 'PL';
        $sign = $delta > 0 ? "+{$delta}" : (string)$delta;

        App::transaction(function () use ($targets, $year, $bucket, $delta, $reason, $admin): void {
            foreach ($targets as $t) {
                $uid = (int)$t['id'];
                $entryId = LedgerService::postEntry([
                    'user_id'        => $uid,
                    'calendar_year'  => $year,
                    'bucket'         => $bucket,
                    'tx_type'        => 'ADMIN_ADJUSTMENT',
                    'delta'          => $delta,
                    'reference_type' => 'ADMIN',
                    'reason'         => "Admin Adjustment by {$admin['full_name']}: {$reason}",
                    'created_by'     => $admin['id'],
                ]);
                App::audit($admin['id'], 'BALANCE_ADJUSTED', 'LEAVE_LEDGER', $entryId, null, [
                    'user_id' => $uid, 'bucket' => $bucket, 'delta' => $delta,
                ], $reason);
            }
        });

        $targetIds = array_map(fn($t) => (int)$t['id'], $targets);
        NotificationService::notifyUsers(
            $targetIds,
            'BALANCE_ADJUSTED',
            "Leave Balance Updated ({$sign} {$bucketLabel})",
            "Admin ({$admin['full_name']}) adjusted your {$bucketLabel} balance by {$sign} day(s).\nReason: {$reason}",
            '#/passbook',
            false,
            true
        );

        $fyiTitle = count($targets) === 1
            ? "Balance Edit: {$targets[0]['full_name']} ({$sign} {$bucketLabel})"
            : "Bulk Balance Edit: " . count($targets) . " Employees ({$sign} {$bucketLabel})";
        $fyiBody = count($targets) === 1
            ? "{$admin['full_name']} adjusted {$targets[0]['full_name']}'s {$bucketLabel} balance by {$sign} day(s). Reason: {$reason}"
            : "{$admin['full_name']} adjusted {$bucketLabel} balance by {$sign} day(s) for " . count($targets) . " employees. Reason: {$reason}";

        NotificationService::notifyUsers(
            NotificationService::userIdsByRoles(['DIRECTOR'], $admin['id']),
            'BALANCE_ADJUSTED_FYI',
            $fyiTitle,
            $fyiBody,
            '#/admin',
            false,
            true
        );

        $msg = count($targets) === 1
            ? "Adjusted {$targets[0]['full_name']}'s {$bucketLabel} balance by {$sign} day(s)."
            : "Adjusted {$bucketLabel} balance by {$sign} day(s) for " . count($targets) . " employee(s).";

        App::json([
            'ok'       => true,
            'count'    => count($targets),
            'message'  => $msg,
            'balances' => count($targets) === 1 ? LedgerService::getUserBalances((int)$targets[0]['id'], $year) : null,
        ]);
    }

    private static function recordSettingsScd(PDO $pdo, array $settings, int $actorId, string $note = ''): void
    {
        OutstationController::ensureSchema($pdo);
        $pdo->prepare('UPDATE company_settings_history SET effective_to = NOW(), is_current = 0 WHERE is_current = 1')->execute();
        $pdo->prepare(
            'INSERT INTO company_settings_history
                (default_annual_pl, fifth_saturday_working, prorata_new_joiners, carry_forward_cap,
                 saturday_pause_active, saturday_pause_start, saturday_pause_end, fuel_rate_per_km, outstation_daily_rate,
                 effective_from, is_current, changed_by, change_note)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NOW(), 1, ?, ?)'
        )->execute([
            (float)$settings['default_annual_pl'],
            !empty($settings['fifth_saturday_working']) ? 1 : 0,
            !empty($settings['prorata_new_joiners']) ? 1 : 0,
            $settings['carry_forward_cap'] !== null ? (float)$settings['carry_forward_cap'] : null,
            !empty($settings['saturday_pause_active']) ? 1 : 0,
            $settings['saturday_pause_start'] ?? null,
            $settings['saturday_pause_end'] ?? null,
            isset($settings['fuel_rate_per_km']) ? round((float)$settings['fuel_rate_per_km'], 2) : 4.00,
            isset($settings['outstation_daily_rate']) ? round((float)$settings['outstation_daily_rate'], 2) : 400.00,
            $actorId,
            $note !== '' ? $note : null,
        ]);
    }

    public static function updateSettings(): void
    {
        $admin = Auth::requireDirectorOrAdmin();
        $data = App::body();
        $before = App::settings();

        $annualPl = isset($data['default_annual_pl']) ? round((float)$data['default_annual_pl'], 2) : $before['default_annual_pl'];
        $fifthSat = isset($data['fifth_saturday_working']) ? ($data['fifth_saturday_working'] ? 1 : 0) : ($before['fifth_saturday_working'] ? 1 : 0);
        $prorata  = isset($data['prorata_new_joiners']) ? ($data['prorata_new_joiners'] ? 1 : 0) : ($before['prorata_new_joiners'] ? 1 : 0);
        $cap      = array_key_exists('carry_forward_cap', $data)
            ? ($data['carry_forward_cap'] !== '' && $data['carry_forward_cap'] !== null ? round((float)$data['carry_forward_cap'], 2) : null)
            : $before['carry_forward_cap'];
        $fuelRate = array_key_exists('fuel_rate_per_km', $data)
            ? round((float)$data['fuel_rate_per_km'], 2)
            : (float)($before['fuel_rate_per_km'] ?? 4.00);
        $outstationRate = array_key_exists('outstation_daily_rate', $data)
            ? round((float)$data['outstation_daily_rate'], 2)
            : (float)($before['outstation_daily_rate'] ?? 400.00);
        $changeNote = trim((string)($data['change_note'] ?? ''));

        if ($annualPl < 0 || $annualPl > 60) {
            App::error('Default annual Paid Leave must be between 0 and 60.', 400);
        }
        if ($fuelRate < 0 || $fuelRate > 200) {
            App::error('2-Wheeler Fuel Rate must be between ₹0 and ₹200 per km.', 400);
        }
        if ($outstationRate < 0 || $outstationRate > 10000) {
            App::error('Outstation Daily Allowance must be between ₹0 and ₹10,000 per day.', 400);
        }

        $pdo = App::db();
        OutstationController::ensureSchema($pdo);
        $pdo->prepare(
            'UPDATE company_settings
             SET default_annual_pl = ?, fifth_saturday_working = ?, prorata_new_joiners = ?, carry_forward_cap = ?, fuel_rate_per_km = ?, outstation_daily_rate = ?, updated_by = ?
             WHERE id = 1'
        )->execute([$annualPl, $fifthSat, $prorata, $cap, $fuelRate, $outstationRate, $admin['id']]);

        $after = App::settings();
        if ($changeNote === '') {
            $fuelChanged = abs($fuelRate - (float)($before['fuel_rate_per_km'] ?? 4.00)) > 0.001;
            $outChanged  = abs($outstationRate - (float)($before['outstation_daily_rate'] ?? 400.00)) > 0.001;
            $parts = [];
            if ($fuelChanged) {
                $parts[] = sprintf('2-Wheeler Fuel Rate: ₹%.2f/km → ₹%.2f/km', (float)($before['fuel_rate_per_km'] ?? 4.00), $fuelRate);
            }
            if ($outChanged) {
                $parts[] = sprintf('Outstation Allowance: ₹%.2f/day → ₹%.2f/day', (float)($before['outstation_daily_rate'] ?? 400.00), $outstationRate);
            }
            $changeNote = !empty($parts) ? implode('; ', $parts) : 'Policy settings updated';
        }
        self::recordSettingsScd($pdo, $after, (int)$admin['id'], $changeNote);
        App::audit($admin['id'], 'SETTINGS_UPDATED', 'COMPANY_SETTINGS', 1, $before, $after, $changeNote);

        App::json(['ok' => true, 'settings' => $after, 'message' => 'Company policy updated.']);
    }

    public static function setSaturdayPause(): void
    {
        $admin = Auth::requireDirectorOrAdmin();
        $data  = App::body();
        $mode  = strtoupper(trim((string)($data['mode'] ?? '')));
        $before = App::settings();
        $today = (new DateTimeImmutable('now', new DateTimeZone('Asia/Kolkata')))->format('Y-m-d');
        $fmt = static fn(string $ymd): string => (new DateTimeImmutable($ymd))->format('d M Y');

        if ($mode === 'RESUME') {
            App::db()->prepare('UPDATE company_settings SET saturday_pause_active = 0, saturday_pause_start = NULL, saturday_pause_end = NULL, updated_by = ? WHERE id = 1')
                ->execute([$admin['id']]);
            $title = 'Resumption of Regular Saturday Off Schedule';
            $body  = "Please note that the temporary Saturday Off pause has been lifted.\n\nRegular Saturday Off schedules (Batch A: 1st & 3rd Saturday Off, Batch B: 2nd & 4th Saturday Off) are back in effect for all team members.";
            $msg   = 'Saturday Off resumed for everyone.';
        } elseif ($mode === 'RANGE' || $mode === 'INDEFINITE') {
            $start = trim((string)($data['start_date'] ?? ''));
            $end   = trim((string)($data['end_date'] ?? ''));
            if ($mode === 'INDEFINITE') {
                $start = $today;
                $end   = '';
            } else {
                if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $start) || !preg_match('/^\d{4}-\d{2}-\d{2}$/', $end)) {
                    App::error('Select both a start and an end date for the pause.', 400);
                }
                if ($end < $start) {
                    App::error('Pause end date cannot be before the start date.', 400);
                }
            }
            App::db()->prepare('UPDATE company_settings SET saturday_pause_active = 1, saturday_pause_start = ?, saturday_pause_end = ?, updated_by = ? WHERE id = 1')
                ->execute([$start, $end !== '' ? $end : null, $admin['id']]);
            $title = 'Temporary Pause on Saturday Off Schedule';
            $body  = $mode === 'INDEFINITE'
                ? "Due to operational requirements, regular Saturday Off is paused effective {$fmt($start)} until further notice.\n\nAll Saturdays during this period will be regular working days across all teams and batches. You will be notified as soon as the regular schedule resumes."
                : "Due to operational requirements, regular Saturday Off is paused from {$fmt($start)} to {$fmt($end)}.\n\nAll Saturdays falling within this date range will be regular working days across all teams and batches.";
            $msg   = $mode === 'INDEFINITE' ? 'Saturday Off paused until further notice.' : 'Saturday Off paused for the selected dates.';
        } else {
            App::error('Choose a valid pause option.', 400);
        }

        // Publish as an Official Notice in Stark Letterhead format
        $pdo = App::db();
        $year = date('Y');
        $nextSeq = (int)$pdo->query('SELECT COALESCE(MAX(id), 0) + 1 FROM announcements')->fetchColumn();
        $refNo = sprintf('SI/CIR/%s/%03d', $year, $nextSeq);
        $sigTitle = $admin['designation'] ?: $admin['role'];
        $pdo->prepare(
            'INSERT INTO announcements (ref_no, category, title, body, audience_type, audience_value, signatory_name, signatory_title, created_by)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
        )->execute([$refNo, 'CIRCULAR', $title, $body, 'ALL', null, $admin['full_name'], $sigTitle, $admin['id']]);
        $noticeId = (int)$pdo->lastInsertId();
        $actionUrl = "#/notices/{$noticeId}";

        $recipients = $pdo->query("SELECT id, work_email, email_opt_in FROM users WHERE is_active = 1 AND registration_status = 'APPROVED'")->fetchAll();
        $ids = array_map(fn($r) => (int)$r['id'], $recipients);
        NotificationService::notifyUsers($ids, 'ANNOUNCEMENT_PUBLISHED', "Official Notice: {$title}", $body, $actionUrl, false, true);

        $uniqueEmails = [];
        foreach ($recipients as $r) {
            $em = strtolower(trim((string)($r['work_email'] ?? '')));
            if ($em !== '' && (int)$r['email_opt_in'] === 1 && !isset($uniqueEmails[$em])) {
                $uniqueEmails[$em] = trim((string)$r['work_email']);
            }
        }
        $noticePayload = [
            'id' => $noticeId, 'ref_no' => $refNo, 'category' => 'CIRCULAR', 'title' => $title, 'body' => $body,
            'audience_type' => 'ALL', 'audience_value' => null, 'signatory_name' => $admin['full_name'],
            'signatory_title' => $sigTitle, 'date_formatted' => date('d M Y'),
        ];
        foreach ($uniqueEmails as $origEmail) {
            Mailer::sendLetterhead($origEmail, $noticePayload, $actionUrl);
        }

        $after = App::settings();
        App::audit($admin['id'], 'SATURDAY_OFF_' . ($mode === 'RESUME' ? 'RESUMED' : 'PAUSED'), 'COMPANY_SETTINGS', 1, $before, $after);
        App::json(['ok' => true, 'settings' => $after, 'notice_id' => $noticeId, 'message' => $msg . " Official Notice {$refNo} issued to everyone."]);
    }

    public static function listOrgCatalog(): void
    {
        Auth::requireDirectorOrAdmin();
        $pdo = App::db();
        $users = $pdo->query("SELECT department, designation, is_active FROM users WHERE registration_status = 'APPROVED' AND role != 'ADMIN'")->fetchAll();

        $deptCounts = [];
        $desigCounts = [];
        foreach ($users as $u) {
            if ((int)$u['is_active'] !== 1) continue;
            $d = trim((string)($u['department'] ?? ''));
            $g = trim((string)($u['designation'] ?? ''));
            if ($d !== '') $deptCounts[$d] = ($deptCounts[$d] ?? 0) + 1;
            if ($g !== '') $desigCounts[$g] = ($desigCounts[$g] ?? 0) + 1;
        }

        $depts = [];
        $desigs = [];
        $deptHist = [];
        $desigHist = [];
        try {
            $depts = $pdo->query('SELECT id, entity_key, name, effective_from FROM org_departments WHERE is_current = 1 AND is_retired = 0 ORDER BY name ASC')->fetchAll();
            $desigs = $pdo->query('SELECT id, entity_key, name, effective_from FROM org_designations WHERE is_current = 1 AND is_retired = 0 ORDER BY name ASC')->fetchAll();
            $deptHist = $pdo->query('SELECT d.*, COALESCE(u.full_name, "System") AS changed_by_name FROM org_departments d LEFT JOIN users u ON u.id = d.changed_by ORDER BY d.effective_from DESC, d.id DESC')->fetchAll();
            $desigHist = $pdo->query('SELECT d.*, COALESCE(u.full_name, "System") AS changed_by_name FROM org_designations d LEFT JOIN users u ON u.id = d.changed_by ORDER BY d.effective_from DESC, d.id DESC')->fetchAll();
        } catch (Throwable $_) {}

        $seenD = array_flip(array_map(fn($r) => strtolower($r['name']), $depts));
        foreach (array_keys($deptCounts) as $name) {
            if (!isset($seenD[strtolower($name)])) $depts[] = ['id' => 0, 'name' => $name];
        }
        $seenG = array_flip(array_map(fn($r) => strtolower($r['name']), $desigs));
        foreach (array_keys($desigCounts) as $name) {
            if (!isset($seenG[strtolower($name)])) $desigs[] = ['id' => 0, 'name' => $name];
        }
        usort($depts, fn($a, $b) => strcasecmp($a['name'], $b['name']));
        usort($desigs, fn($a, $b) => strcasecmp($a['name'], $b['name']));

        foreach ($depts as &$r) { $r['id'] = (int)$r['id']; $r['count'] = (int)($deptCounts[$r['name']] ?? 0); }
        foreach ($desigs as &$r) { $r['id'] = (int)$r['id']; $r['count'] = (int)($desigCounts[$r['name']] ?? 0); }

        App::json([
            'ok' => true,
            'departments' => $depts,
            'designations' => $desigs,
            'history' => ['departments' => $deptHist, 'designations' => $desigHist],
        ]);
    }

    private static function recordEmployeeScd(PDO $pdo, array $u, ?int $actorId, string $note = 'Profile updated'): void
    {
        $curStmt = $pdo->prepare('SELECT * FROM employee_scd_history WHERE user_id = ? AND is_current = 1 LIMIT 1');
        $curStmt->execute([(int)$u['id']]);
        $cur = $curStmt->fetch();
        $changed = !$cur
            || (string)$cur['department'] !== (string)($u['department'] ?? '')
            || (string)($cur['designation'] ?? '') !== (string)($u['designation'] ?? '')
            || (string)($cur['reporting_manager'] ?? '') !== (string)($u['reporting_manager'] ?? '')
            || (string)$cur['saturday_batch'] !== (string)($u['saturday_batch'] ?? 'BATCH_A')
            || (string)$cur['employment_type'] !== (string)($u['employment_type'] ?? 'FULL_TIME')
            || (int)$cur['is_active'] !== (int)($u['is_active'] ?? 1);
        if (!$changed) {
            return;
        }
        if ($cur) {
            $pdo->prepare('UPDATE employee_scd_history SET effective_to = NOW(), is_current = 0 WHERE id = ?')
                ->execute([(int)$cur['id']]);
        }
        $pdo->prepare(
            'INSERT INTO employee_scd_history (user_id, department, designation, reporting_manager, saturday_batch, employment_type, is_active, effective_from, is_current, changed_by, change_note)
             VALUES (?, ?, ?, ?, ?, ?, ?, NOW(), 1, ?, ?)'
        )->execute([
            (int)$u['id'],
            (string)($u['department'] ?? ''),
            (string)($u['designation'] ?? ''),
            (string)($u['reporting_manager'] ?? ''),
            (string)($u['saturday_batch'] ?? 'BATCH_A'),
            (string)($u['employment_type'] ?? 'FULL_TIME'),
            (int)($u['is_active'] ?? 1),
            $actorId,
            $note,
        ]);
    }

    public static function bulkImportUsers(): void
    {
        $actor = Auth::requireDirectorOrAdmin();
        $data  = App::body();
        $rows  = is_array($data['rows'] ?? null) ? $data['rows'] : [];
        if (!$rows) {
            App::error('No employee rows provided for import.', 400);
        }
        $pdo      = App::db();
        $settings = App::settings();
        $dupMode  = (($data['duplicate_mode'] ?? 'SKIP') === 'UPDATE') ? 'UPDATE' : 'SKIP';
        $defBatch = in_array($data['default_batch'] ?? 'BATCH_A', ['BATCH_A', 'BATCH_B', 'ALL_OFF', 'ALL_WORK'], true) ? $data['default_batch'] : 'BATCH_A';
        $defPin   = trim((string)($data['default_pin'] ?? '1234')) ?: '1234';
        $pinHash  = password_hash($defPin, PASSWORD_BCRYPT);
        $defPl    = isset($data['default_opening_pl']) && $data['default_opening_pl'] !== '' ? (float)$data['default_opening_pl'] : (float)$settings['default_annual_pl'];
        $year     = (int)$settings['current_active_year'];

        $ensureCat = function (string $table, string $prefix, string $val) use ($pdo, $actor): void {
            $clean = trim($val);
            if ($clean === '') return;
            $chk = $pdo->prepare("SELECT id FROM {$table} WHERE is_current = 1 AND is_retired = 0 AND LOWER(name) = LOWER(?) LIMIT 1");
            $chk->execute([$clean]);
            if (!$chk->fetch()) {
                $key = $prefix . '-' . strtoupper(substr(bin2hex(random_bytes(3)), 0, 6));
                $pdo->prepare("INSERT INTO {$table} (entity_key, name, effective_from, is_current, is_retired, changed_by, change_note) VALUES (?, ?, NOW(), 1, 0, ?, 'Auto-created via bulk import')")
                    ->execute([$key, $clean, $actor['id']]);
            }
        };

        $created = 0; $updated = 0; $skipped = 0; $errors = [];
        foreach ($rows as $i => $r) {
            $fullName = trim((string)($r['full_name'] ?? ''));
            $rawMob   = preg_replace('/\D+/', '', (string)($r['mobile'] ?? $r['office_phone'] ?? ''));
            $mobile   = strlen($rawMob) >= 10 ? substr($rawMob, -10) : $rawMob;
            if ($fullName === '' || !preg_match('/^[6-9]\d{9}$/', $mobile)) {
                $errors[] = 'Row ' . ($i + 1) . ': Invalid name or 10-digit mobile';
                $skipped++;
                continue;
            }
            $dept  = trim((string)($r['department'] ?? 'General')) ?: 'General';
            $desig = trim((string)($r['designation'] ?? ''));
            $roleFromRow = strcasecmp($desig, 'Director') === 0 ? 'DIRECTOR' : 'EMPLOYEE';
            $empCodeIn = trim((string)($r['emp_code'] ?? ''));
            $rawAlt = preg_replace('/\D+/', '', (string)($r['alt_phone'] ?? ''));
            $altPhone = strlen($rawAlt) >= 10 ? substr($rawAlt, -10) : trim((string)($r['alt_phone'] ?? ''));
            $ensureCat('org_departments', 'DEPT', $dept);
            $ensureCat('org_designations', 'DESIG', $desig);

            $exStmt = $pdo->prepare('SELECT * FROM users WHERE mobile = ? LIMIT 1');
            $exStmt->execute([$mobile]);
            $existing = $exStmt->fetch();
            if ($existing) {
                if ($dupMode === 'SKIP') { $skipped++; continue; }
                // Safely clear any colliding emp_code on another user before updating
                if ($empCodeIn !== '' && $empCodeIn !== ($existing['emp_code'] ?? '')) {
                    $pdo->prepare('UPDATE users SET emp_code = NULL WHERE emp_code = ? AND id != ?')
                        ->execute([$empCodeIn, (int)$existing['id']]);
                }
                $pdo->prepare(
                    'UPDATE users SET emp_code=?, full_name=?, email=?, work_email=?, department=?, designation=?, joining_date=?, date_of_birth=?, anniversary_date=?,
                     blood_group=?, current_address=?, qualification=?, alt_phone=?, office_phone=?, emergency_name=?, emergency_phone=?,
                     insurance_details=?, aadhaar_number=?, driving_license=?, pan_number=?, passport_number=? WHERE id=?'
                )->execute([
                    $empCodeIn !== '' ? $empCodeIn : $existing['emp_code'],
                    $fullName,
                    trim((string)($r['email'] ?? '')) ?: $existing['email'],
                    trim((string)($r['work_email'] ?? '')) ?: ($existing['work_email'] ?? null),
                    $dept,
                    $desig ?: $existing['designation'],
                    ($r['joining_date'] ?? '') ?: $existing['joining_date'],
                    ($r['date_of_birth'] ?? '') ?: $existing['date_of_birth'],
                    ($r['anniversary_date'] ?? '') ?: $existing['anniversary_date'],
                    strtoupper(trim((string)($r['blood_group'] ?? ''))) ?: $existing['blood_group'],
                    trim((string)($r['current_address'] ?? '')) ?: $existing['current_address'],
                    trim((string)($r['qualification'] ?? '')) ?: $existing['qualification'],
                    $altPhone ?: $existing['alt_phone'],
                    trim((string)($r['office_phone'] ?? '')) ?: ($existing['office_phone'] ?? null),
                    trim((string)($r['emergency_name'] ?? '')) ?: $existing['emergency_name'],
                    trim((string)($r['emergency_phone'] ?? '')) ?: $existing['emergency_phone'],
                    trim((string)($r['insurance_details'] ?? '')) ?: $existing['insurance_details'],
                    trim((string)($r['aadhaar_number'] ?? '')) ?: $existing['aadhaar_number'],
                    strtoupper(trim((string)($r['driving_license'] ?? ''))) ?: $existing['driving_license'],
                    strtoupper(trim((string)($r['pan_number'] ?? ''))) ?: $existing['pan_number'],
                    strtoupper(trim((string)($r['passport_number'] ?? ''))) ?: $existing['passport_number'],
                    (int)$existing['id'],
                ]);
                $fresh = $pdo->prepare('SELECT * FROM users WHERE id = ?');
                $fresh->execute([(int)$existing['id']]);
                self::recordEmployeeScd($pdo, $fresh->fetch(), $actor['id'], 'Updated via bulk import');
                $updated++;
                continue;
            }

            $joinDate = ($r['joining_date'] ?? '') ?: date('Y-m-d');
            if ($empCodeIn !== '') {
                $pdo->prepare('UPDATE users SET emp_code = NULL WHERE emp_code = ?')->execute([$empCodeIn]);
            }
            $pdo->prepare(
                'INSERT INTO users (mobile, pin_hash, full_name, email, work_email, department, designation, role, saturday_batch, employment_type,
                 joining_date, date_of_birth, anniversary_date, blood_group, current_address, qualification, alt_phone, office_phone,
                 emergency_name, emergency_phone, insurance_details, aadhaar_number, driving_license, pan_number, passport_number,
                 registration_status, must_change_pin, is_active)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, "FULL_TIME", ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, "APPROVED", 1, 1)'
            )->execute([
                $mobile, $pinHash, $fullName,
                trim((string)($r['email'] ?? '')) ?: null,
                trim((string)($r['work_email'] ?? '')) ?: null,
                $dept, $desig ?: null, $roleFromRow, $defBatch, $joinDate,
                ($r['date_of_birth'] ?? '') ?: null,
                ($r['anniversary_date'] ?? '') ?: null,
                strtoupper(trim((string)($r['blood_group'] ?? ''))) ?: null,
                trim((string)($r['current_address'] ?? '')) ?: null,
                trim((string)($r['qualification'] ?? '')) ?: null,
                $altPhone ?: null,
                trim((string)($r['office_phone'] ?? '')) ?: null,
                trim((string)($r['emergency_name'] ?? '')) ?: null,
                trim((string)($r['emergency_phone'] ?? '')) ?: null,
                trim((string)($r['insurance_details'] ?? '')) ?: null,
                trim((string)($r['aadhaar_number'] ?? '')) ?: null,
                strtoupper(trim((string)($r['driving_license'] ?? ''))) ?: null,
                strtoupper(trim((string)($r['pan_number'] ?? ''))) ?: null,
                strtoupper(trim((string)($r['passport_number'] ?? ''))) ?: null,
            ]);
            $uid = (int)$pdo->lastInsertId();
            $empCode = $empCodeIn !== '' ? $empCodeIn : sprintf('STARK-%03d', $uid);
            $pdo->prepare('UPDATE users SET emp_code = ? WHERE id = ?')->execute([$empCode, $uid]);
            if ($roleFromRow !== 'DIRECTOR' && $defPl > 0) {
                LedgerService::postEntry([
                    'user_id'        => $uid,
                    'calendar_year'  => $year,
                    'bucket'         => 'PL',
                    'tx_type'        => 'OPENING_BALANCE',
                    'delta'          => $defPl,
                    'reference_type' => 'ADMIN',
                    'reason'         => "Opening PL credited on bulk import by {$actor['full_name']}",
                    'created_by'     => $actor['id'],
                ]);
            }
            $fresh = $pdo->prepare('SELECT * FROM users WHERE id = ?');
            $fresh->execute([$uid]);
            self::recordEmployeeScd($pdo, $fresh->fetch(), $actor['id'], 'Imported via Excel/CSV bulk import');
            $created++;
        }

        App::audit($actor['id'], 'USERS_BULK_IMPORTED', 'USER', 0, null, ['created' => $created, 'updated' => $updated, 'skipped' => $skipped]);
        App::json([
            'ok' => true, 'created' => $created, 'updated' => $updated, 'skipped' => $skipped, 'errors' => $errors,
            'message' => "Import complete: {$created} added" . ($updated ? ", {$updated} updated" : '') . ($skipped ? ", {$skipped} skipped" : '') . '.',
        ]);
    }

    /**
     * Re-assign Employee Numbers (STARK-001, STARK-002, ...) chronologically by Date of Joining (DoJ).
     * Excludes System ADMIN accounts and INTERNs (Interns never receive an Employee No.).
     */
    public static function assignEmpCodesByDoj(): void
    {
        $actor = Auth::requireDirectorOrAdmin();
        $data  = App::body();
        $prefix = strtoupper(preg_replace('/[^A-Za-z0-9_-]/', '', (string)($data['prefix'] ?? 'OCPL'))) ?: 'OCPL';

        $assigned = App::transaction(function (PDO $pdo) use ($actor, $prefix) {
            $rows = $pdo->query(
                "SELECT id, full_name, joining_date, emp_code
                 FROM users
                 WHERE registration_status = 'APPROVED'
                   AND role != 'ADMIN'
                   AND (employment_type IS NULL OR employment_type != 'INTERN')
                 ORDER BY joining_date ASC, id ASC"
            )->fetchAll();

            // Phase 1: Assign temporary unique codes to prevent UNIQUE(emp_code) collisions on swaps
            $tmpStmt = $pdo->prepare('UPDATE users SET emp_code = ? WHERE id = ?');
            foreach ($rows as $r) {
                $tmpStmt->execute(['__TMP_' . (int)$r['id'], (int)$r['id']]);
            }

            // Phase 2: Assign final chronological STARK-001, STARK-002, ...
            $finalStmt = $pdo->prepare('UPDATE users SET emp_code = ? WHERE id = ?');
            $seq = 0;
            foreach ($rows as $r) {
                $seq++;
                $code = sprintf('%s-%03d', $prefix, $seq);
                $finalStmt->execute([$code, (int)$r['id']]);
            }

            App::audit($actor['id'], 'EMP_CODES_ASSIGNED_BY_DOJ', 'USER', 0, null, ['prefix' => $prefix, 'count' => $seq]);
            return $seq;
        });

        App::json([
            'ok'      => true,
            'count'   => $assigned,
            'message' => "Assigned {$prefix}-001 through " . sprintf('%s-%03d', $prefix, $assigned) . " chronologically by Date of Joining.",
        ]);
    }

    /**
     * Bulk assign / reassign Saturday Batch for selected employees (excludes Directors & Admin — their batch is NA).
     */
    public static function bulkAssignBatch(): void
    {
        $actor = Auth::requireDirectorOrAdmin();
        $data  = App::body();
        $batch = strtoupper(trim((string)($data['saturday_batch'] ?? '')));
        $rawIds = is_array($data['user_ids'] ?? null) ? $data['user_ids'] : [];
        $ids = array_values(array_unique(array_filter(array_map('intval', $rawIds))));

        if (!in_array($batch, ['BATCH_A', 'BATCH_B', 'ALL_OFF', 'ALL_WORK'], true)) {
            App::error('Choose a valid Saturday Batch.', 400);
        }
        if (!$ids) {
            App::error('Select at least one employee to assign.', 400);
        }

        $updated = App::transaction(function (PDO $pdo) use ($actor, $batch, $ids) {
            $ph = implode(',', array_fill(0, count($ids), '?'));
            $stmt = $pdo->prepare(
                "SELECT * FROM users WHERE id IN ({$ph}) AND role NOT IN ('ADMIN', 'DIRECTOR')"
            );
            $stmt->execute($ids);
            $rows = $stmt->fetchAll();
            if (!$rows) {
                return 0;
            }
            $upd = $pdo->prepare('UPDATE users SET saturday_batch = ? WHERE id = ?');
            $cnt = 0;
            foreach ($rows as $u) {
                $upd->execute([$batch, (int)$u['id']]);
                $u['saturday_batch'] = $batch;
                self::recordEmployeeScd($pdo, $u, $actor['id'], "Bulk Saturday Batch updated to {$batch}");
                $cnt++;
            }
            App::audit($actor['id'], 'USERS_BATCH_BULK_UPDATED', 'USER', 0, null, [
                'saturday_batch' => $batch, 'count' => $cnt, 'user_ids' => array_map(fn($r) => (int)$r['id'], $rows),
            ]);
            return $cnt;
        });

        $labels = [
            'BATCH_A'  => 'Batch A (1st & 3rd Sat Off)',
            'BATCH_B'  => 'Batch B (2nd & 4th Sat Off)',
            'ALL_OFF'  => 'All Saturdays Off',
            'ALL_WORK' => 'All Saturdays Working',
        ];
        App::json([
            'ok'      => true,
            'updated' => $updated,
            'message' => "Assigned {$labels[$batch]} to {$updated} employee(s).",
        ]);
    }

    public static function userImpact(int $id): void
    {
        Auth::requireDirectorOrAdmin();
        $pdo = App::db();
        $uStmt = $pdo->prepare('SELECT id, full_name FROM users WHERE id = ? LIMIT 1');
        $uStmt->execute([$id]);
        $u = $uStmt->fetch();
        if (!$u) App::error('User not found.', 404);
        $pl = $pdo->prepare("SELECT COUNT(*) FROM leave_requests WHERE user_id = ? AND status = 'PENDING'");
        $pl->execute([$id]);
        $ew = $pdo->prepare("SELECT COUNT(*) FROM extra_work_requests WHERE user_id = ? AND status = 'PENDING'");
        $ew->execute([$id]);
        $dr = $pdo->prepare('SELECT id, full_name, department, designation FROM users WHERE is_active = 1 AND id != ? AND LOWER(TRIM(reporting_manager)) = LOWER(TRIM(?))');
        $dr->execute([$id, $u['full_name']]);
        App::json([
            'ok' => true,
            'pending_leaves' => (int)$pl->fetchColumn(),
            'pending_extra_work' => (int)$ew->fetchColumn(),
            'direct_reports' => $dr->fetchAll(),
        ]);
    }

    public static function userHistory(int $id): void
    {
        Auth::requireDirectorOrAdmin();
        $stmt = App::db()->prepare(
            'SELECT h.*, COALESCE(a.full_name, "System") AS changed_by_name
             FROM employee_scd_history h
             LEFT JOIN users a ON a.id = h.changed_by
             WHERE h.user_id = ?
             ORDER BY h.effective_from DESC, h.id DESC'
        );
        $stmt->execute([$id]);
        App::json(['ok' => true, 'history' => $stmt->fetchAll()]);
    }

    public static function settingsHistory(): void
    {
        Auth::requireDirectorOrAdmin();
        $stmt = App::db()->query(
            'SELECT h.*, COALESCE(a.full_name, "System") AS changed_by_name
             FROM company_settings_history h
             LEFT JOIN users a ON a.id = h.changed_by
             ORDER BY h.effective_from DESC, h.id DESC
             LIMIT 100'
        );
        App::json(['ok' => true, 'history' => $stmt->fetchAll()]);
    }

    public static function orgItemImpact(string $kind, int $id): void
    {
        Auth::requireDirectorOrAdmin();
        $pdo = App::db();
        $table = $kind === 'department' ? 'org_departments' : 'org_designations';
        $col   = $kind === 'department' ? 'department' : 'designation';
        $stmt  = $pdo->prepare("SELECT * FROM {$table} WHERE id = ? LIMIT 1");
        $stmt->execute([$id]);
        $item  = $stmt->fetch();
        if (!$item) App::error('Item not found.', 404);
        $uStmt = $pdo->prepare("SELECT id, full_name, emp_code, is_active, registration_status FROM users WHERE LOWER(TRIM({$col})) = LOWER(TRIM(?))");
        $uStmt->execute([$item['name']]);
        $all = $uStmt->fetchAll();
        $active = []; $exited = []; $pending = [];
        foreach ($all as $u) {
            if ($u['registration_status'] === 'PENDING') $pending[] = $u;
            elseif ((int)$u['is_active'] === 1) $active[] = $u;
            else $exited[] = $u;
        }
        $noticesCount = 0;
        if ($kind === 'department') {
            $nStmt = $pdo->prepare("SELECT COUNT(*) FROM announcements WHERE audience_type = 'DEPARTMENT' AND LOWER(TRIM(audience_value)) = LOWER(TRIM(?))");
            $nStmt->execute([$item['name']]);
            $noticesCount = (int)$nStmt->fetchColumn();
        }
        App::json([
            'ok' => true, 'item' => $item,
            'active_users' => $active, 'exited_users' => $exited,
            'pending_registrations' => $pending, 'notices_count' => $noticesCount,
        ]);
    }

    public static function saveOrgItem(string $kind): void
    {
        $actor = Auth::requireDirectorOrAdmin();
        $data  = App::body();
        $name  = trim((string)($data['name'] ?? ''));
        if (strlen($name) < 2) {
            App::error('Enter a valid name (at least 2 characters).', 400);
        }
        $table  = $kind === 'department' ? 'org_departments' : 'org_designations';
        $prefix = $kind === 'department' ? 'DEPT' : 'DESIG';
        $pdo    = App::db();
        $chk    = $pdo->prepare("SELECT id, name FROM {$table} WHERE is_current = 1 AND is_retired = 0 AND LOWER(name) = LOWER(?) LIMIT 1");
        $chk->execute([$name]);
        if ($ex = $chk->fetch()) {
            App::json(['ok' => true, 'id' => (int)$ex['id'], 'name' => $ex['name'], 'message' => "{$ex['name']} already exists."]);
        }
        $key = $prefix . '-' . strtoupper(substr(bin2hex(random_bytes(3)), 0, 6));
        $pdo->prepare("INSERT INTO {$table} (entity_key, name, effective_from, is_current, is_retired, changed_by, change_note) VALUES (?, ?, NOW(), 1, 0, ?, ?)")
            ->execute([$key, $name, $actor['id'], trim((string)($data['change_note'] ?? '')) ?: 'Added to catalog']);
        $id = (int)$pdo->lastInsertId();
        App::audit($actor['id'], strtoupper($kind) . '_CREATED', strtoupper($kind), $id, null, ['name' => $name]);
        App::json(['ok' => true, 'id' => $id, 'name' => $name, 'message' => ucfirst($kind) . " '{$name}' added."]);
    }

    public static function renameOrgItem(string $kind, int $id): void
    {
        $actor = Auth::requireDirectorOrAdmin();
        $data  = App::body();
        $newName = trim((string)($data['name'] ?? ''));
        if (strlen($newName) < 2) App::error('New name is required.', 400);
        $table = $kind === 'department' ? 'org_departments' : 'org_designations';
        $col   = $kind === 'department' ? 'department' : 'designation';
        $pdo   = App::db();
        $stmt  = $pdo->prepare("SELECT * FROM {$table} WHERE id = ? AND is_current = 1 AND is_retired = 0 LIMIT 1");
        $stmt->execute([$id]);
        $target = $stmt->fetch();
        if (!$target) App::error('Item not found.', 404);
        $oldName = (string)$target['name'];
        $note = trim((string)($data['change_note'] ?? '')) ?: "Renamed '{$oldName}' to '{$newName}'";

        $dup = $pdo->prepare("SELECT * FROM {$table} WHERE id != ? AND is_current = 1 AND is_retired = 0 AND LOWER(name) = LOWER(?) LIMIT 1");
        $dup->execute([$id, $newName]);
        $existingOther = $dup->fetch();
        if ($existingOther && empty($data['confirm_merge'])) {
            App::json(['ok' => false, 'needs_merge' => true, 'merge_target' => ['id' => (int)$existingOther['id'], 'name' => $existingOther['name']], 'error' => "'{$existingOther['name']}' already exists."]);
        }

        $pdo->prepare("UPDATE {$table} SET effective_to = NOW(), is_current = 0, is_retired = ?, change_note = ? WHERE id = ?")
            ->execute([$existingOther ? 1 : 0, $existingOther ? "Merged into '{$existingOther['name']}'" : $note, $id]);
        $finalName = $existingOther ? (string)$existingOther['name'] : $newName;
        $newId = $existingOther ? (int)$existingOther['id'] : $id;
        if (!$existingOther) {
            $pdo->prepare("INSERT INTO {$table} (entity_key, name, effective_from, is_current, is_retired, changed_by, change_note) VALUES (?, ?, NOW(), 1, 0, ?, ?)")
                ->execute([$target['entity_key'], $newName, $actor['id'], $note]);
            $newId = (int)$pdo->lastInsertId();
        }
        $uStmt = $pdo->prepare("SELECT * FROM users WHERE LOWER(TRIM({$col})) = LOWER(TRIM(?))");
        $uStmt->execute([$oldName]);
        $affected = $uStmt->fetchAll();
        $pdo->prepare("UPDATE users SET {$col} = ? WHERE LOWER(TRIM({$col})) = LOWER(TRIM(?))")->execute([$finalName, $oldName]);
        foreach ($affected as $u) {
            $u[$col] = $finalName;
            self::recordEmployeeScd($pdo, $u, $actor['id'], $existingOther ? ucfirst($kind) . " merged: {$oldName} -> {$finalName}" : ucfirst($kind) . " renamed: {$oldName} -> {$finalName}");
        }
        if ($kind === 'department') {
            $pdo->prepare("UPDATE announcements SET audience_value = ? WHERE audience_type = 'DEPARTMENT' AND LOWER(TRIM(audience_value)) = LOWER(TRIM(?))")
                ->execute([$finalName, $oldName]);
        }
        App::audit($actor['id'], strtoupper($kind) . ($existingOther ? '_MERGED' : '_RENAMED'), strtoupper($kind), $newId, ['name' => $oldName], ['name' => $finalName, 'affected' => count($affected)], $note);
        App::json(['ok' => true, 'id' => $newId, 'name' => $finalName, 'affected_users' => count($affected), 'message' => ($existingOther ? "Merged '{$oldName}' into '{$finalName}'" : "Renamed '{$oldName}' to '{$finalName}'") . ' (' . count($affected) . ' profiles updated).']);
    }

    public static function deleteOrgItem(string $kind, int $id): void
    {
        $actor = Auth::requireDirectorOrAdmin();
        $data  = App::body();
        $table = $kind === 'department' ? 'org_departments' : 'org_designations';
        $col   = $kind === 'department' ? 'department' : 'designation';
        $pdo   = App::db();
        $stmt  = $pdo->prepare("SELECT * FROM {$table} WHERE id = ? AND is_current = 1 AND is_retired = 0 LIMIT 1");
        $stmt->execute([$id]);
        $target = $stmt->fetch();
        if (!$target) App::error('Item not found.', 404);
        $reassignTo = trim((string)($data['reassign_to'] ?? ''));
        $note = trim((string)($data['change_note'] ?? '')) ?: ($reassignTo ? "Retired & reassigned to '{$reassignTo}'" : 'Retired & unassigned');

        $pdo->prepare("UPDATE {$table} SET effective_to = NOW(), is_current = 0, is_retired = 1, changed_by = ?, change_note = ? WHERE id = ?")
            ->execute([$actor['id'], $note, $id]);

        $uStmt = $pdo->prepare("SELECT * FROM users WHERE LOWER(TRIM({$col})) = LOWER(TRIM(?))");
        $uStmt->execute([$target['name']]);
        $affected = $uStmt->fetchAll();
        $newVal = $reassignTo !== '' ? $reassignTo : ($kind === 'department' ? 'Unassigned' : '');
        $pdo->prepare("UPDATE users SET {$col} = ? WHERE LOWER(TRIM({$col})) = LOWER(TRIM(?))")->execute([$newVal, $target['name']]);
        foreach ($affected as $u) {
            $u[$col] = $newVal;
            self::recordEmployeeScd($pdo, $u, $actor['id'], $reassignTo ? ucfirst($kind) . " '{$target['name']}' retired — reassigned to '{$reassignTo}'" : ucfirst($kind) . " '{$target['name']}' retired — left unassigned");
        }
        App::audit($actor['id'], strtoupper($kind) . '_DELETED', strtoupper($kind), $id, ['name' => $target['name']], ['retired' => true, 'reassign_to' => $reassignTo ?: null, 'affected' => count($affected)], $note);
        App::json(['ok' => true, 'affected_users' => count($affected), 'message' => ucfirst($kind) . " '{$target['name']}' retired."]);
    }

    public static function holidayImpact(int $id): void
    {
        Auth::requireDirectorOrAdmin();
        $pdo = App::db();
        $hStmt = $pdo->prepare('SELECT * FROM holidays WHERE id = ? LIMIT 1');
        $hStmt->execute([$id]);
        $h = $hStmt->fetch();
        if (!$h) App::error('Holiday not found.', 404);
        $ov = $pdo->prepare(
            "SELECT lr.id, u.full_name, lr.status, lr.start_date, lr.end_date
             FROM leave_requests lr JOIN users u ON u.id = lr.user_id
             WHERE lr.status IN ('PENDING', 'APPROVED') AND lr.start_date <= ? AND lr.end_date >= ?"
        );
        $ov->execute([$h['holiday_date'], $h['holiday_date']]);
        App::json(['ok' => true, 'holiday' => $h, 'overlapping_leaves' => $ov->fetchAll()]);
    }

    public static function updateHoliday(int $id): void
    {
        $admin = Auth::requireDirectorOrAdmin();
        $data  = App::body();
        $pdo   = App::db();
        $hStmt = $pdo->prepare('SELECT * FROM holidays WHERE id = ? LIMIT 1');
        $hStmt->execute([$id]);
        $prev  = $hStmt->fetch();
        if (!$prev) App::error('Holiday not found.', 404);
        $name = trim((string)($data['name'] ?? $prev['name']));
        $date = trim((string)($data['holiday_date'] ?? $prev['holiday_date']));
        if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $date) || strlen($name) < 2) {
            App::error('Valid holiday date and name required.', 400);
        }
        $pdo->prepare('UPDATE holidays SET name = ?, holiday_date = ?, calendar_year = ? WHERE id = ?')
            ->execute([$name, $date, (int)substr($date, 0, 4), $id]);
        App::audit($admin['id'], 'HOLIDAY_UPDATED', 'HOLIDAY', $id, $prev, ['name' => $name, 'holiday_date' => $date]);
        App::json(['ok' => true, 'message' => 'Holiday updated.']);
    }

    public static function saveHoliday(): void
    {
        $admin = Auth::requireDirectorOrAdmin();
        $data = App::body();
        $date = (string)($data['holiday_date'] ?? '');
        $name = trim((string)($data['name'] ?? ''));

        if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $date) || strlen($name) < 2) {
            App::error('Valid holiday date (YYYY-MM-DD) and name are required.', 400);
        }
        $year = (int)substr($date, 0, 4);

        App::db()->prepare(
            'INSERT INTO holidays (calendar_year, holiday_date, name, is_active)
             VALUES (?, ?, ?, 1)
             ON DUPLICATE KEY UPDATE name = VALUES(name), is_active = 1, calendar_year = VALUES(calendar_year)'
        )->execute([$year, $date, $name]);

        App::audit($admin['id'], 'HOLIDAY_SAVED', 'HOLIDAY', $date, null, ['holiday_date' => $date, 'name' => $name]);
        App::json(['ok' => true, 'message' => "Holiday '{$name}' ({$date}) saved."]);
    }

    public static function deleteHoliday(int $id): void
    {
        $admin = Auth::requireDirectorOrAdmin();
        App::db()->prepare('DELETE FROM holidays WHERE id = ?')->execute([$id]);
        App::audit($admin['id'], 'HOLIDAY_DELETED', 'HOLIDAY', $id);
        App::json(['ok' => true, 'message' => 'Holiday removed.']);
    }

    public static function previewCarryForward(): void
    {
        Auth::requireDirectorOrAdmin();
        $toYear = isset($_GET['to_year']) ? (int)$_GET['to_year'] : ((int)date('Y') + 1);
        App::json(['ok' => true, 'preview' => LedgerService::previewCarryForward($toYear)]);
    }

    public static function runCarryForward(): void
    {
        $admin = Auth::requireDirectorOrAdmin();
        $data = App::body();
        $toYear = (int)($data['to_year'] ?? ((int)date('Y') + 1));

        $res = LedgerService::executeCarryForward($toYear, 'ADMIN', $admin['id']);
        if (empty($res['skipped']) && !empty($res['summaries'])) {
            foreach ($res['summaries'] as $s) {
                NotificationService::notifyUsers(
                    [$s['user_id']],
                    'CARRY_FORWARD_COMPLETED',
                    "Calendar Year {$toYear} Balance Ready",
                    "Auto carry-forward completed: {$s['pl_carried']} PL & {$s['co_carried']} CO carried forward from " . ($toYear - 1) . ", plus +{$s['pl_granted']} PL annual grant. Your new PL balance is {$s['new_pl']} day(s).",
                    '#/passbook',
                    true,
                    false
                );
            }
        }
        App::json(['ok' => true, 'result' => $res]);
    }

    public static function auditLogs(): void
    {
        Auth::requireDirectorOrAdmin();
        $stmt = App::db()->query(
            'SELECT al.*, u.full_name AS actor_name, u.role AS actor_role
             FROM audit_logs al
             LEFT JOIN users u ON u.id = al.actor_id
             ORDER BY al.created_at DESC, al.id DESC
             LIMIT 200'
        );
        App::json(['ok' => true, 'logs' => $stmt->fetchAll()]);
    }

    public static function exportPayrollCsv(): void
    {
        Auth::requireDirectorOrAdmin();
        $year  = (int)($_GET['year'] ?? date('Y'));
        $month = isset($_GET['month']) && $_GET['month'] !== '' ? (int)$_GET['month'] : null;

        header('Content-Type: text/csv; charset=utf-8');
        $suffix = $month ? sprintf('%04d-%02d', $year, $month) : (string)$year;
        header("Content-Disposition: attachment; filename=\"avengers-hr-payroll-{$suffix}.csv\"");

        $out = fopen('php://output', 'w');
        fprintf($out, chr(0xEF) . chr(0xBB) . chr(0xBF)); // UTF-8 BOM for Excel
        fputcsv($out, [
            'Emp Code', 'Employee Name', 'Mobile', 'Department', 'Role', 'Saturday Batch',
            'PL Balance', 'CO Balance', 'Approved PL Taken', 'Approved CO Taken'
        ]);

        $users = App::db()->query("SELECT * FROM users WHERE is_active = 1 AND registration_status = 'APPROVED' AND role != 'ADMIN' ORDER BY full_name ASC")->fetchAll();
        foreach ($users as $u) {
            $uid = (int)$u['id'];
            $bal = LedgerService::getUserBalances($uid, $year);

            $dateFilter = $month
                ? 'AND YEAR(start_date) = ? AND MONTH(start_date) = ?'
                : 'AND YEAR(start_date) = ?';
            $p = $month ? [$uid, $year, $month] : [$uid, $year];

            $lrStmt = App::db()->prepare("SELECT leave_type, COALESCE(SUM(total_days), 0) AS d FROM leave_requests WHERE user_id = ? AND status = 'APPROVED' {$dateFilter} GROUP BY leave_type");
            $lrStmt->execute($p);
            $taken = ['PL' => 0.0, 'CO' => 0.0];
            foreach ($lrStmt->fetchAll() as $r) {
                if (isset($taken[$r['leave_type']])) {
                    $taken[$r['leave_type']] = (float)$r['d'];
                }
            }

            fputcsv($out, [
                $u['emp_code'] ?? '',
                $u['full_name'],
                $u['mobile'],
                $u['department'],
                $u['role'],
                in_array($u['role'], ['DIRECTOR', 'ADMIN'], true) ? 'NA' : $u['saturday_batch'],
                $bal['pl_balance'],
                $bal['co_balance'],
                $taken['PL'],
                $taken['CO'],
            ]);
        }
        fclose($out);
        exit;
    }

    public static function exportEmployeesCsv(): void
    {
        Auth::requireDirectorOrAdmin();
        header('Content-Type: text/csv; charset=utf-8');
        header('Content-Disposition: attachment; filename="avengers-hr-employee-master-' . date('Y-m-d') . '.csv"');

        $out = fopen('php://output', 'w');
        fprintf($out, chr(0xEF) . chr(0xBB) . chr(0xBF));
        fputcsv($out, [
            'Sr. No.', 'Emp No.', 'Name of Employee', 'Employment Type', 'Spouse/Parents Name', 'Relation',
            'Joining Date', 'Exit Date', 'Birth Date', 'Anniversary', 'Department', 'Designation', 'Saturday Batch',
            'Blood Group', 'Address', 'Qualification', 'Personal Email', 'Work Email', 'Phone 1', 'Phone 2', 'Phone 3 Spouse',
            'Insurance', 'Aadhaar', 'Driving License', 'PAN No', 'Passport',
            'Bank Name', 'Account No', 'IFSC', 'UAN', 'ESIC', 'Status', 'Docs Drive URL', 'HR Notes'
        ]);

        $users = App::db()->query("SELECT * FROM users WHERE registration_status = 'APPROVED' AND role != 'ADMIN' ORDER BY is_active DESC, (emp_code IS NULL OR emp_code = '') ASC, emp_code ASC, joining_date ASC, full_name ASC")->fetchAll();
        $sr = 0;
        foreach ($users as $u) {
            $sr++;
            fputcsv($out, [
                $sr,
                $u['emp_code'] ?? '',
                $u['full_name'],
                $u['employment_type'] ?? 'FULL_TIME',
                $u['emergency_name'] ?? '',
                $u['emergency_relation'] ?? '',
                $u['joining_date'],
                $u['exit_date'] ?? '',
                $u['date_of_birth'] ?? '',
                $u['anniversary_date'] ?? '',
                $u['department'],
                $u['designation'] ?? '',
                in_array($u['role'], ['DIRECTOR', 'ADMIN'], true) ? 'NA' : $u['saturday_batch'],
                $u['blood_group'] ?? '',
                $u['current_address'] ?? '',
                $u['qualification'] ?? '',
                $u['email'] ?? '',
                $u['work_email'] ?? '',
                $u['mobile'],
                $u['alt_phone'] ?? '',
                $u['emergency_phone'] ?? '',
                $u['insurance_details'] ?? '',
                $u['aadhaar_number'] ?? '',
                $u['driving_license'] ?? '',
                $u['pan_number'] ?? '',
                $u['passport_number'] ?? '',
                $u['bank_name'] ?? '',
                $u['bank_account_no'] ?? '',
                $u['bank_ifsc'] ?? '',
                $u['uan_number'] ?? '',
                $u['esic_number'] ?? '',
                ((int)$u['is_active'] === 1 ? 'Active' : 'Exited'),
                $u['docs_drive_url'] ?? '',
                $u['hr_notes'] ?? ''
            ]);
        }
        fclose($out);
        exit;
    }

    public static function emailOutbox(): void
    {
        Auth::requireDirectorOrAdmin();
        $logs = [];
        try {
            $logs = App::db()->query('SELECT * FROM email_logs ORDER BY id DESC LIMIT 120')->fetchAll();
            foreach ($logs as &$l) {
                $l['id'] = (int)$l['id'];
            }
            unset($l);
        } catch (Throwable $_) {}

        $cfg = Mailer::resolvedMailConfig();
        unset($cfg['password']);
        App::json([
            'ok'          => true,
            'mail_config' => $cfg,
            'logs'        => $logs,
        ]);
    }

    public static function updateMailSettings(): void
    {
        $actor = Auth::requireDirectorOrAdmin();
        $data = App::body();

        $enabled   = !empty($data['email_push_enabled']) ? 1 : 0;
        $host      = trim((string)($data['smtp_host'] ?? ''));
        $port      = max(1, (int)($data['smtp_port'] ?? 465));
        $enc       = in_array(strtolower((string)($data['smtp_encryption'] ?? 'ssl')), ['ssl', 'tls', 'none'], true)
            ? strtolower((string)$data['smtp_encryption'])
            : 'ssl';
        $user      = trim((string)($data['smtp_username'] ?? ''));
        $pass      = (string)($data['smtp_password'] ?? '');
        $fromEmail = trim((string)($data['smtp_from_email'] ?? 'hr@starkindustries.demo'));
        $fromName  = trim((string)($data['smtp_from_name'] ?? 'Stark Industries Pvt. Ltd.'));

        $pdo = App::db();
        if ($pass !== '') {
            $pdo->prepare(
                'UPDATE company_settings
                 SET email_push_enabled = ?, smtp_host = ?, smtp_port = ?, smtp_encryption = ?,
                     smtp_username = ?, smtp_password = ?, smtp_from_email = ?, smtp_from_name = ?, updated_by = ?
                 WHERE id = 1'
            )->execute([$enabled, $host ?: null, $port, $enc, $user ?: null, $pass, $fromEmail, $fromName, $actor['id']]);
        } else {
            $pdo->prepare(
                'UPDATE company_settings
                 SET email_push_enabled = ?, smtp_host = ?, smtp_port = ?, smtp_encryption = ?,
                     smtp_username = ?, smtp_from_email = ?, smtp_from_name = ?, updated_by = ?
                 WHERE id = 1'
            )->execute([$enabled, $host ?: null, $port, $enc, $user ?: null, $fromEmail, $fromName, $actor['id']]);
        }

        App::audit($actor['id'], 'MAIL_SETTINGS_UPDATED', 'COMPANY_SETTINGS', 1, null, [
            'email_push_enabled' => $enabled === 1, 'smtp_host' => $host, 'smtp_port' => $port, 'smtp_from_email' => $fromEmail,
        ]);

        App::json([
            'ok'       => true,
            'settings' => App::settings(),
            'message'  => 'Email push & SMTP settings saved.',
        ]);
    }

    public static function sendTestEmail(): void
    {
        $actor = Auth::requireDirectorOrAdmin();
        $data = App::body();
        $toEmail = trim((string)($data['to_email'] ?? ($actor['email'] ?? '')));
        $kind = strtoupper((string)($data['template_kind'] ?? 'PERSONAL'));
        if ($toEmail === '' || !filter_var($toEmail, FILTER_VALIDATE_EMAIL)) {
            App::error('Enter a valid recipient email address for the test.', 400);
        }

        if ($kind === 'LETTERHEAD') {
            $ok = Mailer::sendLetterhead($toEmail, [
                'ref_no'          => 'ORN/TST/' . date('Y') . '/000',
                'category'        => 'NOTICE',
                'title'           => 'Test Official Letterhead Circular — AvengersAssemble',
                'body'            => "This is a test of the Stark Industries Pvt. Ltd. Official Letterhead email format.\n\nBroadcast announcements use collective greetings (Dear Stark Team,) and automatically deduplicate shared team email addresses so each shared inbox receives a single clean circular.",
                'audience_type'   => 'ALL',
                'audience_value'  => '',
                'signatory_name'  => $actor['full_name'],
                'signatory_title' => $actor['designation'] ?: $actor['role'],
                'date_formatted'  => date('d M Y'),
            ], '#/notices');
        } else {
            $ok = Mailer::sendPersonal(
                $toEmail,
                $actor['full_name'],
                ($actor['department'] ?? 'Leadership') . ' · ' . ($actor['emp_code'] ?: $actor['role']),
                'Test Individual Email Push Notification',
                "This is a test individual email notification.\n\nNotice how both the Subject line and the top Attention ribbon explicitly name {$actor['full_name']} with a personal greeting (Dear {$actor['full_name']},) — ensuring complete clarity for teams sharing a common email address.",
                '#/notifications',
                'EMAIL_TEST'
            );
        }

        App::json([
            'ok'        => true,
            'live_sent' => $ok,
            'message'   => $ok
                ? "Delivered live {$kind} test email via SMTP to {$toEmail}!"
                : "Test {$kind} email saved to Outbox ({$toEmail}) — save your SMTP password above to send live.",
        ]);
    }

    public static function resendOutboxEmail(int $id): void
    {
        Auth::requireDirectorOrAdmin();
        $res = Mailer::resendLogEntry($id);
        if (!$res['ok']) {
            App::error($res['error'], 400);
        }
        App::json(['ok' => true, 'message' => $res['message']]);
    }
}
