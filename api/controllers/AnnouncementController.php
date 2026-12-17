<?php
declare(strict_types=1);

/**
 * AnnouncementController — Official Stark Notices & Circulars
 * - Published by Directors, System Admin, or HR staff (`Auth::requireNoticePublisher()`)
 * - Delivers In-App Alert + Web Push to EVERY matching active person
 * - Sends Official Stark Letterhead Email deduplicated per unique email inbox (using common greetings
 *   like "Dear Stark Team," so shared team addresses like webteam@starkindustries.demo receive 1 clean copy).
 */

final class AnnouncementController
{
    public static function listVisible(): void
    {
        $user = Auth::requireAuth();
        $isLeader = Auth::canPublishNotices($user);

        $rows = App::db()->query(
            'SELECT a.*, u.full_name AS author_name,
                    tu.full_name AS recipient_name, tu.department AS recipient_dept
             FROM announcements a
             LEFT JOIN users u ON u.id = a.created_by
             LEFT JOIN users tu ON a.audience_type = \'PERSON\' AND tu.id = CAST(a.audience_value AS UNSIGNED)
             ORDER BY a.created_at DESC, a.id DESC
             LIMIT 150'
        )->fetchAll();

        $visible = [];
        foreach ($rows as $r) {
            $r['id'] = (int)$r['id'];
            if (!$isLeader) {
                $audType = $r['audience_type'] ?? 'ALL';
                $audVal  = (string)($r['audience_value'] ?? '');
                if ($audType === 'PERSON' && (int)$audVal !== (int)$user['id']) {
                    continue;
                }
                if ($audType === 'DEPARTMENT' && strcasecmp($audVal, (string)$user['department']) !== 0) {
                    continue;
                }
                if ($audType === 'BATCH' && strcasecmp($audVal, (string)$user['saturday_batch']) !== 0) {
                    continue;
                }
            }
            $visible[] = $r;
        }

        $audienceOptions = ['departments' => [], 'people' => []];
        if ($isLeader) {
            $pRows = App::db()->query(
                "SELECT id, full_name, department, email, work_email, emp_code
                 FROM users
                 WHERE is_active = 1 AND registration_status = 'APPROVED' AND role != 'ADMIN'
                 ORDER BY full_name ASC"
            )->fetchAll();
            $depts = [];
            foreach ($pRows as $pr) {
                if (!empty($pr['department'])) $depts[$pr['department']] = true;
                $audienceOptions['people'][] = [
                    'id'         => (int)$pr['id'],
                    'full_name'  => $pr['full_name'],
                    'department' => $pr['department'],
                    'email'      => $pr['work_email'] ?: $pr['email'],
                ];
            }
            ksort($depts);
            $audienceOptions['departments'] = array_keys($depts);
        }

        App::json([
            'ok'               => true,
            'can_publish'      => $isLeader,
            'audience_options' => $audienceOptions,
            'notices'          => $visible,
        ]);
    }

