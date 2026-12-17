/**
 * Unified Role-Aware Overview (#/dashboard)
 * - Leadership (Director / Admin): Executive Overview (Team KPIs, Action Inbox, Who's Out, Birthdays)
 * - Employees: Unified Overview rolling Home + Leaves + Comp-Off into one clean workspace:
 *   • Quick "+ Apply Leave" & "+ Claim Comp-Off" modals
 *   • 3 Backlit Cool Grey KPI cards (PL, CO, Total Available)
 *   • Simplified clickable "My Leave History" & "My Comp-Off Claims" tables with individual detail popups
 */

import { api } from '../api.js';
import {
  batchLabel,
  todayIstYmd,
  parseYmd,
  formatYmd,
  saturdayIndexOfMonth,
  calculateLeaveDays,
  validateExtraWorkDate
} from '../calendar-engine.js';
import {
  esc,
  avatarHtml,
  icons,
  fmtDate,
  fmtDays,
  statusBadge,
  leaveTypeLabel,
  bucketBadge,
  openModal,
  confirmModal,
  toast,
  downloadCsv
} from '../ui.js';

function nextSaturdayInfo(todayYmd, fifthSatWorking = true) {
  const dt = parseYmd(todayYmd);
  const dow = dt.getUTCDay();
  const delta = (6 - dow + 7) % 7;
  const sat = new Date(dt);
  sat.setUTCDate(sat.getUTCDate() + delta);
  const satYmd = formatYmd(sat);
  const idx = saturdayIndexOfMonth(sat);
  const ord = ['1st', '2nd', '3rd', '4th', '5th'][idx - 1] || `${idx}th`;
  let summary = '';
  if (idx === 5) summary = fifthSatWorking ? '5th Sat · All Batches Working' : '5th Sat · All Batches Off';
  else if (idx === 1 || idx === 3) summary = `${ord} Sat · Batch A Off · Batch B Working`;
  else summary = `${ord} Sat · Batch B Off · Batch A Working`;
  return { satYmd, summary };
}

function upcomingBirthdays(users, todayYmd, horizonDays = 60) {
  const today = parseYmd(todayYmd);
  const curYear = today.getUTCFullYear();
  const list = [];

  for (const u of users) {
    if (!u.is_active || !u.date_of_birth) continue;
    const [, m, d] = String(u.date_of_birth).slice(0, 10).split('-').map(Number);
    if (!m || !d) continue;
    let target = new Date(Date.UTC(curYear, m - 1, d));
    if (target < today) target = new Date(Date.UTC(curYear + 1, m - 1, d));
    const diff = Math.round((target - today) / 86400000);
    if (diff >= 0 && diff <= horizonDays) {
      list.push({
        name: u.full_name,
        avatar_url: u.avatar_url || null,
        department: u.department,
        date: formatYmd(target),
        daysAway: diff
      });
    }
  }
  return list.sort((a, b) => a.daysAway - b.daysAway).slice(0, 6);
}

export async function renderDashboard(container, state, navigate, refreshApp, opts = {}) {
  const { user } = state;
  if (user.role === 'DIRECTOR' || user.role === 'ADMIN') {
    await renderExecutiveOverview(container, state, navigate, refreshApp);
  } else {
    await renderEmployeeOverview(container, state, navigate, refreshApp, opts);
  }
}

/* ============================================================================
   EXECUTIVE OVERVIEW (DIRECTOR & ADMIN)
   ============================================================================ */
