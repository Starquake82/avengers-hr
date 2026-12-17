<?php
declare(strict_types=1);

/**
 * OutstationController
 * - Outstation Work Travel Fixed Daily Allowance Register (default ₹400/day, configurable in Policy)
 * - Supports single-date or same-month multi-day ranges (auto-calculates Days × Daily Rate)
 * - Prevents duplicate/overlapping outstation dates for the same employee
 * - Employees can add/edit/delete only within the current calendar month (IST)
 * - HR Admin & Directors can edit/delete any month (mandatory reason + audit trail + notifications)
 */

final class OutstationController
{
    private static bool $ensured = false;

    public static function ensureSchema(PDO $pdo): void
    {
        if (self::$ensured) {
            return;
        }
        $pdo->exec(
            'CREATE TABLE IF NOT EXISTS outstation_logs (
                id              INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
                user_id         INT UNSIGNED NOT NULL,
                start_date      DATE NOT NULL,
                end_date        DATE NOT NULL,
                days_count      SMALLINT UNSIGNED NOT NULL DEFAULT 1,
                daily_rate      DECIMAL(8,2) NOT NULL DEFAULT 400.00,
                amount_inr      DECIMAL(10,2) NOT NULL,
                project_reason  VARCHAR(240) NOT NULL,
                location        VARCHAR(160) NOT NULL,
                remarks         TEXT NULL,
                logged_at       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                created_by      INT UNSIGNED NULL,
                updated_by      INT UNSIGNED NULL,
                updated_at      DATETIME NULL DEFAULT NULL,
                deleted_at      DATETIME NULL DEFAULT NULL,
                deleted_by      INT UNSIGNED NULL,
                INDEX idx_outstation_user_dates (user_id, start_date, end_date, deleted_at),
                INDEX idx_outstation_dates (start_date, end_date, deleted_at),
                CONSTRAINT fk_outstation_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
                CONSTRAINT fk_outstation_creator FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL,
                CONSTRAINT fk_outstation_updater FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE SET NULL,
                CONSTRAINT fk_outstation_deleter FOREIGN KEY (deleted_by) REFERENCES users(id) ON DELETE SET NULL
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci'
        );

        // Safely add outstation_daily_rate to company_settings & company_settings_history if missing
        try {
            $col = $pdo->query("SHOW COLUMNS FROM company_settings LIKE 'outstation_daily_rate'")->fetch();
            if (!$col) {
                $pdo->exec('ALTER TABLE company_settings ADD COLUMN outstation_daily_rate DECIMAL(8,2) NOT NULL DEFAULT 400.00 AFTER fuel_rate_per_km');
            }
        } catch (Throwable $e) {
            // Ignore if already exists
        }
        try {
            $colH = $pdo->query("SHOW COLUMNS FROM company_settings_history LIKE 'outstation_daily_rate'")->fetch();
            if (!$colH) {
                $pdo->exec('ALTER TABLE company_settings_history ADD COLUMN outstation_daily_rate DECIMAL(8,2) NOT NULL DEFAULT 400.00 AFTER fuel_rate_per_km');
            }
        } catch (Throwable $e) {
            // Ignore if already exists
        }

        self::$ensured = true;
    }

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

    private static function calcDays(string $startDate, string $endDate): int
    {
        $d1 = new DateTimeImmutable($startDate . ' 00:00:00', new DateTimeZone('UTC'));
        $d2 = new DateTimeImmutable($endDate . ' 00:00:00', new DateTimeZone('UTC'));
        return (int)$d1->diff($d2)->days + 1;
    }

    private static function normalizeRow(array $r): array
    {
        $r['id']         = (int)$r['id'];
        $r['user_id']    = (int)$r['user_id'];
        $r['days_count'] = (int)$r['days_count'];
        $r['daily_rate'] = round((float)$r['daily_rate'], 2);
        $r['amount_inr'] = round((float)$r['amount_inr'], 2);
        return $r;
    }

    private static function formatDateSpan(string $start, string $end): string
    {
        return $start === $end ? $start : "{$start} to {$end}";
    }

