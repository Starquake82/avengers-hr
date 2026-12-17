<?php
declare(strict_types=1);

/**
 * AppAccessController — Connected Stark Apps & Individual Employee Access Control
 * - Manages Stark internal apps (seeded with StarkQuote at /quotes/, extensible for any future app)
 * - Grants/revokes per-employee access individually or in bulk with role level (USER | ADMIN)
 * - Exposes GET /api/apps/my for TeamSync sidebar launcher & external Stark app session checks
 */

final class AppAccessController
{
    private static bool $ensured = false;

    public static function ensureTables(PDO $pdo): void
    {
        if (self::$ensured) {
            return;
        }
        $pdo->exec(
            'CREATE TABLE IF NOT EXISTS ornate_apps (
                id              INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
                app_key         VARCHAR(48) NOT NULL UNIQUE,
                name            VARCHAR(100) NOT NULL,
                description     VARCHAR(255) NULL,
                app_url         VARCHAR(500) NULL,
                accent_color    VARCHAR(16) NOT NULL DEFAULT "#FBBA00",
                is_active       TINYINT(1) NOT NULL DEFAULT 1,
                created_by      INT UNSIGNED NULL,
                created_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                updated_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                CONSTRAINT fk_apps_creator FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci'
        );
        $pdo->exec(
            'CREATE TABLE IF NOT EXISTS user_app_access (
                id              INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
                app_id          INT UNSIGNED NOT NULL,
                user_id         INT UNSIGNED NOT NULL,
                access_role     VARCHAR(40) NOT NULL DEFAULT "USER",
                granted_by      INT UNSIGNED NULL,
                granted_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                updated_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                UNIQUE KEY uq_user_app (app_id, user_id),
                INDEX idx_app_access_user (user_id),
                CONSTRAINT fk_app_access_app FOREIGN KEY (app_id) REFERENCES ornate_apps(id) ON DELETE CASCADE,
                CONSTRAINT fk_app_access_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
                CONSTRAINT fk_app_access_granter FOREIGN KEY (granted_by) REFERENCES users(id) ON DELETE SET NULL
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci'
        );

        // Seed StarkQuote if catalog is empty
        $cnt = (int)$pdo->query('SELECT COUNT(*) FROM ornate_apps')->fetchColumn();
        if ($cnt === 0) {
            $pdo->prepare(
                'INSERT IGNORE INTO ornate_apps (app_key, name, description, app_url, accent_color, is_active)
                 VALUES (?, ?, ?, ?, ?, 1)'
            )->execute([
                'quotestation',
                'StarkQuote',
                'Quotation, costing & client proposal management',
                '/quotes/',
                '#FBBA00',
            ]);
        }
        // Seed ShieldTrack (upcoming Project & Task Management app — TBC) if not present
        $ptCnt = (int)$pdo->query("SELECT COUNT(*) FROM ornate_apps WHERE app_key = 'protrack'")->fetchColumn();
        if ($ptCnt === 0) {
            $pdo->prepare(
                'INSERT IGNORE INTO ornate_apps (app_key, name, description, app_url, accent_color, is_active)
                 VALUES (?, ?, ?, NULL, ?, 1)'
            )->execute([
                'protrack',
                'ShieldTrack',
                'Project & task management app',
                '#6366F1',
            ]);
        }
        self::$ensured = true;
    }

    public static function myAppsForUser(PDO $pdo, int $userId): array
    {
        try {
            self::ensureTables($pdo);
            $stmt = $pdo->prepare(
                'SELECT a.id, a.app_key, a.name, a.description, a.app_url, a.accent_color,
                        ua.access_role, ua.granted_at
                 FROM user_app_access ua
                 JOIN ornate_apps a ON a.id = ua.app_id
                 WHERE ua.user_id = ? AND a.is_active = 1
                 ORDER BY a.name ASC'
            );
            $stmt->execute([$userId]);
            $rows = $stmt->fetchAll();
            foreach ($rows as &$r) {
                $r['id'] = (int)$r['id'];
            }
            unset($r);
            return $rows;
        } catch (Throwable $_) {
            return [];
        }
    }

    public static function listMine(): void
    {
        $user = Auth::requireAuth();
        $apps = self::myAppsForUser(App::db(), (int)$user['id']);
        App::json(['ok' => true, 'apps' => $apps]);
    }