async function renderExecutiveOverview(container, state, navigate, refreshApp) {
  const { user, settings } = state;
  const today = todayIstYmd();
  const year = settings.current_active_year;
  const curMonth = Number(today.slice(5, 7));
  const nextMonth = curMonth === 12 ? 1 : curMonth + 1;
  const nextMonthYear = curMonth === 12 ? year + 1 : year;

  const [usersRes, leavesQ, extraQ, regsRes, calCur, calNext] = await Promise.all([
    api.get(`admin/users?year=${year}`),
    api.get('leaves/queue?status=PENDING'),
    api.get('extra-work/queue?status=PENDING'),
    api.get('admin/registrations'),
    api.get(`calendar/team?year=${year}&month=${curMonth}`),
    api.get(`calendar/team?year=${nextMonthYear}&month=${nextMonth}`)
  ]);

  const users = usersRes.users || [];
  const activeUsers = users.filter((u) => u.is_active);
  const probUsers = activeUsers.filter((u) => u.employment_type === 'PROBATION');
  const internUsers = activeUsers.filter((u) => u.employment_type === 'INTERN');
  const totalTeamCo = Math.round(activeUsers.reduce((acc, u) => acc + Number(u.balances?.co_balance || 0), 0) * 100) / 100;

  const allApprovedMap = new Map();
  [...(calCur.approved_leaves || []), ...(calNext.approved_leaves || [])]
    .filter((l) => (l.status || 'APPROVED') === 'APPROVED')
    .forEach((l) => allApprovedMap.set(l.id, l));
  const approvedLeaves = [...allApprovedMap.values()];

  const outToday = approvedLeaves.filter((l) => l.start_date <= today && l.end_date >= today);
  const upcomingLeaves = approvedLeaves
    .filter((l) => l.start_date > today)
    .sort((a, b) => a.start_date.localeCompare(b.start_date))
    .slice(0, 5);

  const pendingLeaves = leavesQ.leaves || [];
  const pendingExtras = extraQ.requests || [];
  const pendingRegs = regsRes.registrations || [];
  const totalPending = pendingLeaves.length + pendingExtras.length + pendingRegs.length;

  const deptCounts = {};
  activeUsers.forEach((u) => { deptCounts[u.department] = (deptCounts[u.department] || 0) + 1; });

  const satInfo = nextSaturdayInfo(today, settings.fifth_saturday_working);
  const birthdays = upcomingBirthdays(activeUsers, today, 60);

  // Month cache for interactive Mini Calendar (seed with already-fetched current & next month)
  const miniCalCache = new Map([
    [`${year}-${curMonth}`, calCur],
    [`${nextMonthYear}-${nextMonth}`, calNext]
  ]);
  let miniYear = Number(today.slice(0, 4));
  let miniMonth = curMonth;
  const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const FULL_WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const todayDt = parseYmd(today);
  const todayWeekday = FULL_WEEKDAYS[todayDt.getUTCDay()];
  const todayDayNum = String(todayDt.getUTCDate()).padStart(2, '0');
  const todayMonthShort = SHORT_MONTHS[todayDt.getUTCMonth()];

  function buildMiniCalendarHtml(vYear, vMonth, calData) {
    const firstDt = new Date(Date.UTC(vYear, vMonth - 1, 1));
    const startDow = firstDt.getUTCDay();
    const daysInMonth = new Date(Date.UTC(vYear, vMonth, 0)).getUTCDate();
    const prevDays = new Date(Date.UTC(vYear, vMonth - 1, 0)).getUTCDate();

    const holMap = new Map();
    (calData?.holidays || []).forEach((h) => holMap.set(String(h.holiday_date).slice(0, 10), h.name));

    const leavesForMonth = (calData?.approved_leaves || []).filter((l) => (l.status || 'APPROVED') === 'APPROVED');

    const bdayByMmDd = new Map();
    activeUsers.forEach((u) => {
      if (!u.date_of_birth) return;
      const mmdd = String(u.date_of_birth).slice(5, 10);
      if (!bdayByMmDd.has(mmdd)) bdayByMmDd.set(mmdd, []);
      bdayByMmDd.get(mmdd).push(u.full_name);
    });

    const cells = [];
    for (let i = startDow - 1; i >= 0; i--) {
      cells.push(`<div class="mini-cal-cell is-other"><span>${prevDays - i}</span></div>`);
    }
    for (let d = 1; d <= daysInMonth; d++) {
      const ymd = `${vYear}-${String(vMonth).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      const dow = (startDow + d - 1) % 7;
      const isToday = ymd === today;
      const holName = holMap.get(ymd) || '';
      const dayLeaves = leavesForMonth.filter((l) => l.start_date <= ymd && l.end_date >= ymd);
      const dayBdays = bdayByMmDd.get(ymd.slice(5, 10)) || [];

      const tips = [];
      if (holName) tips.push(`Holiday: ${holName}`);
      if (dayLeaves.length) tips.push(`On Leave: ${dayLeaves.map((l) => l.full_name.split(' ')[0]).join(', ')}`);
      if (dayBdays.length) tips.push(`Birthday: ${dayBdays.map((n) => n.split(' ')[0]).join(', ')}`);

      const dots = [
        holName ? '<span class="mini-cal-dot is-hol"></span>' : '',
        dayLeaves.length ? '<span class="mini-cal-dot is-leave"></span>' : '',
        dayBdays.length ? '<span class="mini-cal-dot is-bday"></span>' : ''
      ].join('');

      const cls = ['mini-cal-cell'];
      if (isToday) cls.push('is-today');
      if (dow === 0) cls.push('is-sun');
      if (holName) cls.push('is-hol');

      cells.push(`
        <button type="button" class="${cls.join(' ')}" data-nav="#/calendar" ${tips.length ? `title="${esc(tips.join(' · '))}"` : ''}>
          <span class="mini-cal-num">${d}</span>
          ${dots ? `<span class="mini-cal-dots">${dots}</span>` : ''}
        </button>
      `);
    }
    const trailing = (7 - (cells.length % 7)) % 7;
    for (let t = 1; t <= trailing; t++) {
      cells.push(`<div class="mini-cal-cell is-other"><span>${t}</span></div>`);
    }

    const isViewingTodayMonth = vYear === Number(today.slice(0, 4)) && vMonth === curMonth;
    return `
      <div class="mini-cal-head">
        <div class="mini-cal-today">
          <div class="mini-cal-date-badge">
            <span class="mini-cal-badge-mon">${esc(todayMonthShort)}</span>
            <span class="mini-cal-badge-day num">${todayDayNum}</span>
          </div>
          <div>
            <div class="mini-cal-weekday">${esc(todayWeekday)}</div>
            <div class="mini-cal-full-date">${fmtDate(today)}</div>
          </div>
        </div>
        <div class="mini-cal-nav">
          ${!isViewingTodayMonth ? '<button type="button" class="mini-cal-today-btn" id="ov-mcal-today" title="Jump to current month">Today</button>' : ''}
          <button type="button" class="mini-cal-arrow" id="ov-mcal-prev" title="Previous Month" aria-label="Previous Month">&lsaquo;</button>
          <span class="mini-cal-mon-label">${esc(SHORT_MONTHS[vMonth - 1])} ${vYear}</span>
          <button type="button" class="mini-cal-arrow" id="ov-mcal-next" title="Next Month" aria-label="Next Month">&rsaquo;</button>
        </div>
      </div>
      <div class="mini-cal-dow">
        <span>S</span><span>M</span><span>T</span><span>W</span><span>T</span><span>F</span><span>S</span>
      </div>
      <div class="mini-cal-grid">
        ${cells.join('')}
      </div>
      <div class="mini-cal-foot">
        <div class="mini-cal-legend">
          <span><i class="mini-cal-dot is-hol"></i>Holiday</span>
          <span><i class="mini-cal-dot is-leave"></i>Leave</span>
          <span><i class="mini-cal-dot is-bday"></i>Birthday</span>
        </div>
        <a href="#/calendar" class="mini-cal-open-link">Full Calendar &rarr;</a>
      </div>
    `;
  }

  container.innerHTML = `
    <div class="page-header" style="align-items:center;">
      <div>
        <h1 class="page-title">AvengersAssemble Overview</h1>
      </div>
      <div class="flex-row">
        <span class="meta-chip">${esc(satInfo.summary)}</span>
      </div>
    </div>

    <div class="grid-4">
      <div class="kpi-card" data-nav="#/people" style="cursor:pointer;">
        <div class="kpi-head">
          <span class="kpi-label">Active Ornatians</span>
          <span class="kpi-icon">${icons.kpiUsers}</span>
        </div>
        <span class="kpi-value num">${activeUsers.length}</span>
        <span class="kpi-meta">${Object.keys(deptCounts).length} depts &middot; ${probUsers.length} probation${internUsers.length ? ` &middot; ${internUsers.length} intern` : ''}</span>
      </div>
      <div class="kpi-card" data-nav="#/calendar" style="cursor:pointer;">
        <div class="kpi-head">
          <span class="kpi-label">Out Today</span>
          <span class="kpi-icon">${icons.kpiOut}</span>
        </div>
        <span class="kpi-value num">${outToday.length}</span>
        <span class="kpi-meta">${outToday.length ? esc(outToday.map((x) => x.full_name.split(' ')[0]).slice(0, 3).join(', ')) : 'Everyone scheduled in'}</span>
      </div>
      <div class="kpi-card highlight" data-nav="#/approvals" style="cursor:pointer;">
        <div class="kpi-head">
          <span class="kpi-label">Pending Actions</span>
          <span class="kpi-icon">${icons.kpiInbox}</span>
        </div>
        <span class="kpi-value num">${totalPending}</span>
        <span class="kpi-meta num">${pendingLeaves.length} leave · ${pendingExtras.length} HW · ${pendingRegs.length} reg</span>
      </div>
      <div class="kpi-card" data-nav="#/admin/settlements" style="cursor:pointer;">
        <div class="kpi-head">
          <span class="kpi-label">Team Holiday Work Pool</span>
          <span class="kpi-icon">${icons.kpiCompOff}</span>
        </div>
        <span class="kpi-value num">${totalTeamCo}</span>
        <span class="kpi-meta">Unused HW days across team</span>
      </div>
    </div>

    <div class="grid-2 mt-20">
      <div>
        <div class="card">
          <div class="flex-between" style="margin-bottom:10px;">
            <h2 class="section-title" style="margin:0;">Action Inbox</h2>
          </div>
          ${(pendingLeaves.length || pendingExtras.length || pendingRegs.length) ? `
            <div class="compact-list">
              ${pendingRegs.slice(0, 2).map((r) => `
                <div class="compact-row">
                  <div class="compact-row-main">
                    ${avatarHtml(r.full_name, r.avatar_url, 'xs')}
                    <div class="compact-row-text">
                      <div class="compact-row-title">${esc(r.full_name)}</div>
                      <div class="compact-row-sub">New Registration &middot; ${esc(r.department)} &middot; <span class="num">${esc(r.mobile)}</span></div>
                    </div>
                  </div>
                  <div class="inbox-actions">
                    <a href="#/approvals" class="btn btn-outline btn-sm">Assign Batch</a>
                    <button type="button" class="btn-icon-circle reject inbox-act" data-kind="reg" data-decision="REJECTED" data-id="${r.id}" data-name="${esc(r.full_name)}" title="Reject Registration" aria-label="Reject Registration">${icons.cross}</button>
                  </div>
                </div>
              `).join('')}
              ${pendingLeaves.slice(0, 3).map((l) => `
                <div class="compact-row">
                  <div class="compact-row-main">
                    ${avatarHtml(l.employee_name, l.employee_avatar, 'xs')}
                    <div class="compact-row-text">
                      <div class="compact-row-title">${esc(l.employee_name)}</div>
                      <div class="compact-row-sub">${esc(leaveTypeLabel(l.leave_type))} &middot; <span class="num">${fmtDays(l.total_days)}</span> (${fmtDate(l.start_date)})</div>
                    </div>
                  </div>
                  ${['DIRECTOR', 'ADMIN'].includes(user.role) ? `
                    <div class="inbox-actions">
                      <button type="button" class="btn-icon-circle approve inbox-act" data-kind="leave" data-decision="APPROVED" data-id="${l.id}" data-name="${esc(l.employee_name)}" title="Approve Leave" aria-label="Approve Leave">${icons.check}</button>
                      <button type="button" class="btn-icon-circle reject inbox-act" data-kind="leave" data-decision="REJECTED" data-id="${l.id}" data-name="${esc(l.employee_name)}" title="Reject Leave" aria-label="Reject Leave">${icons.cross}</button>
                    </div>
                  ` : `<span class="badge badge-neutral">Pending</span>`}
                </div>
              `).join('')}
              ${pendingExtras.slice(0, 2).map((e) => `
                <div class="compact-row">
                  <div class="compact-row-main">
                    ${avatarHtml(e.employee_name, e.employee_avatar, 'xs')}
                    <div class="compact-row-text">
                      <div class="compact-row-title">${esc(e.employee_name)}</div>
                      <div class="compact-row-sub">Holiday Work (+${e.credit_days} HW) &middot; ${esc(e.project_or_event)}</div>
                    </div>
                  </div>
                  <div class="inbox-actions">
                    <button type="button" class="btn-icon-circle approve inbox-act" data-kind="ew" data-decision="APPROVED" data-id="${e.id}" data-name="${esc(e.employee_name)}" title="Approve Holiday Work" aria-label="Approve Holiday Work">${icons.check}</button>
                    <button type="button" class="btn-icon-circle reject inbox-act" data-kind="ew" data-decision="REJECTED" data-id="${e.id}" data-name="${esc(e.employee_name)}" title="Reject Holiday Work" aria-label="Reject Holiday Work">${icons.cross}</button>
                  </div>
                </div>
              `).join('')}
            </div>
          ` : '<div class="empty-state" style="padding:18px;">All clear — no pending requests right now.</div>'}
        </div>

        <div class="card mt-16">
          <div class="flex-between" style="margin-bottom:10px;">
            <h2 class="section-title" style="margin:0;">Who's Out &amp; Upcoming Leaves</h2>
          </div>
          ${(outToday.length || upcomingLeaves.length) ? `
            <div class="compact-list">
              ${outToday.map((l) => `
                <div class="compact-row">
                  <div class="compact-row-main">
                    ${avatarHtml(l.full_name, l.avatar_url, 'xs')}
                    <div class="compact-row-text">
                      <div class="compact-row-title">${esc(l.full_name)}</div>
                      <div class="compact-row-sub">${esc(l.department)} &middot; Until ${fmtDate(l.end_date)}</div>
                    </div>
                  </div>
                  <span class="badge badge-gold-soft">Out Today</span>
                </div>
              `).join('')}
              ${upcomingLeaves.map((l) => `
                <div class="compact-row">
                  <div class="compact-row-main">
                    ${avatarHtml(l.full_name, l.avatar_url, 'xs')}
                    <div class="compact-row-text">
                      <div class="compact-row-title">${esc(l.full_name)}</div>
                      <div class="compact-row-sub">${esc(l.department)} &middot; ${fmtDate(l.start_date)}${l.start_date !== l.end_date ? ' – ' + fmtDate(l.end_date) : ''}</div>
                    </div>
                  </div>
                  <span class="badge badge-neutral num">${fmtDays(l.total_days)}</span>
                </div>
              `).join('')}
            </div>
          ` : '<div class="empty-state" style="padding:18px;">No approved leaves scheduled in the coming weeks.</div>'}
        </div>
      </div>

      <div>
        <div class="card">
          <h2 class="section-title">Upcoming Birthdays</h2>
          ${birthdays.length ? `
            <div class="compact-list">
              ${birthdays.map((b) => `
                <div class="compact-row">
                  <div class="compact-row-main">
                    ${avatarHtml(b.name, b.avatar_url, 'xs')}
                    <div class="compact-row-text">
                      <div class="compact-row-title">${esc(b.name)}</div>
                      <div class="compact-row-sub">${esc(b.department)} &middot; ${fmtDate(b.date)}</div>
                    </div>
                  </div>
                  <span class="badge ${b.daysAway === 0 ? 'badge-gold' : 'badge-gold-soft'} num">
                    ${b.daysAway === 0 ? 'Today!' : `In ${b.daysAway}d`}
                  </span>
                </div>
              `).join('')}
            </div>
          ` : '<div class="empty-state" style="padding:16px;">No employee birthdays in the next 60 days.</div>'}
        </div>

        <div class="card mt-16 mini-cal-card" id="ov-mini-cal-mount">
          ${buildMiniCalendarHtml(miniYear, miniMonth, calCur)}
        </div>
      </div>
    </div>
  `;

  container.querySelectorAll('[data-nav]').forEach((el) => {
    el.addEventListener('click', () => navigate(el.dataset.nav));
  });

  // Bind interactive Mini Calendar navigation
  function bindMiniCalendar() {
    const mount = container.querySelector('#ov-mini-cal-mount');
    if (!mount) return;
    mount.querySelectorAll('[data-nav]').forEach((el) => {
      el.addEventListener('click', () => navigate(el.dataset.nav));
    });
    const switchMiniMonth = async (y, m) => {
      miniYear = y;
      miniMonth = m;
      const key = `${y}-${m}`;
      let data = miniCalCache.get(key);
      if (!data) {
        try {
          data = await api.get(`calendar/team?year=${y}&month=${m}`);
          miniCalCache.set(key, data);
        } catch {
          data = { holidays: [], approved_leaves: [] };
        }
      }
      mount.innerHTML = buildMiniCalendarHtml(miniYear, miniMonth, data);
      bindMiniCalendar();
    };
    mount.querySelector('#ov-mcal-prev')?.addEventListener('click', () => {
      const m = miniMonth === 1 ? 12 : miniMonth - 1;
      const y = miniMonth === 1 ? miniYear - 1 : miniYear;
      switchMiniMonth(y, m);
    });
    mount.querySelector('#ov-mcal-next')?.addEventListener('click', () => {
      const m = miniMonth === 12 ? 1 : miniMonth + 1;
      const y = miniMonth === 12 ? miniYear + 1 : miniYear;
      switchMiniMonth(y, m);
    });
    mount.querySelector('#ov-mcal-today')?.addEventListener('click', () => {
      switchMiniMonth(Number(today.slice(0, 4)), curMonth);
    });
  }
  bindMiniCalendar();

  container.querySelectorAll('.inbox-act').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const { kind, decision, id, name } = btn.dataset;
      let remark = '';
      if (decision === 'REJECTED') {
        if (kind === 'reg') {
          if (!confirm(`Reject registration request from ${name}?`)) return;
        } else {
          const r = prompt(`Reason for rejecting ${name}'s ${kind === 'leave' ? 'leave' : 'Comp-Off'} request:`);
          if (r === null || !r.trim()) return;
          remark = r.trim();
        }
      } else {
        if (!confirm(`Approve ${name}'s ${kind === 'leave' ? 'leave application' : 'Comp-Off claim'}?`)) return;
      }

      btn.disabled = true;
      try {
        const endpoint =
          kind === 'leave' ? `leaves/${id}/decide` :
          kind === 'ew' ? `extra-work/${id}/decide` :
          `admin/registrations/${id}/decide`;
        const res = await api.post(endpoint, { decision, remark });
        toast(res.message, decision === 'APPROVED' ? 'success' : 'info');
        if (refreshApp) await refreshApp();
        else await renderExecutiveOverview(container, state, navigate, refreshApp);
      } catch (err) {
        toast(err.message, 'error');
        btn.disabled = false;
      }
    });
  });
}

