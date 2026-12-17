<?php
declare(strict_types=1);

/**
 * Event-Driven Notification Matrix Dispatcher
 * Delivers In-App Alerts + PWA Web Push + Personalized Stark Email ("Attn: Full Name" + "Dear Full Name,")
 * whenever approvals, requests, or account events occur.
 */

final class NotificationService
{
    /**
     * Sensitive balance, carry-forward, and settlement events stay strictly In-App + Web Push
     * (never emailed to shared work inboxes).
     */
    private const NO_EMAIL_EVENTS = [
        'BALANCE_ADJUSTED',
        'BALANCE_ADJUSTED_FYI',
        'CARRY_FORWARD_COMPLETED',
        'LEAVE_SETTLED',
    ];

    public static function notifyUsers(
        array $userIds,
        string $eventType,
        string $title,
        string $body,
        string $actionUrl = '#/dashboard',
        bool $sendEmail = true,
        bool $sendPush = true
    ): void {
        $ids = array_values(array_unique(array_filter(array_map('intval', $userIds))));
        if (!$ids) {
            return;
        }

        $placeholders = implode(',', array_fill(0, count($ids), '?'));
        $stmt = App::db()->prepare(
            "SELECT id, full_name, email, work_email, department, emp_code, role, email_opt_in, push_opt_in
             FROM users WHERE id IN ({$placeholders}) AND is_active = 1"
        );
        $stmt->execute($ids);
        $users = $stmt->fetchAll();

        $ins = App::db()->prepare(
            'INSERT INTO notifications (user_id, event_type, title, body, action_url, email_sent, push_sent)
             VALUES (?, ?, ?, ?, ?, ?, ?)'
        );

        foreach ($users as $u) {
            $uid = (int)$u['id'];
            $pushed = 0;
            $emailed = 0;

            if ($sendPush && (int)$u['push_opt_in'] === 1) {
                $pushed = WebPush::sendToUser($uid, $title, $body, $actionUrl) > 0 ? 1 : 0;
            }

            // Email alerts go strictly to Work Email, and never for balance/settlement events
            $workEmail = trim((string)($u['work_email'] ?? ''));
            $allowEmailForEvent = !in_array($eventType, self::NO_EMAIL_EVENTS, true);
            if ($sendEmail && $allowEmailForEvent && (int)$u['email_opt_in'] === 1 && $workEmail !== '') {
                $metaParts = array_filter([
                    $u['department'] ?? '',
                    !empty($u['emp_code']) ? $u['emp_code'] : ($u['role'] ?? '')
                ]);
                $personMeta = implode(' · ', $metaParts);
                $emailed = Mailer::sendPersonal(
                    $workEmail,
                    (string)$u['full_name'],
                    $personMeta,
                    $title,
                    $body,
                    $actionUrl,
                    $eventType
                ) ? 1 : 0;
            }

            $ins->execute([$uid, $eventType, $title, $body, $actionUrl, $emailed, $pushed]);
        }
    }

    public static function userIdsByRoles(array $roles, ?int $excludeUserId = null): array
    {
        $placeholders = implode(',', array_fill(0, count($roles), '?'));
        $sql = "SELECT id FROM users WHERE is_active = 1 AND role IN ({$placeholders})";
        $params = $roles;
        if ($excludeUserId !== null) {
            $sql .= ' AND id != ?';
            $params[] = $excludeUserId;
        }
        $stmt = App::db()->prepare($sql);
        $stmt->execute($params);
        return array_map('intval', $stmt->fetchAll(PDO::FETCH_COLUMN));
    }
}
