<?php
declare(strict_types=1);

/**
 * LedgerController — Passbook Transactions, Team "Who's Out" Calendar & Holiday List
 */

final class LedgerController
{
    public static function passbook(): void
    {
        $user = Auth::requireAuth();
        $targetId = $user['id'];

        // Admin & Director can inspect any employee's passbook
        if (!empty($_GET['user_id']) && in_array($user['role'], ['ADMIN', 'DIRECTOR'], true)) {
            $targetId = (int)$_GET['user_id'];
        }

        $year   = !empty($_GET['year']) ? (int)$_GET['year'] : null;
        $bucket = !empty($_GET['bucket']) ? strtoupper((string)$_GET['bucket']) : null;

        $sql = 'SELECT ll.*, a.full_name AS actor_name
                FROM leave_ledger ll
                LEFT JOIN users a ON a.id = ll.created_by
                WHERE ll.user_id = ?';
        $params = [$targetId];

        if ($year) {
            $sql .= ' AND ll.calendar_year = ?';
            $params[] = $year;
        }
        if ($bucket && in_array($bucket, ['PL', 'EW', 'CO', 'LOP'], true)) {
            $sql .= ' AND ll.bucket = ?';
            $params[] = $bucket;
        }
        $sql .= ' ORDER BY ll.created_at DESC, ll.id DESC LIMIT 300';

        $stmt = App::db()->prepare($sql);
        $stmt->execute($params);
        $entries = $stmt->fetchAll();
        foreach ($entries as &$e) {
            $e['id']    = (int)$e['id'];
            $e['delta'] = (float)$e['delta'];
        }
        unset($e);

        App::json([
            'ok'       => true,
            'balances' => LedgerService::getUserBalances($targetId, $year ?? (int)date('Y')),
            'entries'  => $entries,
        ]);
    }

