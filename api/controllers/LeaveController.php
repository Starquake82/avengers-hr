<?php
declare(strict_types=1);

/**
 * LeaveController
 * - Preview day calculation (Batch A/B, No Sandwich, Half-Days)
 * - Apply Leave (atomic reservation check)
 * - Cancel Leave (Pending anytime; Approved BEFORE start_date with auto ledger refund)
 * - Director-EXCLUSIVE Approve / Reject with inline Team Overlap Detection
 */

final class LeaveController
{
    public static function preview(): void
    {
        $user = Auth::requireAuth();
        $data = App::body();
        $calc = CalendarEngine::calculateLeaveDays(
            (string)($data['start_date'] ?? ''),
            (string)($data['end_date'] ?? ''),
            (string)($data['start_session'] ?? 'FULL'),
            (string)($data['end_session'] ?? 'FULL'),
            $user['saturday_batch']
        );
        App::json(['ok' => true, 'preview' => $calc]);
    }

    public static function listMine(): void
    {
        $user = Auth::requireAuth();
        $year = isset($_GET['year']) ? (int)$_GET['year'] : null;

        $sql = 'SELECT lr.*, d.full_name AS decider_name
                FROM leave_requests lr
                LEFT JOIN users d ON d.id = lr.decided_by
                WHERE lr.user_id = ?';
        $params = [$user['id']];
        if ($year) {
            $sql .= ' AND YEAR(lr.start_date) = ?';
            $params[] = $year;
        }
        $sql .= ' ORDER BY lr.created_at DESC LIMIT 200';

        $stmt = App::db()->prepare($sql);
        $stmt->execute($params);
        $rows = self::hydrateRequests($stmt->fetchAll());

        App::json(['ok' => true, 'leaves' => $rows]);
    }

    /**
     * Director Queue (and Admin Read-Only visibility of all leaves).
     * Note: Approve/Reject buttons & endpoints are STRICTLY Director-only!
     */
    public static function listQueue(): void
    {
        $actor = Auth::requireDirectorOrAdmin();
        $status = strtoupper((string)($_GET['status'] ?? 'PENDING'));
        $allowed = ['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED', 'ALL'];
        if (!in_array($status, $allowed, true)) {
            $status = 'PENDING';
        }

        $sql = 'SELECT lr.*, u.full_name AS employee_name, u.avatar_url AS employee_avatar, u.department, u.designation, u.saturday_batch, u.emp_code,
                       d.full_name AS decider_name
                FROM leave_requests lr
                JOIN users u ON u.id = lr.user_id
                LEFT JOIN users d ON d.id = lr.decided_by';
        $params = [];
        if ($status !== 'ALL') {
            $sql .= ' WHERE lr.status = ?';
            $params[] = $status;
        }
        $sql .= ' ORDER BY CASE WHEN lr.status = "PENDING" THEN 0 ELSE 1 END, lr.start_date ASC, lr.created_at DESC LIMIT 250';

        $stmt = App::db()->prepare($sql);
        $stmt->execute($params);
        $rows = self::hydrateRequests($stmt->fetchAll());

        // Attach live balance & team-overlap alerts for PENDING items
        foreach ($rows as &$r) {
            if ($r['status'] === 'PENDING') {
                $r['applicant_balances'] = LedgerService::getUserBalances((int)$r['user_id']);
                $r['team_overlaps'] = self::findOverlaps((int)$r['user_id'], $r['start_date'], $r['end_date'], $r['department'] ?? '');
            } else {
                $r['team_overlaps'] = [];
            }
        }
        unset($r);

        App::json([
            'ok'          => true,
            'can_approve' => in_array($actor['role'], ['DIRECTOR', 'ADMIN'], true),
            'leaves'      => $rows,
        ]);
    }

