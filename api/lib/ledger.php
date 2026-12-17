<?php
declare(strict_types=1);

/**
 * Immutable Leave Ledger Service & Idempotent Jan 1 Carry-Forward Engine
 */

final class LedgerService
{
    /**
     * Computes live balances for a user directly from the immutable ledger + pending reservations.
     */
    public static function getUserBalances(int $userId, ?int $year = null): array
    {
        $year = $year ?? (int)date('Y');
        $pdo = App::db();

        // Total posted balances (cumulative across carry-forwards & transactions)
        $stmt = $pdo->prepare(
            'SELECT bucket, COALESCE(SUM(delta), 0) AS balance
             FROM leave_ledger
             WHERE user_id = ? AND calendar_year <= ?
             GROUP BY bucket'
        );
        $stmt->execute([$userId, $year]);

        $posted = ['PL' => 0.0, 'EW' => 0.0, 'CO' => 0.0, 'LOP' => 0.0];
        foreach ($stmt->fetchAll() as $row) {
            $posted[$row['bucket']] = round((float)$row['balance'], 2);
        }

        // LOP taken in selected calendar year
        $lopStmt = $pdo->prepare(
            "SELECT COALESCE(SUM(total_days), 0) AS lop_days
             FROM leave_requests
             WHERE user_id = ? AND leave_type = 'LOP' AND status = 'APPROVED' AND YEAR(start_date) = ?"
        );
        $lopStmt->execute([$userId, $year]);
        $lopYear = round((float)$lopStmt->fetchColumn(), 2);

        // Pending (reserved) leave requests not yet decided
        $pendStmt = $pdo->prepare(
            "SELECT leave_type, COALESCE(SUM(total_days), 0) AS pending_days
             FROM leave_requests
             WHERE user_id = ? AND status = 'PENDING'
             GROUP BY leave_type"
        );
        $pendStmt->execute([$userId]);
        $pending = ['PL' => 0.0, 'CO' => 0.0, 'LOP' => 0.0];
        foreach ($pendStmt->fetchAll() as $row) {
            $pending[$row['leave_type']] = round((float)$row['pending_days'], 2);
        }

        // Pending Extra Work claims awaiting Director/Admin approval
        $ewStmt = $pdo->prepare(
            "SELECT COALESCE(SUM(credit_days), 0) FROM extra_work_requests WHERE user_id = ? AND status = 'PENDING'"
        );
        $ewStmt->execute([$userId]);
        $pendingExtra = round((float)$ewStmt->fetchColumn(), 2);

        return [
            'year'                => $year,
            'pl_balance'          => $posted['PL'],
            'pl_pending'          => $pending['PL'],
            'pl_available'        => round($posted['PL'] - $pending['PL'], 2),
            'ew_balance'          => $posted['EW'],
            'co_balance'          => $posted['CO'],
            'co_pending'          => $pending['CO'],
            'co_available'        => round($posted['CO'] - $pending['CO'], 2),
            'lop_taken_year'      => $lopYear,
            'lop_pending'         => $pending['LOP'],
            'pending_extra_work'  => $pendingExtra,
            'total_paid_balance'  => round($posted['PL'] + $posted['CO'], 2),
        ];
    }

    /**
     * Posts a single immutable ledger transaction.
     */
    public static function postEntry(array $entry): int
    {
        $stmt = App::db()->prepare(
            'INSERT INTO leave_ledger
             (user_id, calendar_year, bucket, tx_type, delta, reference_type, reference_id, idempotency_key, reason, created_by)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
        );
        $stmt->execute([
            (int)$entry['user_id'],
            (int)($entry['calendar_year'] ?? date('Y')),
            $entry['bucket'],
            $entry['tx_type'],
            round((float)$entry['delta'], 2),
            $entry['reference_type'] ?? null,
            isset($entry['reference_id']) ? (int)$entry['reference_id'] : null,
            $entry['idempotency_key'] ?? null,
            $entry['reason'],
            isset($entry['created_by']) ? (int)$entry['created_by'] : null,
        ]);
        return (int)App::db()->lastInsertId();
    }

