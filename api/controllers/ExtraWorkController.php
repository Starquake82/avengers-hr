<?php
declare(strict_types=1);

/**
 * ExtraWorkController
 * - Employees log Sundays, Company Holidays, or their Batch Off-Saturdays worked
 * - Directors OR Admin approve/reject -> credits Comp-Off (CO) ledger automatically
 */

final class ExtraWorkController
{
    public static function validateDate(): void
    {
        $user = Auth::requireAuth();
        $date = (string)($_GET['date'] ?? (App::body()['work_date'] ?? ''));
        $info = CalendarEngine::validateExtraWorkDate($date, $user['saturday_batch']);
        App::json(['ok' => true, 'validation' => $info]);
    }

    public static function listMine(): void
    {
        $user = Auth::requireAuth();
        $stmt = App::db()->prepare(
            'SELECT ew.*, d.full_name AS decider_name
             FROM extra_work_requests ew
             LEFT JOIN users d ON d.id = ew.decided_by
             WHERE ew.user_id = ?
             ORDER BY ew.work_date DESC, ew.created_at DESC
             LIMIT 150'
        );
        $stmt->execute([$user['id']]);
        $rows = $stmt->fetchAll();
        foreach ($rows as &$r) {
            $r['id'] = (int)$r['id'];
            $r['credit_days'] = (float)$r['credit_days'];
        }
        unset($r);
        App::json(['ok' => true, 'requests' => $rows]);
    }

    public static function listQueue(): void
    {
        Auth::requireDirectorOrAdmin();
        $status = strtoupper((string)($_GET['status'] ?? 'PENDING'));
        $allowed = ['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED', 'ALL'];
        if (!in_array($status, $allowed, true)) {
            $status = 'PENDING';
        }

        $sql = 'SELECT ew.*, u.full_name AS employee_name, u.avatar_url AS employee_avatar, u.department, u.saturday_batch, u.emp_code,
                       d.full_name AS decider_name
                FROM extra_work_requests ew
                JOIN users u ON u.id = ew.user_id
                LEFT JOIN users d ON d.id = ew.decided_by';
        $params = [];
        if ($status !== 'ALL') {
            $sql .= ' WHERE ew.status = ?';
            $params[] = $status;
        }
        $sql .= ' ORDER BY CASE WHEN ew.status = "PENDING" THEN 0 ELSE 1 END, ew.work_date DESC LIMIT 200';

        $stmt = App::db()->prepare($sql);
        $stmt->execute($params);
        $rows = $stmt->fetchAll();
        foreach ($rows as &$r) {
            $r['id'] = (int)$r['id'];
            $r['credit_days'] = (float)$r['credit_days'];
        }
        unset($r);
        App::json(['ok' => true, 'requests' => $rows]);
    }

    public static function submit(): void
    {
        $user = Auth::requireAuth();
        if (in_array($user['role'], ['ADMIN', 'DIRECTOR'], true)) {
            App::error('Directors and HR Admin do not need to log personal Holiday Work.', 403);
        }
        $data = App::body();

        $workDate   = (string)($data['work_date'] ?? '');
        $creditDays = (float)($data['credit_days'] ?? 1.0);
        $project    = trim((string)($data['project_or_event'] ?? ''));
        $reason     = trim((string)($data['reason'] ?? ''));

        if (!in_array($creditDays, [0.5, 1.0], true)) {
            App::error('Credit days must be 1.0 (Full Day) or 0.5 (Half Day).', 400);
        }
        if (strlen($project) < 2) {
            App::error('Please enter the project, client, or exhibition/event name.', 400);
        }
        if (strlen($reason) < 3) {
            App::error('Please briefly describe the work done on this off-day.', 400);
        }

        $todayIst = (new DateTimeImmutable('now', new DateTimeZone('Asia/Kolkata')))->format('Y-m-d');
        if ($workDate > $todayIst) {
            App::error('You can only log extra working days for today or past dates.', 400);
        }

        $check = CalendarEngine::validateExtraWorkDate($workDate, $user['saturday_batch']);
        if (!$check['eligible']) {
            App::error("{$workDate} is a regular working day ({$check['label']}) for your schedule ({$user['saturday_batch']}). Only Sundays, Company Holidays, or your Batch Off-Saturdays qualify.", 400);
        }

        // Prevent duplicate non-rejected/non-cancelled entry on the same date
        $dup = App::db()->prepare(
            "SELECT id FROM extra_work_requests
             WHERE user_id = ? AND work_date = ? AND status IN ('PENDING', 'APPROVED') LIMIT 1"
        );
        $dup->execute([$user['id'], $workDate]);
        if ($dup->fetch()) {
            App::error("You already logged an extra working day for {$workDate}.", 409);
        }

        $stmt = App::db()->prepare(
            'INSERT INTO extra_work_requests
             (user_id, work_date, day_category, credit_days, project_or_event, reason, status)
             VALUES (?, ?, ?, ?, ?, ?, "PENDING")'
        );
        $stmt->execute([
            $user['id'],
            $workDate,
            $check['day_category'],
            $creditDays,
            $project,
            $reason,
        ]);
        $reqId = (int)App::db()->lastInsertId();

        // Notify Directors & Admin (both can approve Extra Working Days)
        $approvers = NotificationService::userIdsByRoles(['DIRECTOR', 'ADMIN'], $user['id']);
        NotificationService::notifyUsers(
            $approvers,
            'EXTRA_WORK_LOGGED',
            "Holiday Work Logged: {$user['full_name']}",
            "{$user['full_name']} logged +{$creditDays} HW day(s) for working on {$workDate} ({$check['label']}).\nProject/Event: {$project}\nWork: {$reason}",
            '#/approvals'
        );

        App::json([
            'ok'      => true,
            'id'      => $reqId,
            'message' => 'Holiday Work submitted for Director / Admin approval.',
        ], 201);
    }

