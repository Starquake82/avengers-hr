/**
 * Comp-Off (CO) Claim View (#/extra-work)
 * Any off-day work (Sunday, Holiday, or Batch Off-Saturday) approved by Directors or Admin
 * is credited directly into the employee's Comp-Off (CO) leave balance.
 */

import { api } from '../api.js';
import { validateExtraWorkDate, todayIstYmd, batchLabel } from '../calendar-engine.js';
import { esc, icons, fmtDate, statusBadge, openModal, confirmModal, toast } from '../ui.js';

const SHORT_MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function dateTileParts(ymd) {
  const [, m, d] = String(ymd || '').slice(0, 10).split('-').map(Number);
  return {
    mon: SHORT_MON[(m || 1) - 1] || '',
    day: String(d || 1).padStart(2, '0')
  };
}

export async function renderExtraWork(container, state, refreshApp) {
  const { user, balances, settings } = state;
  const [listRes, holRes] = await Promise.all([
    api.get('extra-work/mine'),
    api.get(`holidays?year=${settings.current_active_year}`)
  ]);

  const holidaysMap = {};
  (holRes.holidays || []).forEach((h) => { holidaysMap[h.holiday_date] = h.name; });
  const today = todayIstYmd();
  const claimsList = listRes.requests || [];

  container.innerHTML = `
    <div class="page-header" style="align-items:center;">
      <div>
        <h1 class="page-title">Holiday Work (HW)</h1>
      </div>
    </div>

    <div class="grid-2" style="margin-bottom:18px;">
      <div class="kpi-card highlight">
        <div class="kpi-head">
          <span class="kpi-label">Holiday Work (HW)</span>
          <span class="kpi-icon">${icons.kpiCompOff}</span>
        </div>
        <span class="kpi-value num">${balances.co_available}</span>
        <span class="kpi-meta num">Ledger ${balances.co_balance ?? balances.co_available}</span>
      </div>
      <div class="kpi-card">
        <div class="kpi-head">
          <span class="kpi-label">Pending Claims</span>
          <span class="kpi-icon">${icons.kpiClock}</span>
        </div>
        <span class="kpi-value num">${balances.pending_extra_work}</span>
        <span class="kpi-meta">Awaiting approval</span>
      </div>
    </div>

    <div class="grid-2">
      <div class="card">
        <h2 class="section-title">Log Holiday Work</h2>
        <form id="ew-form" class="form-grid">
          <div class="field">
            <label for="ew-date">Off-Day / Holiday Worked</label>
            <input id="ew-date" type="date" max="${today}" class="input" required />
          </div>

          <div class="field">
            <label>Holiday Work Claimed</label>
            <div class="seg-group" id="ew-credit-seg">
              <button type="button" class="seg-btn active" data-val="1">Full Day (+1.0 HW)</button>
              <button type="button" class="seg-btn" data-val="0.5">Half Day (+0.5 HW)</button>
            </div>
            <input type="hidden" id="ew-credit" value="1" />
          </div>

          <div id="ew-date-status"></div>

          <div class="field">
            <label for="ew-project">Project / Exhibition / Client Event</label>
            <input id="ew-project" type="text" class="input" placeholder="e.g., Excon Pavilion Setup / Client Pitch" required />
          </div>

          <div class="field">
            <label for="ew-reason">Work Details</label>
            <textarea id="ew-reason" class="input" placeholder="Brief summary of work completed on this off-day" required></textarea>
          </div>

          <div class="flex-row" style="gap:10px;margin-top:4px;">
            <button type="submit" class="btn btn-gold" style="flex:1;" id="ew-submit">Submit</button>
            <button type="button" class="btn btn-outline" style="min-width:110px;" id="ew-cancel">Cancel</button>
          </div>
        </form>
      </div>

      <div class="card">
        <div class="flex-between" style="margin-bottom:14px;">
          <h2 class="section-title" style="margin:0;">My Holiday Work Logs</h2>
          <span class="meta-chip num">${claimsList.length} ${claimsList.length === 1 ? 'record' : 'records'}</span>
        </div>
        ${claimsList.length ? `<div class="history-stack">
          ${claimsList.map((r) => {
            const stCls = `st-${String(r.status || '').toLowerCase()}`;
            const tile = dateTileParts(r.work_date);
            return `
              <div class="history-card ${stCls} ew-history-card" data-ew-id="${r.id}" style="cursor:pointer;" title="Click to view lifecycle">
                <div class="history-date-tile">
                  <span class="history-date-mon">${esc(tile.mon)}</span>
                  <span class="history-date-day num">${esc(tile.day)}</span>
                </div>
                <div class="history-body">
                  <div class="history-top">
                    <div>
                      <div class="history-title-row">
                        <span class="history-title">${esc(r.project_or_event)}</span>
                        <span class="history-days-pill num text-gold">+${r.credit_days} HW</span>
                      </div>
                      <div class="history-dates">${fmtDate(r.work_date)} &middot; ${esc(r.day_category.replaceAll('_', ' '))}</div>
                    </div>
                    <div class="history-right">
                      ${statusBadge(r.status)}
                      ${r.status === 'PENDING' ? `
                        <button type="button" class="btn btn-danger btn-sm btn-ew-withdraw"
                                data-id="${r.id}"
                                data-proj="${esc(r.project_or_event)}"
                                data-date="${esc(fmtDate(r.work_date))}"
                                data-days="+${r.credit_days} HW">
                          Cancel
                        </button>` : ''}
                    </div>
                  </div>
                  <div class="history-reason">${esc(r.reason)}</div>
                  ${r.decider_name ? `
                    <div class="history-remark">
                      Reviewed by <strong class="text-strong">${esc(r.decider_name)}</strong>${r.decision_remark ? ` &mdash; &ldquo;${esc(r.decision_remark)}&rdquo;` : ''}
                    </div>` : ''}
                </div>
              </div>
            `;
          }).join('')}
        </div>` : '<div class="empty-state">No Holiday Work claims logged yet.</div>'}
      </div>
    </div>
  `;

  const dateIn = container.querySelector('#ew-date');
  const creditIn = container.querySelector('#ew-credit');
  const projIn = container.querySelector('#ew-project');
  const reasonIn = container.querySelector('#ew-reason');
  const statusBox = container.querySelector('#ew-date-status');
  const submitBtn = container.querySelector('#ew-submit');

  function checkDate() {
    if (!dateIn.value) { statusBox.innerHTML = ''; submitBtn.disabled = false; return; }
    const v = validateExtraWorkDate(dateIn.value, user.saturday_batch, holidaysMap, settings.fifth_saturday_working);
    if (v.eligible) {
      statusBox.innerHTML = `
        <div class="callout callout-green">
          <span class="callout-eyebrow">Eligible Off-Day &middot; ${esc(v.day_category.replaceAll('_', ' '))}</span>
          <div class="callout-body"><strong>${esc(v.day)}</strong> &mdash; ${esc(v.label)}</div>
        </div>`;
      submitBtn.disabled = false;
    } else {
      statusBox.innerHTML = `
        <div class="callout callout-red">
          <span class="callout-eyebrow">Regular Working Day</span>
          <div class="callout-body"><span class="mono">${esc(v.date)}</span> (${esc(v.label)}) is a normal working day for ${esc(batchLabel(user.saturday_batch))}. Pick a Sunday, Holiday, or your Batch Off-Saturday.</div>
        </div>`;
      submitBtn.disabled = true;
    }
  }

  dateIn.addEventListener('change', checkDate);

  container.querySelectorAll('#ew-credit-seg .seg-btn').forEach((b) => {
    b.addEventListener('click', () => {
      container.querySelectorAll('#ew-credit-seg .seg-btn').forEach((x) => x.classList.remove('active'));
      b.classList.add('active');
      creditIn.value = b.dataset.val;
    });
  });

  container.querySelector('#ew-cancel').addEventListener('click', () => {
    dateIn.value = '';
    creditIn.value = '1';
    container.querySelectorAll('#ew-credit-seg .seg-btn').forEach((x) => x.classList.toggle('active', x.dataset.val === '1'));
    projIn.value = '';
    reasonIn.value = '';
    statusBox.innerHTML = '';
    submitBtn.disabled = false;
    toast('Holiday Work form reset.', 'info', 'Form Cleared');
  });

  container.querySelector('#ew-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    submitBtn.disabled = true;
    try {
      const res = await api.post('extra-work', {
        work_date: dateIn.value,
        credit_days: Number(creditIn.value),
        project_or_event: projIn.value,
        reason: reasonIn.value
      });
      toast(res.message, 'success', 'Holiday Work Submitted');
      await refreshApp();
    } catch (err) {
      toast(err.message, 'error', 'Could Not Submit Claim');
      submitBtn.disabled = false;
    }
  });

  container.querySelectorAll('.btn-ew-withdraw').forEach((b) => {
    b.addEventListener('click', async () => {
      const ok = await confirmModal({
        title: 'Cancel Holiday Work Claim?',
        message: 'Your pending Holiday Work claim will be cancelled immediately.',
        detailHtml: `
          <div class="callout callout-gold">
            <span class="callout-eyebrow">Claim to Cancel</span>
            <div class="callout-body">
              <strong>${esc(b.dataset.proj)} &middot; <span class="mono">${esc(b.dataset.days)}</span></strong>
              <div class="mono-id" style="margin-top:2px;">${esc(b.dataset.date)}</div>
            </div>
          </div>
        `,
        confirmText: 'Confirm Cancel',
        cancelText: 'Keep Claim',
        danger: true
      });
      if (!ok) return;
      try {
        const res = await api.post(`extra-work/${b.dataset.id}/withdraw`);
        toast(res.message, 'success', 'Holiday Work Claim Cancelled');
        await refreshApp();
      } catch (err) {
        toast(err.message, 'error', 'Cancellation Failed');
      }
    });
  });

  container.querySelectorAll('.ew-history-card').forEach((card) => {
    card.addEventListener('click', (ev) => {
      if (ev.target.closest('button')) return;
      const r = claimsList.find((x) => String(x.id) === card.dataset.ewId);
      if (!r) return;
      const st = String(r.status || 'PENDING').toUpperCase();
      const step2Cls = st === 'PENDING' ? 'is-active' : (st === 'REJECTED' ? 'is-rejected' : 'is-done');
      const step2Tag = st === 'PENDING' ? 'ACTIVE' : (st === 'REJECTED' ? 'REJECTED' : (st === 'CANCELLED' ? 'CANCELLED' : 'APPROVED'));
      const step3Cls = st === 'APPROVED' ? 'is-done' : '';
      const step3Tag = st === 'APPROVED' ? 'CREDITED' : (st === 'REJECTED' || st === 'CANCELLED' ? 'SKIPPED' : 'NEXT');

      openModal({
        title: `Holiday Work · HW-${String(r.id).padStart(3, '0')}`,
        bodyHtml: `
          <div class="form-grid" style="gap:14px;">
            <div class="process-ribbon">
              <div class="pr-step is-done">
                <div class="pr-step-head"><span class="pr-step-num">01</span><span class="pr-step-tag">DONE</span></div>
                <div class="pr-step-title">Submitted</div>
                <div class="pr-step-sub">${r.created_at ? fmtDate(r.created_at) : fmtDate(r.work_date)}</div>
              </div>
              <div class="pr-step ${step2Cls}">
                <div class="pr-step-head"><span class="pr-step-num">02</span><span class="pr-step-tag">${step2Tag}</span></div>
                <div class="pr-step-title">HR / Director Review</div>
                <div class="pr-step-sub">${r.decider_name ? esc(r.decider_name) : 'AWAITING REVIEW'}</div>
              </div>
              <div class="pr-step ${step3Cls}">
                <div class="pr-step-head"><span class="pr-step-num">03</span><span class="pr-step-tag">${step3Tag}</span></div>
                <div class="pr-step-title">HW Balance</div>
                <div class="pr-step-sub">+${esc(r.credit_days)} HW DAY(S)</div>
              </div>
            </div>

            <div class="detail-spec-grid">
              <div class="detail-spec-item">
                <span class="detail-spec-label">Off-Day Worked</span>
                <span class="detail-spec-val mono">${fmtDate(r.work_date)}</span>
              </div>
              <div class="detail-spec-item">
                <span class="detail-spec-label">Day Category</span>
                <span class="detail-spec-val mono">${esc(r.day_category.replaceAll('_', ' '))}</span>
              </div>
              <div class="detail-spec-item full">
                <span class="detail-spec-label">Project / Event</span>
                <span class="detail-spec-val">${esc(r.project_or_event || '—')}</span>
              </div>
              <div class="detail-spec-item full">
                <span class="detail-spec-label">Work Summary</span>
                <span class="detail-spec-val" style="font-weight:500;">${esc(r.reason || '—')}</span>
              </div>
            </div>

            ${r.decision_remark ? `
              <div class="callout ${st === 'REJECTED' ? 'callout-red' : 'callout-gold'}">
                <span class="callout-eyebrow">Reviewer Remark</span>
                <div class="callout-body">${esc(r.decision_remark)}</div>
              </div>
            ` : ''}

            <div class="flex-row" style="justify-content:flex-end;">
              <button type="button" class="btn btn-outline btn-sm" id="ew-det-close">Close</button>
            </div>
          </div>
        `,
        onMount(box, close) {
          box.querySelector('#ew-det-close').addEventListener('click', close);
        }
      });
    });
  });
}
