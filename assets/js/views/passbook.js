/**
 * Leave Statement View (#/passbook)
 * - Renamed from Passbook -> Leave Statement
 * - Simplified columns: Date | Type | Activity | Description (Delta column removed, Bucket renamed to Type)
 * - Sort & Filter controls (Type pills, Activity filter, Sort selector, Search)
 * - Click / tap any entry for deeper details popup (exact days impact, year, actor, full reason)
 */

import { api } from '../api.js';
import { todayIstYmd } from '../calendar-engine.js';
import { esc, icons, fmtDate, bucketBadge, openModal, toast, downloadCsv } from '../ui.js';

function activityMeta(txType) {
  const t = String(txType || '').toUpperCase();
  if (t === 'ANNUAL_GRANT') return { group: 'GRANT', label: 'Annual Grant' };
  if (t === 'OPENING_BALANCE') return { group: 'GRANT', label: 'Opening Balance' };
  if (t === 'LEAVE_DEBIT') return { group: 'LEAVE', label: 'Leave Taken' };
  if (t === 'EXTRA_WORK_CREDIT') return { group: 'COMPOFF', label: 'Holiday Work Earned' };
  if (t === 'CARRY_FORWARD') return { group: 'CARRY', label: 'Carry-Forward' };
  if (t === 'LEAVE_REFUND') return { group: 'ADJUST', label: 'Leave Refund' };
  if (t.includes('ADJUST')) return { group: 'ADJUST', label: 'Balance Adjustment' };
  if (t.includes('SETTLEMENT')) return { group: 'ADJUST', label: 'Settlement' };
  return { group: 'ADJUST', label: t.replaceAll('_', ' ') };
}