    public static function listMine(): void
    {
        $user  = Auth::requireAuth();
        $pdo   = App::db();
        self::ensureSchema($pdo);
        $curYm = self::currentIstMonth();
        $month = trim((string)($_GET['month'] ?? $curYm));
        if (!preg_match('/^\d{4}-\d{2}$/', $month)) {
            $month = $curYm;
        }
        $year = (int)substr($month, 0, 4);

        $stmt = $pdo->prepare(
            'SELECT o.*, u.full_name, u.emp_code, u.department, u.designation, u.avatar_url,
                    COALESCE(up.full_name, "") AS updated_by_name,
                    (SELECT al.reason FROM audit_logs al
                     WHERE al.entity_type = "OUTSTATION_LOG" AND al.entity_id = CAST(o.id AS CHAR) COLLATE utf8mb4_unicode_ci
                       AND al.action = "OUTSTATION_LOG_UPDATED" AND al.reason IS NOT NULL AND al.reason != ""
                     ORDER BY al.id DESC LIMIT 1) AS last_edit_reason
             FROM outstation_logs o
             JOIN users u ON u.id = o.user_id
             LEFT JOIN users up ON up.id = o.updated_by
             WHERE o.user_id = ? AND o.deleted_at IS NULL AND DATE_FORMAT(o.start_date, "%Y-%m") = ?
             ORDER BY o.start_date ASC, o.id ASC'
        );
        $stmt->execute([(int)$user['id'], $month]);
        $entries = array_map([self::class, 'normalizeRow'], $stmt->fetchAll());

        $monthDays = 0;
        $monthAmt  = 0.0;
        foreach ($entries as $e) {
            $monthDays += $e['days_count'];
            $monthAmt  += $e['amount_inr'];
        }

        $ytdStmt = $pdo->prepare(
            'SELECT COUNT(*) AS entries, COALESCE(SUM(days_count), 0) AS total_days, COALESCE(SUM(amount_inr), 0) AS total_amount
             FROM outstation_logs
             WHERE user_id = ? AND deleted_at IS NULL AND YEAR(start_date) = ?'
        );
        $ytdStmt->execute([(int)$user['id'], $year]);
        $ytd = $ytdStmt->fetch() ?: ['entries' => 0, 'total_days' => 0, 'total_amount' => 0];

        $settings    = App::settings();
        $directIds   = self::directReportIds($pdo, $user);
        $canViewTeam = self::isAdminOrDirector($user) || count($directIds) > 0;

        App::json([
            'ok'            => true,
            'month'         => $month,
            'current_month' => $curYm,
            'daily_rate'    => round((float)($settings['outstation_daily_rate'] ?? 400.00), 2),
            'can_view_team' => $canViewTeam,
            'entries'       => $entries,
            'summary'       => [
                'month_entries' => count($entries),
                'month_days'    => $monthDays,
                'month_amount'  => round($monthAmt, 2),
                'ytd_entries'   => (int)$ytd['entries'],
                'ytd_days'      => (int)$ytd['total_days'],
                'ytd_amount'    => round((float)$ytd['total_amount'], 2),
            ],
        ]);
    }

