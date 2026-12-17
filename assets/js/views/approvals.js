/**
 * Approvals Queue — Unified Feed & Approval History (#/approvals)
 * - All request types (Paid Leave, Comp-Off, New Registrations) in one unified queue
 * - Subtle color-coded two-tone pills: Paid Leave (reddish), Comp-Off (blue), Other (grey)
 * - Full approval history with optional date-range CSV export
 * - Leave Approvals strictly reserved for Directors; Comp-Off & Registrations for Directors or Admin.
 */

import { api } from '../api.js';
import { todayIstYmd } from '../calendar-engine.js';
import { esc, icons, fmtDate, openModal, toast, downloadCsv } from '../ui.js';

const SHORT_MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WARN_ICON_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>`;
const EXPORT_ICON_SVG = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>`;

function parseYmd(ymd) {
  const [, m, d] = String(ymd || '').slice(0, 10).split('-').map(Number);
  if (!m || !d) return null;
  return { m, d, mon: SHORT_MON[m - 1] || '', dd: String(d).padStart(2, '0') };
}

function renderDateTileHtml(startYmd, endYmd) {
  const s = parseYmd(startYmd);
  const e = endYmd ? parseYmd(endYmd) : null;
  if (!s) {
    return `<div class="req-date-tile"><span class="req-date-mon">NEW</span><span class="req-date-day">&bull;</span></div>`;
  }
  if (!e || (s.m === e.m && s.d === e.d)) {
    return `
      <div class="req-date-tile">
        <span class="req-date-mon">${esc(s.mon)}</span>
        <span class="req-date-day num">${esc(s.dd)}</span>
      </div>`;
  }
  if (s.m === e.m) {
    return `
      <div class="req-date-tile">
        <span class="req-date-mon">${esc(s.mon)}</span>
        <span class="req-date-day is-range num">${esc(s.dd)}&ndash;${esc(e.dd)}</span>
      </div>`;
  }
  return `
    <div class="req-date-tile is-cross">
      <span class="req-cross-line"><span class="req-cross-day num">${esc(s.dd)}</span><span class="req-cross-mon">${esc(s.mon)}</span></span>
      <span class="req-cross-sep" aria-hidden="true">&darr;</span>
      <span class="req-cross-line"><span class="req-cross-day num">${esc(e.dd)}</span><span class="req-cross-mon">${esc(e.mon)}</span></span>
    </div>`;
}

function fmtShortRange(startYmd, endYmd) {
  const s = parseYmd(startYmd);
  const e = endYmd ? parseYmd(endYmd) : null;
  if (!s) return '';
  if (!e || (s.m === e.m && s.d === e.d)) return `${s.d} ${s.mon}`;
  if (s.m === e.m) return `${s.d}–${e.d} ${s.mon}`;
  return `${s.d} ${s.mon}–${e.d} ${e.mon}`;
}

function fmtCompactDays(n) {
  const v = Number(n || 0);
  return `${Number.isInteger(v) ? v : v.toFixed(1)}d`;
}

function shortLeaveType(t) {
  return { PL: 'Paid Leave', CO: 'Holiday Work' }[t] || t;
}

function leavePillTone(t) {
  if (t === 'PL') return 'tone-pl';
  if (t === 'CO') return 'tone-co';
  return 'tone-reg';
}

function renderStatusPillHtml(status) {
  const s = String(status || '').toUpperCase();
  if (s === 'APPROVED') return `<span class="req-status-pill ok"><span class="req-status-dot"></span>Approved</span>`;
  if (s === 'REJECTED') return `<span class="req-status-pill rej"><span class="req-status-dot"></span>Rejected</span>`;
  if (s === 'CANCELLED') return `<span class="req-status-pill wait">Cancelled</span>`;
  return `<span class="req-status-pill wait">Pending Approval</span>`;
}

function ymdOf(val) {
  return String(val || '').slice(0, 10);
}

