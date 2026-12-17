/**
 * System Audit Log (#/audit-log) — Dedicated Sidebar View for Directors & Admin
 * Includes optional date-range CSV export.
 */

import { api } from '../api.js';
import { todayIstYmd } from '../calendar-engine.js';
import { esc, icons, openModal, toast, downloadCsv } from '../ui.js';

export async function renderAuditLog(container) {
  const res = await api.get('admin/audit-logs');
  const logs = res.logs || [];

  const latestTs = logs.length ? String(logs[0].created_at || '—') : 'No events yet';

  container.innerHTML = `
    <div class="page-header" style="align-items:center;">
      <div>
        <h1 class="page-title">Audit Log</h1>
      </div>
      <div class="flex-row" style="gap:8px;">
        <span class="meta-chip mono">${logs.length} ${logs.length === 1 ? 'entry' : 'entries'}</span>
        <button type="button" class="btn btn-outline btn-sm" id="btn-export-audit">
          ${icons.download}
          <span>Export CSV</span>
        </button>
      </div>
    </div>

    <div class="meta-strip">
      <div class="meta-strip-items">
        <div class="meta-strip-item">
          <span class="meta-strip-label">Module</span>
          <span class="meta-strip-val">HR Governance</span>
        </div>
        <div class="meta-strip-item">
          <span class="meta-strip-label">Logged Events</span>
          <span class="meta-strip-val mono">${logs.length}</span>
        </div>
        <div class="meta-strip-item">
          <span class="meta-strip-label">Latest Activity</span>
          <span class="meta-strip-val mono">${esc(latestTs)}</span>
        </div>
        <div class="meta-strip-item">
          <span class="meta-strip-label">Integrity</span>
          <span class="meta-strip-val">Append-Only</span>
        </div>
      </div>
      <span class="meta-strip-badge">AUDIT TRAIL</span>
    </div>

    <div class="card">
      ${logs.length ? `
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>Timestamp</th>
                <th>Actor</th>
                <th>Action</th>
                <th>Entity</th>
                <th>Details / Reason</th>
              </tr>
            </thead>
            <tbody>
              ${logs.map((l, idx) => `
                <tr>
                  <td class="mono" style="white-space:nowrap;font-size:12.5px;"><span class="mono-index">${String(idx + 1).padStart(2, '0')}</span> ${esc(l.created_at)}</td>
                  <td><span class="text-strong">${esc(l.actor_name || 'System')}</span> <span class="mono-id">${esc(l.actor_role || '')}</span></td>
                  <td><span class="badge badge-neutral mono" style="font-size:11px;">${esc(l.action.replaceAll('_', ' '))}</span></td>
                  <td class="mono-id">${esc(l.entity_type)} #${esc(l.entity_id || '')}</td>
                  <td>${esc(l.reason || '—')}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      ` : '<div class="empty-state">No audit entries recorded yet.</div>'}
    </div>
  `;

  container.querySelector('#btn-export-audit').addEventListener('click', () => {
    if (!logs.length) { toast('No audit entries to export.', 'info'); return; }
    openModal({
      title: 'Export Audit Log',
      bodyHtml: `
        <form id="al-export-form" class="form-grid">
          <p class="text-muted" style="margin:0;">Optionally filter by date range. Leave blank to export all audit entries.</p>
          <div class="form-grid cols-2">
            <div class="field"><label for="al-from">From Date (Optional)</label><input id="al-from" type="date" class="input" /></div>
            <div class="field"><label for="al-to">To Date (Optional)</label><input id="al-to" type="date" class="input" /></div>
          </div>
          <div class="text-muted" id="al-ex-count" style="font-weight:600;"></div>
          <div class="flex-row" style="justify-content:flex-end;gap:8px;">
            <button type="button" class="btn btn-outline" id="al-ex-cancel">Cancel</button>
            <button type="submit" class="btn btn-gold">Download CSV</button>
          </div>
        </form>
      `,
      onMount(box, close) {
        const fromIn = box.querySelector('#al-from');
        const toIn = box.querySelector('#al-to');
        const countEl = box.querySelector('#al-ex-count');
        const filtered = () => logs.filter((l) => {
          const d = String(l.created_at || '').slice(0, 10);
          if (fromIn.value && d && d < fromIn.value) return false;
          if (toIn.value && d && d > toIn.value) return false;
          return true;
        });
        const sync = () => {
          const n = filtered().length;
          countEl.textContent = `${n} audit ${n === 1 ? 'entry' : 'entries'} will be exported.`;
        };
        fromIn.addEventListener('change', sync);
        toIn.addEventListener('change', sync);
        sync();
        box.querySelector('#al-ex-cancel').addEventListener('click', close);
        box.querySelector('#al-export-form').addEventListener('submit', (ev) => {
          ev.preventDefault();
          const rows = filtered();
          if (!rows.length) { toast('No entries match that date range.', 'info'); return; }
          const suffix = (fromIn.value || toIn.value) ? `${fromIn.value || 'start'}_to_${toIn.value || 'today'}` : todayIstYmd();
          downloadCsv(
            `ornate-audit-log-${suffix}.csv`,
            ['Timestamp', 'Actor', 'Role', 'Action', 'Entity Type', 'Entity ID', 'Details / Reason'],
            rows.map((l) => [l.created_at, l.actor_name || 'System', l.actor_role || '', l.action, l.entity_type, l.entity_id || '', l.reason || ''])
          );
          close();
          toast(`Exported ${rows.length} audit ${rows.length === 1 ? 'entry' : 'entries'}.`, 'success');
        });
      }
    });
  });
}
