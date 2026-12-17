<?php
declare(strict_types=1);

/**
 * TravelController
 * - 2-Wheeler Travel / Fuel Allowance Register
 * - Auto-stamped IST log date, KMs + Round-Trip support, active policy ₹/km rate snapshot
 * - Employees can add/edit/delete only within the current calendar month (IST)
 * - HR Admin & Directors can add/edit/delete for any month; all edits/deletes audited
 * - Saved Frequent Routes per employee for fast daily mobile entry
 */

final class TravelController
{
    private static function currentIstMonth(): string
    {
        return (new DateTimeImmutable('now', new DateTimeZone('Asia/Kolkata')))->format('Y-m');
    }

    private static function isAdminOrDirector(array $user): bool
    {
        return in_array($user['role'] ?? '', ['ADMIN', 'DIRECTOR'], true);
    }

    private static function directReportIds(PDO $pdo, array $user): array
    {
        $stmt = $pdo->prepare(
            'SELECT id FROM users
             WHERE is_active = 1 AND id != ?
               AND LOWER(TRIM(COALESCE(reporting_manager, ""))) = LOWER(TRIM(?))'
        );
        $stmt->execute([(int)$user['id'], (string)$user['full_name']]);
        return array_map('intval', $stmt->fetchAll(PDO::FETCH_COLUMN));
    }

    private static function normalizeRow(array $r): array
    {
        $r['id']            = (int)$r['id'];
        $r['user_id']       = (int)$r['user_id'];
        $r['is_round_trip'] = (int)$r['is_round_trip'] === 1;
        $r['one_way_km']    = round((float)$r['one_way_km'], 2);
        $r['distance_km']   = round((float)$r['distance_km'], 2);
        $r['rate_per_km']   = round((float)$r['rate_per_km'], 2);
        $r['amount_inr']    = round((float)$r['amount_inr'], 2);
        return $r;
    }

    public static function listMine(): void
    {
        $user  = Auth::requireAuth();
        $pdo   = App::db();
        $curYm = self::currentIstMonth();
        $month = trim((string)($_GET['month'] ?? $curYm));
        if (!preg_match('/^\d{4}-\d{2}$/', $month)) {
            $month = $curYm;
        }
        $year = (int)substr($month, 0, 4);

        $stmt = $pdo->prepare(
            'SELECT t.*, u.full_name, u.emp_code, u.department, u.designation, u.avatar_url,
                    COALESCE(up.full_name, "") AS updated_by_name,
                    (SELECT al.reason FROM audit_logs al
                     WHERE al.entity_type = "TRAVEL_LOG" AND al.entity_id = CAST(t.id AS CHAR) COLLATE utf8mb4_unicode_ci
                       AND al.action = "TRAVEL_LOG_UPDATED" AND al.reason IS NOT NULL AND al.reason != ""
                     ORDER BY al.id DESC LIMIT 1) AS last_edit_reason
             FROM travel_logs t
             JOIN users u ON u.id = t.user_id
             LEFT JOIN users up ON up.id = t.updated_by
             WHERE t.user_id = ? AND t.deleted_at IS NULL AND DATE_FORMAT(t.travel_date, "%Y-%m") = ?
             ORDER BY t.travel_date ASC, t.id ASC'
        );
        $stmt->execute([(int)$user['id'], $month]);
        $entries = array_map([self::class, 'normalizeRow'], $stmt->fetchAll());

        $monthKm  = 0.0;
        $monthAmt = 0.0;
        foreach ($entries as $e) {
            $monthKm  += $e['distance_km'];
            $monthAmt += $e['amount_inr'];
        }

        $ytdStmt = $pdo->prepare(
            'SELECT COUNT(*) AS trips, COALESCE(SUM(distance_km), 0) AS total_km, COALESCE(SUM(amount_inr), 0) AS total_amount
             FROM travel_logs
             WHERE user_id = ? AND deleted_at IS NULL AND YEAR(travel_date) = ?'
        );
        $ytdStmt->execute([(int)$user['id'], $year]);
        $ytd = $ytdStmt->fetch() ?: ['trips' => 0, 'total_km' => 0, 'total_amount' => 0];

        $rStmt = $pdo->prepare(
            'SELECT id, label, from_location, to_location, default_km, default_reason, is_round_trip, created_at
             FROM travel_saved_routes
             WHERE user_id = ?
             ORDER BY id DESC
             LIMIT 25'
        );
        $rStmt->execute([(int)$user['id']]);
        $routes = $rStmt->fetchAll();
        foreach ($routes as &$rt) {
            $rt['id']            = (int)$rt['id'];
            $rt['default_km']    = round((float)$rt['default_km'], 2);
            $rt['is_round_trip'] = (int)$rt['is_round_trip'] === 1;
        }
        unset($rt);

        $settings    = App::settings();
        $directIds   = self::directReportIds($pdo, $user);
        $canViewTeam = self::isAdminOrDirector($user) || count($directIds) > 0;

        App::json([
            'ok'            => true,
            'month'         => $month,
            'current_month' => $curYm,
            'rate_per_km'   => (float)($settings['fuel_rate_per_km'] ?? 4.00),
            'can_view_team' => $canViewTeam,
            'entries'       => $entries,
            'saved_routes'  => $routes,
            'summary'       => [
                'month_trips'  => count($entries),
                'month_km'     => round($monthKm, 2),
                'month_amount' => round($monthAmt, 2),
                'ytd_trips'    => (int)$ytd['trips'],
                'ytd_km'       => round((float)$ytd['total_km'], 2),
                'ytd_amount'   => round((float)$ytd['total_amount'], 2),
            ],
        ]);
    }

