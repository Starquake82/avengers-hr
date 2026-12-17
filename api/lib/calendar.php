<?php
declare(strict_types=1);

/**
 * Stark Calendar & Saturday Batch Engine (Authoritative Server-Side Logic)
 *
 * Rules:
 * - Mon–Fri: Working
 * - Sunday: Off
 * - Batch A: 1st & 3rd Saturdays OFF; 2nd & 4th Saturdays working
 * - Batch B: 2nd & 4th Saturdays OFF; 1st & 3rd Saturdays working
 * - 5th Saturday: Configurable via company_settings.fifth_saturday_working (default: working)
 * - No Sandwich Rule: Off-Saturdays, Sundays & Company Holidays inside a range are excluded
 * - Half-Day Support: FIRST_HALF / SECOND_HALF (0.5 day)
 */

final class CalendarEngine
{
    public static function getActiveHolidaysMap(?int $year = null): array
    {
        if ($year !== null) {
            $stmt = App::db()->prepare('SELECT holiday_date, name FROM holidays WHERE is_active = 1 AND calendar_year = ?');
            $stmt->execute([$year]);
        } else {
            $stmt = App::db()->query('SELECT holiday_date, name FROM holidays WHERE is_active = 1');
        }
        $map = [];
        foreach ($stmt->fetchAll() as $row) {
            $map[$row['holiday_date']] = $row['name'];
        }
        return $map;
    }

    /**
     * Returns which Saturday of the month a date is (1..5), or 0 if not a Saturday.
     */
    public static function saturdayIndexOfMonth(DateTimeImmutable $date): int
    {
        if ((int)$date->format('N') !== 6) {
            return 0;
        }
        $dayOfMonth = (int)$date->format('j');
        return (int)ceil($dayOfMonth / 7);
    }

    /**
     * Extracts the HR Saturday-Off pause window from company settings.
     */
    public static function satPauseFromSettings(array $settings): ?array
    {
        if (empty($settings['saturday_pause_active'])) {
            return null;
        }
        return [
            'active' => true,
            'start'  => $settings['saturday_pause_start'] ?? null,
            'end'    => $settings['saturday_pause_end'] ?? null,
        ];
    }

    public static function classifyDate(
        string $ymd,
        string $saturdayBatch,
        array $holidaysMap,
        bool $fifthSaturdayWorking = true,
        ?array $satPause = null
    ): array {
        $dt = DateTimeImmutable::createFromFormat('!Y-m-d', $ymd, new DateTimeZone('Asia/Kolkata'));
        if (!$dt || $dt->format('Y-m-d') !== $ymd) {
            App::error("Invalid date format: {$ymd}. Expected YYYY-MM-DD.", 400);
        }

        $dow = (int)$dt->format('N'); // 1=Mon .. 6=Sat, 7=Sun
        $dayLabel = $dt->format('D');

        if (isset($holidaysMap[$ymd])) {
            return [
                'date'       => $ymd,
                'day'        => $dayLabel,
                'is_working' => false,
                'category'   => 'HOLIDAY',
                'label'      => $holidaysMap[$ymd],
            ];
        }

        if ($dow === 7) {
            return [
                'date'       => $ymd,
                'day'        => $dayLabel,
                'is_working' => false,
                'category'   => 'SUNDAY',
                'label'      => 'Sunday Off',
            ];
        }

        if ($dow === 6) {
            $satNum = self::saturdayIndexOfMonth($dt);
            $isOff = false;
            $pausedByHr = false;

            if ($saturdayBatch === 'ALL_OFF') {
                $isOff = true;
            } elseif ($saturdayBatch === 'ALL_WORK') {
                $isOff = false;
            } elseif ($satNum === 5) {
                $isOff = !$fifthSaturdayWorking;
            } elseif ($saturdayBatch === 'BATCH_A') {
                $isOff = in_array($satNum, [1, 3], true);
            } elseif ($saturdayBatch === 'BATCH_B') {
                $isOff = in_array($satNum, [2, 4], true);
            }

            // HR-declared Saturday Off pause (date range or indefinite) turns off-Saturdays into working days
            if ($isOff && $satPause && !empty($satPause['active'])
                && !empty($satPause['start']) && $ymd >= $satPause['start']
                && (empty($satPause['end']) || $ymd <= $satPause['end'])) {
                $isOff = false;
                $pausedByHr = true;
            }

            $ordinal = ['1st', '2nd', '3rd', '4th', '5th'][$satNum - 1] ?? "{$satNum}th";
            if ($isOff) {
                return [
                    'date'       => $ymd,
                    'day'        => $dayLabel,
                    'is_working' => false,
                    'category'   => 'BATCH_OFF_SATURDAY',
                    'label'      => "{$ordinal} Sat Off ({$saturdayBatch})",
                ];
            }

            return [
                'date'       => $ymd,
                'day'        => $dayLabel,
                'is_working' => true,
                'category'   => 'WORKING',
                'label'      => $pausedByHr ? "{$ordinal} Sat Working (Saturday Off Paused)" : "{$ordinal} Sat Working",
            ];
        }

        return [
            'date'       => $ymd,
            'day'        => $dayLabel,
            'is_working' => true,
            'category'   => 'WORKING',
            'label'      => 'Working Day',
        ];
    }

