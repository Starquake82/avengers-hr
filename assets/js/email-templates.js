/**
 * Stark Industries Pvt. Ltd. — Official Letterhead & Personal Email Templates
 * Shared between:
 *  - In-app Official Letterhead Viewer & Print/PDF (#/notices/:id)
 *  - Demo Outbox & Live Email HTML Preview Modal
 *  - Mirrors api/lib/mailer.php 1:1
 */

import { esc, fmtDate } from './ui.js';

export function canUserPublishNotices(user) {
  if (!user) return false;
  if (['DIRECTOR', 'ADMIN'].includes(user.role)) return true;
  if (user.can_post_notices || user.can_publish_notices) return true;
  return /\bhr\b/i.test(String(user.department || ''));
}

export function noticeAudienceLabel(type = 'ALL', val = '', personName = '', personDept = '') {
  const t = String(type || 'ALL').toUpperCase();
  if (t === 'PERSON') {
    const label = personName || val || 'Team Member';
    return personDept ? `${label} (${personDept}) — Stark Industries Pvt. Ltd.` : `${label} — Stark Industries Pvt. Ltd.`;
  }
  if (t === 'DEPARTMENT' && val) return `${val} Department — Stark Industries Pvt. Ltd.`;
  if (t === 'BATCH' && val) {
    const b = val === 'BATCH_A'
      ? 'Saturday Batch A (1st & 3rd Sat Off)'
      : val === 'BATCH_B'
        ? 'Saturday Batch B (2nd & 4th Sat Off)'
        : val;
    return `${b} Team — Stark Industries Pvt. Ltd.`;
  }
  return 'All Team Members — Stark Industries Pvt. Ltd.';
}

export function noticeAudienceShort(type = 'ALL', val = '', personName = '') {
  const t = String(type || 'ALL').toUpperCase();
  if (t === 'PERSON') return personName || 'Individual';
  if (t === 'DEPARTMENT' && val) return `${val}`;
  if (t === 'BATCH' && val) return val === 'BATCH_A' ? 'Batch A' : val === 'BATCH_B' ? 'Batch B' : val;
  return 'All Team';
}

export function noticeCommonGreeting(type = 'ALL', val = '', personName = '') {
  const t = String(type || 'ALL').toUpperCase();
  if (t === 'PERSON') return `Dear ${personName || val || 'Team Member'},`;
  if (t === 'DEPARTMENT' && val) return `Dear ${val} Team,`;
  if (t === 'BATCH' && val) {
    const b = val === 'BATCH_A' ? 'Batch A' : val === 'BATCH_B' ? 'Batch B' : val;
    return `Dear ${b} Team,`;
  }
  return 'Dear Stark Team,';
}

/**
 * Renders the Stark Official Letterhead A4 sheet (used on #/notices/:id & print/PDF view).
 * Matches the official Stark Industries Pvt. Ltd. letterhead:
 * - Top-left: STARK wordmark | Top-right: Company name & corporate address
 * - Meta row (Ref No | OFFICIAL NOTICE/CIRCULAR | Date) above Stark Gold rule
 * - Subject callout strip with left gold accent bar
 * - Bottom-left: Digital TeamSync stamp | Bottom-right: Signatory block
 * - Bottom: Clean Stark Gold footer rule
 */
