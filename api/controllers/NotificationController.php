<?php
declare(strict_types=1);

/**
 * NotificationController — In-App Notifications & PWA Web Push Subscriptions
 */

final class NotificationController
{
    public static function listMine(): void
    {
        $user = Auth::requireAuth();
        $stmt = App::db()->prepare(
            'SELECT id, event_type, title, body, action_url, is_read, email_sent, push_sent, created_at
             FROM notifications
             WHERE user_id = ?
             ORDER BY created_at DESC, id DESC
             LIMIT 100'
        );
        $stmt->execute([$user['id']]);
        $rows = $stmt->fetchAll();
        $unread = 0;
        foreach ($rows as &$r) {
            $r['id']         = (int)$r['id'];
            $r['is_read']    = (int)$r['is_read'] === 1;
            $r['email_sent'] = (int)$r['email_sent'] === 1;
            $r['push_sent']  = (int)$r['push_sent'] === 1;
            if (!$r['is_read']) {
                $unread++;
            }
        }
        unset($r);
        App::json(['ok' => true, 'unread' => $unread, 'notifications' => $rows]);
    }

    public static function markRead(int $id): void
    {
        $user = Auth::requireAuth();
        App::db()->prepare('UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?')
            ->execute([$id, $user['id']]);
        App::json(['ok' => true]);
    }

    public static function markAllRead(): void
    {
        $user = Auth::requireAuth();
        App::db()->prepare('UPDATE notifications SET is_read = 1 WHERE user_id = ? AND is_read = 0')
            ->execute([$user['id']]);
        App::json(['ok' => true]);
    }

    public static function subscribePush(): void
    {
        $user = Auth::requireAuth();
        $data = App::body();
        $endpoint = trim((string)($data['endpoint'] ?? ''));
        $p256dh   = trim((string)($data['keys']['p256dh'] ?? ($data['p256dh'] ?? '')));
        $auth     = trim((string)($data['keys']['auth'] ?? ($data['auth'] ?? '')));

        if ($endpoint === '' || $p256dh === '' || $auth === '') {
            App::error('Invalid Web Push subscription payload.', 400);
        }

        $hash = hash('sha256', $endpoint);
        $stmt = App::db()->prepare(
            'INSERT INTO push_subscriptions (user_id, endpoint, endpoint_hash, p256dh, auth, user_agent)
             VALUES (?, ?, ?, ?, ?, ?)
             ON DUPLICATE KEY UPDATE user_id = VALUES(user_id), p256dh = VALUES(p256dh), auth = VALUES(auth), user_agent = VALUES(user_agent)'
        );
        $stmt->execute([
            $user['id'],
            substr($endpoint, 0, 512),
            $hash,
            $p256dh,
            $auth,
            substr($_SERVER['HTTP_USER_AGENT'] ?? '', 0, 250),
        ]);

        App::db()->prepare('UPDATE users SET push_opt_in = 1 WHERE id = ?')->execute([$user['id']]);
        App::json(['ok' => true, 'message' => 'Push notifications enabled on this device.']);
    }

    public static function unsubscribePush(): void
    {
        $user = Auth::requireAuth();
        $data = App::body();
        $endpoint = trim((string)($data['endpoint'] ?? ''));
        if ($endpoint !== '') {
            App::db()->prepare('DELETE FROM push_subscriptions WHERE endpoint_hash = ? AND user_id = ?')
                ->execute([hash('sha256', $endpoint), $user['id']]);
        } else {
            App::db()->prepare('DELETE FROM push_subscriptions WHERE user_id = ?')->execute([$user['id']]);
        }
        App::json(['ok' => true, 'message' => 'Push notifications disabled on this device.']);
    }

    public static function pushStatus(): void
    {
        $user = Auth::requireAuth();
        $cfg = App::config()['vapid'] ?? [];
        $vapidEnabled = !empty($cfg['enabled']) && !empty($cfg['public_key']) && !empty($cfg['private_key']);

        $stmt = App::db()->prepare('SELECT COUNT(*) FROM push_subscriptions WHERE user_id = ?');
        $stmt->execute([$user['id']]);
        $subCount = (int)$stmt->fetchColumn();

        App::json([
            'ok'                 => true,
            'vapid_enabled'      => $vapidEnabled,
            'push_opt_in'        => (bool)$user['push_opt_in'],
            'subscription_count' => $subCount,
        ]);
    }

    public static function testPush(): void
    {
        $user = Auth::requireAuth();
        $report = WebPush::sendDetailedToUser(
            (int)$user['id'],
            'AvengersAssemble — Test Alert',
            'Push notifications are working on this device!',
            '#/notifications'
        );

        if (!$report['vapid_enabled']) {
            App::error('Server VAPID Web Push keys are not enabled in api/config.php.', 503);
        }
        if ($report['subscriptions'] === 0) {
            App::error('No active push subscription found on the server for your account. Click Enable Push first.', 400);
        }

        App::json([
            'ok'      => true,
            'message' => $report['sent'] > 0
                ? "Test push sent to {$report['sent']} of {$report['subscriptions']} device(s)."
                : 'Push delivery failed on all registered devices. See diagnostics below.',
            'report'  => $report,
        ]);
    }
}
