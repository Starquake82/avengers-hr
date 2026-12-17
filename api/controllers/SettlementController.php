<?php
declare(strict_types=1);

/**
 * SettlementController
 * Admin/Director-initiated settlement of accumulated leaves via:
 *  - MONETARY (Encashment with optional INR amount, payroll period, UTR/voucher reference)
 *  - COMP_OFF (Convert accumulated PL into Comp-Off bucket, or formally settle/record Comp-Off clearance)
 */

final class SettlementController
{
    public static function listMine(): void
    {
        $user = Auth::requireAuth();
        $stmt = App::db()->prepare(
            'SELECT s.*, a.full_name AS initiated_by_name
             FROM settlements s
             JOIN users a ON a.id = s.initiated_by
             WHERE s.user_id = ?
             ORDER BY s.settled_at DESC LIMIT 100'
        );
        $stmt->execute([$user['id']]);
        App::json(['ok' => true, 'settlements' => self::hydrate($stmt->fetchAll())]);
    }

    public static function listAll(): void
    {
        Auth::requireDirectorOrAdmin();
        $year = isset($_GET['year']) ? (int)$_GET['year'] : null;
        $sql = 'SELECT s.*, u.full_name AS employee_name, u.avatar_url AS employee_avatar, u.emp_code, u.department, a.full_name AS initiated_by_name
                FROM settlements s
                JOIN users u ON u.id = s.user_id
                JOIN users a ON a.id = s.initiated_by';
        $params = [];
        if ($year) {
            $sql .= ' WHERE s.calendar_year = ?';
            $params[] = $year;
        }
        $sql .= ' ORDER BY s.settled_at DESC LIMIT 300';
        $stmt = App::db()->prepare($sql);
        $stmt->execute($params);
        App::json(['ok' => true, 'settlements' => self::hydrate($stmt->fetchAll())]);
    }