    public static function apply(): void
    {
        $user = Auth::requireAuth();
        if (in_array($user['role'], ['ADMIN', 'DIRECTOR'], true)) {
            App::error('Directors and HR Admin do not need to apply for personal leaves.', 403);
        }
        $data = App::body();

        $leaveType    = strtoupper((string)($data['leave_type'] ?? 'PL'));
        $startDate    = (string)($data['start_date'] ?? '');
        $endDate      = (string)($data['end_date'] ?? $startDate);
        $startSession = strtoupper((string)($data['start_session'] ?? 'FULL'));
        $endSession   = strtoupper((string)($data['end_session'] ?? 'FULL'));
        $reason       = trim((string)($data['reason'] ?? ''));

        if (!in_array($leaveType, ['PL', 'CO'], true)) {
            App::error('Invalid leave type. Choose Paid Leave (PL) or Comp-Off (CO).', 400);
        }
        if (strlen($reason) < 3) {
            App::error('Please provide a brief reason for your leave application.', 400);
        }

        $calc = CalendarEngine::calculateLeaveDays($startDate, $endDate, $startSession, $endSession, $user['saturday_batch']);
        $totalDays = (float)$calc['total_days'];
        if ($totalDays <= 0) {
            App::error('Selected dates fall entirely on off-Saturdays, Sundays, or Company Holidays (0 working days).', 400);
        }

        $requestId = App::transaction(function (PDO $pdo) use ($user, $leaveType, $startDate, $endDate, $startSession, $endSession, $totalDays, $calc, $reason) {
            // Check date overlap with own existing PENDING or APPROVED leave
            $ov = $pdo->prepare(
                "SELECT id, start_date, end_date, status FROM leave_requests
                 WHERE user_id = ? AND status IN ('PENDING', 'APPROVED')
                   AND start_date <= ? AND end_date >= ?
                 LIMIT 1"
            );
            $ov->execute([$user['id'], $endDate, $startDate]);
            if ($conflict = $ov->fetch()) {
                App::error("You already have a {$conflict['status']} leave overlapping {$conflict['start_date']} to {$conflict['end_date']}.", 409);
            }

            // Negative PL/CO balances are permitted (no balance cap enforced)

            $stmt = $pdo->prepare(
                'INSERT INTO leave_requests
                 (user_id, leave_type, start_date, end_date, start_session, end_session, total_days, day_breakdown, reason, status)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, "PENDING")'
            );
            $stmt->execute([
                $user['id'],
                $leaveType,
                $startDate,
                $endDate,
                $startSession,
                $endSession,
                $totalDays,
                json_encode($calc['breakdown'], JSON_UNESCAPED_UNICODE),
                $reason,
            ]);
            return (int)$pdo->lastInsertId();
        });

        // Notify ALL Directors & HR Admin (Action Required) + Employee (Confirmation)
        $approvers = NotificationService::userIdsByRoles(['DIRECTOR', 'ADMIN'], $user['id']);
        $labelType = ['PL' => 'Paid Leave', 'CO' => 'Holiday Work'][$leaveType];
        $dateSpan  = $startDate === $endDate ? $startDate : "{$startDate} to {$endDate}";

        NotificationService::notifyUsers(
            $approvers,
            'LEAVE_APPLIED',
            "Leave Approval Needed: {$user['full_name']}",
            "{$user['full_name']} ({$user['department']}) applied for {$totalDays} day(s) of {$labelType} ({$dateSpan}).\nReason: {$reason}",
            '#/approvals'
        );
        NotificationService::notifyUsers(
            [$user['id']],
            'LEAVE_SUBMITTED',
            'Leave Application Submitted',
            "Your request for {$totalDays} day(s) of {$labelType} ({$dateSpan}) has been submitted for approval.",
            '#/leaves',
            false,
            false
        );