    public static function teamCalendar(): void
    {
        $user = Auth::requireAuth();
        $year  = (int)($_GET['year'] ?? date('Y'));
        $month = (int)($_GET['month'] ?? date('n'));
        if ($month < 1 || $month > 12) {
            $month = (int)date('n');
        }

        $firstDay = sprintf('%04d-%02d-01', $year, $month);
        $lastDay  = (new DateTimeImmutable($firstDay, new DateTimeZone('Asia/Kolkata')))->format('Y-m-t');
        $isLeader = in_array($user['role'], ['DIRECTOR', 'ADMIN'], true);

        if ($isLeader) {
            $stmt = App::db()->prepare(
                "SELECT lr.id, lr.user_id, u.full_name, u.avatar_url, u.department, u.saturday_batch,
                        lr.leave_type, lr.status, lr.start_date, lr.end_date, lr.total_days, lr.start_session, lr.end_session
                 FROM leave_requests lr
                 JOIN users u ON u.id = lr.user_id
                 WHERE lr.status IN ('APPROVED', 'PENDING')
                   AND lr.start_date <= ? AND lr.end_date >= ?
                 ORDER BY lr.start_date ASC"
            );
            $stmt->execute([$lastDay, $firstDay]);

            $ewStmt = App::db()->prepare(
                "SELECT ew.id, ew.user_id, u.full_name, u.avatar_url, u.department,
                        ew.work_date, ew.credit_days, ew.project_or_event, ew.day_category, ew.status
                 FROM extra_work_requests ew
                 JOIN users u ON u.id = ew.user_id
                 WHERE ew.status IN ('APPROVED', 'PENDING')
                   AND ew.work_date BETWEEN ? AND ?
                 ORDER BY ew.work_date ASC"
            );
            $ewStmt->execute([$firstDay, $lastDay]);
        } else {
            $stmt = App::db()->prepare(
                "SELECT lr.id, lr.user_id, u.full_name, u.avatar_url, u.department, u.saturday_batch,
                        lr.leave_type, lr.status, lr.start_date, lr.end_date, lr.total_days, lr.start_session, lr.end_session
                 FROM leave_requests lr
                 JOIN users u ON u.id = lr.user_id
                 WHERE lr.user_id = ?
                   AND lr.status IN ('APPROVED', 'PENDING')
                   AND lr.start_date <= ? AND lr.end_date >= ?
                 ORDER BY lr.start_date ASC"
            );
            $stmt->execute([$user['id'], $lastDay, $firstDay]);

            $ewStmt = App::db()->prepare(
                "SELECT ew.id, ew.user_id, u.full_name, u.avatar_url, u.department,
                        ew.work_date, ew.credit_days, ew.project_or_event, ew.day_category, ew.status
                 FROM extra_work_requests ew
                 JOIN users u ON u.id = ew.user_id
                 WHERE ew.user_id = ?
                   AND ew.status IN ('APPROVED', 'PENDING')
                   AND ew.work_date BETWEEN ? AND ?
                 ORDER BY ew.work_date ASC"
            );
            $ewStmt->execute([$user['id'], $firstDay, $lastDay]);
        }

        $leaves = $stmt->fetchAll();
        foreach ($leaves as &$l) {
            $l['id'] = (int)$l['id'];
            $l['user_id'] = (int)$l['user_id'];
            $l['total_days'] = (float)$l['total_days'];
        }
        unset($l);

        $compOffs = $ewStmt->fetchAll();
        foreach ($compOffs as &$c) {
            $c['id'] = (int)$c['id'];
            $c['user_id'] = (int)$c['user_id'];
            $c['credit_days'] = (float)$c['credit_days'];
        }
        unset($c);

        // Holidays in the month
        $hStmt = App::db()->prepare(
            'SELECT id, holiday_date, name FROM holidays WHERE is_active = 1 AND holiday_date BETWEEN ? AND ? ORDER BY holiday_date ASC'
        );
        $hStmt->execute([$firstDay, $lastDay]);

        // All active holidays for the year (for upcoming holiday widget)
        $allH = App::db()->prepare(
            'SELECT id, calendar_year, holiday_date, name FROM holidays WHERE is_active = 1 AND calendar_year = ? ORDER BY holiday_date ASC'
        );
        $allH->execute([$year]);

        // Team birthdays for the month — visible to everyone (name + date only, never the birth year)
        $bdayStmt = App::db()->prepare(
            "SELECT id, full_name, department, date_of_birth FROM users
             WHERE is_active = 1 AND registration_status = 'APPROVED' AND role != 'ADMIN'
               AND date_of_birth IS NOT NULL AND MONTH(date_of_birth) = ?
             ORDER BY DAY(date_of_birth) ASC, full_name ASC"
        );
        $bdayStmt->execute([$month]);
        $birthdays = [];
        foreach ($bdayStmt->fetchAll() as $b) {
            $day = (int)substr((string)$b['date_of_birth'], 8, 2);
            $birthdays[] = [
                'user_id'    => (int)$b['id'],
                'full_name'  => $b['full_name'],
                'department' => $b['department'],
                'date'       => sprintf('%04d-%02d-%02d', $year, $month, $day),
            ];
        }

        // Travel logs for the month — all employees for HR Admin / Director, own only for Employee
        if ($isLeader) {
            $trStmt = App::db()->prepare(
                'SELECT t.*, u.full_name, u.emp_code, u.department, u.designation, u.avatar_url,
                        COALESCE(up.full_name, "") AS updated_by_name,
                        (SELECT al.reason FROM audit_logs al
                         WHERE al.entity_type = "TRAVEL_LOG" AND al.entity_id = CAST(t.id AS CHAR) COLLATE utf8mb4_unicode_ci
                           AND al.action = "TRAVEL_LOG_UPDATED" AND al.reason IS NOT NULL AND al.reason != ""
                         ORDER BY al.id DESC LIMIT 1) AS last_edit_reason
                 FROM travel_logs t
                 JOIN users u ON u.id = t.user_id
                 LEFT JOIN users up ON up.id = t.updated_by
                 WHERE t.deleted_at IS NULL AND t.travel_date BETWEEN ? AND ?
                 ORDER BY t.travel_date ASC, u.full_name ASC, t.id ASC'
            );
            $trStmt->execute([$firstDay, $lastDay]);
        } else {
            $trStmt = App::db()->prepare(
                'SELECT t.*, u.full_name, u.emp_code, u.department, u.designation, u.avatar_url,
                        COALESCE(up.full_name, "") AS updated_by_name,
                        (SELECT al.reason FROM audit_logs al
                         WHERE al.entity_type = "TRAVEL_LOG" AND al.entity_id = CAST(t.id AS CHAR) COLLATE utf8mb4_unicode_ci
                           AND al.action = "TRAVEL_LOG_UPDATED" AND al.reason IS NOT NULL AND al.reason != ""
                         ORDER BY al.id DESC LIMIT 1) AS last_edit_reason
                 FROM travel_logs t
                 JOIN users u ON u.id = t.user_id
                 LEFT JOIN users up ON up.id = t.updated_by
                 WHERE t.user_id = ? AND t.deleted_at IS NULL AND t.travel_date BETWEEN ? AND ?
                 ORDER BY t.travel_date ASC, t.id ASC'
            );
            $trStmt->execute([$user['id'], $firstDay, $lastDay]);
        }
        $travelLogs = $trStmt->fetchAll();
        foreach ($travelLogs as &$tr) {
            $tr['id']            = (int)$tr['id'];
            $tr['user_id']       = (int)$tr['user_id'];
            $tr['is_round_trip'] = (int)$tr['is_round_trip'] === 1;
            $tr['one_way_km']    = round((float)$tr['one_way_km'], 2);
            $tr['distance_km']   = round((float)$tr['distance_km'], 2);
            $tr['rate_per_km']   = round((float)$tr['rate_per_km'], 2);
            $tr['amount_inr']    = round((float)$tr['amount_inr'], 2);
        }
        unset($tr);

        OutstationController::ensureSchema(App::db());
        if ($isLeader) {
            $osStmt = App::db()->prepare(
                'SELECT o.*, u.full_name, u.emp_code, u.department, u.designation, u.avatar_url,
                        COALESCE(up.full_name, "") AS updated_by_name,
                        (SELECT al.reason FROM audit_logs al
                         WHERE al.entity_type = "OUTSTATION_LOG" AND al.entity_id = CAST(o.id AS CHAR) COLLATE utf8mb4_unicode_ci
                           AND al.action = "OUTSTATION_LOG_UPDATED" AND al.reason IS NOT NULL AND al.reason != ""
                         ORDER BY al.id DESC LIMIT 1) AS last_edit_reason
                 FROM outstation_logs o
                 JOIN users u ON u.id = o.user_id
                 LEFT JOIN users up ON up.id = o.updated_by
                 WHERE o.deleted_at IS NULL AND o.start_date <= ? AND o.end_date >= ?
                 ORDER BY o.start_date ASC, u.full_name ASC, o.id ASC'
            );
            $osStmt->execute([$lastDay, $firstDay]);
        } else {
            $osStmt = App::db()->prepare(
                'SELECT o.*, u.full_name, u.emp_code, u.department, u.designation, u.avatar_url,
                        COALESCE(up.full_name, "") AS updated_by_name,
                        (SELECT al.reason FROM audit_logs al
                         WHERE al.entity_type = "OUTSTATION_LOG" AND al.entity_id = CAST(o.id AS CHAR) COLLATE utf8mb4_unicode_ci
                           AND al.action = "OUTSTATION_LOG_UPDATED" AND al.reason IS NOT NULL AND al.reason != ""
                         ORDER BY al.id DESC LIMIT 1) AS last_edit_reason
                 FROM outstation_logs o
                 JOIN users u ON u.id = o.user_id
                 LEFT JOIN users up ON up.id = o.updated_by
                 WHERE o.user_id = ? AND o.deleted_at IS NULL AND o.start_date <= ? AND o.end_date >= ?
                 ORDER BY o.start_date ASC, o.id ASC'
            );
            $osStmt->execute([$user['id'], $lastDay, $firstDay]);
        }
        $outstationLogs = $osStmt->fetchAll();
        foreach ($outstationLogs as &$os) {
            $os['id']         = (int)$os['id'];
            $os['user_id']    = (int)$os['user_id'];
            $os['days_count'] = (int)$os['days_count'];
            $os['daily_rate'] = round((float)$os['daily_rate'], 2);
            $os['amount_inr'] = round((float)$os['amount_inr'], 2);
        }
        unset($os);

        App::json([
            'ok'              => true,
            'year'            => $year,
            'month'           => $month,
            'is_team_view'    => $isLeader,
            'approved_leaves' => $leaves,
            'comp_offs'       => $compOffs,
            'travel_logs'     => $travelLogs,
            'outstation_logs' => $outstationLogs,
            'month_holidays'  => $hStmt->fetchAll(),
            'year_holidays'   => $allH->fetchAll(),
            'birthdays'       => $birthdays,
            'my_batch'        => $user['saturday_batch'],
            'settings'        => App::settings(),
        ]);
    }

    public static function holidays(): void
    {
        Auth::requireAuth();
        $year = isset($_GET['year']) ? (int)$_GET['year'] : (int)date('Y');
        $stmt = App::db()->prepare(
            'SELECT id, calendar_year, holiday_date, name, is_active FROM holidays WHERE calendar_year = ? ORDER BY holiday_date ASC'
        );
        $stmt->execute([$year]);
        App::json(['ok' => true, 'year' => $year, 'holidays' => $stmt->fetchAll()]);
    }
}