    public static function create(): void
    {
        $actor = Auth::requireDirectorOrAdmin();
        $data = App::body();

        $targetUserId  = (int)($data['user_id'] ?? 0);
        $type          = strtoupper((string)($data['settlement_type'] ?? 'COMP_OFF'));
        $sourceBucket  = strtoupper((string)($data['source_bucket'] ?? 'EW'));
        $daysSettled   = round((float)($data['days_settled'] ?? 0), 2);
        $perDayRate    = isset($data['per_day_rate_inr']) && $data['per_day_rate_inr'] !== '' ? round((float)$data['per_day_rate_inr'], 2) : null;
        $amountInr     = isset($data['amount_inr']) && $data['amount_inr'] !== '' ? round((float)$data['amount_inr'], 2) : null;
        $payrollPeriod = trim((string)($data['payroll_period'] ?? ''));
        $paymentRef    = trim((string)($data['payment_reference'] ?? ''));
        $notes         = trim((string)($data['notes'] ?? ''));
        $year          = (int)($data['calendar_year'] ?? date('Y'));

        if ($targetUserId <= 0) {
            App::error('Please select an employee.', 400);
        }
        if (!in_array($type, ['MONETARY', 'COMP_OFF'], true)) {
            App::error('Settlement type must be MONETARY or COMP_OFF.', 400);
        }
        if (!in_array($sourceBucket, ['EW', 'PL', 'CO'], true)) {
            App::error('Source bucket must be CO (Holiday Work) or PL (Paid Leave).', 400);
        }
        if ($daysSettled <= 0 || fmod($daysSettled * 2, 1.0) !== 0.0) {
            App::error('Days settled must be a positive multiple of 0.5.', 400);
        }
        if (strlen($notes) < 3) {
            App::error('Please enter settlement notes (e.g., Holiday Work paid via payroll / converted to Paid Leave).', 400);
        }

        if ($type === 'MONETARY' && $amountInr === null && $perDayRate !== null) {
            $amountInr = round($perDayRate * $daysSettled, 2);
        }

        $res = App::transaction(function (PDO $pdo) use (
            $actor, $targetUserId, $type, $sourceBucket, $daysSettled,
            $perDayRate, $amountInr, $payrollPeriod, $paymentRef, $notes, $year
        ) {
            $uStmt = $pdo->prepare('SELECT id, full_name, department FROM users WHERE id = ? FOR UPDATE');
            $uStmt->execute([$targetUserId]);
            $emp = $uStmt->fetch();
            if (!$emp) {
                App::error('Employee not found.', 404);
            }

            $bal = LedgerService::getUserBalances($targetUserId);
            $available = $sourceBucket === 'EW' ? $bal['ew_balance'] : ($sourceBucket === 'PL' ? $bal['pl_available'] : $bal['co_available']);
            if ($daysSettled > $available) {
                App::error("Cannot settle {$daysSettled} day(s) from {$sourceBucket}. Available balance is {$available} day(s).", 400);
            }

            $ins = $pdo->prepare(
                'INSERT INTO settlements
                 (user_id, calendar_year, settlement_type, source_bucket, days_settled, per_day_rate_inr, amount_inr, payroll_period, payment_reference, notes, initiated_by)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
            );
            $ins->execute([
                $targetUserId,
                $year,
                $type,
                $sourceBucket,
                $daysSettled,
                $perDayRate,
                $amountInr,
                $payrollPeriod !== '' ? $payrollPeriod : null,
                $paymentRef !== '' ? $paymentRef : null,
                $notes,
                $actor['id'],
            ]);
            $settlementId = (int)$pdo->lastInsertId();

            $srcLabel = $sourceBucket === 'CO' ? 'HW' : $sourceBucket;
            if ($type === 'MONETARY') {
                $amtText = $amountInr !== null ? ' (INR ' . number_format($amountInr, 2) . ')' : '';
                $refText = $paymentRef !== '' ? " [Ref: {$paymentRef}]" : '';
                LedgerService::postEntry([
                    'user_id'        => $targetUserId,
                    'calendar_year'  => $year,
                    'bucket'         => $sourceBucket,
                    'tx_type'        => 'SETTLEMENT_MONETARY',
                    'delta'          => -$daysSettled,
                    'reference_type' => 'SETTLEMENT',
                    'reference_id'   => $settlementId,
                    'reason'         => "Monetary Settlement: {$daysSettled} {$srcLabel} day(s){$amtText}{$refText} — {$notes}",
                    'created_by'     => $actor['id'],
                ]);
            } else {
                // COMP_OFF settlement: convert HW (CO) -> Paid Leave (PL), or EW/PL -> HW (CO)
                $targetBucket = $sourceBucket === 'CO' ? 'PL' : 'CO';
                $targetLabel  = $targetBucket === 'PL' ? 'Paid Leave (PL)' : 'Holiday Work (HW)';
                LedgerService::postEntry([
                    'user_id'        => $targetUserId,
                    'calendar_year'  => $year,
                    'bucket'         => $sourceBucket,
                    'tx_type'        => 'SETTLEMENT_COMPOFF_OUT',
                    'delta'          => -$daysSettled,
                    'reference_type' => 'SETTLEMENT',
                    'reference_id'   => $settlementId,
                    'reason'         => "Settled {$daysSettled} {$srcLabel} day(s) as {$targetLabel} — {$notes}",
                    'created_by'     => $actor['id'],
                ]);
                LedgerService::postEntry([
                    'user_id'        => $targetUserId,
                    'calendar_year'  => $year,
                    'bucket'         => $targetBucket,
                    'tx_type'        => 'SETTLEMENT_COMPOFF_IN',
                    'delta'          => $daysSettled,
                    'reference_type' => 'SETTLEMENT',
                    'reference_id'   => $settlementId,
                    'reason'         => "Added +{$daysSettled} {$targetLabel} from {$srcLabel} settlement — {$notes}",
                    'created_by'     => $actor['id'],
                ]);
            }

            App::audit($actor['id'], 'LEAVE_SETTLEMENT_RECORDED', 'SETTLEMENT', $settlementId, null, [
                'user_id'         => $targetUserId,
                'settlement_type' => $type,
                'source_bucket'   => $sourceBucket,
                'days_settled'    => $daysSettled,
                'amount_inr'      => $amountInr,
                'payroll_period'  => $payrollPeriod,
                'payment_ref'     => $paymentRef,
            ], $notes);

            return ['id' => $settlementId, 'emp' => $emp];
        });

        $empName = $res['emp']['full_name'];
        $srcLabel = $sourceBucket === 'CO' ? 'HW' : $sourceBucket;
        $summary = $type === 'MONETARY'
            ? "{$daysSettled} {$srcLabel} day(s) settled via Monetary Compensation" . ($amountInr !== null ? ' (₹' . number_format($amountInr, 2) . ')' : '')
            : "{$daysSettled} {$srcLabel} day(s) converted to " . ($sourceBucket === 'CO' ? 'Paid Leave (PL)' : 'Holiday Work (HW)');

        NotificationService::notifyUsers(
            [$targetUserId],
            'LEAVE_SETTLED',
            'Leave Settlement Recorded',
            "{$summary} by {$actor['full_name']}.\nNotes: {$notes}" . ($payrollPeriod ? "\nPayroll/Period: {$payrollPeriod}" : ''),
            '#/passbook'
        );
        NotificationService::notifyUsers(
            NotificationService::userIdsByRoles(['DIRECTOR', 'ADMIN'], $actor['id']),
            'LEAVE_SETTLED_FYI',
            "Settlement Recorded: {$empName}",
            "{$actor['full_name']} recorded a settlement for {$empName}: {$summary}.",
            '#/admin',
            false,
            false
        );

        App::json([
            'ok'      => true,
            'id'      => $res['id'],
            'message' => 'Leave settlement recorded and posted to ledger.',
        ], 201);
    }

    private static function hydrate(array $rows): array
    {
        foreach ($rows as &$r) {
            $r['id']               = (int)$r['id'];
            $r['user_id']          = (int)$r['user_id'];
            $r['days_settled']     = (float)$r['days_settled'];
            $r['per_day_rate_inr'] = $r['per_day_rate_inr'] !== null ? (float)$r['per_day_rate_inr'] : null;
            $r['amount_inr']       = $r['amount_inr'] !== null ? (float)$r['amount_inr'] : null;
        }
        unset($r);
        return $rows;
    }
}
