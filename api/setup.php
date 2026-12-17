<?php
declare(strict_types=1);

/**
 * AvengersAssemble — One-Time Server Initializer
 *
 * Run ONCE after uploading to your server & setting DB credentials in api/config.php:
 *   https://avengers.starkindustries.demo/api/setup.php?key=STARK_SETUP_2026
 *
 * What it does:
 *  1. Applies database/schema.sql (creates all tables safely with IF NOT EXISTS).
 *  2. Seeds default Stark users with real bcrypt hashes for initial PIN "1234"
 *     (only if users table is currently empty), plus 2026 company holidays.
 *  3. Generates a fresh P-256 VAPID keypair for Web Push notifications so you can
 *     paste them straight into api/config.php.
 *
 * SECURITY: Delete api/setup.php after running it once!
 */

require_once __DIR__ . '/lib/db.php';
require_once __DIR__ . '/lib/auth.php';
require_once __DIR__ . '/lib/webpush.php';

$lockFile = __DIR__ . '/.setup_locked';
if (file_exists($lockFile)) {
    http_response_code(403);
    echo 'Setup is already locked. Delete api/setup.php for security.';
    exit;
}

$cfg = App::config();
$expectedKey = (string)($cfg['security']['setup_secret'] ?? '');
$givenKey    = (string)($_GET['key'] ?? ($argv[1] ?? ''));

if ($expectedKey === '' || !hash_equals($expectedKey, $givenKey)) {
    http_response_code(403);
    echo 'Forbidden: Pass valid ?key=... matching security.setup_secret in api/config.php';
    exit;
}

header('Content-Type: text/plain; charset=utf-8');
echo "=== AvengersAssemble — Server Setup ===\n\n";

$pdo = App::db();

// 1. Run schema.sql safely (normalize Windows CRLF & strip -- comments before splitting)
$schemaSql = (string)file_get_contents(__DIR__ . '/../database/schema.sql');
$schemaSql = str_replace(["\r\n", "\r"], "\n", $schemaSql);
$schemaSql = (string)preg_replace('/^\s*--.*$/m', '', $schemaSql);
foreach (array_filter(array_map('trim', explode(";\n", $schemaSql))) as $stmt) {
    if ($stmt !== '') {
        $pdo->exec($stmt);
    }
}
echo "[OK] Database schema verified.\n";

// 2. Seed initial data if users table is empty
$userCount = (int)$pdo->query('SELECT COUNT(*) FROM users')->fetchColumn();
if ($userCount === 0) {
    $pinHash = Auth::hashPin('1234');
    $pdo->exec("INSERT INTO company_settings (id, company_name, default_annual_pl, fifth_saturday_working, prorata_new_joiners, allow_half_day, sandwich_rule, carry_forward_cap, current_active_year)
                VALUES (1, 'Stark Industries Pvt. Ltd.', 15.00, 1, 1, 1, 0, NULL, 2026)
                ON DUPLICATE KEY UPDATE default_annual_pl = 15.00");

    $seedUsers = [
        ['STARK-001', '9822000001', 'Tony Stark', 'tony@starkindustries.demo', 'Leadership', 'Managing Director', 'DIRECTOR', 'BATCH_A', '2018-01-01'],
        ['STARK-002', '9822000002', 'Steve Rogers',   'steve@starkindustries.demo', 'Leadership', 'Creative Director', 'DIRECTOR', 'BATCH_B', '2018-01-01'],
        ['SYS-ADM', '9822000000', 'J.A.R.V.I.S. HR Admin', 'jarvis@starkindustries.demo',     'Administration', 'System Admin Account', 'ADMIN', 'ALL_WORK', '2018-01-01'],
        ['STARK-003', '9822000015', 'Pepper Potts',     'pepper@starkindustries.demo',     'HR & Operations', 'HR & Operations Manager', 'EMPLOYEE', 'BATCH_A', '2020-04-01'],
        ['STARK-011', '9822000011', 'Bruce Banner',     'bruce@starkindustries.demo',     'R&D Labs', 'Principal R&D Architect', 'EMPLOYEE', 'BATCH_A', '2023-06-15'],
        ['STARK-012', '9822000012', 'Natasha Romanoff',   'natasha@starkindustries.demo',     'Brand Strategy', 'Senior Brand Strategist', 'EMPLOYEE', 'BATCH_B', '2022-03-01'],
    ];
    $insU = $pdo->prepare(
        'INSERT INTO users (emp_code, mobile, pin_hash, full_name, email, department, designation, role, saturday_batch, joining_date, must_change_pin, is_active)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 1)'
    );
    $insL = $pdo->prepare(
        'INSERT INTO leave_ledger (user_id, calendar_year, bucket, tx_type, delta, reference_type, idempotency_key, reason)
         VALUES (?, 2026, "PL", "ANNUAL_GRANT", 15.00, "ANNUAL_GRANT", ?, "2026 Annual Paid Leave Grant (15 days)")'
    );
    foreach ($seedUsers as $u) {
        $insU->execute([$u[0], $u[1], $pinHash, $u[2], $u[3], $u[4], $u[5], $u[6], $u[7], $u[8]]);
        $uid = (int)$pdo->lastInsertId();
        if ($u[6] !== 'ADMIN') {
            $insL->execute([$uid, "annual_2026_u{$uid}"]);
        }
    }

    $holidays = [
        ['2026-01-01', "New Year's Day"], ['2026-01-26', 'Republic Day'], ['2026-03-04', 'Holi (Dhulivandan)'],
        ['2026-03-19', 'Gudi Padwa'], ['2026-05-01', 'Founders Day'], ['2026-08-15', 'Independence Day'],
        ['2026-09-14', 'Ganesh Chaturthi'], ['2026-10-02', 'Gandhi Jayanti'], ['2026-10-20', 'Dussehra'],
        ['2026-11-08', 'Diwali — Laxmi Pujan'], ['2026-11-10', 'Diwali — Balipratipada'], ['2026-12-25', 'Christmas Day'],
    ];
    $insH = $pdo->prepare('INSERT IGNORE INTO holidays (calendar_year, holiday_date, name, is_active) VALUES (2026, ?, ?, 1)');
    foreach ($holidays as $h) {
        $insH->execute([$h[0], $h[1]]);
    }
    echo "[OK] Seeded 5 initial Stark accounts (PIN: 1234) and 2026 company holidays.\n";
} else {
    echo "[SKIP] Users already exist ({$userCount} records).\n";
}

// 3. Generate VAPID Keys for Web Push
try {
    $keys = WebPush::generateVapidKeys();
    echo "\n=== Generated VAPID Keys (Paste into api/config.php -> 'vapid' and set enabled => true) ===\n";
    echo "public_key  => '{$keys['public_key']}',\n";
    echo "private_key => '{$keys['private_key']}',\n";
} catch (Throwable $e) {
    echo "[WARN] Could not generate VAPID keys: " . $e->getMessage() . "\n";
}

@file_put_contents($lockFile, 'Locked at ' . date('c') . "\n");
echo "\n[OK] Setup locked (.setup_locked created).\n";
echo "IMPORTANT: Also delete api/setup.php from your server for best security!\n";