    public static function create(): void
    {
        $actor = Auth::requireNoticePublisher();
        $data  = App::body();

        $category  = strtoupper(trim((string)($data['category'] ?? 'NOTICE')));
        $title     = trim((string)($data['title'] ?? ''));
        $body      = trim((string)($data['body'] ?? ''));
        $audType   = strtoupper(trim((string)($data['audience_type'] ?? 'ALL')));
        $audVal    = trim((string)($data['audience_value'] ?? ''));
        $refNo     = trim((string)($data['ref_no'] ?? ''));
        $sigName   = trim((string)($data['signatory_name'] ?? $actor['full_name']));
        $sigTitle  = trim((string)($data['signatory_title'] ?? ($actor['designation'] ?: $actor['role'])));
        $sendEmail = !array_key_exists('send_email', $data) || (bool)$data['send_email'];

        if (!in_array($category, ['NOTICE', 'CIRCULAR', 'POLICY', 'HOLIDAY', 'EVENT'], true)) {
            $category = 'NOTICE';
        }
        if (!in_array($audType, ['ALL', 'DEPARTMENT', 'PERSON', 'BATCH'], true)) {
            $audType = 'ALL';
        }
        if ($audType === 'ALL') {
            $audVal = '';
        }
        if (strlen($title) < 3) {
            App::error('Please enter a Notice subject / title.', 400);
        }
        if (strlen($body) < 5) {
            App::error('Please enter the Notice message body.', 400);
        }

        $pdo = App::db();
        if ($refNo === '') {
            $year = date('Y');
            $nextSeq = (int)$pdo->query('SELECT COALESCE(MAX(id), 0) + 1 FROM announcements')->fetchColumn();
            $prefix = substr($category, 0, 3);
            $refNo = sprintf('ORN/%s/%s/%03d', $prefix, $year, $nextSeq);
        }

        $stmt = $pdo->prepare(
            'INSERT INTO announcements (ref_no, category, title, body, audience_type, audience_value, signatory_name, signatory_title, created_by)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
        );
        $stmt->execute([
            $refNo,
            $category,
            $title,
            $body,
            $audType,
            $audVal !== '' ? $audVal : null,
            $sigName,
            $sigTitle,
            $actor['id'],
        ]);
        $noticeId = (int)$pdo->lastInsertId();

        // Determine target active users
        $sql = "SELECT id, full_name, work_email, email_opt_in, department, saturday_batch FROM users WHERE is_active = 1 AND registration_status = 'APPROVED'";
        $params = [];
        if ($audType === 'PERSON' && $audVal !== '') {
            $sql .= ' AND id = ?';
            $params[] = (int)$audVal;
        } elseif ($audType === 'DEPARTMENT' && $audVal !== '') {
            $sql .= ' AND department = ?';
            $params[] = $audVal;
        } elseif ($audType === 'BATCH' && $audVal !== '') {
            $sql .= ' AND saturday_batch = ?';
            $params[] = $audVal;
        }
        $uStmt = $pdo->prepare($sql);
        $uStmt->execute($params);
        $recipients = $uStmt->fetchAll();

        $allUserIds = array_map(fn($r) => (int)$r['id'], $recipients);
        $actionUrl = "#/notices/{$noticeId}";
        $singlePerson = ($audType === 'PERSON' && count($recipients) === 1) ? $recipients[0] : null;

        // 1. In-App Alert + Web Push to matching recipient(s)
        NotificationService::notifyUsers(
            $allUserIds,
            'ANNOUNCEMENT_PUBLISHED',
            "Official {$category}: {$title}",
            substr($body, 0, 220) . (strlen($body) > 220 ? '…' : ''),
            $actionUrl,
            false,
            true
        );

        // 2. Official Stark Letterhead Email — sent strictly to deduplicated Work Email inboxes
        $emailsSent = 0;
        $uniqueEmails = [];
        if ($sendEmail) {
            foreach ($recipients as $r) {
                $em = strtolower(trim((string)($r['work_email'] ?? '')));
                if ($em !== '' && (int)$r['email_opt_in'] === 1 && !isset($uniqueEmails[$em])) {
                    $uniqueEmails[$em] = trim((string)$r['work_email']);
                }
            }
        }
        $noticePayload = [
            'id'              => $noticeId,
            'ref_no'          => $refNo,
            'category'        => $category,
            'title'           => $title,
            'body'            => $body,
            'audience_type'   => $audType,
            'audience_value'  => $audVal,
            'recipient_name'  => $singlePerson['full_name'] ?? '',
            'recipient_dept'  => $singlePerson['department'] ?? '',
            'signatory_name'  => $sigName,
            'signatory_title' => $sigTitle,
            'date_formatted'  => date('d M Y'),
        ];
        foreach ($uniqueEmails as $origEmail) {
            if (Mailer::sendLetterhead($origEmail, $noticePayload, $actionUrl)) {
                $emailsSent++;
            }
        }
        if ($emailsSent > 0 && $allUserIds) {
            $ph = implode(',', array_fill(0, count($allUserIds), '?'));
            $pdo->prepare("UPDATE notifications SET email_sent = 1 WHERE event_type = 'ANNOUNCEMENT_PUBLISHED' AND action_url = ? AND user_id IN ({$ph})")
                ->execute(array_merge([$actionUrl], $allUserIds));
        }

        App::audit($actor['id'], 'ANNOUNCEMENT_PUBLISHED', 'ANNOUNCEMENT', $noticeId, null, [
            'ref_no' => $refNo, 'category' => $category, 'title' => $title, 'audience' => $audType . ($audVal ? ":{$audVal}" : ''),
        ]);

        App::json([
            'ok'          => true,
            'id'          => $noticeId,
            'ref_no'      => $refNo,
            'recipients'  => count($allUserIds),
            'emails_sent' => $emailsSent,
            'message'     => "Notice published & sent ({$refNo}).",
        ], 201);
    }

