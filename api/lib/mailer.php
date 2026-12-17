<?php
declare(strict_types=1);

/**
 * Zero-Dependency PHP 8 SMTP Client + Dual Stark Email Templates:
 * 1. PERSONAL Template: Explicitly addresses a specific individual ("Attn: Full Name" + "Dear Full Name,")
 *    so teams sharing a common email inbox (e.g. webteam@starkindustries.demo) immediately know who the email is for.
 * 2. OFFICIAL LETTERHEAD Template: Used for Broadcast Notices & Announcements with collective greetings
 *    ("Dear Stark Team," / "Dear <Department> Team,") and deduplicated per unique email inbox.
 * Logs every rendered email to `email_logs` for auditing and in-app Outbox preview.
 */

final class Mailer
{
    public static function resolvedMailConfig(): array
    {
        $fileCfg = App::config()['mail'] ?? [];
        $s = [];
        try {
            $stmt = App::db()->query('SELECT * FROM company_settings WHERE id = 1 LIMIT 1');
            $s = $stmt->fetch() ?: [];
        } catch (Throwable $_) {}

        $pushEnabled = array_key_exists('email_push_enabled', $s)
            ? ((int)$s['email_push_enabled'] === 1)
            : (bool)($fileCfg['enabled'] ?? true);

        $host = trim((string)(!empty($s['smtp_host']) ? $s['smtp_host'] : ($fileCfg['host'] ?? '')));
        $user = trim((string)(!empty($s['smtp_username']) ? $s['smtp_username'] : ($fileCfg['username'] ?? '')));
        $pass = (string)(!empty($s['smtp_password']) ? $s['smtp_password'] : ($fileCfg['password'] ?? ''));
        $hasValidPass = $pass !== '' && $pass !== 'CHANGE_ME_SMTP_PASSWORD';

        return [
            'email_push_enabled' => $pushEnabled,
            'smtp_ready'         => $pushEnabled && $host !== '' && $user !== '' && $hasValidPass,
            'host'               => $host,
            'port'               => (int)(!empty($s['smtp_port']) ? $s['smtp_port'] : ($fileCfg['port'] ?? 465)),
            'encryption'         => strtolower((string)(!empty($s['smtp_encryption']) ? $s['smtp_encryption'] : ($fileCfg['encryption'] ?? 'ssl'))),
            'username'           => $user,
            'password'           => $hasValidPass ? $pass : '',
            'from_email'         => (string)(!empty($s['smtp_from_email']) ? $s['smtp_from_email'] : ($fileCfg['from_email'] ?? 'hr@starkindustries.demo')),
            'from_name'          => (string)(!empty($s['smtp_from_name']) ? $s['smtp_from_name'] : ($fileCfg['from_name'] ?? 'Stark Industries Pvt. Ltd.')),
        ];
    }

    /**
     * Send an Individual / Personal notification or approval email.
     * Explicitly tags the individual's full name in both Subject and Attention header for shared team inboxes.
     */
    public static function sendPersonal(
        string $toEmail,
        string $personName,
        string $personMeta,
        string $headline,
        string $bodyText,
        string $ctaUrl = '#/dashboard',
        string $eventType = 'ALERT'
    ): bool {
        $toEmail = trim($toEmail);
        if ($toEmail === '') {
            return false;
        }
        $cfg = self::resolvedMailConfig();
        if (!$cfg['email_push_enabled']) {
            return false;
        }

        $subject = "[AvengersAssemble] {$headline} — Attn: {$personName}";
        $bodyHtml = nl2br(htmlspecialchars($bodyText, ENT_QUOTES, 'UTF-8'));
        $html = self::renderPersonalTemplate($personName, $personMeta, $headline, $bodyHtml, $ctaUrl, 'Open AvengersAssemble');
        $plain = "ATTN: {$personName}" . ($personMeta ? " ({$personMeta})" : '') . "\n\nDear {$personName},\n\n{$headline}\n{$bodyText}\n\nRegards,\nAvengersAssemble — Stark Industries Pvt. Ltd.";

        return self::dispatchAndLog('PERSONAL', $cfg, $toEmail, $personName, "Individual · {$personName}", $subject, $html, $plain, $eventType);
    }

