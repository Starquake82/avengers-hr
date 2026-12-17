/**
 * Official Notices & Stark Letterhead Archive (#/notices & #/notices/:id)
 * - Clean, simplified table archive (no KPI cards for employees, no Latest Reference, no pinning)
 * - Click / tap any notice row to open the printable Stark Official Letterhead
 */

import { api } from '../api.js';
import {
  canUserPublishNotices,
  renderLetterheadPaperHtml
} from '../email-templates.js';
import { esc, icons, fmtDate, openModal, confirmModal, toast } from '../ui.js';

export async function renderNotices(container, state, refreshApp, navigate, noticeId = null) {
  const res = await api.get('announcements');
  const notices = res.notices || [];
  const canPublish = Boolean(res.can_publish ?? canUserPublishNotices(state.user));

  if (noticeId) {
    const notice = notices.find((n) => Number(n.id) === Number(noticeId));
    if (!notice) {
      container.innerHTML = `
        <div class="card">
          <div class="empty-state">
            Official Notice not found.
            <div style="margin-top:12px;">
              <button type="button" class="btn btn-gold btn-sm" id="nt-back-missing">&larr; Back to Official Notices</button>
            </div>
          </div>
        </div>
      `;
      container.querySelector('#nt-back-missing').addEventListener('click', () => navigate('#/notices'));
      return;
    }

    try {
      const notifRes = await api.get('notifications');
      const unreadMatching = (notifRes.notifications || []).filter(
        (x) => !x.is_read && x.action_url === `#/notices/${notice.id}`
      );
      if (unreadMatching.length) {
        await Promise.all(unreadMatching.map((x) => api.post(`notifications/${x.id}/read`).catch(() => {})));
        const freshState = await api.get('auth/me').catch(() => null);
        if (freshState) {
          Object.assign(state, freshState);
          document.querySelectorAll('a[href="#/notices"] .nav-badge, a[href="#/notices"] .tab-pill').forEach((el) => {
            if (freshState.unread_notices > 0) el.textContent = String(freshState.unread_notices);
            else el.remove();
          });
          document.querySelectorAll('#topbar-bell-count, a[href="#/notifications"] .dot-count').forEach((el) => {
            if (freshState.unread_notifs > 0) el.textContent = String(freshState.unread_notifs);
            else el.remove();
          });
        }
      }
    } catch (_) {}

    const canDelete = ['DIRECTOR', 'ADMIN'].includes(state.user.role) || Number(notice.created_by) === Number(state.user.id);

    const audienceLabel = notice.audience_type === 'ALL'
      ? 'All Employees'
      : (notice.audience_value || notice.audience_type || 'Selected Team');

    container.innerHTML = `
      <div class="flex-between no-print" style="max-width:794px;margin:0 auto 12px;gap:12px;">
        <button type="button" class="btn btn-outline btn-sm" id="nt-back-btn">&larr; Back to Notices</button>
        <div class="flex-row" style="gap:8px;">
          ${canDelete ? '<button type="button" class="btn btn-outline btn-sm" id="nt-edit-btn">Edit Notice</button>' : ''}
          ${canDelete ? '<button type="button" class="btn btn-danger btn-sm" id="nt-delete-btn">Delete</button>' : ''}
          <button type="button" class="btn btn-gold btn-sm" id="nt-print-btn">
            <span style="display:inline-flex;width:15px;height:15px;vertical-align:middle;margin-right:4px;">${icons.printer}</span>
            Print / Save PDF
          </button>
        </div>
      </div>

      <div class="meta-strip no-print" style="max-width:794px;margin:0 auto 14px;">
        <div class="meta-strip-items">
          <div class="meta-strip-item">
            <span class="meta-strip-label">Issued</span>
            <span class="meta-strip-val mono">${fmtDate(notice.created_at)}</span>
          </div>
          <div class="meta-strip-item">
            <span class="meta-strip-label">Audience</span>
            <span class="meta-strip-val">${esc(audienceLabel)}</span>
          </div>
          <div class="meta-strip-item">
            <span class="meta-strip-label">Signatory</span>
            <span class="meta-strip-val">${esc(notice.signatory_name || 'Management')}</span>
          </div>
        </div>
        <span class="meta-strip-badge">${esc(notice.ref_no || 'CIRCULAR')}</span>
      </div>

      <div class="lh-sheet-wrap">
        ${renderLetterheadPaperHtml(notice, { inEmail: false })}
      </div>
    `;

    container.querySelector('#nt-back-btn').addEventListener('click', () => navigate('#/notices'));
    container.querySelector('#nt-print-btn').addEventListener('click', () => window.print());

    const editBtn = container.querySelector('#nt-edit-btn');
    if (editBtn) {
      editBtn.addEventListener('click', () => {
        openModal({
          title: `Edit Notice — ${notice.ref_no}`,
          bodyHtml: `
            <form id="edit-notice-form" class="form-grid">
              <div class="field">
                <label for="en-title">Subject</label>
                <input id="en-title" class="input" value="${esc(notice.title)}" required />
              </div>
              <div class="field">
                <label for="en-body">Message</label>
                <textarea id="en-body" class="input" rows="5" required>${esc(notice.body)}</textarea>
              </div>
              <div class="form-grid cols-2">
                <div class="field">
                  <label for="en-sig-name">Signatory Name</label>
                  <input id="en-sig-name" class="input" value="${esc(notice.signatory_name)}" required />
                </div>
                <div class="field">
                  <label for="en-sig-title">Designation</label>
                  <input id="en-sig-title" class="input" value="${esc(notice.signatory_title)}" required />
                </div>
              </div>
              <div class="field">
                <label for="en-note">Edit Reason (Logged in Audit Trail)</label>
                <input id="en-note" class="input" placeholder="e.g., Corrected date / typo" />
              </div>
              <label class="flex-row" style="gap:8px;font-size:13px;cursor:pointer;">
                <input type="checkbox" id="en-renotify" />
                <span>Send an updated alert notification to recipients</span>
              </label>
              <div class="flex-row" style="justify-content:flex-end;gap:10px;margin-top:4px;">
                <button type="button" class="btn btn-outline" id="en-cancel">Cancel</button>
                <button type="submit" class="btn btn-gold">Save Changes</button>
              </div>
            </form>
          `,
          onMount(box, close) {
            box.querySelector('#en-cancel').addEventListener('click', close);
            box.querySelector('#edit-notice-form').addEventListener('submit', async (ev) => {
              ev.preventDefault();
              try {
                const res = await api.put(`announcements/${notice.id}`, {
                  title: box.querySelector('#en-title').value.trim(),
                  body: box.querySelector('#en-body').value.trim(),
                  signatory_name: box.querySelector('#en-sig-name').value.trim(),
                  signatory_title: box.querySelector('#en-sig-title').value.trim(),
                  change_note: box.querySelector('#en-note').value.trim(),
                  re_notify: box.querySelector('#en-renotify').checked
                });
                close();
                toast(res.message || 'Notice updated.', 'success', 'Notice Updated');
                await renderNotices(container, state, refreshApp, navigate, notice.id);
              } catch (err) { toast(err.message, 'error'); }
            });
          }
        });
      });
    }

    const delBtn = container.querySelector('#nt-delete-btn');
    if (delBtn) {
      delBtn.addEventListener('click', async () => {
        const ok = await confirmModal({
          title: `Delete Official Notice (${notice.ref_no})?`,
          message: `Delete "${notice.title}"? This notice was issued to ${notice.audience_type === 'ALL' ? 'all active team members' : (notice.audience_value || 'selected recipients')}. Deletion will be recorded in the Audit Log.`,
          confirmText: 'Delete Notice',
          cancelText: 'Keep',
          danger: true
        });
        if (!ok) return;
        try {
          await api.del(`announcements/${notice.id}`);
          toast('Official notice removed.', 'info', 'Notice Deleted');
          navigate('#/notices');
          if (refreshApp) await refreshApp();
        } catch (err) { toast(err.message, 'error'); }
      });
    }
    return;
  }

  function openPublishModal() {
    const defaultSigName = state.user.full_name || 'Management';
    const defaultSigTitle = state.user.designation || (state.user.role === 'DIRECTOR' ? 'Director' : 'HR & Administration');

    openModal({
      title: 'Publish Official Notice',
      bodyHtml: `
        <form id="pub-notice-form" class="form-grid">
          <div class="field">
            <label for="pn-title">Subject</label>
            <input id="pn-title" class="input" placeholder="e.g., Exhibition Dispatch & Studio Schedule" required />
          </div>

          <div class="field">
            <label for="pn-body">Message</label>
            <textarea id="pn-body" class="input" rows="5" placeholder="Write the official notice message..." required></textarea>
          </div>

          <div class="form-grid cols-2">
            <div class="field">
              <label for="pn-sig-name">Signatory Name</label>
              <input id="pn-sig-name" class="input" value="${esc(defaultSigName)}" required />
            </div>
            <div class="field">
              <label for="pn-sig-title">Designation</label>
              <input id="pn-sig-title" class="input" value="${esc(defaultSigTitle)}" required />
            </div>
          </div>

          <div class="flex-row" style="justify-content:flex-end;gap:10px;margin-top:4px;">
            <button type="button" class="btn btn-outline" id="pn-cancel">Cancel</button>
            <button type="submit" class="btn btn-gold" id="pn-submit">Publish &amp; Send</button>
          </div>
        </form>
      `,
      onMount(box, close) {
        box.querySelector('#pn-cancel').addEventListener('click', close);
        box.querySelector('#pub-notice-form').addEventListener('submit', async (e) => {
          e.preventDefault();
          const submitBtn = box.querySelector('#pn-submit');
          submitBtn.disabled = true;
          try {
            const out = await api.post('announcements', {
              category: 'NOTICE',
              audience_type: 'ALL',
              title: box.querySelector('#pn-title').value.trim(),
              body: box.querySelector('#pn-body').value.trim(),
              signatory_name: box.querySelector('#pn-sig-name').value.trim(),
              signatory_title: box.querySelector('#pn-sig-title').value.trim()
            });
            close();
            toast(out.message || 'Official Notice published!', 'success', 'Notice Sent');
            if (out.id) {
              navigate(`#/notices/${out.id}`);
            } else if (refreshApp) {
              await refreshApp();
            }
          } catch (err) {
            toast(err.message, 'error');
            submitBtn.disabled = false;
          }
        });
      }
    });
  }

  container.innerHTML = `
    <div class="page-header" style="align-items:center;">
      <div>
        <h1 class="page-title">Official Notices</h1>
      </div>
      <div class="flex-row" style="gap:10px;">
        <span class="meta-chip num">${notices.length} ${notices.length === 1 ? 'notice' : 'notices'}</span>
        ${canPublish ? '<button type="button" class="btn btn-gold" id="btn-pub-notice">+ Publish Notice</button>' : ''}
      </div>
    </div>

    <div class="card">
      ${notices.length ? `
        <div class="desktop-table">
          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Ref No.</th>
                  <th>Notice</th>
                  <th>Issued By</th>
                  <th style="width:40px;"></th>
                </tr>
              </thead>
              <tbody>
                ${notices.map((n, idx) => {
                  const snippet = String(n.body || '').replace(/\s+/g, ' ').trim();
                  const rowNo = String(idx + 1).padStart(2, '0');
                  return `
                    <tr class="clickable-row nt-open-row" data-open-id="${n.id}" tabindex="0" role="button" title="Click to open Official Letterhead">
                      <td class="mono text-strong" style="white-space:nowrap;"><span class="mono-index">${rowNo}</span> ${fmtDate(n.created_at)}</td>
                      <td class="mono-id" style="white-space:nowrap;">${esc(n.ref_no)}</td>
                      <td style="max-width:440px;">
                        <div class="text-strong">${esc(n.title)}</div>
                        <div class="cell-truncate text-muted" style="font-size:12.5px;max-width:440px;margin-top:2px;">${esc(snippet)}</div>
                      </td>
                      <td style="white-space:nowrap;">
                        <div class="text-strong" style="font-size:13px;">${esc(n.signatory_name)}</div>
                        <div class="text-muted" style="font-size:11.5px;">${esc(n.signatory_title)}</div>
                      </td>
                      <td style="text-align:right;"><span class="dir-chevron" aria-hidden="true">&rarr;</span></td>
                    </tr>
                  `;
                }).join('')}
              </tbody>
            </table>
          </div>
        </div>

        <div class="mobile-cards">
          ${notices.map((n) => {
            const snippet = String(n.body || '').replace(/\s+/g, ' ').trim();
            return `
              <div class="list-card nt-open-row" data-open-id="${n.id}" style="cursor:pointer;">
                <div class="flex-between">
                  <span class="mono-id">${esc(n.ref_no)} &middot; ${fmtDate(n.created_at)}</span>
                </div>
                <div class="text-strong" style="font-size:15px;">${esc(n.title)}</div>
                <div class="text-muted" style="font-size:12.5px;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;">${esc(snippet)}</div>
                <div class="text-muted" style="font-size:12px;">By <strong class="text-strong">${esc(n.signatory_name)}</strong></div>
              </div>
            `;
          }).join('')}
        </div>
      ` : '<div class="empty-state" style="padding:28px;">No official notices published yet.</div>'}
    </div>
  `;

  const pubBtn = container.querySelector('#btn-pub-notice');
  if (pubBtn) pubBtn.addEventListener('click', openPublishModal);

  container.querySelectorAll('[data-open-id]').forEach((row) => {
    const open = () => navigate(`#/notices/${row.dataset.openId}`);
    row.addEventListener('click', open);
    row.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        open();
      }
    });
  });
}