export async function renderPassbook(container, state) {
  let typeFilter = '';
  let activityFilter = 'ALL';
  let sortMode = 'NEWEST';
  let searchQ = '';

  const pbRes = await api.get('ledger/passbook');
  const allEntries = (pbRes.entries || []).filter((e) => ['PL', 'CO'].includes(e.bucket));
  const bal = pbRes.balances;

  function openEntryDetailModal(e) {
    const act = activityMeta(e.tx_type);
    const deltaVal = Number(e.delta || 0);
    const impactText = deltaVal > 0 ? `+${deltaVal} day(s) credited` : deltaVal < 0 ? `${deltaVal} day(s) debited` : 'Carry-forward summary (0 change)';
    const impactCls = deltaVal > 0 ? 'delta-pos' : deltaVal < 0 ? 'delta-neg' : 'delta-zero';

    openModal({
      title: 'Statement Entry Details',
      bodyHtml: `
        <div class="form-grid" style="gap:14px;">
          <div class="flex-between">
            <div class="flex-row" style="gap:8px;">
              ${bucketBadge(e.bucket)}
              <span class="text-strong" style="font-size:15px;">${esc(act.label)}</span>
            </div>
            <span class="mono ${impactCls}" style="font-size:13.5px;font-weight:600;">${esc(impactText)}</span>
          </div>

          <div class="detail-spec-grid">
            <div class="detail-spec-item">
              <span class="detail-spec-label">Date</span>
              <span class="detail-spec-val mono">${fmtDate(e.created_at)}</span>
            </div>
            <div class="detail-spec-item">
              <span class="detail-spec-label">Calendar Year</span>
              <span class="detail-spec-val mono">${esc(e.calendar_year || '')}</span>
            </div>
            <div class="detail-spec-item">
              <span class="detail-spec-label">Leave Type</span>
              <span class="detail-spec-val">${e.bucket === 'PL' ? 'Paid Leave (PL)' : 'Holiday Work (HW)'}</span>
            </div>
            <div class="detail-spec-item">
              <span class="detail-spec-label">Recorded By</span>
              <span class="detail-spec-val">${esc(e.actor_name || 'System')}</span>
            </div>
            <div class="detail-spec-item full">
              <span class="detail-spec-label">Description</span>
              <span class="detail-spec-val" style="font-weight:500;">${esc(e.reason || '—')}</span>
            </div>
          </div>

          <div class="flex-row" style="justify-content:flex-end;">
            <button type="button" class="btn btn-outline btn-sm" id="st-det-close">Close</button>
          </div>
        </div>
      `,
      onMount(box, close) {
        box.querySelector('#st-det-close').addEventListener('click', close);
      }
    });
  }

  function getFiltered() {
    const q = searchQ.trim().toLowerCase();
    const list = allEntries.filter((e) => {
      if (typeFilter && e.bucket !== typeFilter) return false;
      const act = activityMeta(e.tx_type);
      if (activityFilter !== 'ALL' && act.group !== activityFilter) return false;
      if (q) {
        const hay = `${act.label} ${e.reason || ''} ${e.actor_name || ''} ${e.bucket} ${e.created_at || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const sorted = [...list];
    if (sortMode === 'OLDEST') {
      sorted.sort((a, b) => String(a.created_at || '').localeCompare(String(b.created_at || '')) || a.id - b.id);
    } else if (sortMode === 'TYPE') {
      sorted.sort((a, b) => String(a.bucket).localeCompare(String(b.bucket)) || b.id - a.id);
    } else {
      sorted.sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')) || b.id - a.id);
    }
    return sorted;
  }

  function renderRows() {
    const entries = getFiltered();
    const mount = container.querySelector('#st-table-mount');
    const countEl = container.querySelector('#st-count');
    if (countEl) countEl.textContent = `${entries.length} ${entries.length === 1 ? 'entry' : 'entries'}`;

    if (!entries.length) {
      mount.innerHTML = '<div class="empty-state" style="padding:28px;">No statement entries match your current filter.</div>';
      return;
    }

    mount.innerHTML = `
      <div class="desktop-table">
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>Date</th>
                <th>Type</th>
                <th>Activity</th>
                <th>Description</th>
                <th style="width:40px;"></th>
              </tr>
            </thead>
            <tbody>
              ${entries.map((e, idx) => {
                const act = activityMeta(e.tx_type);
                const rowNo = String(idx + 1).padStart(2, '0');
                return `
                  <tr class="clickable-row st-entry-row" data-id="${e.id}" tabindex="0" role="button" title="Click for entry details">
                    <td class="mono text-strong" style="white-space:nowrap;"><span class="mono-index">${rowNo}</span> ${fmtDate(e.created_at)}</td>
                    <td>${bucketBadge(e.bucket)}</td>
                    <td class="text-strong" style="white-space:nowrap;">${esc(act.label)}</td>
                    <td class="cell-truncate text-muted">${esc(e.reason)}</td>
                    <td style="text-align:right;"><span class="dir-chevron" aria-hidden="true">&rarr;</span></td>
                  </tr>
                `;
              }).join('')}
            </tbody>
          </table>
        </div>
      </div>

      <div class="mobile-cards">
        ${entries.map((e) => {
          const act = activityMeta(e.tx_type);
          return `
            <div class="list-card st-entry-row" data-id="${e.id}" style="cursor:pointer;">
              <div class="flex-between">
                <div class="flex-row" style="gap:6px;">
                  ${bucketBadge(e.bucket)}
                  <span class="text-strong" style="font-size:13.5px;">${esc(act.label)}</span>
                </div>
                <span class="mono-id">${fmtDate(e.created_at)}</span>
              </div>
              <div class="text-muted" style="font-size:13px;">${esc(e.reason)}</div>
            </div>
          `;
        }).join('')}
      </div>
    `;

    mount.querySelectorAll('.st-entry-row').forEach((el) => {
      const open = () => {
        const entry = allEntries.find((x) => Number(x.id) === Number(el.dataset.id));
        if (entry) openEntryDetailModal(entry);
      };
      el.addEventListener('click', open);
      el.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); open(); } });
    });
  }

  const totalBal = Math.round(((Number(bal.pl_balance) || 0) + (Number(bal.co_balance) || 0)) * 100) / 100;
  const curYear = todayIstYmd().slice(0, 4);
  const empCode = state?.user?.emp_code || `EMP-${state?.user?.id || '01'}`;

  container.innerHTML = `
    <div class="page-header" style="align-items:center;">
      <div>
        <h1 class="page-title">Leave Statement</h1>
      </div>
    </div>

    <div class="meta-strip">
      <div class="meta-strip-items">
        <div class="meta-strip-item">
          <span class="meta-strip-label">Account</span>
          <span class="meta-strip-val">${esc(state?.user?.full_name || 'Employee')}</span>
        </div>
        <div class="meta-strip-item">
          <span class="meta-strip-label">Employee ID</span>
          <span class="meta-strip-val mono">${esc(empCode)}</span>
        </div>
        <div class="meta-strip-item">
          <span class="meta-strip-label">Year</span>
          <span class="meta-strip-val mono">${esc(curYear)}</span>
        </div>
        <div class="meta-strip-item">
          <span class="meta-strip-label">Entries</span>
          <span class="meta-strip-val mono">${allEntries.length}</span>
        </div>
      </div>
      <span class="meta-strip-badge is-neutral">LEDGER</span>
    </div>

    <div class="grid-3" style="margin-bottom:18px;">
      <div class="kpi-card highlight">
        <div class="kpi-head">
          <span class="kpi-label">Paid Leave (PL)</span>
          <span class="kpi-icon">${icons.kpiCalendar}</span>
        </div>
        <span class="kpi-value num">${bal.pl_balance}</span>
        <span class="kpi-meta num">Available ${bal.pl_available ?? bal.pl_balance}</span>
      </div>
      <div class="kpi-card">
        <div class="kpi-head">
          <span class="kpi-label">Holiday Work (HW)</span>
          <span class="kpi-icon">${icons.kpiCompOff}</span>
        </div>
        <span class="kpi-value num">${bal.co_balance}</span>
        <span class="kpi-meta num">Available ${bal.co_available ?? bal.co_balance}</span>
      </div>
      <div class="kpi-card">
        <div class="kpi-head">
          <span class="kpi-label">Total Balance</span>
          <span class="kpi-icon">${icons.kpiClock}</span>
        </div>
        <span class="kpi-value num">${totalBal}</span>
        <span class="kpi-meta">Combined PL + HW days</span>
      </div>
    </div>

    <div class="card">
      <div class="filter-toolbar">
        <div class="tabs" id="st-type-seg" style="margin-bottom:0;">
          <button type="button" class="tab-btn active" data-val=""><span>All</span></button>
          <button type="button" class="tab-btn" data-val="PL"><span>Paid Leave</span></button>
          <button type="button" class="tab-btn" data-val="CO"><span>Holiday Work</span></button>
        </div>

        <input id="st-search" type="search" class="input" style="flex:1;min-width:170px;" placeholder="Search description..." />

        <select id="st-activity" class="input" style="width:auto;min-width:155px;" aria-label="Filter by activity">
          <option value="ALL">All Activities</option>
          <option value="GRANT">Grants &amp; Opening</option>
          <option value="LEAVE">Leaves Taken</option>
          <option value="COMPOFF">Holiday Work Earned</option>
          <option value="CARRY">Carry-Forward</option>
          <option value="ADJUST">Refunds &amp; Adjustments</option>
        </select>

        <select id="st-sort" class="input" style="width:auto;min-width:140px;" aria-label="Sort entries">
          <option value="NEWEST">Newest First</option>
          <option value="OLDEST">Oldest First</option>
          <option value="TYPE">Type (HW / PL)</option>
        </select>

        <span class="meta-chip num" id="st-count"></span>
        <button type="button" class="btn btn-outline btn-sm" id="btn-export-statement">
          ${icons.download}
          <span>Export CSV</span>
        </button>
      </div>

      <div id="st-table-mount"></div>
    </div>
  `;

  container.querySelectorAll('#st-type-seg .tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      typeFilter = btn.dataset.val;
      container.querySelectorAll('#st-type-seg .tab-btn').forEach((x) => x.classList.toggle('active', x === btn));
      renderRows();
    });
  });

  container.querySelector('#btn-export-statement').addEventListener('click', () => {
    const entries = getFiltered();
    if (!entries.length) { toast('No statement entries to export.', 'info'); return; }
    downloadCsv(
      `ornate-leave-statement-${todayIstYmd()}.csv`,
      ['Date', 'Type', 'Activity', 'Days Impact', 'Year', 'Recorded By', 'Description'],
      entries.map((e) => [String(e.created_at || '').slice(0, 10), e.bucket === 'CO' ? 'HW' : e.bucket, activityMeta(e.tx_type).label, e.delta ?? 0, e.calendar_year || '', e.actor_name || 'System', e.reason || ''])
    );
    toast(`Exported ${entries.length} statement ${entries.length === 1 ? 'entry' : 'entries'}.`, 'success');
  });

  container.querySelector('#st-search').addEventListener('input', (e) => { searchQ = e.target.value; renderRows(); });
  container.querySelector('#st-activity').addEventListener('change', (e) => { activityFilter = e.target.value; renderRows(); });
  container.querySelector('#st-sort').addEventListener('change', (e) => { sortMode = e.target.value; renderRows(); });

  renderRows();
}