export async function renderApprovals(container, state, refreshApp) {
  const canApproveLeaves = ['DIRECTOR', 'ADMIN'].includes(state.user.role);
  let statusFilter = 'ALL';
  let typeFilter = 'ALL'; // Optional quick filter via KPI cards: 'ALL' | 'leaves' | 'extra' | 'registrations'

  async function draw() {
    const [leaveRes, extraRes, regRes] = await Promise.all([
      api.get('leaves/queue?status=ALL'),
      api.get('extra-work/queue?status=ALL'),
      api.get('admin/registrations')
    ]);

    const leaves = leaveRes.leaves || [];
    const extras = extraRes.requests || [];
    const regs = regRes.registrations || [];

    const pendingLeavesCount = leaves.filter((l) => String(l.status || '').toUpperCase() === 'PENDING').length;
    const pendingExtraCount = extras.filter((e) => String(e.status || '').toUpperCase() === 'PENDING').length;

    // Build unified pool (respecting optional KPI category filter)
    const allUnified = [];

    if (typeFilter === 'ALL' || typeFilter === 'leaves') {
      leaves.forEach((l) => {
        allUnified.push({
          kind: 'leave',
          status: String(l.status || 'PENDING').toUpperCase(),
          sortDate: ymdOf(l.start_date || l.created_at),
          raw: l
        });
      });
    }

    if (typeFilter === 'ALL' || typeFilter === 'extra') {
      extras.forEach((e) => {
        allUnified.push({
          kind: 'extra',
          status: String(e.status || 'PENDING').toUpperCase(),
          sortDate: ymdOf(e.work_date || e.created_at),
          raw: e
        });
      });
    }

    if (typeFilter === 'ALL' || typeFilter === 'registrations') {
      regs.forEach((r) => {
        allUnified.push({
          kind: 'reg',
          status: 'PENDING',
          sortDate: ymdOf(r.created_at) || todayIstYmd(),
          raw: r
        });
      });
    }

    const statusCounts = {
      ALL: allUnified.length,
      PENDING: allUnified.filter((x) => x.status === 'PENDING').length,
      APPROVED: allUnified.filter((x) => x.status === 'APPROVED').length,
      REJECTED: allUnified.filter((x) => x.status === 'REJECTED').length
    };

    const unified = (statusFilter === 'ALL' ? allUnified : allUnified.filter((x) => x.status === statusFilter))
      .slice()
      .sort((a, b) => {
        const aPend = a.status === 'PENDING' ? 0 : 1;
        const bPend = b.status === 'PENDING' ? 0 : 1;
        if (aPend !== bPend) return aPend - bPend;
        return String(b.sortDate).localeCompare(String(a.sortDate));
      });

    const filterLabelMap = {
      ALL: 'All Requests & History',
      leaves: 'Leave Requests',
      extra: 'Holiday Work Claims',
      registrations: 'New Registrations'
    };

    const renderUnifiedCard = (entry) => {
      if (entry.kind === 'leave') {
        const l = entry.raw;
        const st = entry.status;
        const isDecided = st !== 'PENDING';
        const canAct = canApproveLeaves && st === 'PENDING';
        const toneCls = leavePillTone(l.leave_type);
        const overlapText = (l.team_overlaps && l.team_overlaps.length)
          ? `Overlap: ${l.team_overlaps.map((o) => `${esc(o.full_name)} (${esc(fmtShortRange(o.start_date, o.end_date))})`).join(' · ')}`
          : '';
        const decidedOn = l.decided_at ? ` &middot; <span class="mono">${fmtDate(l.decided_at)}</span>` : '';
        return `
          <div class="req-card st-${st.toLowerCase()} ${isDecided ? 'is-decided' : ''}">
            ${renderDateTileHtml(l.start_date, l.end_date)}

            <div class="req-body">
              <div class="req-top">
                <span class="req-name">${esc(l.employee_name)}</span>
                <span class="req-type-pill ${toneCls}"><span class="pill-label">${esc(shortLeaveType(l.leave_type))}</span><span class="pill-val mono">${esc(fmtCompactDays(l.total_days))}</span></span>
              </div>
              ${l.reason ? `<div class="req-reason">${esc(l.reason)}</div>` : ''}
              ${overlapText ? `<div class="req-overlap mono">${WARN_ICON_SVG}<span>${overlapText}</span></div>` : ''}
              ${l.decider_name ? `<div class="req-audit">Decided by <strong>${esc(l.decider_name)}</strong>${decidedOn}${l.decision_remark ? ` &mdash; &ldquo;${esc(l.decision_remark)}&rdquo;` : ''}</div>` : ''}
            </div>

            <div class="req-right ${canAct ? 'has-actions' : ''}">
              ${canAct ? `
                <button type="button" class="req-btn-approve btn-leave-approve" data-id="${l.id}" data-name="${esc(l.employee_name)}">Approve</button>
                <button type="button" class="req-btn-reject btn-leave-reject" data-id="${l.id}" data-name="${esc(l.employee_name)}">Reject</button>
              ` : renderStatusPillHtml(st)}
            </div>
          </div>
        `;
      }

      if (entry.kind === 'extra') {
        const e = entry.raw;
        const st = entry.status;
        const isDecided = st !== 'PENDING';
        const canAct = st === 'PENDING';
        const noteText = e.project_or_event
          ? (e.reason ? `${e.project_or_event} — ${e.reason}` : e.project_or_event)
          : (e.reason || '');
        const decidedOn = e.decided_at ? ` &middot; <span class="mono">${fmtDate(e.decided_at)}</span>` : '';
        return `
          <div class="req-card st-${st.toLowerCase()} ${isDecided ? 'is-decided' : ''}">
            ${renderDateTileHtml(e.work_date, null)}

            <div class="req-body">
              <div class="req-top">
                <span class="req-name">${esc(e.employee_name)}</span>
                <span class="req-type-pill tone-co"><span class="pill-label">Holiday Work</span><span class="pill-val mono">+${esc(fmtCompactDays(e.credit_days))}</span></span>
              </div>
              ${noteText ? `<div class="req-reason">${esc(noteText)}</div>` : ''}
              ${e.decider_name ? `<div class="req-audit">Reviewed by <strong>${esc(e.decider_name)}</strong>${decidedOn}${e.decision_remark ? ` &mdash; &ldquo;${esc(e.decision_remark)}&rdquo;` : ''}</div>` : ''}
            </div>

            <div class="req-right ${canAct ? 'has-actions' : ''}">
              ${canAct ? `
                <button type="button" class="req-btn-approve btn-ew-approve" data-id="${e.id}" data-name="${esc(e.employee_name)}">Approve</button>
                <button type="button" class="req-btn-reject btn-ew-reject" data-id="${e.id}" data-name="${esc(e.employee_name)}">Reject</button>
              ` : renderStatusPillHtml(st)}
            </div>
          </div>
        `;
      }

      const r = entry.raw;
      const contactLine = [r.mobile, r.email].filter(Boolean).join(' · ');
      return `
        <div class="req-card st-pending">
          ${renderDateTileHtml(r.created_at, null)}

          <div class="req-body">
            <div class="req-top">
              <span class="req-name">${esc(r.full_name)}</span>
              <span class="req-type-pill tone-reg"><span class="pill-label solo">New Joiner</span></span>
            </div>
            ${contactLine ? `<div class="req-reason mono" style="font-size:12px;">${esc(contactLine)}</div>` : ''}
          </div>

          <div class="req-right has-actions">
            <button type="button" class="req-btn-approve btn-reg-approve" data-id="${r.id}">Approve</button>
            <button type="button" class="req-btn-reject btn-reg-reject" data-id="${r.id}" data-name="${esc(r.full_name)}">Reject</button>
          </div>
        </div>
      `;
    };

    container.innerHTML = `
      <div class="page-header">
        <div>
          <h1 class="page-title">Approvals</h1>
        </div>
        <div class="flex-row" style="gap:8px;">
          <button type="button" class="btn btn-outline btn-sm" id="btn-export-approvals">
            ${EXPORT_ICON_SVG}
            <span>Export History</span>
          </button>
        </div>
      </div>

      <div class="grid-3" style="margin-bottom:20px;">
        <div class="kpi-card is-clickable ${typeFilter === 'leaves' ? 'is-filter-active highlight' : ''}" data-filter-type="leaves">
          <div class="kpi-head">
            <span class="kpi-label">Pending Leaves</span>
            <span class="kpi-icon">${icons.kpiCalendar}</span>
          </div>
          <span class="kpi-value num">${pendingLeavesCount}</span>
          <span class="kpi-meta">Awaiting review</span>
        </div>

        <div class="kpi-card is-clickable ${typeFilter === 'extra' ? 'is-filter-active highlight' : ''}" data-filter-type="extra">
          <div class="kpi-head">
            <span class="kpi-label">Pending Holiday Work</span>
            <span class="kpi-icon">${icons.kpiCompOff}</span>
          </div>
          <span class="kpi-value num">${pendingExtraCount}</span>
          <span class="kpi-meta">Off-day claims (+HW credit)</span>
        </div>

        <div class="kpi-card is-clickable ${typeFilter === 'registrations' ? 'is-filter-active highlight' : ''}" data-filter-type="registrations">
          <div class="kpi-head">
            <span class="kpi-label">New Registrations</span>
            <span class="kpi-icon">${icons.kpiUsers}</span>
          </div>
          <span class="kpi-value num">${regs.length}</span>
          <span class="kpi-meta">Onboarding requests</span>
        </div>
      </div>

      <div class="tabs-row" style="margin-bottom:14px;">
        <div class="tabs" id="ap-status-seg" style="margin-bottom:0;">
          ${[
            ['ALL', 'All'],
            ['PENDING', 'Pending'],
            ['APPROVED', 'Approved'],
            ['REJECTED', 'Rejected']
          ].map(([val, lbl]) => `
            <button type="button" class="tab-btn ${statusFilter === val ? 'active' : ''}" data-status="${val}">
              <span>${lbl}</span>
              <span class="tab-count num">${statusCounts[val]}</span>
            </button>
          `).join('')}
        </div>
        ${typeFilter !== 'ALL' ? `
          <div class="flex-row" style="gap:8px;">
            <span class="meta-chip">${filterLabelMap[typeFilter]}</span>
            <button type="button" class="btn btn-outline btn-sm" id="btn-reset-ap-type">Show All</button>
          </div>` : ''}
      </div>

      ${unified.length
        ? `<div class="approval-stack">${unified.map(renderUnifiedCard).join('')}</div>`
        : `<div class="card"><div class="empty-state">No ${statusFilter === 'ALL' ? '' : statusFilter.toLowerCase() + ' '}requests found.</div></div>`}
    `;

    container.querySelectorAll('[data-filter-type]').forEach((card) => {
      card.addEventListener('click', () => {
        const picked = card.dataset.filterType;
        typeFilter = typeFilter === picked ? 'ALL' : picked;
        draw();
      });
    });

    const resetTypeBtn = container.querySelector('#btn-reset-ap-type');
    if (resetTypeBtn) {
      resetTypeBtn.addEventListener('click', () => { typeFilter = 'ALL'; draw(); });
    }

    container.querySelectorAll('#ap-status-seg .tab-btn').forEach((b) => {
      b.addEventListener('click', () => { statusFilter = b.dataset.status; draw(); });
    });

    // Optional Date-Range Approval History Export
    container.querySelector('#btn-export-approvals').addEventListener('click', async () => {
      const [allLeavesRes, allExtrasRes, allRegsRes] = await Promise.all([
        api.get('leaves/queue?status=ALL'),
        api.get('extra-work/queue?status=ALL'),
        api.get('admin/registrations')
      ]);

      const allRecords = [
        ...(allLeavesRes.leaves || []).map((l) => ({
          category: 'Leave',
          employee: l.employee_name || '',
          department: l.department || '',
          type: shortLeaveType(l.leave_type),
          start_date: ymdOf(l.start_date),
          end_date: ymdOf(l.end_date || l.start_date),
          days: l.total_days ?? '',
          status: String(l.status || 'PENDING').toUpperCase(),
          reason: l.reason || '',
          decider: l.decider_name || '',
          remark: l.decision_remark || '',
          record_date: ymdOf(l.decided_at || l.created_at || l.start_date)
        })),
        ...(allExtrasRes.requests || []).map((e) => ({
          category: 'Holiday Work',
          employee: e.employee_name || '',
          department: e.department || '',
          type: 'Holiday Work (HW)',
          start_date: ymdOf(e.work_date),
          end_date: ymdOf(e.work_date),
          days: `+${e.credit_days ?? ''}`,
          status: String(e.status || 'PENDING').toUpperCase(),
          reason: [e.project_or_event, e.reason].filter(Boolean).join(' — '),
          decider: e.decider_name || '',
          remark: e.decision_remark || '',
          record_date: ymdOf(e.decided_at || e.created_at || e.work_date)
        })),
        ...(allRegsRes.registrations || []).map((r) => ({
          category: 'Registration',
          employee: r.full_name || '',
          department: r.department || '',
          type: 'New Joiner',
          start_date: ymdOf(r.created_at),
          end_date: ymdOf(r.created_at),
          days: '',
          status: 'PENDING',
          reason: [r.mobile, r.email].filter(Boolean).join(' · '),
          decider: '',
          remark: '',
          record_date: ymdOf(r.created_at)
        }))
      ].sort((a, b) => String(b.start_date).localeCompare(String(a.start_date)));

      openModal({
        title: 'Export Approval History',
        bodyHtml: `
          <form id="ap-export-form" class="form-grid">
            <p class="text-muted" style="margin:0;">Optionally filter by date range and status. Leave dates blank to export the complete approval history.</p>
            <div class="form-grid cols-2">
              <div class="field">
                <label for="ex-from">From Date (Optional)</label>
                <input id="ex-from" type="date" class="input" />
              </div>
              <div class="field">
                <label for="ex-to">To Date (Optional)</label>
                <input id="ex-to" type="date" class="input" />
              </div>
            </div>
            <div class="field">
              <label for="ex-status">Status</label>
              <select id="ex-status" class="input">
                <option value="ALL">All Statuses</option>
                <option value="APPROVED">Approved Only</option>
                <option value="REJECTED">Rejected Only</option>
                <option value="PENDING">Pending Only</option>
              </select>
            </div>
            <div class="text-muted" id="ex-count-hint" style="font-weight:600;"></div>
            <div class="flex-row" style="justify-content:flex-end;gap:8px;margin-top:4px;">
              <button type="button" class="btn btn-outline" id="ex-cancel">Cancel</button>
              <button type="submit" class="btn btn-gold">Download CSV</button>
            </div>
          </form>
        `,
        onMount(box, close) {
          const fromIn = box.querySelector('#ex-from');
          const toIn = box.querySelector('#ex-to');
          const stSel = box.querySelector('#ex-status');
          const hint = box.querySelector('#ex-count-hint');

          const filterRecords = () => {
            const from = fromIn.value;
            const to = toIn.value;
            const st = stSel.value;
            return allRecords.filter((rec) => {
              if (st !== 'ALL' && rec.status !== st) return false;
              const d = rec.start_date || rec.record_date;
              if (from && d && d < from) return false;
              if (to && d && d > to) return false;
              return true;
            });
          };

          const updateCount = () => {
            const n = filterRecords().length;
            hint.textContent = `${n} approval record${n === 1 ? '' : 's'} will be exported.`;
          };

          fromIn.addEventListener('change', updateCount);
          toIn.addEventListener('change', updateCount);
          stSel.addEventListener('change', updateCount);
          updateCount();

          box.querySelector('#ex-cancel').addEventListener('click', close);
          box.querySelector('#ap-export-form').addEventListener('submit', (ev) => {
            ev.preventDefault();
            const rows = filterRecords();
            if (!rows.length) {
              toast('No approval records match the selected range.', 'info');
              return;
            }
            const rangeSuffix = (fromIn.value || toIn.value)
              ? `${fromIn.value || 'start'}_to_${toIn.value || 'today'}`
              : todayIstYmd();
            downloadCsv(
              `ornate-approval-history-${rangeSuffix}.csv`,
              ['Category', 'Employee', 'Department', 'Type', 'Start Date', 'End Date', 'Days / Credit', 'Status', 'Reason / Note', 'Decided By', 'Decision Remark', 'Record Date'],
              rows.map((r) => [r.category, r.employee, r.department, r.type, r.start_date, r.end_date, r.days, r.status, r.reason, r.decider, r.remark, r.record_date])
            );
            close();
            toast(`Exported ${rows.length} approval record${rows.length === 1 ? '' : 's'}.`, 'success');
          });
        }
      });
    });

    function openDecisionModal(endpoint, decision, empName, label) {
      openModal({
        title: `${decision === 'APPROVED' ? 'Approve' : 'Reject'} ${label}`,
        bodyHtml: `
          <form id="dec-form" class="form-grid">
            <p style="margin:0;font-size:14px">Confirm <strong>${decision}</strong> for <strong class="text-gold">${esc(empName)}</strong>?</p>
            <div class="field">
              <label for="dec-remark">Remark ${decision === 'REJECTED' ? '(Required)' : '(Optional)'}</label>
              <textarea id="dec-remark" class="input" placeholder="${decision === 'REJECTED' ? 'Explain reason for rejection' : 'Optional note'}" ${decision === 'REJECTED' ? 'required' : ''}></textarea>
            </div>
            <div class="flex-row" style="justify-content:flex-end;gap:8px;">
              <button type="button" class="btn btn-outline" id="dec-cancel">Cancel</button>
              <button type="submit" class="btn ${decision === 'APPROVED' ? 'btn-gold' : 'btn-danger'}">${decision === 'APPROVED' ? 'Confirm Approval' : 'Confirm Rejection'}</button>
            </div>
          </form>
        `,
        onMount(box, close) {
          box.querySelector('#dec-cancel').addEventListener('click', close);
          box.querySelector('#dec-form').addEventListener('submit', async (ev) => {
            ev.preventDefault();
            try {
              const res = await api.post(endpoint, { decision, remark: box.querySelector('#dec-remark').value });
              close();
              toast(res.message, 'success');
              await refreshApp();
            } catch (err) { toast(err.message, 'error'); }
          });
        }
      });
    }

    container.querySelectorAll('.btn-leave-approve').forEach((b) =>
      b.addEventListener('click', () => openDecisionModal(`leaves/${b.dataset.id}/decide`, 'APPROVED', b.dataset.name, 'Leave Application'))
    );
    container.querySelectorAll('.btn-leave-reject').forEach((b) =>
      b.addEventListener('click', () => openDecisionModal(`leaves/${b.dataset.id}/decide`, 'REJECTED', b.dataset.name, 'Leave Application'))
    );
    container.querySelectorAll('.btn-ew-approve').forEach((b) =>
      b.addEventListener('click', () => openDecisionModal(`extra-work/${b.dataset.id}/decide`, 'APPROVED', b.dataset.name, 'Comp-Off Claim'))
    );
    container.querySelectorAll('.btn-ew-reject').forEach((b) =>
      b.addEventListener('click', () => openDecisionModal(`extra-work/${b.dataset.id}/decide`, 'REJECTED', b.dataset.name, 'Comp-Off Claim'))
    );

    container.querySelectorAll('.btn-reg-approve').forEach((b) => {
      b.addEventListener('click', () => {
        const reg = regs.find((x) => x.id === Number(b.dataset.id));
        if (!reg) return;
        openModal({
          title: `Approve ${reg.full_name}`,
          bodyHtml: `
            <form id="reg-ap-form" class="form-grid">
              <div class="text-muted">${esc(reg.department)} &middot; Mobile <span class="num">${esc(reg.mobile)}</span></div>
              <div class="form-grid cols-2">
                <div class="field">
                  <label>Employment Type</label>
                  <select id="ra-emptype" class="input">
                    <option value="PROBATION">Probation</option>
                    <option value="FULL_TIME">Full-Time</option>
                    <option value="CONTRACT">Contract</option>
                    <option value="INTERN">Intern (No Emp No.)</option>
                  </select>
                </div>
                <div class="field">
                  <label>Saturday Batch</label>
                  <select id="ra-batch" class="input">
                    <option value="BATCH_A">Batch A (1st &amp; 3rd Sat Off)</option>
                    <option value="BATCH_B">Batch B (2nd &amp; 4th Sat Off)</option>
                    <option value="ALL_OFF">All Saturdays Off</option>
                    <option value="ALL_WORK">All Saturdays Working</option>
                  </select>
                </div>
              </div>
              <div class="form-grid cols-2">
                <div class="field"><label>Employee No.</label><input id="ra-code" class="input num" placeholder="e.g., STARK-018" /></div>
                <div class="field">
                  <label>Assign Role</label>
                  <select id="ra-role" class="input">
                    <option value="EMPLOYEE">Employee</option>
                    <option value="DIRECTOR">Director</option>
                    <option value="ADMIN">Admin</option>
                  </select>
                </div>
              </div>
              <div class="form-grid cols-2">
                <div class="field"><label>Joining Date</label><input id="ra-join" type="date" class="input" value="${todayIstYmd()}" /></div>
                <div class="field">
                  <label>Opening Paid Leave</label>
                  <input id="ra-pl" type="number" step="0.5" class="input num" placeholder="Auto (0 for Intern)" />
                </div>
              </div>
              <button type="submit" class="btn btn-gold btn-block">Approve &amp; Activate Account</button>
            </form>
          `,
          onMount(box, close) {
            const typeSel = box.querySelector('#ra-emptype');
            const codeIn = box.querySelector('#ra-code');
            typeSel.addEventListener('change', () => {
              if (typeSel.value === 'INTERN') {
                codeIn.value = '';
                codeIn.disabled = true;
                codeIn.placeholder = 'Not assigned for Interns';
              } else {
                codeIn.disabled = false;
                codeIn.placeholder = 'e.g., STARK-018';
              }
            });
            box.querySelector('#reg-ap-form').addEventListener('submit', async (ev) => {
              ev.preventDefault();
              try {
                const chosenType = typeSel.value;
                const res = await api.post(`admin/registrations/${reg.id}/decide`, {
                  decision: 'APPROVED',
                  employment_type: chosenType,
                  role: box.querySelector('#ra-role').value,
                  saturday_batch: box.querySelector('#ra-batch').value,
                  emp_code: chosenType === 'INTERN' ? '' : codeIn.value,
                  joining_date: box.querySelector('#ra-join').value,
                  opening_pl: box.querySelector('#ra-pl').value
                });
                close();
                toast(res.message, 'success');
                await refreshApp();
              } catch (err) { toast(err.message, 'error'); }
            });
          }
        });
      });
    });

    container.querySelectorAll('.btn-reg-reject').forEach((b) =>
      b.addEventListener('click', () => openDecisionModal(`admin/registrations/${b.dataset.id}/decide`, 'REJECTED', b.dataset.name, 'Registration'))
    );
  }

  await draw();
}