    /**
     * Preview what the Jan 1 carry-forward + annual grant will produce for `toYear`.
     */
    public static function previewCarryForward(int $toYear): array
    {
        $fromYear = $toYear - 1;
        $settings = App::settings();
        $annualPl = (float)$settings['default_annual_pl'];
        $cap      = $settings['carry_forward_cap']; // null = unlimited

        $alreadyRun = App::db()->prepare('SELECT * FROM carry_forward_runs WHERE to_year = ? LIMIT 1');
        $alreadyRun->execute([$toYear]);
        $existingRun = $alreadyRun->fetch() ?: null;

        $users = App::db()->query(
            "SELECT id, emp_code, full_name, avatar_url, department, role, saturday_batch, employment_type
             FROM users WHERE is_active = 1 AND registration_status = 'APPROVED' AND role NOT IN ('ADMIN', 'DIRECTOR') ORDER BY full_name ASC"
        )->fetchAll();

        $rows = [];
        $totPlCarry = 0.0;
        $totCoCarry = 0.0;

        foreach ($users as $u) {
            $bal = self::getUserBalances((int)$u['id'], $fromYear);
            $plCarry = max(0.0, $bal['pl_balance']);
            if ($cap !== null) {
                $plCarry = min($plCarry, (float)$cap);
            }
            $coCarry = max(0.0, $bal['co_balance']);
            $grant = (($u['employment_type'] ?? 'FULL_TIME') === 'INTERN') ? 0.0 : $annualPl;
            $totPlCarry += $plCarry;
            $totCoCarry += $coCarry;

            $rows[] = [
                'user_id'            => (int)$u['id'],
                'emp_code'           => $u['emp_code'],
                'full_name'          => $u['full_name'],
                'avatar_url'         => $u['avatar_url'] ?? null,
                'department'         => $u['department'],
                'employment_type'    => $u['employment_type'] ?? 'FULL_TIME',
                'closing_pl'         => $bal['pl_balance'],
                'closing_ew'         => $bal['ew_balance'],
                'closing_co'         => $bal['co_balance'],
                'carry_forward_pl'   => round($plCarry, 2),
                'carry_forward_ew'   => round(max(0.0, $bal['ew_balance']), 2),
                'carry_forward_co'   => round($coCarry, 2),
                'new_year_pl_grant'  => $grant,
                'projected_new_pl'   => round($plCarry + $grant, 2),
            ];
        }

        return [
            'from_year'          => $fromYear,
            'to_year'            => $toYear,
            'already_executed'   => $existingRun !== null,
            'existing_run'       => $existingRun,
            'annual_pl_quota'    => $annualPl,
            'carry_forward_cap'  => $cap,
            'total_pl_carried'   => round($totPlCarry, 2),
            'total_co_carried'   => round($totCoCarry, 2),
            'employees'          => $rows,
        ];
    }