    /**
     * Legacy helper kept compatible with sendPersonal.
     */
    public static function send(string $toEmail, string $toName, string $subject, string $headline, string $bodyHtml, string $ctaUrl = '', string $ctaLabel = 'Open AvengersAssemble'): bool
    {
        $cfg = self::resolvedMailConfig();
        if (!$cfg['email_push_enabled'] || trim($toEmail) === '') {
            return false;
        }
        $html = self::renderPersonalTemplate($toName ?: 'Team Member', '', $headline, $bodyHtml, $ctaUrl, $ctaLabel);
        $plain = trim(strip_tags(str_replace(['<br>', '<br/>', '</p>'], "\n", "Dear {$toName},\n\n{$headline}\n\n{$bodyHtml}")));
        return self::dispatchAndLog('PERSONAL', $cfg, $toEmail, $toName, "Individual · {$toName}", $subject, $html, $plain, 'CUSTOM');
    }

    /**
     * Send an Official Stark Letterhead Notice / Circular email (common greeting, deduplicated per email inbox).
     */
    public static function sendLetterhead(string $toEmail, array $notice, string $ctaUrl = '#/notices'): bool
    {
        $toEmail = trim($toEmail);
        if ($toEmail === '') {
            return false;
        }
        $cfg = self::resolvedMailConfig();
        if (!$cfg['email_push_enabled']) {
            return false;
        }

        $cat = strtoupper((string)($notice['category'] ?? 'NOTICE'));
        $ref = (string)($notice['ref_no'] ?? 'SI/CIR/' . date('Y') . '/001');
        $title = (string)($notice['title'] ?? 'Official Notice');
        $audType = strtoupper((string)($notice['audience_type'] ?? 'ALL'));
        $personName = (string)($notice['recipient_name'] ?? '');
        $personDept = (string)($notice['recipient_dept'] ?? '');
        $audLabel = self::audienceLabel($audType, $notice['audience_value'] ?? '', $personName, $personDept);
        $greeting = self::commonGreeting($audType, $notice['audience_value'] ?? '', $personName);

        $attnSuffix = ($audType === 'PERSON' && $personName !== '') ? " — Attn: {$personName}" : '';
        $subject = "[Stark Official {$cat}] {$title} ({$ref}){$attnSuffix}";
        $html = self::renderLetterheadTemplate($notice, $ctaUrl);
        $plain = "STARK INDUSTRIES PVT. LTD.\nRef: {$ref} | Date: " . ($notice['date_formatted'] ?? date('d M Y')) . "\nTo: {$audLabel}\nSubject: {$title}\n\n{$greeting}\n\n" . ($notice['body'] ?? '') . "\n\nFor Stark Industries Pvt. Ltd.\n" . ($notice['signatory_name'] ?? 'Management') . "\n" . ($notice['signatory_title'] ?? '');

        return self::dispatchAndLog('LETTERHEAD', $cfg, $toEmail, $audLabel, ($audType === 'PERSON' ? "Individual · {$personName}" : "Broadcast · {$audLabel}"), $subject, $html, $plain, 'ANNOUNCEMENT_PUBLISHED');
    }

    public static function resendLogEntry(int $id): array
    {
        $cfg = self::resolvedMailConfig();
        if (empty($cfg['smtp_ready'])) {
            return ['ok' => false, 'error' => 'Enter your SMTP Password above and click Save Mail Settings first.'];
        }

        $stmt = App::db()->prepare('SELECT * FROM email_logs WHERE id = ? LIMIT 1');
        $stmt->execute([$id]);
        $row = $stmt->fetch();
        if (!$row) {
            return ['ok' => false, 'error' => 'Email log entry not found.'];
        }

        $plain = trim(strip_tags(str_replace(['<br>', '<br/>', '</p>', '</div>'], "\n", (string)$row['rendered_html'])));
        try {
            $ok = self::sendSmtp($cfg, (string)$row['to_email'], (string)($row['to_name'] ?? ''), (string)$row['subject'], (string)$row['rendered_html'], $plain);
            App::db()->prepare('UPDATE email_logs SET status = ? WHERE id = ?')->execute([$ok ? 'SENT' : 'FAILED', $id]);
            if (!$ok) {
                return ['ok' => false, 'error' => 'SMTP server rejected the email. Check host, port, username, and password.'];
            }
            return ['ok' => true, 'message' => 'Delivered live via SMTP to ' . $row['to_email'] . '!'];
        } catch (Throwable $e) {
            App::db()->prepare('UPDATE email_logs SET status = ? WHERE id = ?')->execute(['FAILED', $id]);
            return ['ok' => false, 'error' => 'SMTP error: ' . $e->getMessage()];
        }
    }

