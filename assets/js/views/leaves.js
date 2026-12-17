/**
 * Leaves View — Apply Leave (Stark Gold Segmented Bucket, Live Day Breakdown,
 * Submit / Cancel Buttons, Bigger Header Balance Cards, Structured History Cards & Prominent Pop-Ups)
 */

import { api } from '../api.js';
import { calculateLeaveDays, todayIstYmd } from '../calendar-engine.js';
import { esc, icons, fmtDate, fmtDays, statusBadge, leaveTypeLabel, openModal, confirmModal, toast } from '../ui.js';

const SHORT_MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function dateTileParts(ymd) {
  const [, m, d] = String(ymd || '').slice(0, 10).split('-').map(Number);
  return {
    mon: SHORT_MON[(m || 1) - 1] || '',
    day: String(d || 1).padStart(2, '0')
  };
}

export async function renderLeaves(container, state, refreshApp) {
  const { user, balances, settings } = state;
  const [leavesRes, holRes] = await Promise.all([
    api.get('leaves/mine'),
    api.get(`holidays?year=${settings.current_active_year}`)
  ]);

  const holidaysMap = {};
  (holRes.holidays || []).forEach((h) => { holidaysMap[h.holiday_date] = h.name; });
  const today = todayIstYmd();
  const leavesList = leavesRes.leaves || [];

  container.innerHTML = `
    <div class="page-header" style="align-items:center;">
      <div>
        <h1 class="page-title">Leave Applications</h1>
      </div>
    </div>

    <div class="grid-2">
      <div class="card">
        <h2 class="section-title">Apply for Leave</h2>
        <form id="leave-apply-form" class="form-grid">
          <div class="grid-2" style="gap:12px;">
            <div class="kpi-card highlight" style="padding:14px 16px;">
              <div class="kpi-head">
                <span class="kpi-label">Paid Leave (PL)</span>
                <span class="kpi-icon">${icons.kpiCalendar}</span>
              </div>
              <span class="kpi-value num" style="font-size:28px;">${balances.pl_available}</span>
              <span class="kpi-meta">Available days</span>
            </div>
            <div class="kpi-card" style="padding:14px 16px;">
              <div class="kpi-head">
                <span class="kpi-label">Holiday Work (HW)</span>
                <span class="kpi-icon">${icons.kpiCompOff}</span>
              </div>
              <span class="kpi-value num" style="font-size:28px;">${balances.co_available}</span>
              <span class="kpi-meta">Available days</span>
            </div>
          </div>

          <div class="field">
            <label>Leave Bucket</label>
            <div class="seg-group" id="lt-group">
              <button type="button" class="seg-btn active" data-val="PL">Paid Leave</button>
              <button type="button" class="seg-btn" data-val="CO">Holiday Work</button>
            </div>
            <input type="hidden" name="leave_type" id="f-leave-type" value="PL" />
          </div>

          <div class="form-grid cols-2">
            <div class="field">
              <label for="f-start-date">From Date</label>
              <input id="f-start-date" name="start_date" type="date" class="input" value="${today}" required />
            </div>
            <div class="field">
              <label for="f-end-date">To Date</label>
              <input id="f-end-date" name="end_date" type="date" class="input" value="${today}" required />
            </div>
          </div>

          <div class="field">
            <label>Duration</label>
            <div class="seg-group" id="start-sess-seg">
              <button type="button" class="seg-btn active" data-val="FULL">Full Day</button>
              <button type="button" class="seg-btn" data-val="FIRST_HALF">Half-Day</button>
            </div>
            <input type="hidden" id="f-start-sess" name="start_session" value="FULL" />
          </div>

          <div class="field" id="end-sess-wrap" style="display:none;">
            <label>End Day</label>
            <div class="seg-group" id="end-sess-seg">
              <button type="button" class="seg-btn active" data-val="FULL">Full Day</button>
              <button type="button" class="seg-btn" data-val="FIRST_HALF">Half-Day</button>
            </div>
            <input type="hidden" id="f-end-sess" name="end_session" value="FULL" />
          </div>

          <div id="leave-calc-preview"></div>

          <div class="field">
            <label for="f-reason">Reason / Handover Note</label>
            <textarea id="f-reason" name="reason" class="input" placeholder="e.g., Family function — handover shared with team" required></textarea>
          </div>

          <div class="flex-row" style="gap:10px;margin-top:4px;">
            <button type="submit" class="btn btn-gold" style="flex:1;" id="btn-submit-leave">Submit</button>
            <button type="button" class="btn btn-outline" style="min-width:110px;" id="btn-cancel-form">Cancel</button>
          </div>
        </form>
      </div>

      <div class="card">
        <div class="flex-between" style="margin-bottom:14px;">
          <h2 class="section-title" style="margin:0;">My Leave History</h2>
          <span class="meta-chip num">${leavesList.length} ${leavesList.length === 1 ? 'record' : 'records'}</span>
        </div>
        ${leavesList.length ? `<div class="history-stack" id="my-leaves-list">
          ${leavesList.map((l) => {
            const canCancelPending = l.status === 'PENDING';
            const canCancelApproved = l.status === 'APPROVED' && today < l.start_date;
            const stCls = `st-${String(l.status || '').toLowerCase()}`;
            const tile = dateTileParts(l.start_date);
            const sessLabel = l.start_session === 'FULL' ? 'Full Day' : l.start_session.replace('_', ' ');
            const dateSpan = `${fmtDate(l.start_date)}${l.start_date !== l.end_date ? ' – ' + fmtDate(l.end_date) : ''}`;
            return `
              <div class="history-card ${stCls} lv-history-card" data-leave-id="${l.id}" style="cursor:pointer;" title="Click to view lifecycle">
                <div class="history-date-tile">
                  <span class="history-date-mon">${esc(tile.mon)}</span>
                  <span class="history-date-day num">${esc(tile.day)}</span>
                </div>
                <div class="history-body">
                  <div class="history-top">
                    <div>
                      <div class="history-title-row">
                        <span class="history-title">${esc(leaveTypeLabel(l.leave_type))}</span>
                        <span class="history-days-pill num">${fmtDays(l.total_days)}</span>
                      </div>
                      <div class="history-dates">${dateSpan} &middot; ${esc(sessLabel)}</div>
                    </div>
                    <div class="history-right">
                      ${statusBadge(l.status)}
                      ${(canCancelPending || canCancelApproved) ? `
                        <button type="button" class="btn btn-danger btn-sm btn-cancel-leave"
                                data-id="${l.id}"
                                data-approved="${canCancelApproved ? '1' : '0'}"
                                data-type="${esc(leaveTypeLabel(l.leave_type))}"
                                data-days="${esc(fmtDays(l.total_days))}"
                                data-dates="${esc(dateSpan)}">
                          Cancel
                        </button>` : ''}
                    </div>
                  </div>
                  <div class="history-reason">${esc(l.reason)}</div>
                  ${l.decider_name ? `
                    <div class="history-remark">
                      Decided by <strong class="text-strong">${esc(l.decider_name)}</strong>${l.decision_remark ? ` &mdash; &ldquo;${esc(l.decision_remark)}&rdquo;` : ''}
                    </div>` : ''}
                </div>
              </div>
            `;
          }).join('')}
        </div>` : '<div class="empty-state">No leave applications found.</div>'}
      </div>
    </div>
  `;

  const ltInput = container.querySelector('#f-leave-type');
  const startIn = container.querySelector('#f-start-date');
  const endIn = container.querySelector('#f-end-date');
  const startSess = container.querySelector('#f-start-sess');
  const endSess = container.querySelector('#f-end-sess');
  const endSessWrap = container.querySelector('#end-sess-wrap');
  const reasonIn = container.querySelector('#f-reason');
  const previewBox = container.querySelector('#leave-calc-preview');

  function setBucket(val) {
    container.querySelectorAll('#lt-group .seg-btn').forEach((x) => {
      x.classList.toggle('active', x.dataset.val === val);
    });
    ltInput.value = val;
    updatePreview();
  }

  function updatePreview() {
    if (endIn.value < startIn.value) endIn.value = startIn.value;
    const single = startIn.value === endIn.value;
    endSessWrap.style.display = single ? 'none' : 'flex';
    const calc = calculateLeaveDays(
      startIn.value,
      endIn.value,
      startSess.value,
      single ? startSess.value : endSess.value,
      user.saturday_batch,
      holidaysMap,
      settings.fifth_saturday_working
    );

    if (calc.error) {
      previewBox.innerHTML = `
        <div class="callout callout-red">
          <span class="callout-eyebrow">Date Selection Issue</span>
          <div class="callout-body">${esc(calc.error)}</div>
        </div>`;
      return;
    }
    previewBox.innerHTML = '';
  }

  container.querySelectorAll('#lt-group .seg-btn').forEach((b) => {
    b.addEventListener('click', () => setBucket(b.dataset.val));
  });

  container.querySelectorAll('#start-sess-seg .seg-btn').forEach((b) => {
    b.addEventListener('click', () => {
      container.querySelectorAll('#start-sess-seg .seg-btn').forEach((x) => x.classList.remove('active'));
      b.classList.add('active');
      startSess.value = b.dataset.val;
      updatePreview();
    });
  });

  container.querySelectorAll('#end-sess-seg .seg-btn').forEach((b) => {
    b.addEventListener('click', () => {
      container.querySelectorAll('#end-sess-seg .seg-btn').forEach((x) => x.classList.remove('active'));
      b.classList.add('active');
      endSess.value = b.dataset.val;
      updatePreview();
    });
  });

  [startIn, endIn].forEach((el) => el.addEventListener('change', updatePreview));
  updatePreview();

  container.querySelector('#btn-cancel-form').addEventListener('click', () => {
    startIn.value = today;
    endIn.value = today;
    startSess.value = 'FULL';
    endSess.value = 'FULL';
    container.querySelectorAll('#start-sess-seg .seg-btn').forEach((x) => x.classList.toggle('active', x.dataset.val === 'FULL'));
    container.querySelectorAll('#end-sess-seg .seg-btn').forEach((x) => x.classList.toggle('active', x.dataset.val === 'FULL'));
    reasonIn.value = '';
    setBucket('PL');
    toast('Leave form reset.', 'info', 'Form Cleared');
  });

  container.querySelector('#leave-apply-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = container.querySelector('#btn-submit-leave');
    btn.disabled = true;
    try {
      const res = await api.post('leaves', {
        leave_type: ltInput.value,
        start_date: startIn.value,
        end_date: endIn.value,
        start_session: startSess.value,
        end_session: startIn.value === endIn.value ? startSess.value : endSess.value,
        reason: reasonIn.value
      });
      toast(res.message, 'success', 'Leave Application Submitted');
      await refreshApp();
    } catch (err) {
      toast(err.message, 'error', 'Could Not Submit Leave');
      btn.disabled = false;
    }
  });

  container.querySelectorAll('.btn-cancel-leave').forEach((b) => {
    b.addEventListener('click', async () => {
      const isApproved = b.dataset.approved === '1';
      const ok = await confirmModal({
        title: isApproved ? 'Cancel Approved Leave?' : 'Cancel Leave Request?',
        message: isApproved
          ? 'Your approved leave will be cancelled and the deducted balance will be automatically refunded to your passbook.'
          : 'Your pending leave application will be withdrawn immediately.',
        detailHtml: `
          <div class="callout callout-gold">
            <span class="callout-eyebrow">Leave to Cancel</span>
            <div class="callout-body">
              <strong>${esc(b.dataset.type)} &middot; <span class="mono">${esc(b.dataset.days)}</span></strong>
              <div class="mono-id" style="margin-top:2px;">${esc(b.dataset.dates)}</div>
            </div>
          </div>
        `,
        confirmText: 'Confirm Cancel',
        cancelText: 'Keep Leave',
        danger: true
      });
      if (!ok) return;
      try {
        const res = await api.post(`leaves/${b.dataset.id}/cancel`);
        toast(res.message, 'success', 'Leave Cancelled');
        await refreshApp();
      } catch (err) {
        toast(err.message, 'error', 'Cancellation Failed');
      }
    });
  });

  container.querySelectorAll('.lv-history-card').forEach((card) => {
    card.addEventListener('click', (ev) => {
      if (ev.target.closest('button')) return;
      const l = leavesList.find((x) => String(x.id) === card.dataset.leaveId);
      if (!l) return;
      const st = String(l.status || 'PENDING').toUpperCase();
      const dateSpan = `${fmtDate(l.start_date)}${l.start_date !== l.end_date ? ' – ' + fmtDate(l.end_date) : ''}`;
      const step2Cls = st === 'PENDING' ? 'is-active' : (st === 'REJECTED' ? 'is-rejected' : 'is-done');
      const step2Tag = st === 'PENDING' ? 'ACTIVE' : (st === 'REJECTED' ? 'REJECTED' : (st === 'CANCELLED' ? 'CANCELLED' : 'APPROVED'));
      const step3Cls = st === 'APPROVED' ? 'is-done' : (st === 'CANCELLED' ? 'is-rejected' : '');
      const step3Tag = st === 'APPROVED' ? 'POSTED' : (st === 'CANCELLED' ? 'REFUNDED' : (st === 'REJECTED' ? 'SKIPPED' : 'NEXT'));

      openModal({
        title: `Leave Request · LV-${String(l.id).padStart(3, '0')}`,
        bodyHtml: `
          <div class="form-grid" style="gap:14px;">
            <div class="process-ribbon">
              <div class="pr-step is-done">
                <div class="pr-step-head"><span class="pr-step-num">01</span><span class="pr-step-tag">DONE</span></div>
                <div class="pr-step-title">Submitted</div>
                <div class="pr-step-sub">${l.created_at ? fmtDate(l.created_at) : fmtDate(l.start_date)}</div>
              </div>
              <div class="pr-step ${step2Cls}">
                <div class="pr-step-head"><span class="pr-step-num">02</span><span class="pr-step-tag">${step2Tag}</span></div>
                <div class="pr-step-title">Approval Review</div>
                <div class="pr-step-sub">${l.decider_name ? esc(l.decider_name) : 'AWAITING REVIEW'}</div>
              </div>
              <div class="pr-step ${step3Cls}">
                <div class="pr-step-head"><span class="pr-step-num">03</span><span class="pr-step-tag">${step3Tag}</span></div>
                <div class="pr-step-title">Leave Ledger</div>
                <div class="pr-step-sub">${esc(leaveTypeLabel(l.leave_type))} (${esc(fmtDays(l.total_days))})</div>
              </div>
            </div>

            <div class="detail-spec-grid">
              <div class="detail-spec-item">
                <span class="detail-spec-label">Dates</span>
                <span class="detail-spec-val mono">${esc(dateSpan)}</span>
              </div>
              <div class="detail-spec-item">
                <span class="detail-spec-label">Duration</span>
                <span class="detail-spec-val mono">${esc(fmtDays(l.total_days))}</span>
              </div>
              <div class="detail-spec-item full">
                <span class="detail-spec-label">Reason / Handover</span>
                <span class="detail-spec-val" style="font-weight:500;">${esc(l.reason || '—')}</span>
              </div>
            </div>

            ${l.decision_remark ? `
              <div class="callout ${st === 'REJECTED' ? 'callout-red' : 'callout-gold'}">
                <span class="callout-eyebrow">Reviewer Remark</span>
                <div class="callout-body">${esc(l.decision_remark)}</div>
              </div>
            ` : ''}

            <div class="flex-row" style="justify-content:flex-end;">
              <button type="button" class="btn btn-outline btn-sm" id="lv-det-close">Close</button>
            </div>
          </div>
        `,
        onMount(box, close) {
          box.querySelector('#lv-det-close').addEventListener('click', close);
        }
      });
    });
  });
}
