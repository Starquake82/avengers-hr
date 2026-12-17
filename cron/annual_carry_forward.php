<?php
declare(strict_types=1);

/**
 * AvengersAssemble — Annual Jan 1 IST Carry-Forward & Paid Leave Grant Cron Job
 * Schedule in cPanel / MySQL Cron Jobs (0 0 1 1 *):
 *   /usr/local/bin/php /path/to/avengers-hr/cron/annual_carry_forward.php >/dev/null 2>&1
 *
 * Idempotent: safe to run multiple times; skips any calendar year already processed.
 */

if (PHP_SAPI !== 'cli') {
    http_response_code(403);
    exit('Forbidden: CLI only.');
}

require_once __DIR__ . '/../api/lib/db.php';
require_once __DIR__ . '/../api/lib/calendar.php';
require_once __DIR__ . '/../api/lib/ledger.php';
require_once __DIR__ . '/../api/lib/mailer.php';
require_once __DIR__ . '/../api/lib/webpush.php';
require_once __DIR__ . '/../api/lib/notifications.php';

App::config();

$toYear = isset($argv[1]) && ctype_digit((string)$argv[1])
    ? (int)$argv[1]
    : (int)(new DateTimeImmutable('now', new DateTimeZone('Asia/Kolkata')))->format('Y');

$res = LedgerService::executeCarryForward($toYear, 'CRON', null);

if (!empty($res['skipped'])) {
    fwrite(STDOUT, "[AvengersAssemble] Carry-forward for {$toYear} already completed (skipped).\n");
    exit(0);
}

$count = 0;
foreach ($res['summaries'] ?? [] as $s) {
    $count++;
    NotificationService::notifyUsers(
        [$s['user_id']],
        'CARRY_FORWARD_COMPLETED',
        "Calendar Year {$toYear} Balance Ready",
        "Automatic Jan 1 carry-forward completed: {$s['pl_carried']} PL & {$s['co_carried']} HW carried forward, plus +{$s['pl_granted']} PL annual grant. Your new PL balance is {$s['new_pl']} day(s).",
        '#/passbook',
        false,
        true
    );
}

fwrite(STDOUT, "[AvengersAssemble] Carry-forward for {$toYear} completed for {$count} employee(s).\n");
exit(0);