    public static function listAll(): void
    {
        Auth::requireDirectorOrAdmin();
        $pdo = App::db();
        self::ensureTables($pdo);

        $apps = $pdo->query(
            'SELECT a.*,
                    (SELECT COUNT(*) FROM user_app_access ua JOIN users u ON u.id = ua.user_id
                     WHERE ua.app_id = a.id AND u.is_active = 1) AS user_count
             FROM ornate_apps a
             ORDER BY a.is_active DESC, a.id ASC'
        )->fetchAll();
        foreach ($apps as &$a) {
            $a['id'] = (int)$a['id'];
            $a['is_active'] = (int)$a['is_active'] === 1;
            $a['user_count'] = (int)$a['user_count'];
        }
        unset($a);

        $users = $pdo->query(
            "SELECT id, emp_code, full_name, avatar_url, department, designation, role, mobile, work_email
             FROM users
             WHERE is_active = 1 AND registration_status = 'APPROVED' AND role != 'ADMIN'
             ORDER BY (emp_code IS NULL OR emp_code = '') ASC, emp_code ASC, full_name ASC"
        )->fetchAll();
        foreach ($users as &$u) {
            $u['id'] = (int)$u['id'];
        }
        unset($u);

        $grants = $pdo->query('SELECT app_id, user_id, access_role, granted_at FROM user_app_access')->fetchAll();
        $accessMap = [];
        foreach ($grants as $g) {
            $aid = (string)(int)$g['app_id'];
            $uid = (string)(int)$g['user_id'];
            $accessMap[$aid][$uid] = [
                'access_role' => $g['access_role'] ?: 'USER',
                'granted_at'  => $g['granted_at'],
            ];
        }

        App::json([
            'ok'     => true,
            'apps'   => $apps,
            'users'  => $users,
            'access' => $accessMap,
        ]);
    }

    public static function createApp(): void
    {
        $actor = Auth::requireDirectorOrAdmin();
        $pdo = App::db();
        self::ensureTables($pdo);
        $data = App::body();

        $name = trim((string)($data['name'] ?? ''));
        $rawKey = trim((string)($data['app_key'] ?? ''));
        $appKey = strtolower(preg_replace('/[^a-zA-Z0-9_-]+/', '-', $rawKey !== '' ? $rawKey : $name));
        $appKey = trim($appKey, '-');
        $desc = trim((string)($data['description'] ?? ''));
        $url  = trim((string)($data['app_url'] ?? ''));
        $color = trim((string)($data['accent_color'] ?? '#FBBA00')) ?: '#FBBA00';

        if (strlen($name) < 2) {
            App::error('Please enter an app name (at least 2 characters).', 400);
        }
        if ($appKey === '') {
            App::error('Please enter a valid app key/slug.', 400);
        }
        if ($url !== '' && !preg_match('#^(https?://|/)#i', $url)) {
            App::error('App URL must start with https:// or /', 400);
        }

        $dup = $pdo->prepare('SELECT id FROM ornate_apps WHERE app_key = ? LIMIT 1');
        $dup->execute([$appKey]);
        if ($dup->fetch()) {
            App::error("An app with key '{$appKey}' already exists.", 409);
        }

        $pdo->prepare(
            'INSERT INTO ornate_apps (app_key, name, description, app_url, accent_color, is_active, created_by)
             VALUES (?, ?, ?, ?, ?, 1, ?)'
        )->execute([$appKey, $name, $desc !== '' ? $desc : null, $url !== '' ? $url : null, $color, $actor['id']]);
        $newId = (int)$pdo->lastInsertId();

        App::audit($actor['id'], 'APP_CREATED', 'STARK_APP', $newId, null, [
            'app_key' => $appKey, 'name' => $name, 'app_url' => $url,
        ]);
        App::json(['ok' => true, 'id' => $newId, 'message' => "{$name} added to Apps & Access."], 201);
    }

    public static function updateApp(int $id): void
    {
        $actor = Auth::requireDirectorOrAdmin();
        $pdo = App::db();
        self::ensureTables($pdo);
        $data = App::body();

        $stmt = $pdo->prepare('SELECT * FROM ornate_apps WHERE id = ? LIMIT 1');
        $stmt->execute([$id]);
        $before = $stmt->fetch();
        if (!$before) {
            App::error('App not found.', 404);
        }

        $name = trim((string)($data['name'] ?? $before['name']));
        $desc = array_key_exists('description', $data) ? trim((string)$data['description']) : (string)($before['description'] ?? '');
        $url  = array_key_exists('app_url', $data) ? trim((string)$data['app_url']) : (string)($before['app_url'] ?? '');
        $color = trim((string)($data['accent_color'] ?? ($before['accent_color'] ?? '#FBBA00'))) ?: '#FBBA00';
        $active = array_key_exists('is_active', $data) ? (!empty($data['is_active']) ? 1 : 0) : (int)$before['is_active'];

        if (strlen($name) < 2) {
            App::error('App name must be at least 2 characters.', 400);
        }
        if ($url !== '' && !preg_match('#^(https?://|/)#i', $url)) {
            App::error('App URL must start with https:// or /', 400);
        }

        $pdo->prepare(
            'UPDATE ornate_apps SET name = ?, description = ?, app_url = ?, accent_color = ?, is_active = ? WHERE id = ?'
        )->execute([$name, $desc !== '' ? $desc : null, $url !== '' ? $url : null, $color, $active, $id]);

        App::audit($actor['id'], 'APP_UPDATED', 'STARK_APP', $id, $before, [
            'name' => $name, 'app_url' => $url, 'is_active' => $active === 1,
        ]);
        App::json(['ok' => true, 'message' => "{$name} updated."]);
    }