export function renderLetterheadPaperHtml(notice, { inEmail = false, actionUrl = '#/notices' } = {}) {
  const ref = esc(notice.ref_no || 'SI/CIR/2026/001');
  const cat = esc(String(notice.category || 'NOTICE').toUpperCase());
  const dateStr = esc(notice.date_formatted || fmtDate(notice.created_at));
  const title = esc(notice.title || '');
  const bodyHtml = esc(notice.body || '').replace(/\n/g, '<br>');
  const audLabel = esc(noticeAudienceLabel(notice.audience_type, notice.audience_value, notice.recipient_name, notice.recipient_dept));
  const greeting = esc(noticeCommonGreeting(notice.audience_type, notice.audience_value, notice.recipient_name));
  const sigName = esc(notice.signatory_name || 'Management');
  const sigTitle = esc(notice.signatory_title || 'Stark Industries Pvt. Ltd.');

  if (inEmail) {
    return `
      <div class="ornate-letterhead" style="max-width:680px;margin:0 auto;background:#FFFFFF;color:#141518;border:1px solid #D5DCE6;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Arial,sans-serif;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="padding:26px 34px 16px;">
          <tr>
            <td valign="top" style="font-size:22px;font-weight:900;letter-spacing:0.18em;color:#141518;">STARK</td>
            <td valign="top" align="right" style="line-height:1.45;">
              <div style="font-size:12px;font-weight:700;color:#141518;">Stark Industries Pvt. Ltd.</div>
              <div style="font-size:10.5px;color:#6B7280;">Stark Tower, 200 Park Avenue, Midtown, NY 10166.</div>
            </td>
          </tr>
        </table>
        <div style="padding:0 34px 28px;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="font-size:11.5px;color:#4B5563;padding-bottom:10px;margin-bottom:22px;border-bottom:2px solid #FBBA00;">
            <tr>
              <td align="left"><strong style="color:#141518;">Ref No:</strong> ${ref}</td>
              <td align="center" style="font-size:10.5px;font-weight:800;letter-spacing:0.12em;color:#9A6700;text-transform:uppercase;">OFFICIAL ${cat}</td>
              <td align="right"><strong style="color:#141518;">Date:</strong> ${dateStr}</td>
            </tr>
          </table>
          <div style="font-size:13px;color:#4B5563;margin-bottom:16px;"><strong style="color:#141518;">To:</strong> ${audLabel}</div>
          <div style="font-size:15px;font-weight:700;color:#141518;margin-bottom:20px;padding:10px 14px;background:#F8FAFC;border-left:3px solid #FBBA00;">
            <span style="font-weight:600;color:#6B7280;margin-right:4px;">Subject:</span> ${title}
          </div>
          <p style="margin:0 0 12px;font-size:14px;font-weight:600;color:#141518;">${greeting}</p>
          <div style="font-size:14px;line-height:1.72;color:#262930;">${bodyHtml}</div>
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:36px;">
            <tr>
              <td valign="bottom" style="font-size:11px;color:#9CA3AF;line-height:1.5;">
                Digitally issued via AvengersAssemble<br>
                Ref: ${ref}<br>
                <a href="${esc(actionUrl)}" style="display:inline-block;margin-top:10px;padding:8px 16px;background:#141518;color:#FFFFFF;font-size:11.5px;font-weight:700;text-decoration:none;border-radius:999px;">Open in TeamSync &rarr;</a>
              </td>
              <td valign="bottom" align="right" style="min-width:180px;">
                <div style="font-size:12px;color:#6B7280;margin-bottom:24px;">For <strong style="color:#141518;">Stark Industries Pvt. Ltd.</strong></div>
                <div style="width:150px;height:1.5px;background:#141518;margin:0 0 6px auto;"></div>
                <div style="font-size:14px;font-weight:700;color:#141518;">${sigName}</div>
                <div style="font-size:12px;color:#4B5563;">${sigTitle}</div>
              </td>
            </tr>
          </table>
        </div>
        <div style="margin:0 28px 20px;height:2px;background:#FBBA00;"></div>
      </div>
    `;
  }

  return `
    <div class="ornate-letterhead ornate-a4-sheet">
      <!-- Top Header: STARK Wordmark (Left) + Corporate Address (Right) -->
      <div class="lh-top">
        <div class="lh-brand-block">
          <img src="assets/icons/logo-dark.png" alt="STARK" class="lh-logo" onerror="this.style.display='none'" />
        </div>
        <div class="lh-company-block">
          <div class="lh-corp-name">Stark Industries Pvt. Ltd.</div>
          <div class="lh-corp-addr">Stark Tower, 200 Park Avenue, Midtown, NY 10166.</div>
        </div>
      </div>

      <!-- Main Formal A4 Notice Body -->
      <div class="lh-body-stage">
        <div class="lh-meta-row">
          <span><strong>Ref No:</strong> <span class="num">${ref}</span></span>
          <span class="lh-cat-label">OFFICIAL ${cat}</span>
          <span><strong>Date:</strong> <span class="num">${dateStr}</span></span>
        </div>

        <div class="lh-to-line">
          <strong>To:</strong> ${audLabel}
        </div>

        <div class="lh-subject">
          <span class="lh-subject-lbl">Subject:</span> ${title}
        </div>

        <p class="lh-greeting">${greeting}</p>
        <div class="lh-content">${bodyHtml}</div>

        <div class="lh-signoff">
          <div class="lh-digital-stamp">
            Digitally issued via AvengersAssemble<br>
            Ref: <span class="num">${ref}</span>
          </div>
          <div class="lh-signatory">
            <div class="lh-for">For <strong>Stark Industries Pvt. Ltd.</strong></div>
            <div class="lh-sig-line"></div>
            <div class="lh-sig-name">${sigName}</div>
            <div class="lh-sig-title">${sigTitle}</div>
          </div>
        </div>
      </div>

      <!-- Bottom Official Gold Rule -->
      <div class="lh-footer">
        <div class="lh-footer-gold-rule"></div>
      </div>
    </div>
  `;
}