    public static function audienceLabel(string $type, ?string $val, string $personName = '', string $personDept = ''): string
    {
        $t = strtoupper($type);
        if ($t === 'PERSON') {
            $label = $personName !== '' ? $personName : ($val ?: 'Team Member');
            return $personDept !== '' ? "{$label} ({$personDept}) — Stark Industries Pvt. Ltd." : "{$label} — Stark Industries Pvt. Ltd.";
        }
        if ($t === 'DEPARTMENT' && $val) return "{$val} Department — Stark Industries Pvt. Ltd.";
        if ($t === 'BATCH' && $val) {
            $b = $val === 'BATCH_A' ? 'Saturday Batch A (1st & 3rd Sat Off)' : ($val === 'BATCH_B' ? 'Saturday Batch B (2nd & 4th Sat Off)' : $val);
            return "{$b} Team — Stark Industries Pvt. Ltd.";
        }
        return 'All Team Members — Stark Industries Pvt. Ltd.';
    }

    public static function commonGreeting(string $type, ?string $val, string $personName = ''): string
    {
        $t = strtoupper($type);
        if ($t === 'PERSON') return 'Dear ' . ($personName !== '' ? $personName : ($val ?: 'Team Member')) . ',';
        if ($t === 'DEPARTMENT' && $val) return "Dear {$val} Team,";
        if ($t === 'BATCH' && $val) {
            $b = $val === 'BATCH_A' ? 'Batch A' : ($val === 'BATCH_B' ? 'Batch B' : $val);
            return "Dear {$b} Team,";
        }
        return 'Dear Stark Team,';
    }

    public static function renderPersonalTemplate(string $personName, string $personMeta, string $headline, string $bodyHtml, string $ctaUrl, string $ctaLabel): string
    {
        $appUrl = rtrim(App::config()['app_url'] ?? 'https://avengers.starkindustries.demo', '/');
        $fullCta = $ctaUrl !== '' ? (str_starts_with($ctaUrl, 'http') ? $ctaUrl : $appUrl . '/' . ltrim($ctaUrl, '/')) : $appUrl;
        $safeName = htmlspecialchars($personName, ENT_QUOTES, 'UTF-8');
        $safeMeta = htmlspecialchars($personMeta, ENT_QUOTES, 'UTF-8');
        $safeHeadline = htmlspecialchars($headline, ENT_QUOTES, 'UTF-8');
        $safeCtaLabel = htmlspecialchars($ctaLabel, ENT_QUOTES, 'UTF-8');
        $safeUrl = htmlspecialchars($fullCta, ENT_QUOTES, 'UTF-8');
        $metaSpan = $safeMeta !== '' ? " &middot; <span style=\"color:#6C727F;font-weight:500;\">{$safeMeta}</span>" : '';

        return <<<HTML
<!DOCTYPE html>
<html lang="en">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:24px 12px;background:#E9EEF5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Arial,sans-serif;color:#141518;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:580px;margin:0 auto;background:#FFFFFF;border-radius:16px;overflow:hidden;box-shadow:0 10px 28px rgba(15,23,42,0.08);">
    <tr>
      <td style="padding:0;height:5px;background:linear-gradient(90deg,#141518 0%,#141518 35%,#F2AE00 35%,#F2AE00 100%);"></td>
    </tr>
    <tr>
      <td style="padding:20px 28px;border-bottom:1px solid #EAEEF4;background:#F8FAFC;">
        <span style="font-size:20px;font-weight:800;letter-spacing:0.16em;color:#141518;">STARK</span>
        <span style="display:inline-block;margin-left:10px;padding:3px 9px;background:#FEF3C7;color:#925E00;font-size:10px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;border-radius:999px;">AvengersAssemble</span>
      </td>
    </tr>
    <tr>
      <td style="padding:10px 28px;background:#F1F5F9;border-bottom:1px solid #E2E8F0;font-size:12px;font-weight:700;color:#141518;">
        ATTN: {$safeName}{$metaSpan}
      </td>
    </tr>
    <tr>
      <td style="padding:26px 28px;">
        <p style="margin:0 0 14px;font-size:15px;font-weight:600;color:#141518;">Dear {$safeName},</p>
        <h2 style="margin:0 0 12px;font-size:18px;font-weight:700;color:#141518;">{$safeHeadline}</h2>
        <div style="font-size:14.5px;line-height:1.65;color:#343740;">{$bodyHtml}</div>
        <div style="margin-top:24px;">
          <a href="{$safeUrl}" style="display:inline-block;padding:11px 22px;background:#F2AE00;color:#141518;font-size:13px;font-weight:700;text-decoration:none;border-radius:999px;">{$safeCtaLabel} &rarr;</a>
        </div>
        <p style="margin:24px 0 0;font-size:13.5px;line-height:1.55;color:#525866;">
          Warm regards,<br>
          <strong style="color:#141518;">AvengersAssemble &mdash; HR &amp; Management</strong><br>
          Stark Industries Pvt. Ltd.
        </p>
      </td>
    </tr>
    <tr>
      <td style="padding:14px 28px;border-top:1px solid #EAEEF4;background:#F8FAFC;font-size:11.5px;color:#6C727F;">
        Personal notification intended for <strong>{$safeName}</strong> &bull; Stark Industries Pvt. Ltd., NY.
      </td>
    </tr>
  </table>
</body>
</html>
HTML;
    }