    public static function listRegister(): void
    {
        $user  = Auth::requireAuth();
        $pdo   = App::db();
        self::ensureSchema($pdo);
        $isMgr = self::isAdminOrDirector($user);
        $directIds = $isMgr ? [] : self::directReportIds($pdo, $user);
        if (!$isMgr && count($directIds) === 0) {
            App::error('Forbidden: Only HR Admin, Directors, or Reporting Managers can view the team outstation register.', 403);
        }

        $curYm = self::currentIstMonth();
        $month = trim((string)($_GET['month'] ?? $curYm));
        if (!preg_match('/^\d{4}-\d{2}$/', $month)) {
            $month = $curYm;
        }
        $filterUserId = isset($_GET['user_id']) && $_GET['user_id'] !== '' ? (int)$_GET['user_id'] : null;
        $filterDept   = trim((string)($_GET['department'] ?? ''));

        $where  = ['o.deleted_at IS NULL', 'DATE_FORMAT(o.start_date, "%Y-%m") = ?'];
        $params = [$month];

        if (!$isMgr) {
            $allowed = array_values(array_unique(array_merge([(int)$user['id']], $directIds)));
            $ph      = implode(',', array_fill(0, count($allowed), '?'));
            $where[] = "o.user_id IN ({$ph})";
            $params  = array_merge($params, $allowed);
        }
        if ($filterUserId !== null) {
            $where[]  = 'o.user_id = ?';
            $params[] = $filterUserId;
        }
        if ($filterDept !== '') {
            $where[]  = 'u.department = ?';
            $params[] = $filterDept;
        }

        $sql = 'SELECT o.*, u.full_name, u.emp_code, u.department, u.designation, u.avatar_url,
                       COALESCE(up.full_name, "") AS updated_by_name,
                       (SELECT al.reason FROM audit_logs al
                        WHERE al.entity_type = "OUTSTATION_LOG" AND al.entity_id = CAST(o.id AS CHAR) COLLATE utf8mb4_unicode_ci
                          AND al.action = "OUTSTATION_LOG_UPDATED" AND al.reason IS NOT NULL AND al.reason != ""
                        ORDER BY al.id DESC LIMIT 1) AS last_edit_reason
                FROM outstation_logs o
                JOIN users u ON u.id = o.user_id
                LEFT JOIN users up ON up.id = o.updated_by
                WHERE ' . implode(' AND ', $where) . '
                ORDER BY o.start_date DESC, o.id DESC';

        $stmt = $pdo->prepare($sql);
        $stmt->execute($params);
        $entries = array_map([self::class, 'normalizeRow'], $stmt->fetchAll());

        // Eligible team members for filter & summary
        if ($isMgr) {
            $mStmt = $pdo->query(
                "SELECT id, emp_code, full_name, department, designation, avatar_url, role
                 FROM users
                 WHERE is_active = 1 AND registration_status = 'APPROVED' AND role = 'EMPLOYEE'
                 ORDER BY full_name ASC"
            );
            $members = $mStmt->fetchAll();
        } else {
            $allowed = array_values(array_unique(array_merge([(int)$user['id']], $directIds)));
            $ph      = implode(',', array_fill(0, count($allowed), '?'));
            $mStmt   = $pdo->prepare(
                "SELECT id, emp_code, full_name, department, designation, avatar_url, role
                 FROM users WHERE id IN ({$ph}) ORDER BY full_name ASC"
            );
            $mStmt->execute($allowed);
            $members = $mStmt->fetchAll();
        }

        $byEmp = [];
        foreach ($members as $m) {
            if ($filterDept !== '' && ($m['department'] ?? '') !== $filterDept) {
                continue;
            }
            if ($filterUserId !== null && (int)$m['id'] !== $filterUserId) {
                continue;
            }
            $byEmp[(int)$m['id']] = [
                'user_id'      => (int)$m['id'],
                'emp_code'     => $m['emp_code'] ?? '',
                'full_name'    => $m['full_name'],
                'department'   => $m['department'] ?? '',
                'designation'  => $m['designation'] ?? '',
                'avatar_url'   => $m['avatar_url'] ?? null,
                'entries'      => 0,
                'total_days'   => 0,
                'total_amount' => 0.0,
            ];
        }

        $totalDays = 0;
        $totalAmt  = 0.0;
        foreach ($entries as $e) {
            $uid = (int)$e['user_id'];
            if (!isset($byEmp[$uid])) {
                $byEmp[$uid] = [
                    'user_id'      => $uid,
                    'emp_code'     => $e['emp_code'] ?? '',
                    'full_name'    => $e['full_name'],
                    'department'   => $e['department'] ?? '',
                    'designation'  => $e['designation'] ?? '',
                    'avatar_url'   => $e['avatar_url'] ?? null,
                    'entries'      => 0,
                    'total_days'   => 0,
                    'total_amount' => 0.0,
                ];
            }
            $byEmp[$uid]['entries']      += 1;
            $byEmp[$uid]['total_days']   += $e['days_count'];
            $byEmp[$uid]['total_amount']  = round($byEmp[$uid]['total_amount'] + $e['amount_inr'], 2);
            $totalDays += $e['days_count'];
            $totalAmt  += $e['amount_inr'];
        }

        $byEmpList = array_values($byEmp);
        usort($byEmpList, static function (array $a, array $b): int {
            if ($b['total_amount'] !== $a['total_amount']) {
                return $b['total_amount'] <=> $a['total_amount'];
            }
            return strcasecmp($a['full_name'], $b['full_name']);
        });

        $settings = App::settings();
        $depts    = array_values(array_unique(array_filter(array_map(static fn($m) => (string)($m['department'] ?? ''), $members))));
        sort($depts);

        App::json([
            'ok'            => true,
            'month'         => $month,
            'current_month' => $curYm,
            'daily_rate'    => round((float)($settings['outstation_daily_rate'] ?? 400.00), 2),
            'is_admin'      => $isMgr,
            'entries'       => $entries,
            'by_employee'   => $byEmpList,
            'members'       => $members,
            'departments'   => $depts,
            'totals'        => [
                'entries'          => count($entries),
                'total_days'       => $totalDays,
                'total_amount'     => round($totalAmt, 2),
                'employees_logged' => count(array_filter($byEmpList, static fn($x) => $x['entries'] > 0)),
            ],
        ]);
    }