/**
 * Renders the Personal Individual Notification Email (explicitly naming the individual for shared team inboxes).
 */
export function renderPersonalEmailHtml({ personName, personMeta = '', headline, bodyText, ctaUrl = '#/dashboard' }) {
  const safeName = esc(personName || 'Team Member');
  const safeMeta = esc(personMeta || '');
  const safeHeadline = esc(headline || 'Portal Update');
  const bodyHtml = esc(bodyText || '').replace(/\n/g, '<br>');

  return `
    <div style="max-width:580px;margin:0 auto;background:#FFFFFF;color:#141518;border-radius:16px;overflow:hidden;border:1px solid #DCE3EE;box-shadow:0 10px 28px rgba(15,23,42,0.08);font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Arial,sans-serif;">
      <div style="height:5px;background:linear-gradient(90deg,#141518 0%,#141518 35%,#F2AE00 35%,#F2AE00 100%);"></div>
      <div style="padding:18px 26px;border-bottom:1px solid #EAEEF4;background:#F8FAFC;display:flex;align-items:center;gap:10px;">
        <span style="font-size:19px;font-weight:800;letter-spacing:0.16em;color:#141518;">STARK</span>
        <span style="padding:3px 9px;background:#FEF3C7;color:#925E00;font-size:10px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;border-radius:999px;">AvengersAssemble</span>
      </div>
      <div style="padding:10px 26px;background:#F1F5F9;border-bottom:1px solid #E2E8F0;font-size:12px;font-weight:700;color:#141518;">
        ATTN: ${safeName}${safeMeta ? ` <span style="color:#6C727F;font-weight:500;">&middot; ${safeMeta}</span>` : ''}
      </div>
      <div style="padding:24px 26px;">
        <p style="margin:0 0 12px;font-size:15px;font-weight:600;color:#141518;">Dear ${safeName},</p>
        <h3 style="margin:0 0 10px;font-size:17.5px;font-weight:700;color:#141518;">${safeHeadline}</h3>
        <div style="font-size:14px;line-height:1.65;color:#343740;">${bodyHtml}</div>
        <div style="margin-top:22px;">
          <a href="${esc(ctaUrl)}" style="display:inline-block;padding:10px 20px;background:#F2AE00;color:#141518;font-size:12.5px;font-weight:700;text-decoration:none;border-radius:999px;">Open AvengersAssemble &rarr;</a>
        </div>
        <p style="margin:22px 0 0;font-size:13px;line-height:1.5;color:#525866;">
          Warm regards,<br>
          <strong style="color:#141518;">AvengersAssemble &mdash; HR &amp; Management</strong><br>
          Stark Industries Pvt. Ltd.
        </p>
      </div>
      <div style="padding:12px 26px;border-top:1px solid #EAEEF4;background:#F8FAFC;font-size:11.5px;color:#6C727F;">
        Personal notification intended for <strong>${safeName}</strong> &bull; Safe for shared team inboxes.
      </div>
    </div>
  `;
}