    public static function renderLetterheadTemplate(array $notice, string $ctaUrl = '#/notices'): string
    {
        $appUrl = rtrim(App::config()['app_url'] ?? 'https://avengers.starkindustries.demo', '/');
        $fullCta = $ctaUrl !== '' ? (str_starts_with($ctaUrl, 'http') ? $ctaUrl : $appUrl . '/' . ltrim($ctaUrl, '/')) : $appUrl;

        $ref       = htmlspecialchars((string)($notice['ref_no'] ?? 'SI/CIR/' . date('Y') . '/001'), ENT_QUOTES, 'UTF-8');
        $cat       = htmlspecialchars(strtoupper((string)($notice['category'] ?? 'NOTICE')), ENT_QUOTES, 'UTF-8');
        $dateStr   = htmlspecialchars((string)($notice['date_formatted'] ?? date('d M Y')), ENT_QUOTES, 'UTF-8');
        $title     = htmlspecialchars((string)($notice['title'] ?? ''), ENT_QUOTES, 'UTF-8');
        $bodyHtml  = nl2br(htmlspecialchars((string)($notice['body'] ?? ''), ENT_QUOTES, 'UTF-8'));
        $audLabel  = htmlspecialchars(self::audienceLabel((string)($notice['audience_type'] ?? 'ALL'), $notice['audience_value'] ?? null, (string)($notice['recipient_name'] ?? ''), (string)($notice['recipient_dept'] ?? '')), ENT_QUOTES, 'UTF-8');
        $greeting  = htmlspecialchars(self::commonGreeting((string)($notice['audience_type'] ?? 'ALL'), $notice['audience_value'] ?? null, (string)($notice['recipient_name'] ?? '')), ENT_QUOTES, 'UTF-8');
        $sigName   = htmlspecialchars((string)($notice['signatory_name'] ?? 'Management'), ENT_QUOTES, 'UTF-8');
        $sigTitle  = htmlspecialchars((string)($notice['signatory_title'] ?? 'Stark Industries Pvt. Ltd.'), ENT_QUOTES, 'UTF-8');
        $safeUrl   = htmlspecialchars($fullCta, ENT_QUOTES, 'UTF-8');

        return <<<HTML
<!DOCTYPE html>
<html lang="en">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:28px 12px;background:#E5EBF3;font-family:'Georgia','Times New Roman',serif;color:#141518;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:660px;margin:0 auto;background:#FFFFFF;border:1px solid #D5DCE6;box-shadow:0 16px 40px rgba(15,23,42,0.10);">
    <tr>
      <td style="padding:0;height:7px;background:linear-gradient(90deg,#141518 0%,#141518 68%,#F2AE00 68%,#F2AE00 100%);"></td>
    </tr>
    <tr>
      <td style="padding:28px 36px 20px;border-bottom:2px solid #141518;">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
          <tr>
            <td valign="top" style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Arial,sans-serif;">
              <div style="font-size:26px;font-weight:900;letter-spacing:0.20em;color:#141518;">STARK</div>
              <div style="font-size:11px;font-weight:700;letter-spacing:0.09em;color:#525866;margin-top:3px;text-transform:uppercase;">Stark Industries Pvt. Ltd.</div>
              <div style="font-size:11px;color:#6C727F;margin-top:2px;">R&amp;D Labs &bull; Aerospace &bull; Clean Energy &amp; Tech</div>
            </td>
            <td valign="top" align="right" style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Arial,sans-serif;font-size:11.5px;line-height:1.5;color:#525866;">
              <strong style="color:#141518;">Corporate Office</strong><br>
              Midtown, New York, NY 10166<br>
              www.starkindustries.demo
            </td>
          </tr>
        </table>
      </td>
    </tr>
    <tr>
      <td style="padding:12px 36px;background:#F8FAFC;border-bottom:1px solid #E2E8F0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Arial,sans-serif;font-size:12px;color:#343740;">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
          <tr>
            <td><strong>Ref No:</strong> {$ref}</td>
            <td align="center"><span style="display:inline-block;padding:3px 11px;background:#F2AE00;color:#141518;font-size:10.5px;font-weight:800;letter-spacing:0.12em;text-transform:uppercase;border-radius:3px;">OFFICIAL {$cat}</span></td>
            <td align="right"><strong>Date:</strong> {$dateStr}</td>
          </tr>
        </table>
      </td>
    </tr>
    <tr>
      <td style="padding:30px 36px 34px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Arial,sans-serif;">
        <div style="font-size:13px;color:#525866;margin-bottom:16px;">
          <strong style="color:#141518;">To:</strong> {$audLabel}
        </div>
        <div style="padding:11px 15px;background:#F8FAFC;border-left:4px solid #F2AE00;margin-bottom:20px;">
          <div style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.06em;color:#825100;">Subject</div>
          <div style="font-size:16.5px;font-weight:700;color:#141518;margin-top:2px;">{$title}</div>
        </div>
        <p style="margin:0 0 14px;font-size:14.5px;font-weight:600;color:#141518;">{$greeting}</p>
        <div style="font-size:14.5px;line-height:1.72;color:#262930;">{$bodyHtml}</div>

        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin-top:34px;padding-top:20px;border-top:1px solid #E5E9F0;">
          <tr>
            <td valign="bottom">
              <div style="font-size:12px;color:#6C727F;margin-bottom:18px;">For <strong style="color:#141518;">Stark Industries Pvt. Ltd.</strong></div>
              <div style="width:140px;height:1px;background:#141518;margin-bottom:6px;"></div>
              <div style="font-size:14px;font-weight:700;color:#141518;">{$sigName}</div>
              <div style="font-size:12.5px;color:#525866;">{$sigTitle}</div>
            </td>
            <td valign="bottom" align="right">
              <a href="{$safeUrl}" style="display:inline-block;padding:10px 20px;background:#141518;color:#FFFFFF;font-size:12px;font-weight:700;text-decoration:none;border-radius:999px;">View on AvengersAssemble &rarr;</a>
            </td>
          </tr>
        </table>
      </td>
    </tr>
    <tr>
      <td style="padding:13px 36px;background:#141518;color:#B8C0CC;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Arial,sans-serif;font-size:11px;text-align:center;letter-spacing:0.03em;">
        STARK INDUSTRIES PVT. LTD. &bull; MIDTOWN, NY &bull; WWW.STARKINDUSTRIES.DEMO &bull; OFFICIAL INTERNAL CIRCULAR
      </td>
    </tr>
  </table>
</body>
</html>
HTML;
    }

