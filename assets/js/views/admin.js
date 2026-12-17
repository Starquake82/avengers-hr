/**
 * HR & Policy Operations Console (#/admin)
 * - Paid Leave (PL) + Comp-Off (CO) Balance Adjustments (no auto-populated fields + confirmation popup)
 * - Company Leave Policy & Holidays (confirmation popups on all important changes)
 * - Pause Saturday Off (Date Range or Indefinitely until turned on, notifies everyone + confirmation popup)
 * - Automatic Year-End Carry-Forward Preview & Payroll CSV Export
 */

import { api, isDemoMode } from '../api.js';
import { todayIstYmd } from '../calendar-engine.js';
import { esc, avatarHtml, fmtDate, fmtInr, icons, confirmModal, openModal, toast, downloadCsv } from '../ui.js';

export async function renderAdmin(container, state, refreshApp, initialTab = 'adjustments') {
  const canManage = ['ADMIN', 'DIRECTOR'].includes(state.user.role);
  const validTabs = ['adjustments', 'settlements', 'policy', 'travel-rates', 'holidays', 'departments', 'carryforward'];
  let activeTab = validTabs.includes(initialTab) ? initialTab : 'adjustments';
  let selectedCfToYear = state.settings.current_active_year + 1;

  async function draw() {
    const year = state.settings.current_active_year;
    const cfYearOptions = [year, year + 1, year + 2, year + 3, year + 4];
    if (!cfYearOptions.includes(selectedCfToYear)) cfYearOptions.unshift(selectedCfToYear);

    const [usersRes, holRes, cfRes, catRes, setRes] = await Promise.all([
      api.get(`admin/users?year=${year}`),
      api.get(`holidays?year=${year}`),
      api.get(`admin/carry-forward/preview?to_year=${selectedCfToYear}`),
      api.get('admin/org-catalog'),
      api.get(`settlements?year=${year}`).catch(() => ({ settlements: [] }))
    ]);

    const users = usersRes.users || [];
    const holidays = holRes.holidays || [];
    const cf = cfRes.preview;
    const departments = catRes.departments || [];
    const designations = catRes.designations || [];
    const settlements = setRes.settlements || [];
    const hwPoolCount = users.filter((u) => u.is_active && u.role !== 'DIRECTOR' && Number(u.balances?.co_available || 0) > 0).length;

    container.innerHTML = `
      <div class="page-header" style="align-items:center;">
        <div>
          <h1 class="page-title">HR &amp; Policy</h1>
        </div>
        <div class="flex-row">
          <button class="btn btn-outline btn-sm" id="btn-export-payroll">Export Leave CSV</button>
        </div>
      </div>

      <div class="tabs">
        ${canManage ? `
          <button class="tab-btn ${activeTab === 'adjustments' ? 'active' : ''}" data-tab="adjustments">
            <span>Balance Adjustments</span>
          </button>
          <button class="tab-btn ${activeTab === 'settlements' ? 'active' : ''}" data-tab="settlements">
            <span>Settlements</span>
            ${hwPoolCount ? `<span class="tab-count num">${hwPoolCount}</span>` : ''}
          </button>
          <button class="tab-btn ${activeTab === 'policy' ? 'active' : ''}" data-tab="policy">
            <span>Leave Policy</span>
          </button>
          <button class="tab-btn ${activeTab === 'travel-rates' ? 'active' : ''}" data-tab="travel-rates">
            <span>Travel Rates</span>
          </button>
          <button class="tab-btn ${activeTab === 'holidays' ? 'active' : ''}" data-tab="holidays">
            <span>Holidays</span>
            <span class="tab-count num">${holidays.length}</span>
          </button>
          <button class="tab-btn ${activeTab === 'departments' ? 'active' : ''}" data-tab="departments">
            <span>Departments &amp; Roles</span>
            <span class="tab-count num">${departments.length + designations.length}</span>
          </button>
        ` : ''}
        <button class="tab-btn ${activeTab === 'carryforward' ? 'active' : ''}" data-tab="carryforward">
          <span>Carry-Forward (${selectedCfToYear})</span>
        </button>
      </div>

      <div id="admin-tab-body"></div>
    `;

    container.querySelectorAll('.tab-btn').forEach((b) => {
      b.addEventListener('click', () => { activeTab = b.dataset.tab; draw(); });
    });

    container.querySelector('#btn-export-payroll').addEventListener('click', () => {
      if (!isDemoMode()) {
        window.location.href = api.exportPayrollUrl(year);
        return;
      }
      const rows = users.map((u) => [
        u.emp_code || '', u.full_name, u.mobile, u.department, u.role,
        ['DIRECTOR', 'ADMIN'].includes(u.role) ? 'NA' : u.saturday_batch,
        u.balances.pl_balance, u.balances.co_balance
      ]);
      downloadCsv(`ornate-leave-summary-${year}.csv`,
        ['Emp Code', 'Name', 'Mobile', 'Department', 'Role', 'Saturday Batch', 'PL Balance', 'HW Balance'],
        rows
      );
      toast('Leave summary CSV downloaded.', 'success', 'CSV Exported');
    });

    const body = container.querySelector('#admin-tab-body');

    /* --- TAB 1: BALANCE ADJUSTMENTS (NO AUTO-POPULATED FIELDS + CONFIRMATION) --- */
    if (activeTab === 'adjustments' && canManage) {
      const activeUsers = users.filter((u) => u.is_active && u.role !== 'DIRECTOR');
      const userOpts = activeUsers.map((u) =>
        `<option value="${u.id}" data-name="${esc(u.full_name)}">${esc(u.full_name)} (${esc(u.department)}) — ${u.balances.pl_balance} PL · ${u.balances.co_balance} HW</option>`
      ).join('');

      body.innerHTML = `
        <div class="grid-2">
          <div class="card">
            <h2 class="section-title">Manual Balance Adjustment</h2>
            <form id="adj-form" class="form-grid">
              <div class="field">
                <label for="adj-user">Employee(s)</label>
                <select id="adj-user" class="input" required>
                  <option value="" disabled selected>Select employee or All Employees...</option>
                  <option value="ALL" data-name="All Active Employees (${activeUsers.length})">All Active Employees (${activeUsers.length})</option>
                  ${userOpts}
                </select>
              </div>
              <div class="form-grid cols-2">
                <div class="field">
                  <label for="adj-bucket">Leave Type</label>
                  <select id="adj-bucket" class="input" required>
                    <option value="" disabled selected>Select leave type...</option>
                    <option value="PL">Paid Leave (PL)</option>
                    <option value="CO">Holiday Work (HW)</option>
                  </select>
                </div>
                <div class="field">
                  <label for="adj-delta">Delta Days (+ Credit / - Debit)</label>
                  <input id="adj-delta" type="number" step="0.5" class="input num" placeholder="e.g. 2 or -1.5" required />
                </div>
              </div>
              <div class="field">
                <label for="adj-reason">Reason (Mandatory — Audited &amp; Sent to Employee)</label>
                <textarea id="adj-reason" class="input" placeholder="e.g., Opening balance reconciliation from HR register" required></textarea>
              </div>
              <button type="submit" class="btn btn-gold btn-block">Apply Balance Adjustment</button>
            </form>
          </div>

          <div class="card">
            <h2 class="section-title">Current Team Balances (${year})</h2>
            <div class="compact-list">
              ${activeUsers.map((u) => `
                <div class="compact-row">
                  <div class="compact-row-main">
                    ${avatarHtml(u.full_name, u.avatar_url, 'xs')}
                    <div class="compact-row-text">
                      <div class="compact-row-title">${esc(u.full_name)}</div>
                      <div class="compact-row-sub">${esc(u.department)}</div>
                    </div>
                  </div>
                  <div class="mono" style="font-size:12.5px;white-space:nowrap;">
                    <strong class="text-gold">${u.balances.pl_balance}</strong> PL &middot;
                    <strong class="text-strong">${u.balances.co_balance}</strong> HW
                  </div>
                </div>
              `).join('')}
            </div>
          </div>
        </div>
      `;

      body.querySelector('#adj-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const userSel = body.querySelector('#adj-user');
        const bucketSel = body.querySelector('#adj-bucket');
        const deltaVal = Number(body.querySelector('#adj-delta').value);
        const reasonVal = body.querySelector('#adj-reason').value.trim();

        if (!userSel.value) { toast('Please select an employee.', 'error'); return; }
        if (!bucketSel.value) { toast('Please select a leave type.', 'error'); return; }
        if (!deltaVal) { toast('Enter a non-zero delta.', 'error'); return; }

        const isAll = userSel.value === 'ALL';
        const empName = userSel.options[userSel.selectedIndex]?.dataset?.name || 'Employee';
        const bucketLabel = bucketSel.value === 'CO' ? 'HW' : 'PL';
        const sign = deltaVal > 0 ? `+${deltaVal}` : `${deltaVal}`;
        const ok = await confirmModal({
          title: isAll ? 'Confirm Bulk Balance Adjustment' : 'Confirm Balance Adjustment',
          message: isAll
            ? `Apply ${sign} day(s) of ${bucketLabel} for ALL ${activeUsers.length} active employee(s)? Each adjustment will be audited and notified in-app.`
            : `Apply ${sign} day(s) of ${bucketLabel} for ${empName}? This will be audited and the employee will be notified.`,
          detailHtml: `<div class="callout callout-gold"><span class="callout-eyebrow">Audit Reason</span><div class="callout-body">${esc(reasonVal)}</div></div>`,
          confirmText: isAll ? `Apply to All (${activeUsers.length})` : 'Apply Adjustment',
          cancelText: 'Cancel'
        });
        if (!ok) return;

        try {
          const payload = isAll
            ? { apply_all: true, bucket: bucketSel.value, delta: deltaVal, reason: reasonVal }
            : { user_id: Number(userSel.value), bucket: bucketSel.value, delta: deltaVal, reason: reasonVal };
          const res = await api.post('admin/adjust-balance', payload);
          toast(res.message, 'success', 'Balance Updated');
          await refreshApp();
        } catch (err) { toast(err.message, 'error'); }
      });
    }

    /* --- TAB 2: POLICY, SATURDAY OFF PAUSE & HOLIDAYS (ALL WITH CONFIRMATION POPUPS) --- */
    if (activeTab === 'policy' && canManage) {
      const s = state.settings;
      const isPaused = Boolean(s.saturday_pause_active);
      const today = todayIstYmd();
      let pauseMode = 'RANGE';

      const activeTeam = users.filter((u) => u.is_active && !['DIRECTOR', 'ADMIN'].includes(u.role));
      const batchACount = activeTeam.filter((u) => u.saturday_batch === 'BATCH_A').length;
      const batchBCount = activeTeam.filter((u) => u.saturday_batch === 'BATCH_B').length;

      let fifthWorkVal = s.fifth_saturday_working ? '1' : '0';
      let prorataVal = s.prorata_new_joiners ? '1' : '0';

      body.innerHTML = `
        <div class="policy-grid-3">
          <!-- Card 1: Annual Quota & Accrual -->
          <form id="policy-quota-form" class="card policy-card">
            <div class="policy-card-head">
              <div>
                <h2 class="card-title">Annual Quota</h2>
                <div class="text-muted" style="font-size:12.5px;margin-top:2px;">PL allowance &amp; accrual</div>
              </div>
              <button type="button" class="btn btn-outline btn-sm" id="btn-policy-history">History</button>
            </div>
            <div class="form-grid">
              <div class="field">
                <label for="pol-pl">Annual Paid Leave (Days / Year)</label>
                <input id="pol-pl" type="number" step="0.5" min="0" max="60" class="input num" value="${s.default_annual_pl}" required />
              </div>
              <div class="field">
                <label for="pol-cap">Carry-Forward Cap (Days)</label>
                <input id="pol-cap" type="number" step="0.5" min="0" class="input num" value="${s.carry_forward_cap ?? ''}" placeholder="Unlimited" />
              </div>
              <div class="field">
                <label>Mid-Year Joiner Accrual</label>
                <div class="seg-group" id="pol-prorata-seg">
                  <button type="button" class="seg-btn ${prorataVal === '1' ? 'active' : ''}" data-val="1">Pro-Rate</button>
                  <button type="button" class="seg-btn ${prorataVal === '0' ? 'active' : ''}" data-val="0">Full Quota</button>
                </div>
              </div>
            </div>
            <div class="policy-card-foot">
              <button type="submit" class="btn btn-gold">Save Leave Policy</button>
            </div>
          </form>

          <!-- Card 2: Saturday Rules -->
          <form id="policy-sat-form" class="card policy-card">
            <div class="policy-card-head">
              <div>
                <h2 class="card-title">Saturday Rules</h2>
                <div class="text-muted" style="font-size:12.5px;margin-top:2px;">Batch schedule &amp; 5th Saturday</div>
              </div>
              <span class="badge badge-neutral num">${activeTeam.length} Active</span>
            </div>
            <div class="form-grid">
              <div class="field">
                <label>5th Saturday of the Month</label>
                <div class="seg-group" id="pol-5th-seg">
                  <button type="button" class="seg-btn ${fifthWorkVal === '1' ? 'active' : ''}" data-val="1">Working Day</button>
                  <button type="button" class="seg-btn ${fifthWorkVal === '0' ? 'active' : ''}" data-val="0">Off for All</button>
                </div>
              </div>
              <div class="policy-batch-list">
                <div class="policy-batch-row">
                  <div>
                    <div class="text-strong">Batch A</div>
                    <div class="text-muted" style="font-size:11.5px;">1st &amp; 3rd Saturdays Off</div>
                  </div>
                  <span class="badge badge-neutral num">${batchACount}</span>
                </div>
                <div class="policy-batch-row">
                  <div>
                    <div class="text-strong">Batch B</div>
                    <div class="text-muted" style="font-size:11.5px;">2nd &amp; 4th Saturdays Off</div>
                  </div>
                  <span class="badge badge-neutral num">${batchBCount}</span>
                </div>
              </div>
            </div>
            <div class="policy-card-foot">
              <button type="submit" class="btn btn-gold">Save Saturday Rules</button>
            </div>
          </form>

          <!-- Card 3: Pause Saturday Off -->
          <div class="card policy-card">
            <div class="policy-card-head">
              <div>
                <h2 class="card-title">Pause Saturday Off</h2>
                <div class="text-muted" style="font-size:12.5px;margin-top:2px;">Temporary peak-week override</div>
              </div>
              <span class="badge ${isPaused ? 'badge-gold' : 'badge-neutral'}">${isPaused ? 'Paused' : 'Normal'}</span>
            </div>

            ${isPaused ? `
              <div class="alert-box alert-warn" style="margin-top:0;">
                <strong>Saturday Off is currently paused</strong><br>
                ${s.saturday_pause_end
                  ? `Active window: <strong class="num">${fmtDate(s.saturday_pause_start)}</strong> &ndash; <strong class="num">${fmtDate(s.saturday_pause_end)}</strong>`
                  : `Paused indefinitely since <strong class="num">${fmtDate(s.saturday_pause_start)}</strong> until turned on again.`}
              </div>
              <div class="policy-card-foot">
                <button type="button" class="btn btn-gold" id="btn-sat-resume">Resume Saturday Off</button>
              </div>
            ` : `
              <form id="sat-pause-form" class="form-grid" style="flex:1;display:flex;flex-direction:column;">
                <div class="field">
                  <label>Pause Duration</label>
                  <div class="seg-group" id="sat-pause-seg">
                    <button type="button" class="seg-btn active" data-mode="RANGE">Date Range</button>
                    <button type="button" class="seg-btn" data-mode="INDEFINITE">Indefinite</button>
                  </div>
                </div>
                <div class="form-grid" id="sat-pause-dates">
                  <div class="field">
                    <label for="sp-start">From Date</label>
                    <input id="sp-start" type="date" class="input" value="${today}" required />
                  </div>
                  <div class="field">
                    <label for="sp-end">To Date</label>
                    <input id="sp-end" type="date" class="input" value="${today}" required />
                  </div>
                </div>
                <div class="policy-card-foot">
                  <button type="submit" class="btn btn-matte-dark">Pause &amp; Notify</button>
                </div>
              </form>
            `}
          </div>
        </div>
      `;

      body.querySelectorAll('#pol-prorata-seg .seg-btn').forEach((b) => {
        b.addEventListener('click', () => {
          prorataVal = b.dataset.val;
          body.querySelectorAll('#pol-prorata-seg .seg-btn').forEach((x) => x.classList.toggle('active', x === b));
        });
      });
      body.querySelectorAll('#pol-5th-seg .seg-btn').forEach((b) => {
        b.addEventListener('click', () => {
          fifthWorkVal = b.dataset.val;
          body.querySelectorAll('#pol-5th-seg .seg-btn').forEach((x) => x.classList.toggle('active', x === b));
        });
      });

      body.querySelector('#btn-policy-history').addEventListener('click', async () => {
        try {
          const hRes = await api.get('admin/settings/history');
          const rows = hRes.history || [];
          openModal({
            title: 'Company Leave Policy — SCD History',
            bodyHtml: rows.length ? `
              <div class="scd-timeline">
                ${rows.map((r) => `
                  <div class="scd-row ${r.is_current ? 'is-current' : ''}">
                    <div class="flex-between">
                      <span class="text-strong">${r.is_current ? 'Current Active Policy' : 'Historical Version'}</span>
                      <span class="badge ${r.is_current ? 'badge-gold-soft' : 'badge-neutral'}">${r.is_current ? 'Active' : 'Closed'}</span>
                    </div>
                    <div class="text-muted num" style="font-size:12px;">
                      Effective: ${esc(r.effective_from)} &rarr; ${r.effective_to ? esc(r.effective_to) : 'Present'} &middot; By ${esc(r.changed_by_name)}
                    </div>
                    <div style="font-size:12.5px;">
                      Annual PL: <strong>${r.default_annual_pl}</strong> &middot; 5th Sat: <strong>${r.fifth_saturday_working ? 'Working' : 'Off'}</strong> &middot;
                      Fuel Rate: <strong class="num">₹${Number(r.fuel_rate_per_km ?? 4).toFixed(2)}/km</strong> &middot;
                      Outstation: <strong class="num">₹${Number(r.outstation_daily_rate ?? 400).toFixed(0)}/day</strong> &middot;
                      Sat Pause: <strong>${r.saturday_pause_active ? (r.saturday_pause_end ? `${r.saturday_pause_start} to ${r.saturday_pause_end}` : `Indefinite from ${r.saturday_pause_start}`) : 'Normal'}</strong>
                    </div>
                    ${r.change_note ? `<div class="text-muted" style="font-size:12px;">Note: ${esc(r.change_note)}</div>` : ''}
                  </div>
                `).join('')}
              </div>
            ` : '<div class="empty-state">No policy history recorded yet.</div>'
          });
        } catch (err) { toast(err.message, 'error'); }
      });

      const handleSavePolicy = async (e) => {
        e.preventDefault();
        const annualPl = Number(body.querySelector('#pol-pl').value);
        const fifthWork = fifthWorkVal === '1';
        const prorata = prorataVal === '1';
        const capVal = body.querySelector('#pol-cap').value;
        const ok = await confirmModal({
          title: 'Save Leave Policy?',
          message: `This affects ${activeTeam.length} active Ornatians (${batchACount} Batch A · ${batchBCount} Batch B). Previous policy will be archived in SCD history.`,
          detailHtml: `
            <div class="alert-box alert-warn" style="margin-top:0;">
              <div><strong>Annual PL Quota:</strong> ${annualPl} days</div>
              <div><strong>5th Saturday:</strong> ${fifthWork ? 'Working Day' : 'OFF for all'}</div>
              <div><strong>Mid-Year Pro-Rata:</strong> ${prorata ? 'Yes' : 'No'}</div>
              <div><strong>Carry-Forward Cap:</strong> ${capVal === '' ? 'Unlimited' : `${capVal} days`}</div>
            </div>
          `,
          confirmText: 'Save Leave Policy',
          cancelText: 'Cancel'
        });
        if (!ok) return;

        try {
          const res = await api.post('admin/settings', {
            default_annual_pl: annualPl,
            fifth_saturday_working: fifthWork,
            prorata_new_joiners: prorata,
            carry_forward_cap: capVal === '' ? null : Number(capVal)
          });
          toast(res.message, 'success', 'Policy Updated');
          await refreshApp();
        } catch (err) { toast(err.message, 'error'); }
      };

      body.querySelector('#policy-quota-form').addEventListener('submit', handleSavePolicy);
      body.querySelector('#policy-sat-form').addEventListener('submit', handleSavePolicy);

      const resumeBtn = body.querySelector('#btn-sat-resume');
      if (resumeBtn) {
        resumeBtn.addEventListener('click', async () => {
          const ok = await confirmModal({
            title: 'Resume Regular Saturday Off?',
            message: 'Batch A and Batch B Saturday Off rules will resume immediately, and everyone on the team will receive a notification.',
            confirmText: 'Resume & Notify Everyone',
            cancelText: 'Cancel'
          });
          if (!ok) return;
          try {
            const res = await api.post('admin/saturday-pause', { mode: 'RESUME' });
            toast(res.message, 'success', 'Saturday Off Resumed');
            await refreshApp();
          } catch (err) { toast(err.message, 'error'); }
        });
      }

      const pauseForm = body.querySelector('#sat-pause-form');
      if (pauseForm) {
        const datesWrap = body.querySelector('#sat-pause-dates');
        const spStart = body.querySelector('#sp-start');
        const spEnd = body.querySelector('#sp-end');

        body.querySelectorAll('#sat-pause-seg .seg-btn').forEach((b) => {
          b.addEventListener('click', () => {
            pauseMode = b.dataset.mode;
            body.querySelectorAll('#sat-pause-seg .seg-btn').forEach((x) => x.classList.toggle('active', x === b));
            const showDates = pauseMode === 'RANGE';
            datesWrap.style.display = showDates ? '' : 'none';
            spStart.required = showDates;
            spEnd.required = showDates;
          });
        });

        pauseForm.addEventListener('submit', async (e) => {
          e.preventDefault();
          const start = spStart.value;
          const end = spEnd.value;
          if (pauseMode === 'RANGE' && end < start) {
            toast('To Date cannot be before From Date.', 'error');
            return;
          }
          const summary = pauseMode === 'INDEFINITE'
            ? `Pause Saturday Off from ${fmtDate(today)} until turned on again.`
            : `Pause Saturday Off from ${fmtDate(start)} to ${fmtDate(end)}.`;
          const ok = await confirmModal({
            title: 'Pause Saturday Off & Notify Everyone?',
            message: `Impacts ${activeTeam.length} active team members (${batchACount} Batch A · ${batchBCount} Batch B). An Official Circular will be published and everyone notified.`,
            detailHtml: `<div class="alert-box alert-warn" style="margin-top:0;">${esc(summary)}</div>`,
            confirmText: 'Confirm & Notify Everyone',
            cancelText: 'Cancel'
          });
          if (!ok) return;
          try {
            const res = await api.post('admin/saturday-pause', {
              mode: pauseMode,
              start_date: start,
              end_date: end
            });
            toast(res.message, 'success', 'Saturday Off Paused');
            await refreshApp();
          } catch (err) { toast(err.message, 'error'); }
        });
      }
    }

    /* --- TAB: TRAVEL & OUTSTATION RATES --- */
    if (activeTab === 'travel-rates' && canManage) {
      const s = state.settings;
      body.innerHTML = `
        <div class="flex-between mb-16" style="gap:10px;flex-wrap:wrap;">
          <div>
            <h2 class="card-title" style="margin:0;">Travel &amp; Outstation Allowance Rates</h2>
            <div class="text-muted" style="font-size:12.5px;margin-top:2px;">Configure company reimbursement rates for 2-Wheeler Fuel and Outstation Work Travel.</div>
          </div>
          <button type="button" class="btn btn-outline btn-sm" id="btn-travel-rates-history">Rate History</button>
        </div>

        <div class="policy-grid-3">
          <form id="tr-fuel-rate-form" class="card policy-card">
            <div class="policy-card-head">
              <div>
                <h2 class="card-title">2-Wheeler Fuel Rate</h2>
                <div class="text-muted" style="font-size:12.5px;margin-top:2px;">Official local travel petrol allowance</div>
              </div>
              <span class="badge badge-gold-soft num">₹${Number(s.fuel_rate_per_km ?? 4).toFixed(2)}/km</span>
            </div>
            <div class="form-grid">
              <div class="field">
                <label for="tr-pol-fuel">Allowance Rate (₹ per km)</label>
                <input id="tr-pol-fuel" type="number" step="0.25" min="0" max="200" class="input num" value="${Number(s.fuel_rate_per_km ?? 4).toFixed(2)}" required />
              </div>
              <div class="field">
                <label for="tr-pol-fuel-note">Change Note (Optional)</label>
                <input id="tr-pol-fuel-note" type="text" class="input" placeholder="e.g., Revised petrol rate effective Dec 2026" />
              </div>
              <div class="text-muted" style="font-size:12px;line-height:1.45;">
                Applies to all new 2-Wheeler Fuel entries immediately. Past entries keep their snapshotted rate and every revision is archived in SCD Type 2 history.
              </div>
            </div>
            <div class="policy-card-foot">
              <button type="submit" class="btn btn-gold">Update Fuel Rate</button>
            </div>
          </form>

          <form id="tr-outstation-rate-form" class="card policy-card">
            <div class="policy-card-head">
              <div>
                <h2 class="card-title">Outstation Work Allowance</h2>
                <div class="text-muted" style="font-size:12.5px;margin-top:2px;">Fixed daily allowance for outstation travel</div>
              </div>
              <span class="badge badge-purple-soft num">₹${Number(s.outstation_daily_rate ?? 400).toFixed(0)}/day</span>
            </div>
            <div class="form-grid">
              <div class="field">
                <label for="tr-pol-outstation">Daily Allowance Rate (₹ per day)</label>
                <input id="tr-pol-outstation" type="number" step="10" min="0" max="10000" class="input num" value="${Number(s.outstation_daily_rate ?? 400).toFixed(2)}" required />
              </div>
              <div class="field">
                <label for="tr-pol-outstation-note">Change Note (Optional)</label>
                <input id="tr-pol-outstation-note" type="text" class="input" placeholder="e.g., Revised outstation allowance effective Dec 2026" />
              </div>
              <div class="text-muted" style="font-size:12px;line-height:1.45;">
                Applies to all new Outstation Work entries immediately. Past entries retain their snapshotted daily rate and every revision is archived in SCD Type 2 history.
              </div>
            </div>
            <div class="policy-card-foot">
              <button type="submit" class="btn btn-gold">Update Outstation Rate</button>
            </div>
          </form>
        </div>
      `;

      body.querySelector('#btn-travel-rates-history').addEventListener('click', async () => {
        try {
          const hRes = await api.get('admin/settings/history');
          const rows = hRes.history || [];
          openModal({
            title: 'Travel & Policy Rates — SCD History',
            bodyHtml: rows.length ? `
              <div class="scd-timeline">
                ${rows.map((r) => `
                  <div class="scd-row ${r.is_current ? 'is-current' : ''}">
                    <div class="flex-between">
                      <span class="text-strong">${r.is_current ? 'Current Active Rates' : 'Historical Version'}</span>
                      <span class="badge ${r.is_current ? 'badge-gold-soft' : 'badge-neutral'}">${r.is_current ? 'Active' : 'Closed'}</span>
                    </div>
                    <div class="text-muted num" style="font-size:12px;">
                      Effective: ${esc(r.effective_from)} &rarr; ${r.effective_to ? esc(r.effective_to) : 'Present'} &middot; By ${esc(r.changed_by_name)}
                    </div>
                    <div style="font-size:12.5px;">
                      2-Wheeler Fuel: <strong class="num">₹${Number(r.fuel_rate_per_km ?? 4).toFixed(2)}/km</strong> &middot;
                      Outstation Work: <strong class="num">₹${Number(r.outstation_daily_rate ?? 400).toFixed(0)}/day</strong>
                    </div>
                    ${r.change_note ? `<div class="text-muted" style="font-size:12px;">Note: ${esc(r.change_note)}</div>` : ''}
                  </div>
                `).join('')}
              </div>
            ` : '<div class="empty-state">No rate history recorded yet.</div>'
          });
        } catch (err) { toast(err.message, 'error'); }
      });

      body.querySelector('#tr-fuel-rate-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const newRate = Math.round(Number(body.querySelector('#tr-pol-fuel').value) * 100) / 100;
        const oldRate = Number(s.fuel_rate_per_km ?? 4);
        const note = body.querySelector('#tr-pol-fuel-note').value.trim();
        if (Number.isNaN(newRate) || newRate < 0 || newRate > 200) {
          toast('Enter a valid fuel rate between ₹0 and ₹200 per km.', 'error');
          return;
        }
        const ok = await confirmModal({
          title: 'Update 2-Wheeler Fuel Rate?',
          message: `Change fuel rate from ₹${oldRate.toFixed(2)}/km to ₹${newRate.toFixed(2)}/km?`,
          detailHtml: `<div class="alert-box alert-warn" style="margin-top:0;">Past travel logs remain untouched. New entries will calculate at <strong>₹${newRate.toFixed(2)}/km</strong>.</div>`,
          confirmText: 'Update Rate',
          cancelText: 'Cancel'
        });
        if (!ok) return;
        try {
          const res = await api.post('admin/settings', {
            fuel_rate_per_km: newRate,
            change_note: note || `2-Wheeler Fuel Rate: ₹${oldRate.toFixed(2)}/km → ₹${newRate.toFixed(2)}/km`
          });
          toast(res.message, 'success', 'Fuel Rate Updated');
          await refreshApp();
        } catch (err) { toast(err.message, 'error'); }
      });

      body.querySelector('#tr-outstation-rate-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const newRate = Math.round(Number(body.querySelector('#tr-pol-outstation').value) * 100) / 100;
        const oldRate = Number(s.outstation_daily_rate ?? 400);
        const note = body.querySelector('#tr-pol-outstation-note').value.trim();
        if (Number.isNaN(newRate) || newRate < 0 || newRate > 10000) {
          toast('Enter a valid outstation rate between ₹0 and ₹10,000 per day.', 'error');
          return;
        }
        const ok = await confirmModal({
          title: 'Update Outstation Work Allowance?',
          message: `Change outstation daily allowance from ₹${oldRate.toFixed(2)}/day to ₹${newRate.toFixed(2)}/day?`,
          detailHtml: `<div class="alert-box alert-warn" style="margin-top:0;">Past outstation logs remain untouched. New entries will calculate at <strong>₹${newRate.toFixed(2)}/day</strong>.</div>`,
          confirmText: 'Update Rate',
          cancelText: 'Cancel'
        });
        if (!ok) return;
        try {
          const res = await api.post('admin/settings', {
            outstation_daily_rate: newRate,
            change_note: note || `Outstation Allowance: ₹${oldRate.toFixed(2)}/day → ₹${newRate.toFixed(2)}/day`
          });
          toast(res.message, 'success', 'Outstation Rate Updated');
          await refreshApp();
        } catch (err) { toast(err.message, 'error'); }
      });
    }

    /* --- TAB: COMPANY HOLIDAYS --- */
    if (activeTab === 'holidays' && canManage) {
      body.innerHTML = `
        <div class="card">
          <div class="flex-between" style="margin-bottom:14px;">
            <div>
              <h2 class="section-title" style="margin:0;">Company Holiday Calendar (${year})</h2>
              <div class="text-muted" style="font-size:12.5px;margin-top:2px;">Official paid holidays excluded from leave deductions</div>
            </div>
            <button type="button" class="btn btn-outline btn-sm" id="btn-export-holidays">Export CSV</button>
          </div>
          <form id="hol-form" class="form-grid cols-2" style="margin-bottom:18px;">
            <input id="hol-date" type="date" class="input" required />
            <div class="flex-row" style="flex-wrap:nowrap;">
              <input id="hol-name" type="text" class="input" placeholder="Holiday name" required />
              <button type="submit" class="btn btn-gold btn-sm">Add Holiday</button>
            </div>
          </form>
          ${holidays.length ? `
            <div class="compact-list">
              ${holidays.map((h) => `
                <div class="compact-row">
                  <div>
                    <span class="compact-row-title">${esc(h.name)}</span>
                    <span class="text-muted num" style="margin-left:10px;">${fmtDate(h.holiday_date)}</span>
                  </div>
                  <div class="flex-row" style="gap:6px;">
                    <button type="button" class="btn btn-outline btn-sm btn-edit-hol" data-id="${h.id}" data-name="${esc(h.name)}" data-ymd="${esc(h.holiday_date)}">Edit</button>
                    <button type="button" class="btn btn-danger btn-sm btn-del-hol" data-id="${h.id}" data-name="${esc(h.name)}" data-date="${esc(fmtDate(h.holiday_date))}">Remove</button>
                  </div>
                </div>
              `).join('')}
            </div>
          ` : '<div class="empty-state">No holidays added for this year yet.</div>'}
        </div>
      `;

      body.querySelector('#btn-export-holidays').addEventListener('click', () => {
        if (!holidays.length) { toast('No holidays to export.', 'info'); return; }
        downloadCsv(
          `ornate-holidays-${year}.csv`,
          ['Date', 'Holiday Name', 'Year'],
          holidays.map((h) => [h.holiday_date, h.name, year])
        );
        toast(`Exported ${holidays.length} holidays.`, 'success');
      });

      body.querySelector('#hol-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const hDate = body.querySelector('#hol-date').value;
        const hName = body.querySelector('#hol-name').value.trim();
        const ok = await confirmModal({
          title: 'Add Company Holiday?',
          message: `Add "${hName}" on ${fmtDate(hDate)} to the ${year} holiday calendar?`,
          confirmText: 'Add Holiday',
          cancelText: 'Cancel'
        });
        if (!ok) return;
        try {
          const res = await api.post('admin/holidays', { holiday_date: hDate, name: hName });
          toast(res.message, 'success', 'Holiday Added');
          draw();
        } catch (err) { toast(err.message, 'error'); }
      });

      body.querySelectorAll('.btn-edit-hol').forEach((b) => {
        b.addEventListener('click', () => {
          openModal({
            title: `Edit Holiday — ${b.dataset.name}`,
            bodyHtml: `
              <form id="edit-hol-form" class="form-grid">
                <div class="field">
                  <label>Holiday Name</label>
                  <input id="eh-name" class="input" value="${esc(b.dataset.name)}" required />
                </div>
                <div class="field">
                  <label>Holiday Date</label>
                  <input id="eh-date" type="date" class="input" value="${esc(b.dataset.ymd)}" required />
                </div>
                <div class="flex-row" style="justify-content:flex-end;gap:10px;margin-top:6px;">
                  <button type="button" class="btn btn-outline" id="eh-cancel">Cancel</button>
                  <button type="submit" class="btn btn-gold">Save Changes</button>
                </div>
              </form>
            `,
            onMount(box, close) {
              box.querySelector('#eh-cancel').addEventListener('click', close);
              box.querySelector('#edit-hol-form').addEventListener('submit', async (ev) => {
                ev.preventDefault();
                try {
                  await api.put(`admin/holidays/${b.dataset.id}`, {
                    name: box.querySelector('#eh-name').value.trim(),
                    holiday_date: box.querySelector('#eh-date').value
                  });
                  close();
                  toast('Holiday updated & logged.', 'success', 'Holiday Updated');
                  draw();
                } catch (err) { toast(err.message, 'error'); }
              });
            }
          });
        });
      });

      body.querySelectorAll('.btn-del-hol').forEach((b) => {
        b.addEventListener('click', async () => {
          let overlapHtml = '';
          try {
            const imp = await api.get(`admin/holidays/${b.dataset.id}/impact`);
            const ov = imp.overlapping_leaves || [];
            if (ov.length) {
              overlapHtml = `<div class="alert-box alert-danger" style="margin-top:0;"><strong>Impact Warning:</strong> ${ov.length} leave request(s) overlap this date (${ov.map((x) => `${esc(x.full_name)} [${esc(x.status)}]`).join(', ')}). Removing this holiday may affect working-day calculations.</div>`;
            }
          } catch (_) {}
          const ok = await confirmModal({
            title: 'Remove Holiday?',
            message: `Remove "${b.dataset.name}" (${b.dataset.date}) from the company holiday calendar?`,
            detailHtml: overlapHtml,
            confirmText: 'Remove Holiday',
            cancelText: 'Keep',
            danger: true
          });
          if (!ok) return;
          await api.del(`admin/holidays/${b.dataset.id}`);
          toast('Holiday removed & logged.', 'success', 'Holiday Deleted');
          draw();
        });
      });
    }

    /* --- TAB 3: AUTO CARRY-FORWARD FORECAST & HISTORY --- */
    if (activeTab === 'carryforward') {
      body.innerHTML = `
        <div class="card">
          <div class="flex-between" style="margin-bottom:14px;">
            <div>
              <div class="flex-row" style="gap:8px;margin-bottom:4px;">
                <h2 class="section-title" style="margin:0;">Calendar Year Rollover: ${cf.from_year} &rarr; ${cf.to_year}</h2>
                ${cf.already_executed
                  ? '<span class="badge badge-approved">Completed</span>'
                  : `<span class="badge badge-gold-soft">100% Automatic &middot; 01 Jan ${cf.to_year}</span>`}
              </div>
              <p class="text-muted" style="margin:0">
                Runs <strong>automatically</strong> on <strong>01 Jan ${cf.to_year}, 00:00 IST</strong> — carries over 100% of unused PL &amp; CO and credits +${cf.annual_pl_quota} PL annual grant (no manual action required).
              </p>
            </div>
            <div class="flex-row">
              <select id="cf-year-select" class="input" style="width:auto;min-width:140px;font-size:13px;font-weight:600;" aria-label="Select Carry-Forward Year">
                ${cfYearOptions.map((y) => `<option value="${y}" ${y === selectedCfToYear ? 'selected' : ''}>${y - 1} &rarr; ${y}</option>`).join('')}
              </select>
            </div>
          </div>
          ${cf.already_executed ? `<div class="alert-box alert-success" style="margin-top:0;margin-bottom:14px;">Automatic rollover for ${cf.to_year} completed on ${esc(cf.existing_run.executed_at)}.</div>` : ''}
          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr><th>Employee</th><th>Dept</th><th>Closing PL</th><th>Carry-Fwd CO</th><th>+${cf.to_year} Grant</th><th>Projected New PL</th></tr>
              </thead>
              <tbody>
                ${cf.employees.map((r) => `
                  <tr>
                    <td>
                      <div class="flex-row" style="gap:8px;flex-wrap:nowrap;">
                        ${avatarHtml(r.full_name, r.avatar_url, 'xs')}
                        <span class="text-strong">${esc(r.full_name)}</span>
                        ${r.employment_type === 'INTERN' ? '<span class="badge badge-intern" style="padding:1px 7px;font-size:10px;">Intern</span>' : ''}
                      </div>
                    </td>
                    <td class="text-muted">${esc(r.department)}</td>
                    <td class="num text-gold">${r.carry_forward_pl}</td>
                    <td class="num">${r.carry_forward_co}</td>
                    <td class="num delta-pos">+${r.new_year_pl_grant}</td>
                    <td class="num text-strong">${r.projected_new_pl}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        </div>
      `;

      body.querySelector('#cf-year-select').addEventListener('change', (e) => {
        selectedCfToYear = Number(e.target.value);
        draw();
      });
    }

    /* --- TAB 4: DEPARTMENTS & ROLES CATALOG --- */
    if (activeTab === 'departments' && canManage) {
      const catHistory = catRes.history || { departments: [], designations: [] };
      const renderCatalogCards = (items, kind) => {
        if (!items.length) return '<div class="empty-state">No entries yet.</div>';
        const label = kind === 'departments' ? 'department' : 'designation';
        return `
          <div class="org-mini-grid">
            ${items.map((it) => `
              <div class="org-mini-card" style="cursor:default;">
                <div class="org-mini-card-head">
                  <span class="org-mini-title">${esc(it.name)}</span>
                  ${it.id ? `
                    <div class="org-menu-wrap">
                      <button type="button" class="org-mini-dots" aria-haspopup="menu" aria-expanded="false" title="More actions" aria-label="Actions for ${esc(it.name)}">
                        <svg viewBox="0 0 24 24" width="15" height="15" fill="currentColor" aria-hidden="true"><circle cx="12" cy="5" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="12" cy="19" r="1.8"/></svg>
                      </button>
                      <div class="org-menu-pop" role="menu" style="display:none;">
                        <button type="button" class="org-menu-item btn-edit-cat" role="menuitem" data-kind="${kind}" data-id="${it.id}" data-name="${esc(it.name)}">Edit / Rename</button>
                        <button type="button" class="org-menu-item danger btn-del-cat" role="menuitem" data-kind="${kind}" data-id="${it.id}" data-name="${esc(it.name)}">Delete</button>
                      </div>
                    </div>
                  ` : ''}
                </div>
                <span class="org-mini-meta"><span class="org-mini-count num">${it.count}</span><span>member${it.count === 1 ? '' : 's'}</span></span>
              </div>
            `).join('')}
          </div>
        `;
      };

      body.innerHTML = `
        <div class="org-summary-grid" style="margin-top:0;">
          <div class="card">
            <div class="card-header">
              <h2 class="card-title">Departments</h2>
              <div class="flex-row" style="gap:8px;">
                <span class="text-muted num" style="font-size:12.5px;font-weight:600;">${departments.length} Active</span>
                <button type="button" class="btn btn-outline btn-sm btn-cat-hist" data-kind="departments">History</button>
              </div>
            </div>
            <form id="form-add-dept" class="flex-row" style="gap:8px;margin-bottom:4px;">
              <input class="input" name="name" placeholder="Add new department (e.g., Digital Media)" style="flex:1;" required />
              <button class="btn btn-gold btn-sm" type="submit">+ Add</button>
            </form>
            ${renderCatalogCards(departments, 'departments')}
          </div>

          <div class="card">
            <div class="card-header">
              <h2 class="card-title">Designations &amp; Roles</h2>
              <div class="flex-row" style="gap:8px;">
                <span class="text-muted num" style="font-size:12.5px;font-weight:600;">${designations.length} Active</span>
                <button type="button" class="btn btn-outline btn-sm btn-cat-hist" data-kind="designations">History</button>
              </div>
            </div>
            <form id="form-add-desig" class="flex-row" style="gap:8px;margin-bottom:4px;">
              <input class="input" name="name" placeholder="Add new designation (e.g., Creative Lead)" style="flex:1;" required />
              <button class="btn btn-gold btn-sm" type="submit">+ Add</button>
            </form>
            ${renderCatalogCards(designations, 'designations')}
          </div>
        </div>
      `;

      const bindAddCatalog = (formId, kind, label) => {
        const form = body.querySelector(formId);
        if (!form) return;
        form.addEventListener('submit', async (e) => {
          e.preventDefault();
          const name = form.name.value.trim();
          if (!name) return;
          const ok = await confirmModal({
            title: `Add ${label}?`,
            message: `Add "${name}" to the Stark ${label.toLowerCase()} directory? It will immediately appear in employee forms.`,
            confirmText: `Add ${label}`
          });
          if (!ok) return;
          try {
            const res = await api.post(`admin/org-catalog/${kind}`, { name });
            toast(res.message || `${label} added.`, 'success', `${label} Added`);
            await draw();
          } catch (err) {
            toast(err.message, 'error');
          }
        });
      };
      bindAddCatalog('#form-add-dept', 'departments', 'Department');
      bindAddCatalog('#form-add-desig', 'designations', 'Designation');

      body.querySelectorAll('.btn-cat-hist').forEach((btn) => {
        btn.addEventListener('click', () => {
          const kind = btn.dataset.kind;
          const label = kind === 'departments' ? 'Departments' : 'Designations & Roles';
          const rows = catHistory[kind] || [];
          openModal({
            title: `${label} — SCD Type 2 History`,
            bodyHtml: rows.length ? `
              <div class="scd-timeline">
                ${rows.map((r) => `
                  <div class="scd-row ${r.is_current && !r.is_retired ? 'is-current' : ''}">
                    <div class="flex-between">
                      <span class="text-strong">${esc(r.name)} <span class="text-muted num" style="font-size:11.5px;font-weight:500;">(${esc(r.entity_key || '')})</span></span>
                      <span class="badge ${r.is_retired ? 'badge-rejected' : (r.is_current ? 'badge-gold-soft' : 'badge-neutral')}">${r.is_retired ? 'Retired' : (r.is_current ? 'Active' : 'Superseded')}</span>
                    </div>
                    <div class="text-muted num" style="font-size:12px;">
                      Effective: ${esc(r.effective_from)} &rarr; ${r.effective_to ? esc(r.effective_to) : 'Present'} &middot; By ${esc(r.changed_by_name)}
                    </div>
                    ${r.change_note ? `<div class="text-muted" style="font-size:12px;">Note: ${esc(r.change_note)}</div>` : ''}
                  </div>
                `).join('')}
              </div>
            ` : '<div class="empty-state">No version history yet.</div>'
          });
        });
      });

      const closeOrgMenus = () => {
        body.querySelectorAll('.org-menu-pop').forEach((m) => { m.style.display = 'none'; });
        body.querySelectorAll('.org-mini-dots').forEach((d) => d.setAttribute('aria-expanded', 'false'));
      };
      body.querySelectorAll('.org-mini-dots').forEach((dotsBtn) => {
        dotsBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          const pop = dotsBtn.nextElementSibling;
          const willOpen = pop && pop.style.display === 'none';
          closeOrgMenus();
          if (willOpen && pop) {
            pop.style.display = 'flex';
            dotsBtn.setAttribute('aria-expanded', 'true');
          }
        });
      });
      if (document.documentElement.dataset.orgMenuBound !== '1') {
        document.documentElement.dataset.orgMenuBound = '1';
        document.addEventListener('click', (e) => {
          if (!e.target.closest('.org-menu-wrap')) {
            document.querySelectorAll('.org-menu-pop').forEach((m) => { m.style.display = 'none'; });
            document.querySelectorAll('.org-mini-dots').forEach((d) => d.setAttribute('aria-expanded', 'false'));
          }
        });
      }

      body.querySelectorAll('.btn-edit-cat').forEach((btn) => {
        btn.addEventListener('click', async () => {
          closeOrgMenus();
          const kind = btn.dataset.kind;
          const id = Number(btn.dataset.id);
          const oldName = btn.dataset.name;
          const label = kind === 'departments' ? 'Department' : 'Designation';
          const imp = await api.get(`admin/org-catalog/${kind}/${id}/impact`).catch(() => ({ active_users: [], exited_users: [], pending_registrations: [], notices_count: 0 }));
          const totalUsers = (imp.active_users?.length || 0) + (imp.exited_users?.length || 0) + (imp.pending_registrations?.length || 0);
          openModal({
            title: `Rename ${label}`,
            bodyHtml: `
              <form id="cat-edit-form" class="form-grid">
                ${totalUsers || imp.notices_count ? `
                  <div class="alert-box alert-warn" style="margin-top:0;">
                    <strong>Impact Preview:</strong> ${imp.active_users.length} active employee(s)${imp.exited_users.length ? `, ${imp.exited_users.length} exited` : ''}${imp.pending_registrations.length ? `, ${imp.pending_registrations.length} pending` : ''}${imp.notices_count ? `, and ${imp.notices_count} official notice(s)` : ''} reference <strong>${esc(oldName)}</strong>. Renaming will preserve SCD Type 2 history and update all matching records.
                  </div>
                ` : ''}
                <div class="field">
                  <label>New ${label} Name</label>
                  <input id="ce-name" class="input" value="${esc(oldName)}" required />
                </div>
                <div class="field">
                  <label>Reason / Change Note (Optional — Logged in Audit &amp; SCD)</label>
                  <input id="ce-note" class="input" placeholder="e.g., Team restructuring / naming alignment" />
                </div>
                <div class="flex-row" style="justify-content:flex-end;gap:10px;margin-top:6px;">
                  <button type="button" class="btn btn-outline" id="ce-cancel">Cancel</button>
                  <button type="submit" class="btn btn-gold">Save &amp; Cascade</button>
                </div>
              </form>
            `,
            onMount(box, close) {
              box.querySelector('#ce-cancel').addEventListener('click', close);
              box.querySelector('#cat-edit-form').addEventListener('submit', async (ev) => {
                ev.preventDefault();
                const nextName = box.querySelector('#ce-name').value.trim();
                const note = box.querySelector('#ce-note').value.trim();
                if (!nextName) return;
                try {
                  const res = await api.put(`admin/org-catalog/${kind}/${id}`, { name: nextName, change_note: note });
                  if (res.needs_merge) {
                    const mergeOk = await confirmModal({
                      title: `Merge into "${res.merge_target.name}"?`,
                      message: `"${res.merge_target.name}" already exists. Merge "${oldName}" into "${res.merge_target.name}" and move all ${totalUsers} linked profile(s)?`,
                      confirmText: 'Merge & Update Profiles'
                    });
                    if (!mergeOk) return;
                    const mRes = await api.put(`admin/org-catalog/${kind}/${id}`, { name: nextName, change_note: note, confirm_merge: true });
                    close();
                    toast(mRes.message, 'success', `${label} Merged`);
                    await draw();
                    return;
                  }
                  close();
                  toast(res.message, 'success', `${label} Renamed`);
                  await draw();
                } catch (err) { toast(err.message, 'error'); }
              });
            }
          });
        });
      });

      body.querySelectorAll('.btn-del-cat').forEach((btn) => {
        btn.addEventListener('click', async () => {
          closeOrgMenus();
          const kind = btn.dataset.kind;
          const id = Number(btn.dataset.id);
          const name = btn.dataset.name;
          const label = kind === 'departments' ? 'Department' : 'Designation';
          const others = (kind === 'departments' ? departments : designations).filter((x) => x.id !== id);
          const imp = await api.get(`admin/org-catalog/${kind}/${id}/impact`).catch(() => ({ active_users: [], exited_users: [], pending_registrations: [], notices_count: 0 }));
          const activeNames = (imp.active_users || []).map((u) => u.full_name);
          const hasImpact = activeNames.length > 0 || (imp.exited_users?.length || 0) > 0 || (imp.pending_registrations?.length || 0) > 0;

          openModal({
            title: `Delete ${label} — ${name}`,
            bodyHtml: `
              <form id="cat-del-form" class="form-grid">
                ${hasImpact ? `
                  <div class="alert-box alert-danger" style="margin-top:0;">
                    <strong>Impact Warning — Potential Orphan Records:</strong><br/>
                    ${activeNames.length ? `<strong>${activeNames.length} active employee(s):</strong> ${esc(activeNames.join(', '))}<br/>` : ''}
                    ${imp.exited_users?.length ? `<strong>${imp.exited_users.length} exited employee(s)</strong><br/>` : ''}
                    ${imp.pending_registrations?.length ? `<strong>${imp.pending_registrations.length} pending registration(s)</strong><br/>` : ''}
                    Choose whether to reassign them to another ${label.toLowerCase()} or leave them unassigned. Historical SCD records will be preserved.
                  </div>
                  <div class="field">
                    <label>Action for Impacted Records</label>
                    <select id="cd-reassign" class="input">
                      <option value="__UNASSIGNED__">Leave Unassigned (marks records as unassigned)</option>
                      ${others.map((o) => `<option value="${esc(o.name)}">Reassign to: ${esc(o.name)}</option>`).join('')}
                    </select>
                  </div>
                ` : `
                  <div class="alert-box alert-warn" style="margin-top:0;">
                    No active or exited employees currently reference <strong>${esc(name)}</strong>. It will be soft-retired in SCD Type 2 history.
                  </div>
                `}
                <div class="field">
                  <label>Reason / Audit Note (Optional)</label>
                  <input id="cd-note" class="input" placeholder="e.g., Department retired / consolidated" />
                </div>
                <div class="flex-row" style="justify-content:flex-end;gap:10px;margin-top:6px;">
                  <button type="button" class="btn btn-outline" id="cd-cancel">Cancel</button>
                  <button type="submit" class="btn btn-danger">Confirm &amp; Retire ${label}</button>
                </div>
              </form>
            `,
            onMount(box, close) {
              box.querySelector('#cd-cancel').addEventListener('click', close);
              box.querySelector('#cat-del-form').addEventListener('submit', async (ev) => {
                ev.preventDefault();
                const sel = box.querySelector('#cd-reassign');
                const reassignTo = sel && sel.value !== '__UNASSIGNED__' ? sel.value : '';
                const note = box.querySelector('#cd-note').value.trim();
                try {
                  const res = await api.del(`admin/org-catalog/${kind}/${id}`, { reassign_to: reassignTo, change_note: note });
                  close();
                  toast(res.message || `${label} retired.`, 'info', `${label} Retired`);
                  await draw();
                } catch (err) { toast(err.message, 'error'); }
              });
            }
          });
        });
      });
    }

    /* --- TAB: HOLIDAY WORK & LEAVE SETTLEMENTS --- */
    if (activeTab === 'settlements' && canManage) {
      const activeUsers = users.filter((u) => u.is_active && u.role !== 'DIRECTOR');
      const userOpts = activeUsers.map((u) =>
        `<option value="${u.id}" data-hw="${u.balances.co_available}" data-pl="${u.balances.pl_available}" data-name="${esc(u.full_name)}">${esc(u.full_name)} (${esc(u.department)}) — ${u.balances.co_available} HW · ${u.balances.pl_available} PL</option>`
      ).join('');

      body.innerHTML = `
        <div class="grid-2" style="align-items:start;">
          <div class="card">
            <h2 class="section-title">Settle Holiday Work (HW) / Leave</h2>
            <p class="text-muted" style="margin:-4px 0 14px;font-size:13px;">Decide how accumulated Holiday Work (HW) or Paid Leave (PL) is settled — either as <strong>Monetary Compensation</strong> or converted into <strong>Comp-Off (+PL)</strong>.</p>
            <form id="settle-form" class="form-grid">
              <div class="field">
                <label for="st-user">Employee</label>
                <select id="st-user" class="input" required>
                  <option value="" disabled selected>Select employee...</option>
                  ${userOpts}
                </select>
              </div>

              <div class="field">
                <label>Source Balance</label>
                <div class="seg-group" id="st-bucket-seg">
                  <button type="button" class="seg-btn active" data-val="CO">Holiday Work (HW)</button>
                  <button type="button" class="seg-btn" data-val="PL">Paid Leave (PL)</button>
                </div>
                <input type="hidden" id="st-bucket" value="CO" />
              </div>

              <div class="field">
                <label>Settlement Mode</label>
                <div class="seg-group" id="st-type-seg">
                  <button type="button" class="seg-btn active" data-val="MONETARY">Monetary Compensation</button>
                  <button type="button" class="seg-btn" data-val="COMP_OFF" id="st-compoff-lbl">Comp-Off (+PL)</button>
                </div>
                <input type="hidden" id="st-type" value="MONETARY" />
              </div>

              <div class="form-grid cols-2">
                <div class="field">
                  <label for="st-days">Days to Settle</label>
                  <input id="st-days" type="number" step="0.5" min="0.5" class="input num" placeholder="e.g., 1 or 2.5" required />
                  <span class="field-hint" id="st-avail-hint">Select an employee to view available balance.</span>
                </div>
                <div class="field" id="st-rate-wrap">
                  <label for="st-rate">Per-Day Rate (₹, Optional)</label>
                  <input id="st-rate" type="number" step="0.01" min="0" class="input num" placeholder="e.g., 1500" />
                </div>
              </div>

              <div id="st-monetary-fields" class="form-grid cols-2">
                <div class="field">
                  <label for="st-amount">Total Payout (₹, Optional)</label>
                  <input id="st-amount" type="number" step="0.01" min="0" class="input num" placeholder="Auto-calculated or custom" />
                </div>
                <div class="field">
                  <label for="st-period">Payroll Period (Optional)</label>
                  <input id="st-period" type="text" class="input" placeholder="e.g., Dec 2026 Payroll" />
                </div>
                <div class="field" style="grid-column:1 / -1;">
                  <label for="st-ref">Payment / UTR Reference (Optional)</label>
                  <input id="st-ref" type="text" class="input" placeholder="e.g., UTR / Voucher No." />
                </div>
              </div>

              <div class="field">
                <label for="st-notes">Settlement Notes</label>
                <textarea id="st-notes" class="input" rows="2" minlength="3" placeholder="e.g., Holiday Work paid with Dec payroll / Converted to Paid Leave" required></textarea>
              </div>

              <div class="flex-row" style="justify-content:flex-end;margin-top:4px;">
                <button type="submit" class="btn btn-gold" id="st-submit">Record Settlement</button>
              </div>
            </form>
          </div>

          <div class="card">
            <div class="flex-between" style="margin-bottom:14px;gap:10px;">
              <div>
                <h2 class="section-title" style="margin:0;">Settlement History (${year})</h2>
                <div class="text-muted" style="font-size:12px;margin-top:2px;">${settlements.length} recorded ${settlements.length === 1 ? 'settlement' : 'settlements'}</div>
              </div>
              <button type="button" class="btn btn-outline btn-sm" id="btn-export-settlements" ${settlements.length ? '' : 'disabled'}>
                ${icons.download}
                <span>Export CSV</span>
              </button>
            </div>
            ${settlements.length ? `
              <div class="list-stack">
                ${settlements.map((s) => {
                  const srcLbl = s.source_bucket === 'CO' ? 'HW' : s.source_bucket;
                  const isMon = s.settlement_type === 'MONETARY';
                  return `
                    <div class="list-card" style="padding:12px 14px;">
                      <div class="flex-between" style="gap:8px;margin-bottom:4px;">
                        <div class="flex-row" style="gap:8px;">
                          ${avatarHtml(s.employee_name || 'Employee', s.employee_avatar || null, 'xs')}
                          <div>
                            <div class="text-strong" style="font-size:13.5px;">${esc(s.employee_name || 'Employee')}</div>
                            <div class="mono-id">${fmtDate(s.settled_at)}${s.payroll_period ? ` &middot; ${esc(s.payroll_period)}` : ''}</div>
                          </div>
                        </div>
                        <span class="badge ${isMon ? 'badge-gold-soft' : 'badge-neutral'} mono">
                          ${isMon ? (s.amount_inr ? fmtInr(s.amount_inr) : 'Monetary') : 'Comp-Off (+PL)'}
                        </span>
                      </div>
                      <div class="text-strong mono" style="font-size:12.5px;margin-top:4px;">
                        ${Number(s.days_settled)} ${esc(srcLbl)} day(s) &middot; ${isMon ? 'Monetary Compensation' : 'Converted to Paid Leave'}
                      </div>
                      ${s.notes ? `<div class="text-muted" style="font-size:12.5px;margin-top:2px;">${esc(s.notes)}</div>` : ''}
                      <div class="text-muted" style="font-size:11px;margin-top:4px;">
                        Recorded by ${esc(s.initiated_by_name || 'Management')}${s.payment_reference ? ` &middot; Ref: <span class="mono">${esc(s.payment_reference)}</span>` : ''}
                      </div>
                    </div>
                  `;
                }).join('')}
              </div>
            ` : '<div class="empty-state" style="padding:28px 16px;">No settlements recorded for this year yet.</div>'}
          </div>
        </div>
      `;

      const userSel = body.querySelector('#st-user');
      const bucketIn = body.querySelector('#st-bucket');
      const typeIn = body.querySelector('#st-type');
      const daysIn = body.querySelector('#st-days');
      const rateIn = body.querySelector('#st-rate');
      const amtIn = body.querySelector('#st-amount');
      const availHint = body.querySelector('#st-avail-hint');
      const monFields = body.querySelector('#st-monetary-fields');
      const rateWrap = body.querySelector('#st-rate-wrap');
      const compOffLbl = body.querySelector('#st-compoff-lbl');

      const syncUi = () => {
        const isMon = typeIn.value === 'MONETARY';
        monFields.style.display = isMon ? '' : 'none';
        rateWrap.style.display = isMon ? '' : 'none';
        compOffLbl.textContent = bucketIn.value === 'CO' ? 'Comp-Off (+PL)' : 'Add to HW (+HW)';
        const opt = userSel.selectedOptions[0];
        if (opt && opt.value) {
          const avail = bucketIn.value === 'CO' ? Number(opt.dataset.hw || 0) : Number(opt.dataset.pl || 0);
          const lbl = bucketIn.value === 'CO' ? 'HW' : 'PL';
          availHint.innerHTML = `Available ${lbl}: <strong class="num">${avail} day(s)</strong>`;
          daysIn.max = avail > 0 ? String(avail) : '';
        } else {
          availHint.textContent = 'Select an employee to view available balance.';
          daysIn.max = '';
        }
      };

      const syncAmt = () => {
        const d = Number(daysIn.value || 0);
        const r = Number(rateIn.value || 0);
        if (d > 0 && r > 0) amtIn.value = String(Math.round(d * r * 100) / 100);
      };

      body.querySelectorAll('#st-bucket-seg .seg-btn').forEach((b) => {
        b.addEventListener('click', () => {
          body.querySelectorAll('#st-bucket-seg .seg-btn').forEach((x) => x.classList.remove('active'));
          b.classList.add('active');
          bucketIn.value = b.dataset.val;
          syncUi();
        });
      });
      body.querySelectorAll('#st-type-seg .seg-btn').forEach((b) => {
        b.addEventListener('click', () => {
          body.querySelectorAll('#st-type-seg .seg-btn').forEach((x) => x.classList.remove('active'));
          b.classList.add('active');
          typeIn.value = b.dataset.val;
          syncUi();
        });
      });
      userSel.addEventListener('change', syncUi);
      daysIn.addEventListener('input', syncAmt);
      rateIn.addEventListener('input', syncAmt);
      syncUi();

      body.querySelector('#btn-export-settlements')?.addEventListener('click', () => {
        downloadCsv(
          `ornate-settlements-${year}.csv`,
          ['Date', 'Employee', 'Emp Code', 'Department', 'Source', 'Mode', 'Days', 'Rate (INR)', 'Amount (INR)', 'Payroll Period', 'Reference', 'Notes', 'Recorded By'],
          settlements.map((s) => [
            String(s.settled_at || '').slice(0, 10),
            s.employee_name || '',
            s.emp_code || '',
            s.department || '',
            s.source_bucket === 'CO' ? 'HW' : s.source_bucket,
            s.settlement_type === 'MONETARY' ? 'Monetary Compensation' : 'Comp-Off (+PL)',
            s.days_settled ?? '',
            s.per_day_rate_inr ?? '',
            s.amount_inr ?? '',
            s.payroll_period || '',
            s.payment_reference || '',
            s.notes || '',
            s.initiated_by_name || ''
          ])
        );
        toast(`Exported ${settlements.length} settlements to CSV.`, 'success', 'CSV Exported');
      });

      body.querySelector('#settle-form').addEventListener('submit', async (ev) => {
        ev.preventDefault();
        const opt = userSel.selectedOptions[0];
        const empName = opt?.dataset?.name || 'Employee';
        const srcLbl = bucketIn.value === 'CO' ? 'Holiday Work (HW)' : 'Paid Leave (PL)';
        const isMon = typeIn.value === 'MONETARY';
        const modeLbl = isMon
          ? `Monetary Compensation${amtIn.value ? ` (₹${Number(amtIn.value).toLocaleString('en-IN')})` : ''}`
          : (bucketIn.value === 'CO' ? 'Convert to Paid Leave (+PL)' : 'Convert to Holiday Work (+HW)');
        const daysVal = Number(daysIn.value);

        const ok = await confirmModal({
          title: 'Confirm Settlement',
          message: `Settle ${daysVal} day(s) of ${srcLbl} for ${empName} via ${modeLbl}?`,
          confirmText: 'Record Settlement',
          cancelText: 'Cancel'
        });
        if (!ok) return;

        const btn = body.querySelector('#st-submit');
        btn.disabled = true;
        try {
          const res = await api.post('settlements', {
            user_id: Number(userSel.value),
            source_bucket: bucketIn.value,
            settlement_type: typeIn.value,
            days_settled: daysVal,
            per_day_rate_inr: isMon && rateIn.value !== '' ? Number(rateIn.value) : '',
            amount_inr: isMon && amtIn.value !== '' ? Number(amtIn.value) : '',
            payroll_period: isMon ? body.querySelector('#st-period').value.trim() : '',
            payment_reference: isMon ? body.querySelector('#st-ref').value.trim() : '',
            notes: body.querySelector('#st-notes').value.trim(),
            calendar_year: year
          });
          toast(res.message, 'success', 'Settlement Recorded');
          await draw();
        } catch (err) {
          toast(err.message, 'error');
          btn.disabled = false;
        }
      });
    }
  }

  await draw();
}