/* ============================================================================
   UNIFIED EMPLOYEE OVERVIEW (HOME + LEAVES + COMP-OFF)
   ============================================================================ */
async function renderEmployeeOverview(container, state, navigate, refreshApp, opts = {}) {
  const { user, balances, settings } = state;
  let activeTab = opts.initialTab === 'compoff' ? 'compoff' : 'leaves';

  const [leavesRes, extraRes, holRes, empCalRes] = await Promise.all([
    api.get('leaves/mine'),
    api.get('extra-work/mine'),
    api.get(`holidays?year=${settings.current_active_year}`),
    api.get(`calendar/team?year=${Number(todayIstYmd().slice(0, 4))}&month=${Number(todayIstYmd().slice(5, 7))}`).catch(() => null)
  ]);

  const holidaysMap = {};
  (holRes.holidays || []).forEach((h) => { holidaysMap[h.holiday_date] = h.name; });

  const today = todayIstYmd();
  const curCalYear = Number(today.slice(0, 4));
  const curCalMonth = Number(today.slice(5, 7));
  let empMiniYear = curCalYear;
  let empMiniMonth = curCalMonth;
  const empMiniCache = new Map();
  if (empCalRes) empMiniCache.set(`${curCalYear}-${curCalMonth}`, empCalRes);
  const EMP_SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const EMP_FULL_WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const empTodayDt = parseYmd(today);
  const empTodayWeekday = EMP_FULL_WEEKDAYS[empTodayDt.getUTCDay()];
  const empTodayDayNum = String(empTodayDt.getUTCDate()).padStart(2, '0');
  const empTodayMonthShort = EMP_SHORT_MONTHS[empTodayDt.getUTCMonth()];

  function buildEmpMiniCalendarHtml(vYear, vMonth, calData) {
    const firstDt = new Date(Date.UTC(vYear, vMonth - 1, 1));
    const startDow = firstDt.getUTCDay();
    const daysInMonth = new Date(Date.UTC(vYear, vMonth, 0)).getUTCDate();
    const prevDays = new Date(Date.UTC(vYear, vMonth - 1, 0)).getUTCDate();

    const holMap = new Map();
    (calData?.month_holidays || calData?.year_holidays || holRes.holidays || []).forEach((h) => {
      holMap.set(String(h.holiday_date).slice(0, 10), h.name);
    });
    const leavesForMonth = (calData?.approved_leaves || leavesList || []).filter((l) => (l.status || 'APPROVED') === 'APPROVED');
    const bdaysForMonth = calData?.birthdays || [];

    const cells = [];
    for (let i = startDow - 1; i >= 0; i--) {
      cells.push(`<div class="mini-cal-cell is-other"><span>${prevDays - i}</span></div>`);
    }
    for (let d = 1; d <= daysInMonth; d++) {
      const ymd = `${vYear}-${String(vMonth).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      const dow = (startDow + d - 1) % 7;
      const isToday = ymd === today;
      const holName = holMap.get(ymd) || '';
      const dayLeaves = leavesForMonth.filter((l) => l.start_date <= ymd && l.end_date >= ymd);
      const dayBdays = bdaysForMonth.filter((b) => b.date === ymd);

      const tips = [];
      if (holName) tips.push(`Holiday: ${holName}`);
      if (dayLeaves.length) tips.push(`Leave: ${dayLeaves.map((l) => l.leave_type === 'CO' ? 'HW' : l.leave_type).join(', ')}`);
      if (dayBdays.length) tips.push(`Birthday: ${dayBdays.map((b) => b.full_name.split(' ')[0]).join(', ')}`);

      const dots = [
        holName ? '<span class="mini-cal-dot is-hol"></span>' : '',
        dayLeaves.length ? '<span class="mini-cal-dot is-leave"></span>' : '',
        dayBdays.length ? '<span class="mini-cal-dot is-bday"></span>' : ''
      ].join('');

      const cls = ['mini-cal-cell'];
      if (isToday) cls.push('is-today');
      if (dow === 0) cls.push('is-sun');
      if (holName) cls.push('is-hol');

      cells.push(`
        <button type="button" class="${cls.join(' ')}" data-nav="#/calendar" ${tips.length ? `title="${esc(tips.join(' · '))}"` : ''}>
          <span class="mini-cal-num">${d}</span>
          ${dots ? `<span class="mini-cal-dots">${dots}</span>` : ''}
        </button>
      `);
    }
    const trailing = (7 - (cells.length % 7)) % 7;
    for (let t = 1; t <= trailing; t++) {
      cells.push(`<div class="mini-cal-cell is-other"><span>${t}</span></div>`);
    }

    const isViewingTodayMonth = vYear === curCalYear && vMonth === curCalMonth;
    return `
      <div class="mini-cal-head">
        <div class="mini-cal-today">
          <div class="mini-cal-date-badge">
            <span class="mini-cal-badge-mon">${esc(empTodayMonthShort)}</span>
            <span class="mini-cal-badge-day num">${empTodayDayNum}</span>
          </div>
          <div>
            <div class="mini-cal-weekday">${esc(empTodayWeekday)}</div>
            <div class="mini-cal-full-date">${fmtDate(today)}</div>
          </div>
        </div>
        <div class="mini-cal-nav">
          ${!isViewingTodayMonth ? '<button type="button" class="mini-cal-today-btn" id="emp-mcal-today" title="Jump to current month">Today</button>' : ''}
          <button type="button" class="mini-cal-arrow" id="emp-mcal-prev" title="Previous Month" aria-label="Previous Month">&lsaquo;</button>
          <span class="mini-cal-mon-label">${esc(EMP_SHORT_MONTHS[vMonth - 1])} ${vYear}</span>
          <button type="button" class="mini-cal-arrow" id="emp-mcal-next" title="Next Month" aria-label="Next Month">&rsaquo;</button>
        </div>
      </div>
      <div class="mini-cal-dow">
        <span>S</span><span>M</span><span>T</span><span>W</span><span>T</span><span>F</span><span>S</span>
      </div>
      <div class="mini-cal-grid">
        ${cells.join('')}
      </div>
      <div class="mini-cal-foot">
        <div class="mini-cal-legend">
          <span><i class="mini-cal-dot is-hol"></i>Holiday</span>
          <span><i class="mini-cal-dot is-leave"></i>Leave</span>
          <span><i class="mini-cal-dot is-bday"></i>Birthday</span>
        </div>
        <a href="#/calendar" class="mini-cal-open-link">Full Calendar &rarr;</a>
      </div>
    `;
  }
  const leavesList = leavesRes.leaves || [];
  const claimsList = extraRes.requests || [];
  const totalAvailable = Math.round((balances.pl_available + balances.co_available) * 100) / 100;

  /* --- APPLY LEAVE MODAL --- */
  function openApplyLeaveModal() {
    openModal({
      title: 'Apply for Leave',
      bodyHtml: `
        <form id="ov-leave-form" class="form-grid">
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
            <label>Leave Type</label>
            <div class="seg-group" id="ov-lt-group">
              <button type="button" class="seg-btn active" data-val="PL">Paid Leave</button>
              <button type="button" class="seg-btn" data-val="CO">Holiday Work</button>
            </div>
            <input type="hidden" id="ov-leave-type" value="PL" />
          </div>

          <div class="form-grid cols-2">
            <div class="field">
              <label for="ov-start-date">From Date</label>
              <input id="ov-start-date" type="date" class="input" value="${today}" required />
            </div>
            <div class="field">
              <label for="ov-end-date">To Date</label>
              <input id="ov-end-date" type="date" class="input" value="${today}" required />
            </div>
          </div>

          <div class="field">
            <label>Duration</label>
            <div class="seg-group" id="ov-ss-seg">
              <button type="button" class="seg-btn active" data-val="FULL">Full Day</button>
              <button type="button" class="seg-btn" data-val="FIRST_HALF">Half-Day</button>
            </div>
            <input type="hidden" id="ov-ss" value="FULL" />
          </div>

          <div class="field" id="ov-es-wrap" style="display:none;">
            <label>End Day</label>
            <div class="seg-group" id="ov-es-seg">
              <button type="button" class="seg-btn active" data-val="FULL">Full Day</button>
              <button type="button" class="seg-btn" data-val="FIRST_HALF">Half-Day</button>
            </div>
            <input type="hidden" id="ov-es" value="FULL" />
          </div>

          <div id="ov-leave-preview"></div>

          <div class="field">
            <label for="ov-leave-reason">Reason / Handover Note</label>
            <textarea id="ov-leave-reason" class="input" rows="3" placeholder="e.g., Family function — handover shared with team" required></textarea>
          </div>

          <div class="flex-row" style="justify-content:flex-end;gap:10px;margin-top:4px;">
            <button type="button" class="btn btn-outline" id="ov-leave-cancel">Cancel</button>
            <button type="submit" class="btn btn-gold" id="ov-leave-submit">Submit</button>
          </div>
        </form>
      `,
      onMount(box, close) {
        const ltIn = box.querySelector('#ov-leave-type');
        const startIn = box.querySelector('#ov-start-date');
        const endIn = box.querySelector('#ov-end-date');
        const ssIn = box.querySelector('#ov-ss');
        const esIn = box.querySelector('#ov-es');
        const esWrap = box.querySelector('#ov-es-wrap');
        const previewBox = box.querySelector('#ov-leave-preview');

        const recalc = () => {
          if (endIn.value < startIn.value) endIn.value = startIn.value;
          const single = startIn.value === endIn.value;
          esWrap.style.display = single ? 'none' : 'flex';
          const calc = calculateLeaveDays(
            startIn.value, endIn.value, ssIn.value, single ? ssIn.value : esIn.value,
            user.saturday_batch, holidaysMap, settings.fifth_saturday_working
          );
          if (calc.error) {
            previewBox.innerHTML = `<div class="alert-box alert-danger" style="margin-top:0">${esc(calc.error)}</div>`;
            return;
          }
          previewBox.innerHTML = '';
        };

        const bindSeg = (segId, hiddenEl) => {
          box.querySelectorAll(`${segId} .seg-btn`).forEach((b) => {
            b.addEventListener('click', () => {
              box.querySelectorAll(`${segId} .seg-btn`).forEach((x) => x.classList.remove('active'));
              b.classList.add('active');
              hiddenEl.value = b.dataset.val;
              recalc();
            });
          });
        };

        bindSeg('#ov-lt-group', ltIn);
        bindSeg('#ov-ss-seg', ssIn);
        bindSeg('#ov-es-seg', esIn);
        [startIn, endIn].forEach((el) => el.addEventListener('change', recalc));
        recalc();

        box.querySelector('#ov-leave-cancel').addEventListener('click', close);
        box.querySelector('#ov-leave-form').addEventListener('submit', async (e) => {
          e.preventDefault();
          const btn = box.querySelector('#ov-leave-submit');
          btn.disabled = true;
          try {
            const res = await api.post('leaves', {
              leave_type: ltIn.value,
              start_date: startIn.value,
              end_date: endIn.value,
              start_session: ssIn.value,
              end_session: startIn.value === endIn.value ? ssIn.value : esIn.value,
              reason: box.querySelector('#ov-leave-reason').value.trim()
            });
            close();
            toast(res.message, 'success', 'Leave Application Submitted');
            if (refreshApp) await refreshApp();
          } catch (err) {
            toast(err.message, 'error', 'Could Not Submit Leave');
            btn.disabled = false;
          }
        });
      }
    });
  }

  /* --- LOG HOLIDAY WORK MODAL --- */
  function openClaimCompOffModal() {
    openModal({
      title: 'Log Holiday Work (HW)',
      bodyHtml: `
        <form id="ov-co-form" class="form-grid">
          <div class="field">
            <label for="ov-co-date">Off-Day / Holiday Worked</label>
            <input id="ov-co-date" type="date" max="${today}" class="input" required />
          </div>

          <div class="field">
            <label>Holiday Work Claimed</label>
            <div class="seg-group" id="ov-co-credit-seg">
              <button type="button" class="seg-btn active" data-val="1">Full Day (+1.0 HW)</button>
              <button type="button" class="seg-btn" data-val="0.5">Half Day (+0.5 HW)</button>
            </div>
            <input type="hidden" id="ov-co-credit" value="1" />
          </div>

          <div id="ov-co-status"></div>

          <div class="field">
            <label for="ov-co-proj">Project / Exhibition / Event</label>
            <input id="ov-co-proj" type="text" class="input" placeholder="e.g., Excon Pavilion Setup / Client Pitch" required />
          </div>

          <div class="field">
            <label for="ov-co-reason">Work Details</label>
            <textarea id="ov-co-reason" class="input" rows="3" placeholder="Brief summary of work completed on this off-day" required></textarea>
          </div>

          <div class="flex-row" style="justify-content:flex-end;gap:10px;margin-top:4px;">
            <button type="button" class="btn btn-outline" id="ov-co-cancel">Cancel</button>
            <button type="submit" class="btn btn-gold" id="ov-co-submit">Submit</button>
          </div>
        </form>
      `,
      onMount(box, close) {
        const dateIn = box.querySelector('#ov-co-date');
        const creditIn = box.querySelector('#ov-co-credit');
        const statusBox = box.querySelector('#ov-co-status');
        const submitBtn = box.querySelector('#ov-co-submit');

        dateIn.addEventListener('change', () => {
          if (!dateIn.value) { statusBox.innerHTML = ''; submitBtn.disabled = false; return; }
          const v = validateExtraWorkDate(dateIn.value, user.saturday_batch, holidaysMap, settings.fifth_saturday_working);
          if (v.eligible) {
            statusBox.innerHTML = `
              <div class="callout callout-green">
                <span class="callout-eyebrow">Eligible Off-Day</span>
                <div class="callout-body"><strong>${esc(v.day)}</strong> &mdash; ${esc(v.label)}</div>
              </div>`;
            submitBtn.disabled = false;
          } else {
            statusBox.innerHTML = `
              <div class="callout callout-red">
                <span class="callout-eyebrow">Regular Working Day</span>
                <div class="callout-body"><span class="mono">${esc(v.date)}</span> is a normal working day for ${esc(batchLabel(user.saturday_batch))}. Pick a Sunday, Holiday, or Batch Off-Saturday.</div>
              </div>`;
            submitBtn.disabled = true;
          }
        });

        box.querySelectorAll('#ov-co-credit-seg .seg-btn').forEach((b) => {
          b.addEventListener('click', () => {
            box.querySelectorAll('#ov-co-credit-seg .seg-btn').forEach((x) => x.classList.remove('active'));
            b.classList.add('active');
            creditIn.value = b.dataset.val;
          });
        });

        box.querySelector('#ov-co-cancel').addEventListener('click', close);
        box.querySelector('#ov-co-form').addEventListener('submit', async (e) => {
          e.preventDefault();
          submitBtn.disabled = true;
          try {
            const res = await api.post('extra-work', {
              work_date: dateIn.value,
              credit_days: Number(creditIn.value),
              project_or_event: box.querySelector('#ov-co-proj').value.trim(),
              reason: box.querySelector('#ov-co-reason').value.trim()
            });
            close();
            toast(res.message, 'success', 'Holiday Work Submitted');
            if (refreshApp) await refreshApp();
          } catch (err) {
            toast(err.message, 'error', 'Could Not Submit Claim');
            submitBtn.disabled = false;
          }
        });
      }
    });
  }

  /* --- INDIVIDUAL LEAVE DETAIL POPUP --- */
  function openLeaveDetailModal(l) {
    const canCancelPending = l.status === 'PENDING';
    const canCancelApproved = l.status === 'APPROVED' && today < l.start_date;
    const dateSpan = `${fmtDate(l.start_date)}${l.start_date !== l.end_date ? ' – ' + fmtDate(l.end_date) : ''}`;
    const sessLabel = l.start_session === 'FULL' ? 'Full Day' : l.start_session.replace('_', ' ');
    const breakdown = Array.isArray(l.day_breakdown) ? l.day_breakdown : [];
    const st = String(l.status || 'PENDING').toUpperCase();
    const step2Cls = st === 'PENDING' ? 'is-active' : (st === 'REJECTED' ? 'is-rejected' : 'is-done');
    const step2Tag = st === 'PENDING' ? 'ACTIVE' : (st === 'REJECTED' ? 'REJECTED' : (st === 'CANCELLED' ? 'CANCELLED' : 'APPROVED'));
    const step3Cls = st === 'APPROVED' ? 'is-done' : (st === 'CANCELLED' ? 'is-rejected' : '');
    const step3Tag = st === 'APPROVED' ? 'POSTED' : (st === 'CANCELLED' ? 'REFUNDED' : (st === 'REJECTED' ? 'SKIPPED' : 'NEXT'));

    openModal({
      title: 'Leave Application Details',
      bodyHtml: `
        <div class="form-grid" style="gap:14px;">
          <div class="flex-between">
            <div class="flex-row" style="gap:8px;">
              ${bucketBadge(l.leave_type)}
              <span class="text-strong mono" style="font-size:15px;">${fmtDays(l.total_days)}</span>
            </div>
            ${statusBadge(l.status)}
          </div>

          <div class="process-ribbon">
            <div class="pr-step is-done">
              <div class="pr-step-head"><span class="pr-step-num">01</span><span class="pr-step-tag">DONE</span></div>
              <div class="pr-step-title">Submitted</div>
              <div class="pr-step-sub">${fmtDate(l.created_at || l.start_date)}</div>
            </div>
            <div class="pr-step ${step2Cls}">
              <div class="pr-step-head"><span class="pr-step-num">02</span><span class="pr-step-tag">${step2Tag}</span></div>
              <div class="pr-step-title">Approval Review</div>
              <div class="pr-step-sub">${l.decider_name ? esc(l.decider_name) : 'AWAITING REVIEW'}</div>
            </div>
            <div class="pr-step ${step3Cls}">
              <div class="pr-step-head"><span class="pr-step-num">03</span><span class="pr-step-tag">${step3Tag}</span></div>
              <div class="pr-step-title">Leave Ledger</div>
              <div class="pr-step-sub">${esc(l.leave_type === 'CO' ? 'HW' : l.leave_type)} (${esc(fmtDays(l.total_days))})</div>
            </div>
          </div>

          <div class="detail-spec-grid">
            <div class="detail-spec-item">
              <span class="detail-spec-label">Dates</span>
              <span class="detail-spec-val mono">${dateSpan}</span>
            </div>
            <div class="detail-spec-item">
              <span class="detail-spec-label">Session</span>
              <span class="detail-spec-val">${esc(sessLabel)}</span>
            </div>
            <div class="detail-spec-item">
              <span class="detail-spec-label">Applied On</span>
              <span class="detail-spec-val mono">${fmtDate(l.created_at)}</span>
            </div>
            <div class="detail-spec-item">
              <span class="detail-spec-label">Reviewed By</span>
              <span class="detail-spec-val">${esc(l.decider_name || 'Awaiting Review')}</span>
            </div>
            <div class="detail-spec-item full">
              <span class="detail-spec-label">Reason / Handover Note</span>
              <span class="detail-spec-val" style="font-weight:500;">${esc(l.reason || '—')}</span>
            </div>
            ${l.decision_remark ? `
              <div class="detail-spec-item full">
                <span class="detail-spec-label">Director Remark</span>
                <span class="detail-spec-val" style="font-weight:500;">&ldquo;${esc(l.decision_remark)}&rdquo;</span>
              </div>
            ` : ''}
          </div>

          ${breakdown.length ? `
            <div>
              <div class="detail-spec-label" style="margin-bottom:6px;">Day Breakdown</div>
              <div class="day-chips">
                ${breakdown.map((d) => `
                  <span class="day-chip ${!d.is_working ? 'off' : d.days === 0.5 ? 'half' : ''}">
                    ${esc(d.day)} ${esc(String(d.date).slice(5))} &middot; ${d.is_working ? (d.days === 0.5 ? '0.5' : '1.0') : 'Off'}
                  </span>
                `).join('')}
              </div>
            </div>
          ` : ''}

          <div class="flex-row" style="justify-content:flex-end;gap:10px;margin-top:4px;">
            ${(canCancelPending || canCancelApproved) ? `
              <button type="button" class="btn btn-danger btn-sm" id="ld-cancel-leave">
                ${canCancelApproved ? 'Cancel & Refund Leave' : 'Cancel Request'}
              </button>
            ` : ''}
            <button type="button" class="btn btn-outline btn-sm" id="ld-close">Close</button>
          </div>
        </div>
      `,
      onMount(box, close) {
        box.querySelector('#ld-close').addEventListener('click', close);
        const cancelBtn = box.querySelector('#ld-cancel-leave');
        if (cancelBtn) {
          cancelBtn.addEventListener('click', async () => {
            close();
            const ok = await confirmModal({
              title: canCancelApproved ? 'Cancel Approved Leave?' : 'Cancel Leave Request?',
              message: canCancelApproved
                ? 'Your approved leave will be cancelled and the deducted balance will be automatically refunded.'
                : 'Your pending leave application will be withdrawn immediately.',
              confirmText: 'Confirm Cancel',
              cancelText: 'Keep Leave',
              danger: true
            });
            if (!ok) return;
            try {
              const res = await api.post(`leaves/${l.id}/cancel`);
              toast(res.message, 'success', 'Leave Cancelled');
              if (refreshApp) await refreshApp();
            } catch (err) { toast(err.message, 'error'); }
          });
        }
      }
    });
  }

  /* --- INDIVIDUAL COMP-OFF DETAIL POPUP --- */
  function openCompOffDetailModal(r) {
    openModal({
      title: 'Comp-Off Claim Details',
      bodyHtml: `
        <div class="form-grid" style="gap:14px;">
          <div class="flex-between">
            <span class="badge badge-gold num" style="font-size:12.5px;">+${r.credit_days} CO</span>
            ${statusBadge(r.status)}
          </div>

          <div class="detail-spec-grid">
            <div class="detail-spec-item full">
              <span class="detail-spec-label">Project / Event</span>
              <span class="detail-spec-val">${esc(r.project_or_event)}</span>
            </div>
            <div class="detail-spec-item">
              <span class="detail-spec-label">Off-Day Worked</span>
              <span class="detail-spec-val num">${fmtDate(r.work_date)}</span>
            </div>
            <div class="detail-spec-item">
              <span class="detail-spec-label">Day Type</span>
              <span class="detail-spec-val">${esc(String(r.day_category || '').replaceAll('_', ' '))}</span>
            </div>
            <div class="detail-spec-item full">
              <span class="detail-spec-label">Work Details</span>
              <span class="detail-spec-val" style="font-weight:500;">${esc(r.reason || '—')}</span>
            </div>
            ${r.decider_name ? `
              <div class="detail-spec-item full">
                <span class="detail-spec-label">Reviewed By</span>
                <span class="detail-spec-val">${esc(r.decider_name)}${r.decision_remark ? ` — “${esc(r.decision_remark)}”` : ''}</span>
              </div>
            ` : ''}
          </div>

          <div class="flex-row" style="justify-content:flex-end;gap:10px;margin-top:4px;">
            ${r.status === 'PENDING' ? '<button type="button" class="btn btn-danger btn-sm" id="cod-cancel">Cancel Claim</button>' : ''}
            <button type="button" class="btn btn-outline btn-sm" id="cod-close">Close</button>
          </div>
        </div>
      `,
      onMount(box, close) {
        box.querySelector('#cod-close').addEventListener('click', close);
        const cBtn = box.querySelector('#cod-cancel');
        if (cBtn) {
          cBtn.addEventListener('click', async () => {
            close();
            const ok = await confirmModal({
              title: 'Cancel Holiday Work Claim?',
              message: 'Your pending Holiday Work claim will be withdrawn immediately.',
              confirmText: 'Confirm Cancel',
              cancelText: 'Keep Claim',
              danger: true
            });
            if (!ok) return;
            try {
              const res = await api.post(`extra-work/${r.id}/withdraw`);
              toast(res.message, 'success', 'Holiday Work Claim Cancelled');
              if (refreshApp) await refreshApp();
            } catch (err) { toast(err.message, 'error'); }
          });
        }
      }
    });
  }

  /* --- RENDER UNIFIED OVERVIEW --- */
  function drawEmployee() {
    container.innerHTML = `
      <div class="page-header" style="align-items:center;">
        <div>
          <h1 class="page-title">Hello, ${esc(user.full_name.split(' ')[0])}</h1>
        </div>
        <div class="flex-row">
          <button type="button" class="btn btn-gold" id="qa-apply-leave">+ Apply Leave</button>
          <button type="button" class="btn btn-outline" id="qa-log-extra">+ Log Holiday Work</button>
        </div>
      </div>

      <div class="grid-3">
        <div class="kpi-card highlight">
          <div class="kpi-head">
            <span class="kpi-label">Paid Leave (PL)</span>
            <span class="kpi-icon">${icons.kpiCalendar}</span>
          </div>
          <span class="kpi-value num">${balances.pl_available}</span>
          <span class="kpi-meta num">Ledger ${balances.pl_balance} &middot; Pending ${balances.pl_pending}</span>
        </div>
        <div class="kpi-card">
          <div class="kpi-head">
            <span class="kpi-label">Holiday Work (HW)</span>
            <span class="kpi-icon">${icons.kpiCompOff}</span>
          </div>
          <span class="kpi-value num">${balances.co_available}</span>
          <span class="kpi-meta num">Ledger ${balances.co_balance} &middot; +${balances.pending_extra_work} pending</span>
        </div>
        <div class="kpi-card">
          <div class="kpi-head">
            <span class="kpi-label">Total Available Leave</span>
            <span class="kpi-icon">${icons.kpiClock}</span>
          </div>
          <span class="kpi-value num">${totalAvailable}</span>
          <span class="kpi-meta">Combined PL + HW ready to use</span>
        </div>
      </div>

      <div class="emp-home-grid mt-20">
      <div class="card">
        <div class="flex-between" style="margin-bottom:16px;gap:12px;">
          <div class="tabs" id="ov-activity-seg" style="margin-bottom:0;">
            <button type="button" class="tab-btn ${activeTab === 'leaves' ? 'active' : ''}" data-tab="leaves">
              <span>My Leave History</span>
              <span class="tab-count num">${leavesList.length}</span>
            </button>
            <button type="button" class="tab-btn ${activeTab === 'compoff' ? 'active' : ''}" data-tab="compoff">
              <span>My Holiday Work</span>
              <span class="tab-count num">${claimsList.length}</span>
            </button>
          </div>
          <button type="button" class="btn btn-outline btn-sm" id="btn-export-my-activity">
            ${icons.download}
            <span>Export CSV</span>
          </button>
        </div>

        ${activeTab === 'leaves' ? (
          leavesList.length ? `
            <div class="desktop-table">
              <div class="table-wrap">
                <table class="data-table">
                  <thead>
                    <tr>
                      <th>Dates</th>
                      <th>Type</th>
                      <th>Days</th>
                      <th>Reason</th>
                      <th>Status</th>
                      <th style="width:40px;"></th>
                    </tr>
                  </thead>
                  <tbody>
                    ${leavesList.map((l) => {
                      const dateSpan = `${fmtDate(l.start_date)}${l.start_date !== l.end_date ? ' – ' + fmtDate(l.end_date) : ''}`;
                      return `
                        <tr class="clickable-row ov-leave-row" data-id="${l.id}" tabindex="0" role="button" title="Click to view details">
                          <td class="num text-strong" style="white-space:nowrap;">${dateSpan}</td>
                          <td>${bucketBadge(l.leave_type)}</td>
                          <td class="num text-strong" style="white-space:nowrap;">${fmtDays(l.total_days)}</td>
                          <td class="cell-truncate text-muted">${esc(l.reason)}</td>
                          <td>${statusBadge(l.status)}</td>
                          <td style="text-align:right;"><span class="dir-chevron" aria-hidden="true">&rarr;</span></td>
                        </tr>
                      `;
                    }).join('')}
                  </tbody>
                </table>
              </div>
            </div>
            <div class="mobile-cards">
              ${leavesList.map((l) => {
                const dateSpan = `${fmtDate(l.start_date)}${l.start_date !== l.end_date ? ' – ' + fmtDate(l.end_date) : ''}`;
                return `
                  <div class="list-card ov-leave-row" data-id="${l.id}" style="cursor:pointer;">
                    <div class="flex-between">
                      <div class="flex-row" style="gap:6px;">
                        ${bucketBadge(l.leave_type)}
                        <span class="text-strong num">${fmtDays(l.total_days)}</span>
                      </div>
                      ${statusBadge(l.status)}
                    </div>
                    <div class="num text-strong" style="font-size:13.5px;">${dateSpan}</div>
                    <div class="text-muted" style="font-size:12.5px;">${esc(l.reason)}</div>
                  </div>
                `;
              }).join('')}
            </div>
          ` : '<div class="empty-state" style="padding:26px;">No leave applications yet. Click <strong>+ Apply Leave</strong> above to submit one.</div>'
        ) : (
          claimsList.length ? `
            <div class="desktop-table">
              <div class="table-wrap">
                <table class="data-table">
                  <thead>
                    <tr>
                      <th>Date Worked</th>
                      <th>Project / Event</th>
                      <th>Credit</th>
                      <th>Status</th>
                      <th style="width:40px;"></th>
                    </tr>
                  </thead>
                  <tbody>
                    ${claimsList.map((r) => `
                      <tr class="clickable-row ov-co-row" data-id="${r.id}" tabindex="0" role="button" title="Click to view details">
                        <td class="num text-strong" style="white-space:nowrap;">${fmtDate(r.work_date)}</td>
                        <td class="cell-truncate text-strong">${esc(r.project_or_event)}</td>
                        <td class="num text-gold" style="font-weight:700;white-space:nowrap;">+${r.credit_days} HW</td>
                        <td>${statusBadge(r.status)}</td>
                        <td style="text-align:right;"><span class="dir-chevron" aria-hidden="true">&rarr;</span></td>
                      </tr>
                    `).join('')}
                  </tbody>
                </table>
              </div>
            </div>
            <div class="mobile-cards">
              ${claimsList.map((r) => `
                <div class="list-card ov-co-row" data-id="${r.id}" style="cursor:pointer;">
                  <div class="flex-between">
                    <span class="text-gold num" style="font-weight:700;">+${r.credit_days} HW</span>
                    ${statusBadge(r.status)}
                  </div>
                  <div class="text-strong">${esc(r.project_or_event)}</div>
                  <div class="text-muted num" style="font-size:12.5px;">${fmtDate(r.work_date)}</div>
                </div>
              `).join('')}
            </div>
          ` : '<div class="empty-state" style="padding:26px;">No Holiday Work claims yet. Click <strong>+ Log Holiday Work</strong> above when you work on a Sunday, Holiday, or Off-Saturday.</div>'
        )}
      </div>

      <div class="card mini-cal-card" id="emp-mini-cal-card">
        ${buildEmpMiniCalendarHtml(empMiniYear, empMiniMonth, empMiniCache.get(`${empMiniYear}-${empMiniMonth}`) || null)}
      </div>
      </div>
    `;

    function bindEmpMiniCal() {
      const mCard = container.querySelector('#emp-mini-cal-card');
      if (!mCard) return;
      const refreshMini = async (nextY, nextM) => {
        empMiniYear = nextY;
        empMiniMonth = nextM;
        const key = `${empMiniYear}-${empMiniMonth}`;
        if (!empMiniCache.has(key)) {
          try {
            const cData = await api.get(`calendar/team?year=${empMiniYear}&month=${empMiniMonth}`);
            empMiniCache.set(key, cData);
          } catch (_) {
            empMiniCache.set(key, null);
          }
        }
        mCard.innerHTML = buildEmpMiniCalendarHtml(empMiniYear, empMiniMonth, empMiniCache.get(key));
        bindEmpMiniCal();
      };
      mCard.querySelector('#emp-mcal-prev')?.addEventListener('click', () => {
        const nm = empMiniMonth === 1 ? 12 : empMiniMonth - 1;
        const ny = empMiniMonth === 1 ? empMiniYear - 1 : empMiniYear;
        refreshMini(ny, nm);
      });
      mCard.querySelector('#emp-mcal-next')?.addEventListener('click', () => {
        const nm = empMiniMonth === 12 ? 1 : empMiniMonth + 1;
        const ny = empMiniMonth === 12 ? empMiniYear + 1 : empMiniYear;
        refreshMini(ny, nm);
      });
      mCard.querySelector('#emp-mcal-today')?.addEventListener('click', () => {
        refreshMini(curCalYear, curCalMonth);
      });
      mCard.querySelectorAll('[data-nav]').forEach((el) => {
        el.addEventListener('click', () => navigate(el.dataset.nav));
      });
    }
    bindEmpMiniCal();

    container.querySelector('#qa-apply-leave').addEventListener('click', openApplyLeaveModal);
    container.querySelector('#qa-log-extra').addEventListener('click', openClaimCompOffModal);

    container.querySelectorAll('#ov-activity-seg .tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeTab = btn.dataset.tab;
        drawEmployee();
      });
    });

    const expBtn = container.querySelector('#btn-export-my-activity');
    if (expBtn) {
      expBtn.addEventListener('click', () => {
        if (activeTab === 'leaves') {
          if (!leavesList.length) { toast('No leave history to export.', 'info'); return; }
          downloadCsv(
            `my-leave-history-${today}.csv`,
            ['Start Date', 'End Date', 'Type', 'Days', 'Status', 'Reason', 'Decided By', 'Remark'],
            leavesList.map((l) => [l.start_date, l.end_date, l.leave_type === 'CO' ? 'HW' : l.leave_type, l.total_days, l.status, l.reason || '', l.decider_name || '', l.decision_remark || ''])
          );
          toast(`Exported ${leavesList.length} leave record${leavesList.length === 1 ? '' : 's'}.`, 'success');
        } else {
          if (!claimsList.length) { toast('No Holiday Work claims to export.', 'info'); return; }
          downloadCsv(
            `my-holiday-work-${today}.csv`,
            ['Date Worked', 'Day Category', 'Credit Days', 'Project / Event', 'Status', 'Work Details', 'Reviewed By', 'Remark'],
            claimsList.map((c) => [c.work_date, c.day_category || '', c.credit_days, c.project_or_event || '', c.status, c.reason || '', c.decider_name || '', c.decision_remark || ''])
          );
          toast(`Exported ${claimsList.length} Holiday Work claim${claimsList.length === 1 ? '' : 's'}.`, 'success');
        }
      });
    }

    container.querySelectorAll('.ov-leave-row').forEach((row) => {
      const open = () => {
        const item = leavesList.find((x) => Number(x.id) === Number(row.dataset.id));
        if (item) openLeaveDetailModal(item);
      };
      row.addEventListener('click', open);
      row.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } });
    });

    container.querySelectorAll('.ov-co-row').forEach((row) => {
      const open = () => {
        const item = claimsList.find((x) => Number(x.id) === Number(row.dataset.id));
        if (item) openCompOffDetailModal(item);
      };
      row.addEventListener('click', open);
      row.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } });
    });
  }

  drawEmployee();
}