    public static function listRegister(): void
    {
        $user  = Auth::requireAuth();
        $pdo   = App::db();
        $isMgr = self::isAdminOrDirector($user);
        $directIds = $isMgr ? [] : self::directReportIds($pdo, $user);
        if (!$isMgr && count($directIds) === 0) {
            App::error('Forbidden: Only HR Admin, Directors, or Reporting Managers can view the team register.', 403);
        }

        $curYm = self::currentIstMonth();
        $month = trim((string)($_GET['month'] ?? $curYm));
        if (!preg_match('/^\d{4}-\d{2}$/', $month)) {
            $month = $curYm;
        }
        $filterUserId = isset($_GET['user_id']) && $_GET['user_id'] !== '' ? (int)$_GET['user_id'] : null;
        $filterDept   = trim((string)($_GET['department'] ?? ''));

        $where  = ['t.deleted_at IS NULL', 'DATE_FORMAT(t.travel_date, "%Y-%m") = ?'];
        $params = [$month];

        if (!$isMgr) {
            $placeholders = implode(',', array_fill(0, count($directIds), '?'));
            $where[] = "t.user_id IN ({$placeholders})";
            $params = array_merge($params, $directIds);
        }
        if ($filterUserId !== null && $filterUserId > 0) {
            $where[] = 't.user_id = ?';
            $params[] = $filterUserId;
        }
        if ($filterDept !== '') {
            $where[] = 'LOWER(TRIM(u.department)) = LOWER(TRIM(?))';
            $params[] = $filterDept;
        }

        $sql = 'SELECT t.*, u.full_name, u.emp_code, u.department, u.designation, u.avatar_url,
                       COALESCE(up.full_name, "") AS updated_by_name,
                       (SELECT al.reason FROM audit_logs al
                        WHERE al.entity_type = "TRAVEL_LOG" AND al.entity_id = CAST(t.id AS CHAR) COLLATE utf8mb4_unicode_ci
                          AND al.action = "TRAVEL_LOG_UPDATED" AND al.reason IS NOT NULL AND al.reason != ""
                        ORDER BY al.id DESC LIMIT 1) AS last_edit_reason
                FROM travel_logs t
                JOIN users u ON u.id = t.user_id
                LEFT JOIN users up ON up.id = t.updated_by
                WHERE ' . implode(' AND ', $where) . '
                ORDER BY t.travel_date ASC, u.full_name ASC, t.id ASC';
        $stmt = $pdo->prepare($sql);
        $stmt->execute($params);
        $entries = array_map([self::class, 'normalizeRow'], $stmt->fetchAll());

        $totalKm = 0.0;
        $totalAmt = 0.0;
        $empMap = [];
        foreach ($entries as $e) {
            $totalKm  += $e['distance_km'];
            $totalAmt += $e['amount_inr'];
            $uid = $e['user_id'];
            if (!isset($empMap[$uid])) {
                $empMap[$uid] = [
                    'user_id'     => $uid,
                    'full_name'   => $e['full_name'],
                    'emp_code'    => $e['emp_code'],
                    'department'  => $e['department'],
                    'designation' => $e['designation'],
                    'trips'       => 0,
                    'total_km'    => 0.0,
                    'total_amount'=> 0.0,
                ];
            }
            $empMap[$uid]['trips']++;
            $empMap[$uid]['total_km']     = round($empMap[$uid]['total_km'] + $e['distance_km'], 2);
            $empMap[$uid]['total_amount'] = round($empMap[$uid]['total_amount'] + $e['amount_inr'], 2);
        }
        $employeeTotals = array_values($empMap);
        usort($employeeTotals, static fn($a, $b) => $b['total_amount'] <=> $a['total_amount']);

        if ($isMgr) {
            $mStmt = $pdo->query(
                "SELECT id, emp_code, full_name, department, designation, is_active
                 FROM users
                 WHERE registration_status = 'APPROVED' AND role != 'ADMIN'
                 ORDER BY is_active DESC, full_name ASC"
            );
            $members = $mStmt->fetchAll();
        } else {
            $placeholders = implode(',', array_fill(0, count($directIds), '?'));
            $mStmt = $pdo->prepare(
                "SELECT id, emp_code, full_name, department, designation, is_active
                 FROM users WHERE id IN ({$placeholders}) ORDER BY full_name ASC"
            );
            $mStmt->execute($directIds);
            $members = $mStmt->fetchAll();
        }
        foreach ($members as &$m) {
            $m['id'] = (int)$m['id'];
            $m['is_active'] = (int)$m['is_active'] === 1;
        }
        unset($m);

        $settings = App::settings();
        App::json([
            'ok'              => true,
            'scope'           => $isMgr ? 'COMPANY' : 'TEAM',
            'month'           => $month,
            'current_month'   => $curYm,
            'rate_per_km'     => (float)($settings['fuel_rate_per_km'] ?? 4.00),
            'entries'         => $entries,
            'employee_totals' => $employeeTotals,
            'members'         => $members,
            'summary'         => [
                'total_trips'     => count($entries),
                'total_km'        => round($totalKm, 2),
                'total_amount'    => round($totalAmt, 2),
                'employees_count' => count($employeeTotals),
            ],
        ]);
    }