        App::json([
            'ok'       => true,
            'id'       => $requestId,
            'message'  => 'Your leave application has been submitted.',
            'balances' => LedgerService::getUserBalances($user['id']),
        ], 201);
    }

    /**
     * Cancel own leave:
     * - PENDING: cancelled freely anytime.
     * - APPROVED: allowed BEFORE start_date -> auto-refunds ledger & alerts Directors + Admin.
     */
    public static function cancel(int $id): void
    {
        $user = Auth::requireAuth();
        $todayIst = (new DateTimeImmutable('now', new DateTimeZone('Asia/Kolkata')))->format('Y-m-d');

        $cancelled = App::transaction(function (PDO $pdo) use ($id, $user, $todayIst) {
            $stmt = $pdo->prepare('SELECT * FROM leave_requests WHERE id = ? FOR UPDATE');
            $stmt->execute([$id]);
            $req = $stmt->fetch();

            if (!$req) {
                App::error('Leave request not found.', 404);
            }
            if ((int)$req['user_id'] !== $user['id']) {
                App::error('You can only cancel your own leave applications.', 403);
            }
            if (!in_array($req['status'], ['PENDING', 'APPROVED'], true)) {
                App::error("Cannot cancel a leave request that is already {$req['status']}.", 400);
            }

            $wasApproved = ($req['status'] === 'APPROVED');
            if ($wasApproved && $todayIst >= $req['start_date']) {
                App::error('Approved leaves cannot be self-cancelled on or after the leave start date. Please contact Admin.', 400);
            }

            $pdo->prepare('UPDATE leave_requests SET status = "CANCELLED", cancelled_at = NOW() WHERE id = ?')
                ->execute([$id]);

            if ($wasApproved && in_array($req['leave_type'], ['PL', 'CO'], true)) {
                $year = (int)substr($req['start_date'], 0, 4);
                LedgerService::postEntry([
                    'user_id'        => $user['id'],
                    'calendar_year'  => $year,
                    'bucket'         => $req['leave_type'],
                    'tx_type'        => 'LEAVE_REFUND',
                    'delta'          => (float)$req['total_days'],
                    'reference_type' => 'LEAVE_REQUEST',
                    'reference_id'   => $id,
                    'reason'         => "Auto-refund: Cancelled approved {$req['leave_type']} leave ({$req['start_date']} to {$req['end_date']})",
                    'created_by'     => $user['id'],
                ]);
            }

            App::audit($user['id'], 'LEAVE_CANCELLED', 'LEAVE_REQUEST', $id, ['status' => $req['status']], ['status' => 'CANCELLED', 'refunded' => $wasApproved]);
            return ['req' => $req, 'was_approved' => $wasApproved];
        });

        $req = $cancelled['req'];
        $wasApproved = $cancelled['was_approved'];
        $dateSpan = $req['start_date'] === $req['end_date'] ? $req['start_date'] : "{$req['start_date']} to {$req['end_date']}";
        $directors = NotificationService::userIdsByRoles(['DIRECTOR'], $user['id']);
        $admins    = NotificationService::userIdsByRoles(['ADMIN'], $user['id']);

        $title = $wasApproved
            ? "Approved Leave Cancelled: {$user['full_name']}"
            : "Pending Leave Cancelled: {$user['full_name']}";
        $body = $wasApproved
            ? "{$user['full_name']} cancelled their previously APPROVED {$req['total_days']} day(s) {$req['leave_type']} leave ({$dateSpan}). Balance has been automatically refunded."
            : "{$user['full_name']} withdrew their pending {$req['total_days']} day(s) {$req['leave_type']} leave ({$dateSpan}).";

        NotificationService::notifyUsers($directors, 'LEAVE_CANCELLED', $title, $body, '#/approvals', $wasApproved, true);
        NotificationService::notifyUsers($admins, 'LEAVE_CANCELLED', $title, $body, '#/approvals', $wasApproved, $wasApproved);

        App::json([
            'ok'       => true,
            'message'  => $wasApproved ? 'Approved leave cancelled and balance automatically refunded.' : 'Pending leave request cancelled.',
            'balances' => LedgerService::getUserBalances($user['id']),
        ]);
    }

    /**
     * DIRECTOR & HR ADMIN LEAVE APPROVAL / REJECTION
     */
    public static function decide(int $id): void
    {
        $director = Auth::requireDirectorOrAdmin();
        $data = App::body();
        $decision = strtoupper((string)($data['decision'] ?? ''));
        $remark   = trim((string)($data['remark'] ?? ''));

        if (!in_array($decision, ['APPROVED', 'REJECTED'], true)) {
            App::error('Decision must be APPROVED or REJECTED.', 400);
        }
        if ($decision === 'REJECTED' && strlen($remark) < 2) {
            App::error('Please provide a brief remark when rejecting a leave request.', 400);
        }

        $result = App::transaction(function (PDO $pdo) use ($id, $director, $decision, $remark) {
            $stmt = $pdo->prepare(
                'SELECT lr.*, u.full_name AS employee_name, u.department
                 FROM leave_requests lr
                 JOIN users u ON u.id = lr.user_id
                 WHERE lr.id = ? FOR UPDATE'
            );
            $stmt->execute([$id]);
            $req = $stmt->fetch();

            if (!$req) {
                App::error('Leave request not found.', 404);
            }
            if ($req['status'] !== 'PENDING') {
                App::error("This leave request has already been {$req['status']}.", 409);
            }

            // Self-approval guardrail when more than 1 active Director exists
            if ((int)$req['user_id'] === $director['id']) {
                $otherDirs = (int)$pdo->query("SELECT COUNT(*) FROM users WHERE role = 'DIRECTOR' AND is_active = 1 AND id != {$director['id']}")->fetchColumn();
                if ($otherDirs > 0) {
                    App::error('Please have another Director approve your own leave application.', 403);
                }
            }

            if ($decision === 'APPROVED' && in_array($req['leave_type'], ['PL', 'CO'], true)) {
                // Lock user row to prevent race condition with concurrent settlement (negative balances permitted)
                $pdo->prepare('SELECT id FROM users WHERE id = ? FOR UPDATE')->execute([(int)$req['user_id']]);

                $year = (int)substr($req['start_date'], 0, 4);
                LedgerService::postEntry([
                    'user_id'        => (int)$req['user_id'],
                    'calendar_year'  => $year,
                    'bucket'         => $req['leave_type'],
                    'tx_type'        => 'LEAVE_DEBIT',
                    'delta'          => -(float)$req['total_days'],
                    'reference_type' => 'LEAVE_REQUEST',
                    'reference_id'   => $id,
                    'reason'         => "Approved {$req['leave_type']} leave ({$req['start_date']} to {$req['end_date']}) by {$director['full_name']}",
                    'created_by'     => $director['id'],
                ]);
            }

            $pdo->prepare(
                'UPDATE leave_requests
                 SET status = ?, decided_by = ?, decision_remark = ?, decided_at = NOW()
                 WHERE id = ?'
            )->execute([$decision, $director['id'], $remark !== '' ? $remark : null, $id]);

            App::audit($director['id'], "LEAVE_{$decision}", 'LEAVE_REQUEST', $id, ['status' => 'PENDING'], ['status' => $decision], $remark ?: null);
            return $req;
        });

        $dateSpan = $result['start_date'] === $result['end_date'] ? $result['start_date'] : "{$result['start_date']} to {$result['end_date']}";
        $remarkLine = $remark !== '' ? "\nDirector Remark: {$remark}" : '';

        // Notify Employee + Admin + Other Directors
        NotificationService::notifyUsers(
            [(int)$result['user_id']],
            "LEAVE_{$decision}",
            "Leave {$decision}: {$dateSpan}",
            "Your {$result['total_days']} day(s) {$result['leave_type']} leave ({$dateSpan}) was {$decision} by {$director['full_name']}.{$remarkLine}",
            '#/leaves'
        );
        NotificationService::notifyUsers(
            NotificationService::userIdsByRoles(['ADMIN'], $director['id']),
            "LEAVE_{$decision}_FYI",
            "Leave {$decision}: {$result['employee_name']}",
            "{$director['full_name']} {$decision} {$result['employee_name']}'s {$result['total_days']} day(s) {$result['leave_type']} leave ({$dateSpan}).",
            '#/approvals',
            true,
            false
        );
        NotificationService::notifyUsers(
            NotificationService::userIdsByRoles(['DIRECTOR'], $director['id']),
            "LEAVE_{$decision}_DIRECTOR_FYI",
            "Handled by {$director['full_name']}: {$result['employee_name']}",
            "{$result['employee_name']}'s leave ({$dateSpan}) was {$decision} by {$director['full_name']}.",
            '#/approvals',
            false,
            false
        );

        App::json(['ok' => true, 'message' => "Leave application {$decision}."]);
    }

    private static function findOverlaps(int $userId, string $start, string $end, string $dept): array
    {
        $stmt = App::db()->prepare(
            "SELECT lr.id, u.full_name, u.department, lr.start_date, lr.end_date, lr.total_days, lr.status
             FROM leave_requests lr
             JOIN users u ON u.id = lr.user_id
             WHERE lr.user_id != ?
               AND lr.status IN ('APPROVED', 'PENDING')
               AND lr.start_date <= ? AND lr.end_date >= ?
             ORDER BY (u.department = ?) DESC, lr.start_date ASC
             LIMIT 10"
        );
        $stmt->execute([$userId, $end, $start, $dept]);
        return $stmt->fetchAll();
    }

    private static function hydrateRequests(array $rows): array
    {
        foreach ($rows as &$r) {
            $r['id']         = (int)$r['id'];
            $r['user_id']    = (int)$r['user_id'];
            $r['total_days'] = (float)$r['total_days'];
            $r['day_breakdown'] = is_string($r['day_breakdown']) ? (json_decode($r['day_breakdown'], true) ?? []) : $r['day_breakdown'];
        }
        unset($r);
        return $rows;
    }
}
