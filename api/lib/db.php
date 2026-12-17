<?php
declare(strict_types=1);

/**
 * Database (PDO MySQL), Config Loader, JSON Response & Audit Helpers
 */

final class App
{
    private static ?array $config = null;
    private static ?PDO $pdo = null;

    public static function config(): array
    {
        if (self::$config === null) {
            $path = __DIR__ . '/../config.php';
            if (!file_exists($path)) {
                self::error('Server configuration missing. Contact administrator.', 503);
            }
            self::$config = require $path;
            date_default_timezone_set(self::$config['timezone'] ?? 'Asia/Kolkata');
        }
        return self::$config;
    }

    public static function db(): PDO
    {
        if (self::$pdo === null) {
            $cfg = self::config()['db'];
            $dsn = sprintf(
                'mysql:host=%s;port=%d;dbname=%s;charset=%s',
                $cfg['host'],
                $cfg['port'] ?? 3306,
                $cfg['database'],
                $cfg['charset'] ?? 'utf8mb4'
            );
            self::$pdo = new PDO($dsn, $cfg['username'], $cfg['password'], [
                PDO::ATTR_ERRMODE            => PDO::ERRMODE_EXCEPTION,
                PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
                PDO::ATTR_EMULATE_PREPARES   => false,
            ]);
            self::$pdo->exec("SET NAMES utf8mb4 COLLATE utf8mb4_unicode_ci");
            self::$pdo->exec("SET time_zone = '+05:30'");
        }
        return self::$pdo;
    }

    public static function transaction(callable $fn)
    {
        $pdo = self::db();
        $started = !$pdo->inTransaction();
        if ($started) {
            $pdo->beginTransaction();
        }
        try {
            $result = $fn($pdo);
            if ($started) {
                $pdo->commit();
            }
            return $result;
        } catch (Throwable $e) {
            if ($started && $pdo->inTransaction()) {
                $pdo->rollBack();
            }
            throw $e;
        }
    }

    public static function json(array $payload, int $status = 200): never
    {
        http_response_code($status);
        header('Content-Type: application/json; charset=utf-8');
        header('Cache-Control: no-store');
        echo json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
        exit;
    }

    public static function error(string $message, int $status = 400, array $extra = []): never
    {
        self::json(array_merge(['ok' => false, 'error' => $message], $extra), $status);
    }

    public static function body(): array
    {
        $raw = file_get_contents('php://input');
        if ($raw === false || trim($raw) === '') {
            return [];
        }
        $data = json_decode($raw, true);
        if (!is_array($data)) {
            self::error('Invalid JSON request payload.', 400);
        }
        return $data;
    }

    public static function clientIp(): string
    {
        $keys = ['HTTP_CF_CONNECTING_IP', 'HTTP_X_FORWARDED_FOR', 'REMOTE_ADDR'];
        foreach ($keys as $k) {
            if (!empty($_SERVER[$k])) {
                return trim(explode(',', $_SERVER[$k])[0]);
            }
        }
        return 'unknown';
    }

    public static function settings(): array
    {
        $stmt = self::db()->query('SELECT * FROM company_settings WHERE id = 1 LIMIT 1');
        $row = $stmt->fetch();
        if (!$row) {
            return [
                'id'                     => 1,
                'company_name'           => 'Stark Industries Pvt. Ltd.',
                'default_annual_pl'      => 15.0,
                'fifth_saturday_working' => 1,
                'prorata_new_joiners'    => 1,
                'allow_half_day'         => 1,
                'sandwich_rule'          => 0,
                'carry_forward_cap'      => null,
                'current_active_year'    => (int)date('Y'),
                'fuel_rate_per_km'       => 4.00,
            ];
        }
        $row['default_annual_pl']      = (float)$row['default_annual_pl'];
        $row['fifth_saturday_working'] = (int)$row['fifth_saturday_working'] === 1;
        $row['prorata_new_joiners']    = (int)$row['prorata_new_joiners'] === 1;
        $row['allow_half_day']         = (int)$row['allow_half_day'] === 1;
        $row['sandwich_rule']          = (int)$row['sandwich_rule'] === 1;
        $row['carry_forward_cap']      = $row['carry_forward_cap'] !== null ? (float)$row['carry_forward_cap'] : null;
        $row['current_active_year']    = (int)$row['current_active_year'];
        $row['email_push_enabled']     = array_key_exists('email_push_enabled', $row) ? ((int)$row['email_push_enabled'] === 1) : true;
        $row['smtp_port']              = isset($row['smtp_port']) ? (int)$row['smtp_port'] : 465;
        $row['saturday_pause_active']  = array_key_exists('saturday_pause_active', $row) ? ((int)$row['saturday_pause_active'] === 1) : false;
        $row['saturday_pause_start']   = $row['saturday_pause_start'] ?? null;
        $row['saturday_pause_end']     = $row['saturday_pause_end'] ?? null;
        $row['fuel_rate_per_km']       = isset($row['fuel_rate_per_km']) ? round((float)$row['fuel_rate_per_km'], 2) : 4.00;
        unset($row['smtp_password']); // Never expose raw SMTP password in general settings payload
        return $row;
    }

    public static function audit(
        ?int $actorId,
        string $action,
        string $entityType,
        $entityId = null,
        ?array $before = null,
        ?array $after = null,
        ?string $reason = null
    ): void {
        $stmt = self::db()->prepare(
            'INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, before_state, after_state, reason, ip_address)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
        );
        $stmt->execute([
            $actorId,
            $action,
            $entityType,
            $entityId !== null ? (string)$entityId : null,
            $before !== null ? json_encode($before, JSON_UNESCAPED_UNICODE) : null,
            $after !== null ? json_encode($after, JSON_UNESCAPED_UNICODE) : null,
            $reason,
            self::clientIp(),
        ]);
    }
}
