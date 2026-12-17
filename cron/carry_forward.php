<?php
declare(strict_types=1);

/**
 * Optional cPanel / MySQL Cron Script (runs 00:05 IST every Jan 1):
 *   php /home/<cpanel_user>/public_html/cron/carry_forward.php
 *
 * Note: Even WITHOUT setting up this cron job, AvengersAssemble also runs this exact
 * idempotent rollover automatically on the first user session of the new Calendar Year!
 */

if (PHP_SAPI !== 'cli') {
    http_response_code(403);
    exit('CLI only.');
}

require_once __DIR__ . '/../api/lib/db.php';
require_once __DIR__ . '/../api/lib/ledger.php';
require_once __DIR__ . '/../api/lib/mailer.php';
require_once __DIR__ . '/../api/lib/webpush.php';
require_once __DIR__ . '/../api/lib/notifications.php';

App::config();
$realYearIst = (int)(new DateTimeImmutable('now', new DateTimeZone('Asia/Kolkata')))->format('Y');
$settings = App::settings();

while ($settings['current_active_year'] < $realYearIst) {
    $toYear = $settings['current_active_year'] + 1;
    $res = LedgerService::executeCarryForward($toYear, 'CRON', null);
    echo json_encode($res, JSON_PRETTY_PRINT) . PHP_EOL;
    $settings = App::settings();
}