    /**
     * Computes exact deductible leave days and day-by-day breakdown (No Sandwich Rule).
     */
    public static function calculateLeaveDays(
        string $startDate,
        string $endDate,
        string $startSession,
        string $endSession,
        string $saturdayBatch,
        ?array $settings = null,
        ?array $holidaysMap = null
    ): array {
        $settings = $settings ?? App::settings();
        $holidaysMap = $holidaysMap ?? self::getActiveHolidaysMap();
        $fifthSatWorking = (bool)($settings['fifth_saturday_working'] ?? true);

        $tz = new DateTimeZone('Asia/Kolkata');
        $start = DateTimeImmutable::createFromFormat('!Y-m-d', $startDate, $tz);
        $end   = DateTimeImmutable::createFromFormat('!Y-m-d', $endDate, $tz);
        if (!$start || !$end) {
            App::error('Invalid start or end date.', 400);
        }
        if ($end < $start) {
            App::error('End date cannot be earlier than start date.', 400);
        }

        $diffDays = (int)$start->diff($end)->days;
        if ($diffDays > 120) {
            App::error('A single leave application cannot span more than 120 calendar days.', 400);
        }

        $validSessions = ['FULL', 'FIRST_HALF', 'SECOND_HALF'];
        if (!in_array($startSession, $validSessions, true) || !in_array($endSession, $validSessions, true)) {
            App::error('Invalid session value.', 400);
        }

        $singleDay = ($startDate === $endDate);
        $breakdown = [];
        $totalDays = 0.0;

        $cursor = $start;
        while ($cursor <= $end) {
            $ymd = $cursor->format('Y-m-d');
            $info = self::classifyDate($ymd, $saturdayBatch, $holidaysMap, $fifthSatWorking, self::satPauseFromSettings($settings));

            $weight = 0.0;
            $sessionApplied = 'OFF';

            if ($info['is_working']) {
                if ($singleDay) {
                    $sessionApplied = $startSession;
                    $weight = ($startSession === 'FULL') ? 1.0 : 0.5;
                } elseif ($ymd === $startDate) {
                    $sessionApplied = $startSession;
                    $weight = ($startSession === 'FULL') ? 1.0 : 0.5;
                } elseif ($ymd === $endDate) {
                    $sessionApplied = $endSession;
                    $weight = ($endSession === 'FULL') ? 1.0 : 0.5;
                } else {
                    $sessionApplied = 'FULL';
                    $weight = 1.0;
                }
            }

            $totalDays += $weight;
            $breakdown[] = [
                'date'       => $ymd,
                'day'        => $info['day'],
                'category'   => $info['category'],
                'label'      => $info['label'],
                'is_working' => $info['is_working'],
                'session'    => $sessionApplied,
                'days'       => $weight,
            ];

            $cursor = $cursor->modify('+1 day');
        }

        return [
            'start_date' => $startDate,
            'end_date'   => $endDate,
            'total_days' => round($totalDays, 2),
            'breakdown'  => $breakdown,
        ];
    }

    /**
     * Validates whether a date qualifies as an Extra Working Day (Sunday / Holiday / Batch Off-Saturday).
     */
    public static function validateExtraWorkDate(
        string $workDate,
        string $saturdayBatch,
        ?array $settings = null,
        ?array $holidaysMap = null
    ): array {
        $settings = $settings ?? App::settings();
        $holidaysMap = $holidaysMap ?? self::getActiveHolidaysMap();
        $fifthSatWorking = (bool)($settings['fifth_saturday_working'] ?? true);

        $info = self::classifyDate($workDate, $saturdayBatch, $holidaysMap, $fifthSatWorking, self::satPauseFromSettings($settings));
        $eligible = !$info['is_working'];

        return [
            'date'         => $workDate,
            'day'          => $info['day'],
            'eligible'     => $eligible,
            'day_category' => $eligible ? $info['category'] : 'WORKING',
            'label'        => $info['label'],
        ];
    }
}