    public static function update(int $id): void
    {
        $actor = Auth::requireNoticePublisher();
        $pdo = App::db();
        $stmt = $pdo->prepare('SELECT * FROM announcements WHERE id = ? LIMIT 1');
        $stmt->execute([$id]);
        $row = $stmt->fetch();
        if (!$row) {
            App::error('Notice not found.', 404);
        }
        if (!in_array($actor['role'], ['DIRECTOR', 'ADMIN'], true) && (int)$row['created_by'] !== $actor['id']) {
            App::error('Only Directors, Admin, or the author can edit this notice.', 403);
        }
        $data = App::body();
        $title = trim((string)($data['title'] ?? ''));
        $body  = trim((string)($data['body'] ?? ''));
        if (strlen($title) < 3 || strlen($body) < 5) {
            App::error('Subject and notice message are required.', 400);
        }
        $sigName  = trim((string)($data['signatory_name'] ?? $row['signatory_name']));
        $sigTitle = trim((string)($data['signatory_title'] ?? $row['signatory_title']));
        $pdo->prepare('UPDATE announcements SET title = ?, body = ?, signatory_name = ?, signatory_title = ? WHERE id = ?')
            ->execute([$title, $body, $sigName, $sigTitle, $id]);

        $note = trim((string)($data['change_note'] ?? '')) ?: "Edited {$row['ref_no']}: {$title}";
        App::audit($actor['id'], 'ANNOUNCEMENT_UPDATED', 'ANNOUNCEMENT', $id, [
            'title' => $row['title'], 'body' => $row['body'],
            'signatory_name' => $row['signatory_name'], 'signatory_title' => $row['signatory_title'],
        ], [
            'title' => $title, 'body' => $body,
            'signatory_name' => $sigName, 'signatory_title' => $sigTitle,
        ], $note);

        if (!empty($data['re_notify'])) {
            $users = $pdo->query("SELECT id FROM users WHERE is_active = 1 AND registration_status = 'APPROVED'")->fetchAll();
            $uids = array_map(fn($u) => (int)$u['id'], $users);
            if ($uids) {
                NotificationService::notifyUsers($uids, 'ANNOUNCEMENT_PUBLISHED', "Updated Notice: {$title}", mb_substr($body, 0, 180), "#/notices/{$id}", false, false);
            }
        }
        App::json(['ok' => true, 'message' => "Official notice {$row['ref_no']} updated."]);
    }

    public static function delete(int $id): void
    {
        $actor = Auth::requireNoticePublisher();
        $stmt = App::db()->prepare('SELECT * FROM announcements WHERE id = ? LIMIT 1');
        $stmt->execute([$id]);
        $row = $stmt->fetch();
        if (!$row) {
            App::error('Notice not found.', 404);
        }
        if (!in_array($actor['role'], ['DIRECTOR', 'ADMIN'], true) && (int)$row['created_by'] !== $actor['id']) {
            App::error('Only Directors, Admin, or the author can delete this notice.', 403);
        }
        App::db()->prepare('DELETE FROM announcements WHERE id = ?')->execute([$id]);
        App::audit($actor['id'], 'ANNOUNCEMENT_DELETED', 'ANNOUNCEMENT', $id, $row, null);
        App::json(['ok' => true, 'message' => 'Official notice removed.']);
    }
}