    private static function dispatchAndLog(
        string $kind,
        array $cfg,
        string $toEmail,
        string $toName,
        string $recipientLabel,
        string $subject,
        string $html,
        string $plain,
        string $eventType
    ): bool {
        $status = 'QUEUED_PREVIEW';
        $ok = false;

        if (!empty($cfg['smtp_ready'])) {
            try {
                $ok = self::sendSmtp($cfg, $toEmail, $toName, $subject, $html, $plain);
                $status = $ok ? 'SENT' : 'FAILED';
            } catch (Throwable $e) {
                error_log('[Stark Mailer] SMTP error to ' . $toEmail . ': ' . $e->getMessage());
                $status = 'FAILED';
            }
        } elseif (function_exists('mail')) {
            // Automatic zero-config fallback on Linux cPanel via built-in Exim mail()
            $fromEmail = $cfg['from_email'] ?: 'hr@starkindustries.demo';
            $fromName  = '=?UTF-8?B?' . base64_encode($cfg['from_name'] ?: 'Stark Industries Pvt. Ltd.') . '?=';
            $encSubj   = '=?UTF-8?B?' . base64_encode($subject) . '?=';
            $headers   = implode("\r\n", [
                "From: {$fromName} <{$fromEmail}>",
                "Reply-To: {$fromEmail}",
                'MIME-Version: 1.0',
                'Content-Type: text/html; charset=UTF-8',
                'Content-Transfer-Encoding: base64',
            ]);
            $ok = @mail($toEmail, $encSubj, chunk_split(base64_encode($html)), $headers);
            $status = $ok ? 'SENT' : 'QUEUED_PREVIEW';
        }

        try {
            App::db()->prepare(
                'INSERT INTO email_logs (template_kind, to_email, to_name, recipient_label, subject, rendered_html, status, event_type)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
            )->execute([$kind, $toEmail, $toName, $recipientLabel, $subject, $html, $status, $eventType]);
        } catch (Throwable $_) {
            // Graceful no-op if email_logs migration hasn't been run yet
        }

        return $ok;
    }