    /**
     * Executes idempotent Jan 1 Calendar Year rollover:
     * - Because balances are cumulative across years in the ledger, we record an explicit
     *   0-delta audit snapshot marker OR carry-forward adjustment if capped, AND post the
     *   new Calendar Year's ANNUAL_GRANT (+15 PL) with a unique idempotency key.
     * - If a carry-forward cap is ever configured later, any excess is automatically trimmed.
     * - Default for Stark: NO CAP (100% of PL and CO carry forward automatically).
     */
    public static function executeCarryForward(int $toYear, string $triggeredBy = 'CRON', ?int $actorId = null): array
    {
        $fromYear = $toYear - 1;
        $settings = App::settings();
        $annualPl = (float)$settings['default_annual_pl'];
        $cap      = $settings['carry_forward_cap'];

        return App::transaction(function (PDO $pdo) use ($fromYear, $toYear, $annualPl, $cap, $triggeredBy, $actorId) {
            $check = $pdo->prepare('SELECT * FROM carry_forward_runs WHERE to_year = ? FOR UPDATE');
            $check->execute([$toYear]);
            if ($existing = $check->fetch()) {
                return [
                    'skipped' => true,
                    'message' => "Year-end carry-forward for {$toYear} was already executed on {$existing['executed_at']}.",
                    'run'     => $existing,
                ];
            }

            $users = $pdo->query(
                "SELECT id, full_name, email, role, employment_type FROM users WHERE is_active = 1 AND registration_status = 'APPROVED' AND role NOT IN ('ADMIN', 'DIRECTOR') ORDER BY id ASC"
            )->fetchAll();

            $processed = 0;
            $totalPlCarried = 0.0;
            $totalEwCarried = 0.0;
            $totalCoCarried = 0.0;
            $totalPlGranted = 0.0;
            $summaries = [];

            foreach ($users as $u) {
                $uid = (int)$u['id'];
                $closing = self::getUserBalances($uid, $fromYear);

                $plClosing = $closing['pl_balance'];
                $ewClosing = $closing['ew_balance'];
                $coClosing = $closing['co_balance'];

                $plCarried = max(0.0, $plClosing);
                $plTrim = 0.0;
                if ($cap !== null && $plCarried > (float)$cap) {
                    $plTrim = round($plCarried - (float)$cap, 2);
                    $plCarried = (float)$cap;
                }
                $ewCarried = max(0.0, $ewClosing);
                $coCarried = max(0.0, $coClosing);

                // Post explicit CARRY_FORWARD passbook marker for transparency (delta = -plTrim, i.e. 0.00 when uncapped)
                self::postEntry([
                    'user_id'         => $uid,
                    'calendar_year'   => $toYear,
                    'bucket'          => 'PL',
                    'tx_type'         => 'CARRY_FORWARD',
                    'delta'           => -$plTrim,
                    'reference_type'  => 'CARRY_FORWARD',
                    'idempotency_key' => "cf_{$fromYear}_{$toYear}_pl_u{$uid}",
                    'reason'          => $plTrim > 0
                        ? "Auto Carry-Forward from {$fromYear}: {$plCarried} PL & {$coCarried} CO carried (cap applied; {$plTrim} PL trimmed)"
                        : "Auto Carry-Forward from {$fromYear}: {$plCarried} PL & {$coCarried} CO carried forward automatically",
                    'created_by'      => $actorId,
                ]);

                // Credit new year's Annual Paid Leave Grant (default 15.00 PL; 0 for Interns)
                $empGrant = (($u['employment_type'] ?? 'FULL_TIME') === 'INTERN') ? 0.0 : $annualPl;
                if ($empGrant > 0) {
                    self::postEntry([
                        'user_id'         => $uid,
                        'calendar_year'   => $toYear,
                        'bucket'          => 'PL',
                        'tx_type'         => 'ANNUAL_GRANT',
                        'delta'           => $empGrant,
                        'reference_type'  => 'CARRY_FORWARD',
                        'idempotency_key' => "annual_{$toYear}_pl_u{$uid}",
                        'reason'          => "Calendar Year {$toYear} Annual Paid Leave Grant (+{$empGrant} days)",
                        'created_by'      => $actorId,
                    ]);
                }

                $processed++;
                $totalPlCarried += $plCarried;
                $totalEwCarried += $ewCarried;
                $totalCoCarried += $coCarried;
                $totalPlGranted += $annualPl;
                $summaries[] = [
                    'user_id'    => $uid,
                    'full_name'  => $u['full_name'],
                    'pl_carried' => round($plCarried, 2),
                    'ew_carried' => round($ewCarried, 2),
                    'co_carried' => round($coCarried, 2),
                    'pl_granted' => $annualPl,
                    'new_pl'     => round($plCarried + $annualPl, 2),
                ];
            }

            $ins = $pdo->prepare(
                'INSERT INTO carry_forward_runs
                 (from_year, to_year, users_processed, total_pl_carried, total_co_carried, annual_pl_granted, triggered_by, actor_id)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
            );
            $ins->execute([
                $fromYear,
                $toYear,
                $processed,
                round($totalPlCarried, 2),
                round($totalCoCarried, 2),
                round($totalPlGranted, 2),
                $triggeredBy,
                $actorId,
            ]);

            $pdo->prepare('UPDATE company_settings SET current_active_year = ?, updated_by = ? WHERE id = 1')
                ->execute([$toYear, $actorId]);

            App::audit($actorId, 'CARRY_FORWARD_EXECUTED', 'CARRY_FORWARD', $toYear, null, [
                'from_year'        => $fromYear,
                'to_year'          => $toYear,
                'users_processed'  => $processed,
                'total_pl_carried' => round($totalPlCarried, 2),
                'total_co_carried' => round($totalCoCarried, 2),
                'annual_pl_granted'=> round($totalPlGranted, 2),
                'triggered_by'     => $triggeredBy,
            ], "Automated Calendar Year {$toYear} Carry-Forward & Annual Grant");

            return [
                'skipped'          => false,
                'from_year'        => $fromYear,
                'to_year'          => $toYear,
                'users_processed'  => $processed,
                'total_pl_carried' => round($totalPlCarried, 2),
                'total_co_carried' => round($totalCoCarried, 2),
                'annual_pl_granted'=> round($totalPlGranted, 2),
                'summaries'        => $summaries,
            ];
        });
    }
}