    public static function withdraw(int $id): void
    {
        $user = Auth::requireAuth();
        $stmt = App::db()->prepare('SELECT * FROM extra_work_requests WHERE id = ?');
        $stmt->execute([$id]);
        $req = $stmt->fetch();

        if (!$req) {
            App::error('Extra working day request not found.', 404);
        }
        if ((int)$req['user_id'] !== $user['id']) {
            App::error('You can only withdraw your own request.', 403);
        }
        if ($req['status'] !== 'PENDING') {
            App::error('Only pending extra working day claims can be withdrawn.', 400);
        }

        App::db()->prepare('UPDATE extra_work_requests SET status = "CANCELLED" WHERE id = ?')->execute([$id]);
        App::json(['ok' => true, 'message' => 'Extra working day request withdrawn.']);
    }

    /**
     * Directors OR Admin can approve/reject Extra Working Days.
     */
    public static function decide(int $id): void
    {
        $actor = Auth::requireDirectorOrAdmin();
        $data = App::body();
        $decision = strtoupper((string)($data['decision'] ?? ''));
        $remark   = trim((string)($data['remark'] ?? ''));

        if (!in_array($decision, ['APPROVED', 'REJECTED'], true)) {
            App::error('Decision must be APPROVED or REJECTED.', 400);
        }
        if ($decision === 'REJECTED' && strlen($remark) < 2) {
            App::error('Please provide a reason when rejecting an extra working day claim.', 400);
        }

        $req = App::transaction(function (PDO $pdo) use ($id, $actor, $decision, $remark) {
            $stmt = $pdo->prepare(
                'SELECT ew.*, u.full_name AS employee_name
                 FROM extra_work_requests ew
                 JOIN users u ON u.id = ew.user_id
                 WHERE ew.id = ? FOR UPDATE'
            );
            $stmt->execute([$id]);
            $row = $stmt->fetch();

            if (!$row) {
                App::error('Extra working day request not found.', 404);
            }
            if ($row['status'] !== 'PENDING') {
                App::error("Request already {$row['status']}.", 409);
            }
            if ((int)$row['user_id'] === $actor['id']) {
                App::error('You cannot approve your own extra working day request.', 403);
            }

            $pdo->prepare(
                'UPDATE extra_work_requests
                 SET status = ?, decided_by = ?, decision_remark = ?, decided_at = NOW()
                 WHERE id = ?'
            )->execute([$decision, $actor['id'], $remark !== '' ? $remark : null, $id]);

            if ($decision === 'APPROVED') {
                $year = (int)substr($row['work_date'], 0, 4);
                LedgerService::postEntry([
                    'user_id'         => (int)$row['user_id'],
                    'calendar_year'   => $year,
                    'bucket'          => 'CO',
                    'tx_type'         => 'EXTRA_WORK_CREDIT',
                    'delta'           => (float)$row['credit_days'],
                    'reference_type'  => 'EXTRA_WORK',
                    'reference_id'    => $id,
                    'idempotency_key' => "ew_credit_{$id}",
                    'reason'          => "Holiday Work earned on {$row['work_date']} ({$row['project_or_event']}) — Approved by {$actor['full_name']}",
                    'created_by'      => $actor['id'],
                ]);
            }

            App::audit($actor['id'], "EXTRA_WORK_{$decision}", 'EXTRA_WORK', $id, ['status' => 'PENDING'], ['status' => $decision], $remark ?: null);
            return $row;
        });

        $msg = $decision === 'APPROVED'
            ? "Your Holiday Work on {$req['work_date']} ({$req['project_or_event']}) was APPROVED by {$actor['full_name']}. +{$req['credit_days']} Holiday Work (HW) credited to your balance."
            : "Your Holiday Work claim for {$req['work_date']} ({$req['project_or_event']}) was REJECTED by {$actor['full_name']}.\nRemark: {$remark}";

        NotificationService::notifyUsers(
            [(int)$req['user_id']],
            "EXTRA_WORK_{$decision}",
            "Holiday Work {$decision}: {$req['work_date']}",
            $msg,
            '#/extra-work'
        );

        App::json(['ok' => true, 'message' => "Holiday Work claim {$decision}."]);
    }
}