    private static function sendSmtp(array $cfg, string $toEmail, string $toName, string $subject, string $html, string $plain): bool
    {
        $host = $cfg['host'] ?? '';
        $port = (int)($cfg['port'] ?? 465);
        $enc  = strtolower($cfg['encryption'] ?? 'ssl');
        $user = $cfg['username'] ?? '';
        $pass = $cfg['password'] ?? '';
        $fromEmail = $cfg['from_email'] ?? $user;
        $fromName  = $cfg['from_name'] ?? 'Stark Industries Pvt. Ltd.';

        $remote = ($enc === 'ssl' ? 'ssl://' : '') . $host . ':' . $port;
        $ctx = stream_context_create(['ssl' => ['verify_peer' => true, 'verify_peer_name' => true]]);
        $fp = @stream_socket_client($remote, $errno, $errstr, 12, STREAM_CLIENT_CONNECT, $ctx);
        if (!$fp) {
            throw new RuntimeException("SMTP connect failed: {$errstr} ({$errno})");
        }
        stream_set_timeout($fp, 12);

        $read = function () use ($fp): string {
            $resp = '';
            while (($line = fgets($fp, 515)) !== false) {
                $resp .= $line;
                if (isset($line[3]) && $line[3] === ' ') {
                    break;
                }
            }
            return $resp;
        };

        $cmd = function (string $c, int $expectedCode) use ($fp, $read): void {
            fwrite($fp, $c . "\r\n");
            $resp = $read();
            if ((int)substr($resp, 0, 3) !== $expectedCode) {
                throw new RuntimeException("SMTP error on [{$c}]: {$resp}");
            }
        };

        $banner = $read();
        if ((int)substr($banner, 0, 3) !== 220) {
            fclose($fp);
            throw new RuntimeException("Invalid SMTP banner: {$banner}");
        }

        $ehloHost = $_SERVER['SERVER_NAME'] ?? 'starkindustries.demo';
        $cmd("EHLO {$ehloHost}", 250);

        if ($enc === 'tls') {
            $cmd('STARTTLS', 220);
            if (!stream_socket_enable_crypto($fp, true, STREAM_CRYPTO_METHOD_TLS_CLIENT)) {
                fclose($fp);
                throw new RuntimeException('STARTTLS negotiation failed.');
            }
            $cmd("EHLO {$ehloHost}", 250);
        }

        if ($user !== '') {
            $cmd('AUTH LOGIN', 334);
            $cmd(base64_encode($user), 334);
            $cmd(base64_encode($pass), 235);
        }

        $cmd("MAIL FROM:<{$fromEmail}>", 250);
        $cmd("RCPT TO:<{$toEmail}>", 250);
        $cmd('DATA', 354);

        $boundary = 'orn_' . bin2hex(random_bytes(12));
        $encodedSubj = '=?UTF-8?B?' . base64_encode($subject) . '?=';
        $safeFrom = str_replace(["\r", "\n"], '', $fromName);
        $safeTo   = str_replace(["\r", "\n"], '', $toName ?: $toEmail);

        $headers = [
            "Date: " . date('r'),
            "From: {$safeFrom} <{$fromEmail}>",
            "To: {$safeTo} <{$toEmail}>",
            "Subject: {$encodedSubj}",
            "MIME-Version: 1.0",
            "Content-Type: multipart/alternative; boundary=\"{$boundary}\"",
        ];

        $message = implode("\r\n", $headers) . "\r\n\r\n"
            . "--{$boundary}\r\n"
            . "Content-Type: text/plain; charset=UTF-8\r\n"
            . "Content-Transfer-Encoding: base64\r\n\r\n"
            . chunk_split(base64_encode($plain)) . "\r\n"
            . "--{$boundary}\r\n"
            . "Content-Type: text/html; charset=UTF-8\r\n"
            . "Content-Transfer-Encoding: base64\r\n\r\n"
            . chunk_split(base64_encode($html)) . "\r\n"
            . "--{$boundary}--\r\n.";

        $cmd($message, 250);
        fwrite($fp, "QUIT\r\n");
        fclose($fp);
        return true;
    }
}
