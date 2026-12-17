<?php
declare(strict_types=1);

/**
 * Mobile + PIN/Password Authentication & Strict RBAC Enforcement
 */

final class Auth
{
    public static function normalizeMobile(string $input): string
    {
        $digits = preg_replace('/\D+/', '', $input);
        if (strlen($digits) === 12 && str_starts_with($digits, '91')) {
            $digits = substr($digits, 2);
        } elseif (strlen($digits) === 11 && str_starts_with($digits, '0')) {
            $digits = substr($digits, 1);
        }
        return $digits;
    }

    public static function validateMobile(string $mobile): bool
    {
        return (bool)preg_match('/^[6-9]\d{9}$/', $mobile);
    }

    public static function hashPin(string $pin): string
    {
        return password_hash($pin, PASSWORD_BCRYPT, ['cost' => 10]);
    }

    public static function verifyPin(string $pin, string $hash): bool
    {
        return password_verify($pin, $hash);
    }

    public static function createSession(int $userId): string
    {
        $cfg = App::config()['security'];
        $rawToken = bin2hex(random_bytes(32));
        $hash = hash('sha256', $rawToken);
        $ttlDays = (int)($cfg['session_ttl_days'] ?? 30);
        $expires = (new DateTimeImmutable('now', new DateTimeZone('Asia/Kolkata')))
            ->modify("+{$ttlDays} days")
            ->format('Y-m-d H:i:s');

        $stmt = App::db()->prepare(
            'INSERT INTO user_sessions (id, user_id, user_agent, ip_address, expires_at) VALUES (?, ?, ?, ?, ?)'
        );
        $stmt->execute([
            $hash,
            $userId,
            substr($_SERVER['HTTP_USER_AGENT'] ?? '', 0, 250),
            App::clientIp(),
            $expires,
        ]);

        // Opportunistic cleanup of expired sessions
        App::db()->exec('DELETE FROM user_sessions WHERE expires_at < NOW()');

        $isHttps = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off')
            || (($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https');

        setcookie($cfg['session_cookie_name'] ?? 'ornate_leave_sid', $rawToken, [
            'expires'  => time() + ($ttlDays * 86400),
            'path'     => '/',
            'secure'   => (bool)($cfg['cookie_secure'] ?? true) && $isHttps,
            'httponly' => true,
            'samesite' => 'Lax',
        ]);

        return $rawToken;
    }

    public static function destroySession(): void
    {
        $cfg = App::config()['security'];
        $cookieName = $cfg['session_cookie_name'] ?? 'ornate_leave_sid';
        $rawToken = $_COOKIE[$cookieName] ?? '';
        if ($rawToken !== '') {
            $hash = hash('sha256', $rawToken);
            $stmt = App::db()->prepare('DELETE FROM user_sessions WHERE id = ?');
            $stmt->execute([$hash]);
        }
        setcookie($cookieName, '', [
            'expires'  => time() - 3600,
            'path'     => '/',
            'httponly' => true,
            'samesite' => 'Lax',
        ]);
    }

    public static function currentUser(): ?array
    {
        $cfg = App::config()['security'];
        $cookieName = $cfg['session_cookie_name'] ?? 'ornate_leave_sid';
        $rawToken = $_COOKIE[$cookieName] ?? '';

        if ($rawToken === '') {
            $authHeader = $_SERVER['HTTP_AUTHORIZATION'] ?? '';
            if (preg_match('/^Bearer\s+(\S+)$/i', $authHeader, $m)) {
                $rawToken = $m[1];
            }
        }
        if ($rawToken === '') {
            return null;
        }

        $hash = hash('sha256', $rawToken);
        $stmt = App::db()->prepare(
            'SELECT u.id, u.emp_code, u.mobile, u.full_name, u.avatar_url, u.email, u.work_email, u.department, u.designation,
                    u.role, u.saturday_batch, u.employment_type, u.reporting_manager,
                    u.joining_date, u.exit_date, u.date_of_birth, u.anniversary_date, u.blood_group,
                    u.qualification, u.alt_phone, u.current_address,
                    u.emergency_name, u.emergency_relation, u.emergency_phone,
                    u.pan_number, u.aadhaar_number, u.driving_license, u.passport_number, u.insurance_details,
                    u.bank_name, u.bank_account_no, u.bank_ifsc,
                    u.uan_number, u.esic_number, u.docs_drive_url,
                    u.must_change_pin, u.is_active, u.email_opt_in, u.push_opt_in, u.can_post_notices,
                    u.qs_role, u.qs_can_view_costs
             FROM user_sessions s
             JOIN users u ON u.id = s.user_id
             WHERE s.id = ? AND s.expires_at > NOW() AND u.is_active = 1
             LIMIT 1'
        );
        $stmt->execute([$hash]);
        $user = $stmt->fetch();
        if (!$user) {
            return null;
        }
        $user['id']               = (int)$user['id'];
        $user['must_change_pin']  = (int)$user['must_change_pin'] === 1;
        $user['is_active']        = (int)$user['is_active'] === 1;
        $user['email_opt_in']     = (int)$user['email_opt_in'] === 1;
        $user['push_opt_in']      = (int)$user['push_opt_in'] === 1;
        $user['can_post_notices']  = (int)($user['can_post_notices'] ?? 0) === 1;
        $user['qs_role']           = (string)($user['qs_role'] ?? 'NONE');
        $user['qs_can_view_costs'] = ($user['qs_role'] === 'DIRECTOR') || ((int)($user['qs_can_view_costs'] ?? 0) === 1);
        return $user;
    }

    public static function requireAuth(): array
    {
        $user = self::currentUser();
        if (!$user) {
            App::error('Authentication required. Please log in with your mobile number.', 401);
        }
        return $user;
    }

    /**
     * STRICT GUARD: Only Directors may approve or reject leave applications.
     */
    public static function requireDirector(): array
    {
        $user = self::requireAuth();
        if ($user['role'] !== 'DIRECTOR') {
            App::error('Forbidden: Only Directors are authorized to perform this action.', 403);
        }
        return $user;
    }

    public static function requireAdmin(): array
    {
        $user = self::requireAuth();
        if ($user['role'] !== 'ADMIN') {
            App::error('Forbidden: Admin access required.', 403);
        }
        return $user;
    }

    public static function requireDirectorOrAdmin(): array
    {
        $user = self::requireAuth();
        if (!in_array($user['role'], ['DIRECTOR', 'ADMIN'], true)) {
            App::error('Forbidden: Director or Admin access required.', 403);
        }
        return $user;
    }

    public static function canPublishNotices(array $user): bool
    {
        if (in_array($user['role'] ?? '', ['DIRECTOR', 'ADMIN'], true)) {
            return true;
        }
        if (!empty($user['can_post_notices'])) {
            return true;
        }
        return (bool)preg_match('/\bhr\b/i', (string)($user['department'] ?? ''));
    }

    public static function requireNoticePublisher(): array
    {
        $user = self::requireAuth();
        if (!self::canPublishNotices($user)) {
            App::error('Forbidden: Only Directors, Admin, or HR may publish Official Notices.', 403);
        }
        return $user;
    }
}