    public static function deleteApp(int $id): void
    {
        $actor = Auth::requireDirectorOrAdmin();
        $pdo = App::db();
        self::ensureTables($pdo);

        $stmt = $pdo->prepare('SELECT * FROM ornate_apps WHERE id = ? LIMIT 1');
        $stmt->execute([$id]);
        $app = $stmt->fetch();
        if (!$app) {
            App::error('App not found.', 404);
        }

        $pdo->prepare('DELETE FROM ornate_apps WHERE id = ?')->execute([$id]);
        App::audit($actor['id'], 'APP_DELETED', 'STARK_APP', $id, $app, null);
        App::json(['ok' => true, 'message' => "{$app['name']} removed."]);
    }

    /**
     * Grant or revoke access for one or many users on a given app.
     */
    public static function setAccess(int $appId): void
    {
        $actor = Auth::requireDirectorOrAdmin();
        $pdo = App::db();
        self::ensureTables($pdo);
        $data = App::body();

        $aStmt = $pdo->prepare('SELECT * FROM ornate_apps WHERE id = ? LIMIT 1');
        $aStmt->execute([$appId]);
        $app = $aStmt->fetch();
        if (!$app) {
            App::error('App not found.', 404);
        }

        $granted = !empty($data['granted']);
        $role = strtoupper(trim((string)($data['access_role'] ?? 'USER')));
        if (!in_array($role, ['USER', 'ADMIN'], true)) {
            $role = 'USER';
        }

        $rawIds = is_array($data['user_ids'] ?? null)
            ? $data['user_ids']
            : (!empty($data['user_id']) ? [(int)$data['user_id']] : []);
        $ids = array_values(array_unique(array_filter(array_map('intval', $rawIds))));
        if (!$ids) {
            App::error('Select at least one employee.', 400);
        }

        // Check if legacy users.qs_role column exists for seamless StarkQuote sync
        $hasQsCol = false;
        if (strtolower((string)$app['app_key']) === 'quotestation') {
            try {
                $chk = $pdo->query("SHOW COLUMNS FROM users LIKE 'qs_role'");
                $hasQsCol = (bool)$chk->fetch();
            } catch (Throwable $_) {}
        }

        App::transaction(function (PDO $tx) use ($appId, $ids, $granted, $role, $actor, $hasQsCol): void {
            if ($granted) {
                $ins = $tx->prepare(
                    'INSERT INTO user_app_access (app_id, user_id, access_role, granted_by)
                     VALUES (?, ?, ?, ?)
                     ON DUPLICATE KEY UPDATE access_role = VALUES(access_role), granted_by = VALUES(granted_by)'
                );
                foreach ($ids as $uid) {
                    $ins->execute([$appId, $uid, $role, $actor['id']]);
                    if ($hasQsCol) {
                        $mappedRole = $role === 'ADMIN' ? 'DIRECTOR' : 'GIFTING_TEAM';
                        $mappedCost = $role === 'ADMIN' ? 1 : 0;
                        $tx->prepare('UPDATE users SET qs_role = ?, qs_can_view_costs = ? WHERE id = ?')
                            ->execute([$mappedRole, $mappedCost, $uid]);
                    }
                }
            } else {
                $del = $tx->prepare('DELETE FROM user_app_access WHERE app_id = ? AND user_id = ?');
                foreach ($ids as $uid) {
                    $del->execute([$appId, $uid]);
                    if ($hasQsCol) {
                        $tx->prepare("UPDATE users SET qs_role = 'NONE', qs_can_view_costs = 0 WHERE id = ?")->execute([$uid]);
                    }
                }
            }
        });

        App::audit($actor['id'], 'APP_ACCESS_UPDATED', 'STARK_APP', $appId, null, [
            'app_key' => $app['app_key'], 'granted' => $granted, 'access_role' => $role, 'user_ids' => $ids,
        ]);

        $verb = $granted ? 'Granted' : 'Revoked';
        App::json([
            'ok'      => true,
            'message' => count($ids) === 1
                ? "{$verb} {$app['name']} access."
                : "{$verb} {$app['name']} access for " . count($ids) . ' user(s).',
        ]);
    }
}