    public static function create(): void
    {
        $actor = Auth::requireAuth();
        $data  = App::body();
        $pdo   = App::db();
        self::ensureSchema($pdo);
        $isAdmin = ($actor['role'] ?? '') === 'ADMIN';

        if (($actor['role'] ?? '') === 'DIRECTOR') {
            App::error('Directors cannot log outstation work entries. You can review, edit, or delete employee logs.', 403);
        }

        $targetUserId = ($isAdmin && !empty($data['user_id'])) ? (int)$data['user_id'] : (int)$actor['id'];
        if ($isAdmin && empty($data['user_id'])) {
            App::error('Please select an employee to log outstation work for.', 400);
        }

        $startDate     = trim((string)($data['start_date'] ?? ''));
        $endDate       = trim((string)($data['end_date'] ?? ''));
        if ($endDate === '') {
            $endDate = $startDate;
        }
        $projectReason = trim((string)($data['project_reason'] ?? ''));
        $location      = trim((string)($data['location'] ?? ''));
        $remarks       = trim((string)($data['remarks'] ?? ''));

        if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $startDate) || !preg_match('/^\d{4}-\d{2}-\d{2}$/', $endDate)) {
            App::error('Select valid Outstation Work date(s) (YYYY-MM-DD).', 400);
        }
        if ($endDate < $startDate) {
            App::error('End Date cannot be earlier than Start Date.', 400);
        }
        if (substr($startDate, 0, 7) !== substr($endDate, 0, 7)) {
            App::error('Outstation trips crossing a month boundary should be logged per calendar month so monthly payroll totals stay exact.', 400);
        }

        $curYm = self::currentIstMonth();
        if (!$isAdmin && substr($startDate, 0, 7) !== $curYm) {
            App::error('You can only log outstation work for the current calendar month. Contact HR Admin for past months.', 403);
        }
        if (strlen($projectReason) < 2) {
            App::error('Please enter the Project / Reason for outstation work.', 400);
        }
        if (strlen($location) < 2) {
            App::error('Please enter the Outstation Location.', 400);
        }

        // Prevent duplicate/overlapping outstation dates for the same employee
        $ovStmt = $pdo->prepare(
            'SELECT id, start_date, end_date, location FROM outstation_logs
             WHERE user_id = ? AND deleted_at IS NULL AND start_date <= ? AND end_date >= ?
             LIMIT 1'
        );
        $ovStmt->execute([$targetUserId, $endDate, $startDate]);
        $overlap = $ovStmt->fetch();
        if ($overlap) {
            App::error(
                sprintf(
                    'Outstation work already logged for %s (%s). Edit that entry or choose non-overlapping dates.',
                    self::formatDateSpan((string)$overlap['start_date'], (string)$overlap['end_date']),
                    (string)$overlap['location']
                ),
                409
            );
        }

        // Optional soft warning if employee has an approved leave overlapping
        $lvStmt = $pdo->prepare(
            "SELECT start_date, end_date FROM leave_requests
             WHERE user_id = ? AND status = 'APPROVED' AND start_date <= ? AND end_date >= ?
             LIMIT 1"
        );
        $lvStmt->execute([$targetUserId, $endDate, $startDate]);
        $leaveOverlap = $lvStmt->fetch();

        $daysCount = self::calcDays($startDate, $endDate);
        $settings  = App::settings();
        $dailyRate = round((float)($settings['outstation_daily_rate'] ?? 400.00), 2);
        $amountInr = round($daysCount * $dailyRate, 2);

        $pdo->prepare(
            'INSERT INTO outstation_logs
                (user_id, start_date, end_date, days_count, daily_rate, amount_inr,
                 project_reason, location, remarks, created_by)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
        )->execute([
            $targetUserId,
            $startDate,
            $endDate,
            $daysCount,
            $dailyRate,
            $amountInr,
            $projectReason,
            $location,
            $remarks !== '' ? $remarks : null,
            (int)$actor['id'],
        ]);
        $newId = (int)$pdo->lastInsertId();

        App::audit((int)$actor['id'], 'OUTSTATION_LOG_CREATED', 'OUTSTATION_LOG', $newId, null, [
            'user_id'        => $targetUserId,
            'start_date'     => $startDate,
            'end_date'       => $endDate,
            'days_count'     => $daysCount,
            'daily_rate'     => $dailyRate,
            'amount_inr'     => $amountInr,
            'project_reason' => $projectReason,
            'location'       => $location,
        ]);

        $msg = sprintf(
            'Outstation work logged (%d %s · ₹%.2f).',
            $daysCount,
            $daysCount === 1 ? 'day' : 'days',
            $amountInr
        );
        if ($leaveOverlap) {
            $msg .= ' Note: An approved leave overlaps these dates.';
        }

        App::json([
            'ok'            => true,
            'id'            => $newId,
            'days_count'    => $daysCount,
            'daily_rate'    => $dailyRate,
            'amount_inr'    => $amountInr,
            'leave_warning' => $leaveOverlap ? true : false,
            'message'       => $msg,
        ]);
    }

    public static function update(int $id): void
    {
        $actor = Auth::requireAuth();
        $data  = App::body();
        $pdo   = App::db();
        self::ensureSchema($pdo);
        $isAdm = self::isAdminOrDirector($actor);

        $stmt = $pdo->prepare('SELECT * FROM outstation_logs WHERE id = ? AND deleted_at IS NULL LIMIT 1');
        $stmt->execute([$id]);
        $prev = $stmt->fetch();
        if (!$prev) {
            App::error('Outstation work entry not found.', 404);
        }
        if (!$isAdm && (int)$prev['user_id'] !== (int)$actor['id']) {
            App::error('You can only edit your own outstation work entries.', 403);
        }

        $curYm = self::currentIstMonth();
        if (!$isAdm && substr((string)$prev['start_date'], 0, 7) !== $curYm) {
            App::error('Past-month outstation entries are locked. Contact HR Admin or Director to modify.', 403);
        }

        $startDate     = trim((string)($data['start_date'] ?? $prev['start_date']));
        $endDate       = trim((string)($data['end_date'] ?? $prev['end_date']));
        if ($endDate === '') {
            $endDate = $startDate;
        }
        $projectReason = trim((string)($data['project_reason'] ?? $prev['project_reason']));
        $location      = trim((string)($data['location'] ?? $prev['location']));
        $remarks       = array_key_exists('remarks', $data) ? trim((string)$data['remarks']) : (string)($prev['remarks'] ?? '');
        $editReason    = trim((string)($data['edit_reason'] ?? ''));
        $isOtherUser   = (int)$prev['user_id'] !== (int)$actor['id'];

        if ($isAdm && $isOtherUser && strlen($editReason) < 3) {
            App::error('Please provide a reason for editing this employee\'s outstation entry.', 400);
        }
        if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $startDate) || !preg_match('/^\d{4}-\d{2}-\d{2}$/', $endDate)) {
            App::error('Select valid Outstation Work date(s) (YYYY-MM-DD).', 400);
        }
        if ($endDate < $startDate) {
            App::error('End Date cannot be earlier than Start Date.', 400);
        }
        if (substr($startDate, 0, 7) !== substr($endDate, 0, 7)) {
            App::error('Outstation trips crossing a month boundary should be logged per calendar month.', 400);
        }
        if (!$isAdm && substr($startDate, 0, 7) !== $curYm) {
            App::error('Employees cannot move an outstation entry outside the current calendar month.', 403);
        }
        if (strlen($projectReason) < 2) {
            App::error('Please enter the Project / Reason.', 400);
        }
        if (strlen($location) < 2) {
            App::error('Please enter the Location.', 400);
        }

        // Prevent overlap with other entries of same user
        $ovStmt = $pdo->prepare(
            'SELECT id, start_date, end_date, location FROM outstation_logs
             WHERE user_id = ? AND id != ? AND deleted_at IS NULL AND start_date <= ? AND end_date >= ?
             LIMIT 1'
        );
        $ovStmt->execute([(int)$prev['user_id'], $id, $endDate, $startDate]);
        $overlap = $ovStmt->fetch();
        if ($overlap) {
            App::error(
                sprintf(
                    'Dates overlap with another outstation entry (%s · %s).',
                    self::formatDateSpan((string)$overlap['start_date'], (string)$overlap['end_date']),
                    (string)$overlap['location']
                ),
                409
            );
        }

        $daysCount = self::calcDays($startDate, $endDate);
        $dailyRate = ($isAdm && array_key_exists('daily_rate', $data) && $data['daily_rate'] !== '' && $data['daily_rate'] !== null)
            ? round((float)$data['daily_rate'], 2)
            : round((float)$prev['daily_rate'], 2);
        $amountInr = round($daysCount * $dailyRate, 2);

        $pdo->prepare(
            'UPDATE outstation_logs
             SET start_date = ?, end_date = ?, days_count = ?, daily_rate = ?, amount_inr = ?,
                 project_reason = ?, location = ?, remarks = ?, updated_by = ?, updated_at = NOW()
             WHERE id = ?'
        )->execute([
            $startDate, $endDate, $daysCount, $dailyRate, $amountInr,
            $projectReason, $location, $remarks !== '' ? $remarks : null, (int)$actor['id'], $id,
        ]);

        App::audit((int)$actor['id'], 'OUTSTATION_LOG_UPDATED', 'OUTSTATION_LOG', $id, [
            'start_date' => $prev['start_date'], 'end_date' => $prev['end_date'],
            'days_count' => (int)$prev['days_count'], 'daily_rate' => (float)$prev['daily_rate'],
            'amount_inr' => (float)$prev['amount_inr'], 'project_reason' => $prev['project_reason'],
            'location' => $prev['location'], 'remarks' => $prev['remarks'],
        ], [
            'start_date' => $startDate, 'end_date' => $endDate,
            'days_count' => $daysCount, 'daily_rate' => $dailyRate,
            'amount_inr' => $amountInr, 'project_reason' => $projectReason,
            'location' => $location, 'remarks' => $remarks, 'edit_reason' => $editReason,
        ], $editReason !== '' ? $editReason : null);

        if ($isAdm && $isOtherUser) {
            $empStmt = $pdo->prepare('SELECT full_name FROM users WHERE id = ? LIMIT 1');
            $empStmt->execute([(int)$prev['user_id']]);
            $empName = (string)($empStmt->fetchColumn() ?: 'Employee');
            $hrIds = NotificationService::userIdsByRoles(['ADMIN']);
            $recipients = array_values(array_unique(array_merge([(int)$prev['user_id']], $hrIds)));
            NotificationService::notifyUsers(
                $recipients,
                'OUTSTATION_LOG_UPDATED',
                "Outstation Log Edited: {$empName} (" . self::formatDateSpan($startDate, $endDate) . ')',
                sprintf(
                    '%s edited %s\'s outstation log (%s · %d %s · ₹%.2f). Reason: %s',
                    (string)$actor['full_name'],
                    $empName,
                    $location,
                    $daysCount,
                    $daysCount === 1 ? 'day' : 'days',
                    $amountInr,
                    $editReason
                ),
                '#/travel'
            );
        }

        App::json(['ok' => true, 'message' => 'Outstation work entry updated.']);
    }

    public static function delete(int $id): void
    {
        $actor = Auth::requireAuth();
        $data  = App::body();
        $pdo   = App::db();
        self::ensureSchema($pdo);
        $isAdm = self::isAdminOrDirector($actor);

        $stmt = $pdo->prepare('SELECT * FROM outstation_logs WHERE id = ? AND deleted_at IS NULL LIMIT 1');
        $stmt->execute([$id]);
        $prev = $stmt->fetch();
        if (!$prev) {
            App::error('Outstation work entry not found.', 404);
        }
        if (!$isAdm && (int)$prev['user_id'] !== (int)$actor['id']) {
            App::error('You can only delete your own outstation work entries.', 403);
        }

        $curYm = self::currentIstMonth();
        if (!$isAdm && substr((string)$prev['start_date'], 0, 7) !== $curYm) {
            App::error('Past-month outstation entries are locked. Contact HR Admin or Director to delete.', 403);
        }

        $deleteReason = trim((string)($data['delete_reason'] ?? $data['reason'] ?? ''));
        $isOtherUser  = (int)$prev['user_id'] !== (int)$actor['id'];
        if ($isAdm && $isOtherUser && strlen($deleteReason) < 3) {
            App::error('Please provide a reason for deleting this employee\'s outstation entry.', 400);
        }

        $pdo->prepare('UPDATE outstation_logs SET deleted_at = NOW(), deleted_by = ? WHERE id = ?')
            ->execute([(int)$actor['id'], $id]);

        App::audit((int)$actor['id'], 'OUTSTATION_LOG_DELETED', 'OUTSTATION_LOG', $id, [
            'user_id' => (int)$prev['user_id'], 'start_date' => $prev['start_date'], 'end_date' => $prev['end_date'],
            'days_count' => (int)$prev['days_count'], 'amount_inr' => (float)$prev['amount_inr'],
            'project_reason' => $prev['project_reason'], 'location' => $prev['location'],
        ], ['deleted' => true, 'delete_reason' => $deleteReason], $deleteReason !== '' ? $deleteReason : null);

        if ($isAdm && $isOtherUser) {
            $empStmt = $pdo->prepare('SELECT full_name FROM users WHERE id = ? LIMIT 1');
            $empStmt->execute([(int)$prev['user_id']]);
            $empName = (string)($empStmt->fetchColumn() ?: 'Employee');
            $hrIds = NotificationService::userIdsByRoles(['ADMIN']);
            $recipients = array_values(array_unique(array_merge([(int)$prev['user_id']], $hrIds)));
            NotificationService::notifyUsers(
                $recipients,
                'OUTSTATION_LOG_DELETED',
                "Outstation Log Deleted: {$empName} (" . self::formatDateSpan((string)$prev['start_date'], (string)$prev['end_date']) . ')',
                sprintf(
                    '%s deleted %s\'s outstation log (%s · %d %s · ₹%.2f). Reason: %s',
                    (string)$actor['full_name'],
                    $empName,
                    (string)$prev['location'],
                    (int)$prev['days_count'],
                    (int)$prev['days_count'] === 1 ? 'day' : 'days',
                    (float)$prev['amount_inr'],
                    $deleteReason
                ),
                '#/travel'
            );
        }

        App::json(['ok' => true, 'message' => 'Outstation work entry deleted.']);
    }
}