    public static function create(): void
    {
        $actor = Auth::requireAuth();
        if (($actor['role'] ?? '') === 'DIRECTOR') {
            App::error('Directors do not log travel entries.', 403);
        }
        $data  = App::body();
        $pdo   = App::db();
        $isAdm = ($actor['role'] ?? '') === 'ADMIN';

        $targetUserId = $isAdm && !empty($data['user_id']) ? (int)$data['user_id'] : (int)$actor['id'];
        if ($isAdm && empty($data['user_id'])) {
            App::error('Select an employee for this travel entry.', 400);
        }
        $travelDate   = trim((string)($data['travel_date'] ?? ''));
        $fromLoc      = trim((string)($data['from_location'] ?? ''));
        $toLoc        = trim((string)($data['to_location'] ?? ''));
        $isRoundTrip  = !empty($data['is_round_trip']) ? 1 : 0;
        $oneWayKm     = isset($data['one_way_km']) ? round((float)$data['one_way_km'], 2) : round((float)($data['distance_km'] ?? 0), 2);
        $reason       = trim((string)($data['reason'] ?? ''));
        $remarks      = trim((string)($data['remarks'] ?? ''));

        if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $travelDate)) {
            App::error('Select a valid Date of Travel (YYYY-MM-DD).', 400);
        }
        $curYm = self::currentIstMonth();
        if (!$isAdm && substr($travelDate, 0, 7) !== $curYm) {
            App::error('Employees can only log travel entries within the current calendar month. Contact HR/Admin for past months.', 403);
        }
        if (strlen($fromLoc) < 2 || strlen($toLoc) < 2) {
            App::error('Enter both From and To locations.', 400);
        }
        if ($oneWayKm <= 0 || $oneWayKm > 1000) {
            App::error('Enter valid distance in KMs (between 0.1 and 1000).', 400);
        }
        if (strlen($reason) < 2) {
            App::error('Please enter the reason / purpose of travel.', 400);
        }

        $settings   = App::settings();
        $ratePerKm  = round((float)($settings['fuel_rate_per_km'] ?? 4.00), 2);
        $distanceKm = $isRoundTrip ? round($oneWayKm * 2, 2) : $oneWayKm;
        $amountInr  = round($distanceKm * $ratePerKm, 2);

        $pdo->prepare(
            'INSERT INTO travel_logs
                (user_id, travel_date, from_location, to_location, is_round_trip, one_way_km, distance_km,
                 rate_per_km, amount_inr, reason, remarks, logged_at, created_by)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW(), ?)'
        )->execute([
            $targetUserId, $travelDate, $fromLoc, $toLoc, $isRoundTrip, $oneWayKm, $distanceKm,
            $ratePerKm, $amountInr, $reason, $remarks !== '' ? $remarks : null, (int)$actor['id'],
        ]);
        $newId = (int)$pdo->lastInsertId();

        if (!empty($data['save_route'])) {
            $label = trim((string)($data['route_label'] ?? '')) ?: "{$fromLoc} → {$toLoc}";
            $pdo->prepare(
                'INSERT INTO travel_saved_routes (user_id, label, from_location, to_location, default_km, default_reason, is_round_trip)
                 VALUES (?, ?, ?, ?, ?, ?, ?)'
            )->execute([$targetUserId, substr($label, 0, 120), $fromLoc, $toLoc, $oneWayKm, $reason, $isRoundTrip]);
        }

        App::audit((int)$actor['id'], 'TRAVEL_LOG_CREATED', 'TRAVEL_LOG', $newId, null, [
            'user_id' => $targetUserId, 'travel_date' => $travelDate,
            'from' => $fromLoc, 'to' => $toLoc, 'distance_km' => $distanceKm,
            'rate_per_km' => $ratePerKm, 'amount_inr' => $amountInr,
        ]);

        App::json([
            'ok'      => true,
            'id'      => $newId,
            'message' => sprintf('Travel logged: %.1f km (₹%.2f @ ₹%.2f/km).', $distanceKm, $amountInr, $ratePerKm),
        ], 201);
    }

    public static function update(int $id): void
    {
        $actor = Auth::requireAuth();
        $data  = App::body();
        $pdo   = App::db();
        $isAdm = self::isAdminOrDirector($actor);

        $stmt = $pdo->prepare('SELECT * FROM travel_logs WHERE id = ? AND deleted_at IS NULL LIMIT 1');
        $stmt->execute([$id]);
        $prev = $stmt->fetch();
        if (!$prev) {
            App::error('Travel log entry not found.', 404);
        }
        if (!$isAdm && (int)$prev['user_id'] !== (int)$actor['id']) {
            App::error('You can only edit your own travel entries.', 403);
        }

        $curYm = self::currentIstMonth();
        if (!$isAdm && substr((string)$prev['travel_date'], 0, 7) !== $curYm) {
            App::error('Past-month travel entries are locked. Contact HR Admin or Director to edit.', 403);
        }

        $travelDate  = trim((string)($data['travel_date'] ?? $prev['travel_date']));
        $fromLoc     = trim((string)($data['from_location'] ?? $prev['from_location']));
        $toLoc       = trim((string)($data['to_location'] ?? $prev['to_location']));
        $isRoundTrip = array_key_exists('is_round_trip', $data) ? (!empty($data['is_round_trip']) ? 1 : 0) : (int)$prev['is_round_trip'];
        $oneWayKm    = array_key_exists('one_way_km', $data) ? round((float)$data['one_way_km'], 2) : round((float)$prev['one_way_km'], 2);
        $reason      = trim((string)($data['reason'] ?? $prev['reason']));
        $remarks     = array_key_exists('remarks', $data) ? trim((string)$data['remarks']) : (string)($prev['remarks'] ?? '');
        $editReason  = trim((string)($data['edit_reason'] ?? ''));
        $isOtherUser = (int)$prev['user_id'] !== (int)$actor['id'];

        if ($isAdm && $isOtherUser && strlen($editReason) < 3) {
            App::error('Please provide a reason for editing this employee\'s travel entry.', 400);
        }

        if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $travelDate)) {
            App::error('Select a valid Date of Travel (YYYY-MM-DD).', 400);
        }
        if (!$isAdm && substr($travelDate, 0, 7) !== $curYm) {
            App::error('Employees cannot move a travel entry outside the current calendar month.', 403);
        }
        if (strlen($fromLoc) < 2 || strlen($toLoc) < 2) {
            App::error('Enter both From and To locations.', 400);
        }
        if ($oneWayKm <= 0 || $oneWayKm > 1000) {
            App::error('Enter valid distance in KMs (between 0.1 and 1000).', 400);
        }
        if (strlen($reason) < 2) {
            App::error('Please enter the reason / purpose of travel.', 400);
        }

        // Keep snapshotted rate_per_km unless admin explicitly overrides
        $ratePerKm  = ($isAdm && array_key_exists('rate_per_km', $data) && $data['rate_per_km'] !== '' && $data['rate_per_km'] !== null)
            ? round((float)$data['rate_per_km'], 2)
            : round((float)$prev['rate_per_km'], 2);
        $distanceKm = $isRoundTrip ? round($oneWayKm * 2, 2) : $oneWayKm;
        $amountInr  = round($distanceKm * $ratePerKm, 2);

        $pdo->prepare(
            'UPDATE travel_logs
             SET travel_date = ?, from_location = ?, to_location = ?, is_round_trip = ?,
                 one_way_km = ?, distance_km = ?, rate_per_km = ?, amount_inr = ?,
                 reason = ?, remarks = ?, updated_by = ?, updated_at = NOW()
             WHERE id = ?'
        )->execute([
            $travelDate, $fromLoc, $toLoc, $isRoundTrip,
            $oneWayKm, $distanceKm, $ratePerKm, $amountInr,
            $reason, $remarks !== '' ? $remarks : null, (int)$actor['id'], $id,
        ]);

        App::audit((int)$actor['id'], 'TRAVEL_LOG_UPDATED', 'TRAVEL_LOG', $id, [
            'travel_date' => $prev['travel_date'], 'from' => $prev['from_location'], 'to' => $prev['to_location'],
            'distance_km' => (float)$prev['distance_km'], 'rate_per_km' => (float)$prev['rate_per_km'], 'amount_inr' => (float)$prev['amount_inr'],
            'reason' => $prev['reason'], 'remarks' => $prev['remarks'],
        ], [
            'travel_date' => $travelDate, 'from' => $fromLoc, 'to' => $toLoc,
            'distance_km' => $distanceKm, 'rate_per_km' => $ratePerKm, 'amount_inr' => $amountInr,
            'reason' => $reason, 'remarks' => $remarks, 'edit_reason' => $editReason,
        ], $editReason !== '' ? $editReason : null);

        if ($isAdm && $isOtherUser) {
            $empStmt = $pdo->prepare('SELECT full_name FROM users WHERE id = ? LIMIT 1');
            $empStmt->execute([(int)$prev['user_id']]);
            $empName = (string)($empStmt->fetchColumn() ?: 'Employee');
            $hrIds = NotificationService::userIdsByRoles(['ADMIN']);
            $recipients = array_values(array_unique(array_merge([(int)$prev['user_id']], $hrIds)));
            NotificationService::notifyUsers(
                $recipients,
                'TRAVEL_LOG_UPDATED',
                "Travel Log Edited: {$empName} ({$travelDate})",
                sprintf(
                    '%s edited %s\'s travel log (%s → %s, %.1f km · ₹%.2f). Reason: %s',
                    (string)$actor['full_name'],
                    $empName,
                    $fromLoc,
                    $toLoc,
                    $distanceKm,
                    $amountInr,
                    $editReason
                ),
                '#/travel'
            );
        }

        App::json(['ok' => true, 'message' => 'Travel entry updated.']);
    }

    public static function delete(int $id): void
    {
        $actor = Auth::requireAuth();
        $data  = App::body();
        $pdo   = App::db();
        $isAdm = self::isAdminOrDirector($actor);

        $stmt = $pdo->prepare('SELECT * FROM travel_logs WHERE id = ? AND deleted_at IS NULL LIMIT 1');
        $stmt->execute([$id]);
        $prev = $stmt->fetch();
        if (!$prev) {
            App::error('Travel log entry not found.', 404);
        }
        if (!$isAdm && (int)$prev['user_id'] !== (int)$actor['id']) {
            App::error('You can only delete your own travel entries.', 403);
        }

        $curYm = self::currentIstMonth();
        if (!$isAdm && substr((string)$prev['travel_date'], 0, 7) !== $curYm) {
            App::error('Past-month travel entries are locked. Contact HR Admin or Director to delete.', 403);
        }

        $deleteReason = trim((string)($data['delete_reason'] ?? $data['reason'] ?? ''));
        $isOtherUser  = (int)$prev['user_id'] !== (int)$actor['id'];
        if ($isAdm && $isOtherUser && strlen($deleteReason) < 3) {
            App::error('Please provide a reason for deleting this employee\'s travel entry.', 400);
        }

        $pdo->prepare('UPDATE travel_logs SET deleted_at = NOW(), deleted_by = ? WHERE id = ?')
            ->execute([(int)$actor['id'], $id]);

        App::audit((int)$actor['id'], 'TRAVEL_LOG_DELETED', 'TRAVEL_LOG', $id, [
            'user_id' => (int)$prev['user_id'], 'travel_date' => $prev['travel_date'],
            'from' => $prev['from_location'], 'to' => $prev['to_location'],
            'distance_km' => (float)$prev['distance_km'], 'amount_inr' => (float)$prev['amount_inr'],
            'reason' => $prev['reason'],
        ], ['deleted' => true, 'delete_reason' => $deleteReason], $deleteReason !== '' ? $deleteReason : null);

        if ($isAdm && $isOtherUser) {
            $empStmt = $pdo->prepare('SELECT full_name FROM users WHERE id = ? LIMIT 1');
            $empStmt->execute([(int)$prev['user_id']]);
            $empName = (string)($empStmt->fetchColumn() ?: 'Employee');
            $hrIds = NotificationService::userIdsByRoles(['ADMIN']);
            $recipients = array_values(array_unique(array_merge([(int)$prev['user_id']], $hrIds)));
            NotificationService::notifyUsers(
                $recipients,
                'TRAVEL_LOG_DELETED',
                "Travel Log Deleted: {$empName} ({$prev['travel_date']})",
                sprintf(
                    '%s deleted %s\'s travel log (%s → %s, %.1f km · ₹%.2f). Reason: %s',
                    (string)$actor['full_name'],
                    $empName,
                    $prev['from_location'],
                    $prev['to_location'],
                    (float)$prev['distance_km'],
                    (float)$prev['amount_inr'],
                    $deleteReason
                ),
                '#/travel'
            );
        }

        App::json(['ok' => true, 'message' => 'Travel entry deleted.']);
    }

    public static function deleteRoute(int $id): void
    {
        $actor = Auth::requireAuth();
        $pdo   = App::db();
        $pdo->prepare('DELETE FROM travel_saved_routes WHERE id = ? AND user_id = ?')
            ->execute([$id, (int)$actor['id']]);
        App::json(['ok' => true, 'message' => 'Saved route removed.']);
    }
}
