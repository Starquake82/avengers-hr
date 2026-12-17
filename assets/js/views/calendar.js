/**
 * Apple Calendar-Inspired Team & Personal Calendar (#/calendar)
 * - Clean single-row Month/Year header + Today pill (zero wrapping on mobile)
 * - Hairline Apple Calendar month grid with centered day numbers, solid Today circle,
 *   colored event indicator bars/dots on mobile, and readable pills on desktop
 * - Live Selected-Day Agenda list right below the grid (with quick Apply Leave / Claim Comp-Off)
 */

import { api } from '../api.js';
import { classifyDate, calculateLeaveDays, todayIstYmd, batchLabel } from '../calendar-engine.js';
import { esc, icons, fmtDate, fmtDays, fmtInr, leaveTypeLabel, statusBadge, openModal, toast } from '../ui.js';
import { openTravelEntryModal, openTravelDetailModal, openTravelDeleteModal, openOutstationEntryModal, openOutstationDetailModal, openOutstationDeleteModal } from './travel.js';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DOW_SHORT = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
const DOW_LONG = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export async function renderCalendar(container, state, refreshApp) {
  const today = todayIstYmd();
  let curYear = Number(today.slice(0, 4));
  let curMonth = Number(today.slice(5, 7));
  let selectedYmd = today;

  let lastRes = null;
  let lastDayDataMap = {};
  let lastYearHolidaysMap = {};
  let cachedTravelMeta = null;
  let activePopoverEl = null;
  let activePopoverDate = null;
  let popoverCleanup = null;

  function closeDayPopover() {
    if (activePopoverEl) {
      activePopoverEl.remove();
      activePopoverEl = null;
    }
    activePopoverDate = null;
    if (popoverCleanup) {
      popoverCleanup();
      popoverCleanup = null;
    }
  }

  function openDayPopover(cell, ymd) {
    const dayData = lastDayDataMap[ymd];
    if (!dayData || !lastRes) return;
    if (activePopoverEl && activePopoverDate === ymd) {
      closeDayPopover();
      return;
    }
    closeDayPopover();

    const { info, dayLeaves, dayCompOffs, dayBirthdays = [], dayTravel = [], dayOutstation = [] } = dayData;
    const isTeamView = Boolean(lastRes.is_team_view);
    const isAdmin = state.user.role === 'ADMIN';
    const isDirector = state.user.role === 'DIRECTOR';
    const isLeadership = isAdmin || isDirector;
    const canLogEw = !isLeadership && !info.is_working && ymd <= today;
    const hasPending = dayLeaves.some((l) => l.status === 'PENDING') || dayCompOffs.some((c) => c.status === 'PENDING');
    const isCurMonthDate = ymd.slice(0, 7) === today.slice(0, 7);
    const canLogTravel = isAdmin || (!isDirector && isCurMonthDate);

    const items = [];
    if (info.category === 'HOLIDAY') {
      items.push(`<div class="acal-pop-item"><span class="acal-pip pip-red"></span><span class="acal-pop-text">${esc(info.label)}</span></div>`);
    }
    dayBirthdays.forEach((b) => {
      items.push(`<div class="acal-pop-item"><span class="acal-pip pip-purple"></span><span class="acal-pop-text">${esc(b.full_name)}'s Birthday &#127874;</span></div>`);
    });
    dayLeaves.forEach((l) => {
      const label = isTeamView ? `${l.full_name} · ${l.leave_type}` : `${leaveTypeLabel(l.leave_type)} (${fmtDays(l.total_days)})`;
      items.push(`<div class="acal-pop-item"><span class="acal-pip ${l.status === 'PENDING' ? 'pip-gold' : 'pip-green'}"></span><span class="acal-pop-text">${esc(label)}</span></div>`);
    });
    dayCompOffs.forEach((c) => {
      const label = isTeamView ? `${c.full_name} · +${c.credit_days} HW` : `Holiday Work (+${c.credit_days} HW)`;
      items.push(`<div class="acal-pop-item"><span class="acal-pip pip-gold"></span><span class="acal-pop-text">${esc(label)}</span></div>`);
    });
    dayTravel.forEach((t) => {
      const label = isTeamView
        ? `${t.full_name} · ${Number(t.distance_km).toFixed(1)} km`
        : `${t.from_location} → ${t.to_location} (${Number(t.distance_km).toFixed(1)} km)`;
      items.push(`
        <button type="button" class="acal-pop-item is-btn" data-pop-travel="${t.id}">
          <span class="acal-pip pip-blue"></span>
          <span class="acal-pop-text">${esc(label)}</span>
        </button>
      `);
    });
    dayOutstation.forEach((o) => {
      const label = isTeamView
        ? `${o.full_name} · Outstation (${o.location})`
        : `Outstation: ${o.location} (${fmtInr(o.amount_inr)})`;
      items.push(`
        <button type="button" class="acal-pop-item is-btn" data-pop-outstation="${o.id}">
          <span class="acal-pip pip-purple"></span>
          <span class="acal-pop-text">${esc(label)}</span>
        </button>
      `);
    });

    const actions = [];
    if (!isLeadership) {
      if (info.is_working) {
        actions.push(`<button type="button" class="btn btn-gold btn-sm" id="acal-pop-leave">+ Apply Leave</button>`);
      } else if (canLogEw) {
        actions.push(`<button type="button" class="btn btn-gold btn-sm" id="acal-pop-leave">+ Log Holiday Work</button>`);
      }
    } else if (hasPending) {
      actions.push(`<a href="#/approvals" class="btn btn-gold btn-sm" id="acal-pop-approvals">Review Pending &rarr;</a>`);
    }
    if (canLogTravel) {
      actions.push(`<button type="button" class="btn ${actions.length ? 'btn-outline' : 'btn-gold'} btn-sm" id="acal-pop-travel">+ Log Travel</button>`);
      actions.push(`<button type="button" class="btn btn-outline btn-sm" id="acal-pop-outstation">+ Log Outstation</button>`);
    }

    const pop = document.createElement('div');
    pop.className = 'acal-popover';
    pop.setAttribute('role', 'dialog');
    pop.setAttribute('aria-label', `Quick actions for ${fmtDate(ymd)}`);
    pop.innerHTML = `
      <div class="acal-pop-head">
        <div>
          <div class="acal-pop-date">${fmtDate(ymd)}${ymd === today ? ' <span class="badge badge-gold-soft" style="margin-left:4px;padding:1px 6px;font-size:9.5px;">Today</span>' : ''}</div>
          <div class="acal-pop-sub">${esc(info.label)}</div>
        </div>
        <button type="button" class="acal-pop-close" aria-label="Close">&times;</button>
      </div>
      ${items.length ? `<div class="acal-pop-list">${items.join('')}</div>` : ''}
      ${actions.length ? `<div class="acal-pop-actions">${actions.join('')}</div>` : (!items.length ? `<div class="acal-pop-empty">No events on this date.</div>` : '')}
    `;
    document.body.appendChild(pop);
    activePopoverEl = pop;
    activePopoverDate = ymd;

    // Position cleanly anchored to the clicked date cell within viewport bounds
    const rect = cell.getBoundingClientRect();
    const popW = pop.offsetWidth;
    const popH = pop.offsetHeight;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    let left = rect.left + (rect.width / 2) - (popW / 2);
    left = Math.max(12, Math.min(left, vw - popW - 12));
    let top = rect.bottom + 8;
    if (top + popH > vh - 12 && rect.top - popH - 8 >= 12) {
      top = rect.top - popH - 8;
    } else if (top + popH > vh - 12) {
      top = Math.max(12, vh - popH - 12);
    }
    pop.style.left = `${Math.round(left)}px`;
    pop.style.top = `${Math.round(top)}px`;

    pop.querySelector('.acal-pop-close').addEventListener('click', closeDayPopover);
    pop.querySelector('#acal-pop-approvals')?.addEventListener('click', closeDayPopover);
    pop.querySelector('#acal-pop-leave')?.addEventListener('click', () => {
      closeDayPopover();
      openDayModal(ymd, lastDayDataMap[ymd], lastYearHolidaysMap, lastRes, isTeamView);
    });
    pop.querySelector('#acal-pop-travel')?.addEventListener('click', () => {
      closeDayPopover();
      openCalendarTravelForm(null, ymd);
    });
    pop.querySelector('#acal-pop-outstation')?.addEventListener('click', () => {
      closeDayPopover();
      openCalendarOutstationForm(null, ymd);
    });
    pop.querySelectorAll('[data-pop-outstation]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const entry = dayOutstation.find((x) => String(x.id) === btn.dataset.popOutstation);
        closeDayPopover();
        if (entry) {
          openOutstationDetailModal({
            entry,
            me: state.user,
            curYm: today.slice(0, 7),
            onEdit: (e) => openCalendarOutstationForm(e, e.start_date),
            onDelete: (e) => openOutstationDeleteModal({ entry: e, me: state.user, onDone: draw })
          });
        }
      });
    });
    pop.querySelectorAll('[data-pop-travel]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const entry = dayTravel.find((x) => String(x.id) === btn.dataset.popTravel);
        closeDayPopover();
        if (entry) {
          openTravelDetailModal({
            entry,
            me: state.user,
            curYm: today.slice(0, 7),
            onEdit: (e) => openCalendarTravelForm(e, e.travel_date),
            onDelete: (e) => openTravelDeleteModal({ entry: e, me: state.user, onDone: draw })
          });
        }
      });
    });

    const onDocClick = (ev) => {
      if (!pop.contains(ev.target) && !cell.contains(ev.target)) closeDayPopover();
    };
    const onKeyDown = (ev) => {
      if (ev.key === 'Escape') closeDayPopover();
    };
    const onViewportChange = () => closeDayPopover();
    setTimeout(() => {
      document.addEventListener('click', onDocClick);
      document.addEventListener('keydown', onKeyDown);
      window.addEventListener('resize', onViewportChange);
    }, 0);
    popoverCleanup = () => {
      document.removeEventListener('click', onDocClick);
      document.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', onViewportChange);
    };
  }

  async function getTravelModalMeta() {
    if (cachedTravelMeta) return cachedTravelMeta;
    const isAdmin = state.user.role === 'ADMIN';
    let members = [];
    let savedRoutes = [];
    try {
      if (isAdmin) {
        const reg = await api.get(`travel/register?month=${encodeURIComponent(today.slice(0, 7))}`);
        members = reg.members || [];
      } else if (state.user.role !== 'DIRECTOR') {
        const mine = await api.get(`travel/mine?month=${encodeURIComponent(today.slice(0, 7))}`);
        savedRoutes = mine.saved_routes || [];
      }
    } catch (_) {}
    cachedTravelMeta = { members, savedRoutes };
    return cachedTravelMeta;
  }

  async function openCalendarTravelForm(existing = null, forDate = selectedYmd) {
    const meta = await getTravelModalMeta();
    const activeRate = Number(lastRes?.settings?.fuel_rate_per_km ?? state.settings?.fuel_rate_per_km ?? 4.0);
    openTravelEntryModal({
      existing,
      me: state.user,
      activeRate,
      curYm: today.slice(0, 7),
      defaultDate: forDate,
      savedRoutes: meta.savedRoutes,
      members: meta.members,
      onDone: async () => {
        cachedTravelMeta = null;
        await draw();
      }
    });
  }

  async function openCalendarOutstationForm(existing = null, forDate = selectedYmd) {
    const meta = await getTravelModalMeta();
    const dailyRate = Number(lastRes?.settings?.outstation_daily_rate ?? state.settings?.outstation_daily_rate ?? 400.0);
    openOutstationEntryModal({
      existing,
      me: state.user,
      dailyRate,
      curYm: today.slice(0, 7),
      defaultDate: forDate,
      members: meta.members,
      onDone: async () => {
        cachedTravelMeta = null;
        await draw();
      }
    });
  }

  function buildAgendaHtml(ymd) {
    const dayData = lastDayDataMap[ymd];
    if (!dayData || !lastRes) return '';
    const { info, dayLeaves, dayCompOffs, dayBirthdays = [], dayTravel = [], dayOutstation = [] } = dayData;
    const isTeamView = Boolean(lastRes.is_team_view);
    const isAdmin = state.user.role === 'ADMIN';
    const isDirector = state.user.role === 'DIRECTOR';
    const isLeadership = isAdmin || isDirector;
    const canLogEw = !isLeadership && !info.is_working && ymd <= today;
    const hasPending = dayLeaves.some((l) => l.status === 'PENDING') || dayCompOffs.some((c) => c.status === 'PENDING');
    const isCurMonthDate = ymd.slice(0, 7) === today.slice(0, 7);
    const canLogTravel = isAdmin || (!isDirector && isCurMonthDate);

    const rows = [];
    if (info.category === 'HOLIDAY') {
      rows.push(`
        <div class="acal-ev-row">
          <span class="acal-ev-bar bar-red"></span>
          <div class="acal-ev-main">
            <div class="acal-ev-title">${esc(info.label)}</div>
            <div class="acal-ev-sub">Company Holiday</div>
          </div>
          <span class="acal-ev-meta">all-day</span>
        </div>
      `);
    } else if (info.category === 'BATCH_OFF_SATURDAY' || info.category === 'SUNDAY') {
      rows.push(`
        <div class="acal-ev-row">
          <span class="acal-ev-bar bar-muted"></span>
          <div class="acal-ev-main">
            <div class="acal-ev-title">${esc(info.label)}</div>
            <div class="acal-ev-sub">${esc(batchLabel(lastRes.my_batch))}</div>
          </div>
          <span class="acal-ev-meta">off-day</span>
        </div>
      `);
    }

    dayBirthdays.forEach((b) => {
      rows.push(`
        <div class="acal-ev-row">
          <span class="acal-ev-bar bar-purple"></span>
          <div class="acal-ev-main">
            <div class="acal-ev-title">${esc(b.full_name)}'s Birthday &#127874;</div>
            <div class="acal-ev-sub">${esc(b.department || 'Team Stark')}</div>
          </div>
          <span class="acal-ev-meta">all-day</span>
        </div>
      `);
    });

    dayLeaves.forEach((l) => {
      const isPend = l.status === 'PENDING';
      const title = isTeamView ? `${l.full_name} — ${leaveTypeLabel(l.leave_type)}` : leaveTypeLabel(l.leave_type);
      const sub = isTeamView ? `${l.department || ''} · ${fmtDays(l.total_days)}` : fmtDays(l.total_days);
      rows.push(`
        <div class="acal-ev-row">
          <span class="acal-ev-bar ${isPend ? 'bar-gold' : 'bar-green'}"></span>
          <div class="acal-ev-main">
            <div class="acal-ev-title">${esc(title)}</div>
            <div class="acal-ev-sub">${esc(sub)}</div>
          </div>
          ${statusBadge(l.status || 'APPROVED')}
        </div>
      `);
    });

    dayCompOffs.forEach((c) => {
      const title = isTeamView ? `${c.full_name} · +${c.credit_days} HW` : `Holiday Work (+${c.credit_days} HW)`;
      rows.push(`
        <div class="acal-ev-row">
          <span class="acal-ev-bar bar-gold"></span>
          <div class="acal-ev-main">
            <div class="acal-ev-title">${esc(title)}</div>
            <div class="acal-ev-sub">${esc(c.project_or_event || 'Holiday Work')}</div>
          </div>
          ${statusBadge(c.status)}
        </div>
      `);
    });

    dayTravel.forEach((t) => {
      const routeText = `${t.from_location} → ${t.to_location}`;
      const title = isTeamView ? `${t.full_name} — ${routeText}` : routeText;
      const sub = `${Number(t.distance_km).toFixed(1)} km · ${fmtInr(t.amount_inr)}${t.reason ? ` · ${t.reason}` : ''}`;
      rows.push(`
        <div class="acal-ev-row is-clickable" data-cal-travel="${t.id}" role="button" tabindex="0" title="Click to view trip details">
          <span class="acal-ev-bar bar-blue"></span>
          <div class="acal-ev-main">
            <div class="acal-ev-title">${esc(title)}</div>
            <div class="acal-ev-sub">${esc(sub)}</div>
          </div>
          <span class="acal-ev-meta num">${Number(t.distance_km).toFixed(1)} km</span>
        </div>
      `);
    });

    dayOutstation.forEach((o) => {
      const title = isTeamView ? `${o.full_name} — Outstation (${o.location})` : `Outstation Work — ${o.location}`;
      const sub = `${o.project_reason} · ${o.days_count} ${o.days_count === 1 ? 'day' : 'days'} · ${fmtInr(o.amount_inr)}`;
      rows.push(`
        <div class="acal-ev-row is-clickable" data-cal-outstation="${o.id}" role="button" tabindex="0" title="Click to view outstation details">
          <span class="acal-ev-bar bar-purple"></span>
          <div class="acal-ev-main">
            <div class="acal-ev-title">${esc(title)}</div>
            <div class="acal-ev-sub">${esc(sub)}</div>
          </div>
          <span class="acal-ev-meta num">${fmtInr(o.daily_rate)}/d</span>
        </div>
      `);
    });

    const actionBtns = [];
    if (!isLeadership) {
      if (info.is_working) {
        actionBtns.push(`<button type="button" class="btn btn-gold btn-sm" id="acal-day-action">+ Apply Leave</button>`);
      } else if (canLogEw) {
        actionBtns.push(`<button type="button" class="btn btn-gold btn-sm" id="acal-day-action">+ Log Holiday Work</button>`);
      }
    } else if (hasPending) {
      actionBtns.push(`<a href="#/approvals" class="btn btn-gold btn-sm">Review Pending &rarr;</a>`);
    }
    if (canLogTravel) {
      actionBtns.push(`<button type="button" class="btn ${actionBtns.length ? 'btn-outline' : 'btn-gold'} btn-sm" id="acal-travel-action">+ Log Travel</button>`);
      actionBtns.push(`<button type="button" class="btn btn-outline btn-sm" id="acal-outstation-action">+ Log Outstation</button>`);
    }
    const actionBtnHtml = actionBtns.length
      ? `<div class="flex-row" style="gap:8px;flex-wrap:wrap;justify-content:flex-end;">${actionBtns.join('')}</div>`
      : '';

    return `
      <div class="acal-agenda-head">
        <div>
          <div class="acal-agenda-date">${fmtDate(ymd)}${ymd === today ? ' <span class="badge badge-gold-soft" style="margin-left:6px;padding:1px 7px;font-size:10px;">Today</span>' : ''}</div>
          <div class="acal-agenda-sub">${esc(info.label)}</div>
        </div>
        ${actionBtnHtml}
      </div>
      <div class="acal-agenda-list">
        ${rows.length ? rows.join('') : '<div class="acal-agenda-empty">No leaves, travel, holidays, or events on this day.</div>'}
      </div>
    `;
  }

  function updateAgendaPanel() {
    const agendaEl = container.querySelector('#acal-agenda');
    if (!agendaEl) return;
    agendaEl.innerHTML = buildAgendaHtml(selectedYmd);
    const actBtn = agendaEl.querySelector('#acal-day-action');
    if (actBtn) {
      actBtn.addEventListener('click', () => {
        openDayModal(selectedYmd, lastDayDataMap[selectedYmd], lastYearHolidaysMap, lastRes, Boolean(lastRes.is_team_view));
      });
    }
    const trBtn = agendaEl.querySelector('#acal-travel-action');
    if (trBtn) {
      trBtn.addEventListener('click', () => openCalendarTravelForm(null, selectedYmd));
    }
    const osBtn = agendaEl.querySelector('#acal-outstation-action');
    if (osBtn) {
      osBtn.addEventListener('click', () => openCalendarOutstationForm(null, selectedYmd));
    }
    agendaEl.querySelectorAll('[data-cal-outstation]').forEach((row) => {
      const openOs = () => {
        const entry = (lastDayDataMap[selectedYmd]?.dayOutstation || []).find((x) => String(x.id) === row.dataset.calOutstation);
        if (!entry) return;
        openOutstationDetailModal({
          entry,
          me: state.user,
          curYm: today.slice(0, 7),
          onEdit: (e) => openCalendarOutstationForm(e, e.start_date),
          onDelete: (e) => openOutstationDeleteModal({ entry: e, me: state.user, onDone: draw })
        });
      };
      row.addEventListener('click', openOs);
      row.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); openOs(); }
      });
    });
    agendaEl.querySelectorAll('[data-cal-travel]').forEach((row) => {
      const openTrip = () => {
        const entry = (lastDayDataMap[selectedYmd]?.dayTravel || []).find((x) => String(x.id) === row.dataset.calTravel);
        if (!entry) return;
        openTravelDetailModal({
          entry,
          me: state.user,
          curYm: today.slice(0, 7),
          onEdit: (e) => openCalendarTravelForm(e, e.travel_date),
          onDelete: (e) => openTravelDeleteModal({ entry: e, me: state.user, onDone: draw })
        });
      };
      row.addEventListener('click', openTrip);
      row.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); openTrip(); }
      });
    });
  }

  async function draw() {
    closeDayPopover();
    const res = await api.get(`calendar/team?year=${curYear}&month=${curMonth}`);
    lastRes = res;
    const isTeamView = Boolean(res.is_team_view);
    const leaves = res.approved_leaves || [];
    const compOffs = res.comp_offs || [];
    const travelLogs = res.travel_logs || [];
    const outstationLogs = res.outstation_logs || [];
    const monthHolidays = res.month_holidays || [];
    const birthdays = res.birthdays || [];

    const yearHolidaysMap = {};
    (res.year_holidays || []).forEach((h) => { yearHolidaysMap[h.holiday_date] = h.name; });
    lastYearHolidaysMap = yearHolidaysMap;

    const monthHolidaysMap = {};
    monthHolidays.forEach((h) => { monthHolidaysMap[h.holiday_date] = h.name; });

    const firstDow = new Date(Date.UTC(curYear, curMonth - 1, 1)).getUTCDay();
    const daysInMonth = new Date(Date.UTC(curYear, curMonth, 0)).getUTCDate();
    const ymPrefix = `${curYear}-${String(curMonth).padStart(2, '0')}`;
    if (!selectedYmd.startsWith(ymPrefix)) {
      selectedYmd = today.startsWith(ymPrefix) ? today : `${ymPrefix}-01`;
    }

    const dayDataMap = {};
    const cells = [];
    for (let i = 0; i < firstDow; i++) cells.push('<div class="acal-cell is-empty"></div>');

    for (let d = 1; d <= daysInMonth; d++) {
      const ymd = `${ymPrefix}-${String(d).padStart(2, '0')}`;
      const info = classifyDate(ymd, res.my_batch, monthHolidaysMap, res.settings.fifth_saturday_working);
      const dayLeaves = leaves.filter((l) => l.start_date <= ymd && l.end_date >= ymd);
      const dayCompOffs = compOffs.filter((c) => c.work_date === ymd);
      const dayBirthdays = birthdays.filter((b) => b.date === ymd);
      const dayTravel = travelLogs.filter((t) => t.travel_date === ymd);
      const dayOutstation = outstationLogs.filter((o) => o.start_date <= ymd && o.end_date >= ymd);
      dayDataMap[ymd] = { info, dayLeaves, dayCompOffs, dayBirthdays, dayTravel, dayOutstation };

      const isToday = ymd === today;
      const isSelected = ymd === selectedYmd;
      const isWeekend = info.category === 'SUNDAY' || info.category === 'BATCH_OFF_SATURDAY';

      const cellCls = ['acal-cell'];
      if (isToday) cellCls.push('is-today');
      if (isSelected) cellCls.push('is-selected');
      if (info.category === 'HOLIDAY') cellCls.push('is-holiday');
      else if (isWeekend) cellCls.push('is-off');

      // Apple-style indicator pips (shown on mobile & compact view)
      const pips = [];
      if (info.category === 'HOLIDAY') pips.push('<span class="acal-pip pip-red" title="Company Holiday"></span>');
      if (dayLeaves.some((l) => l.status === 'APPROVED')) pips.push('<span class="acal-pip pip-green" title="Approved Leave"></span>');
      if (dayLeaves.some((l) => l.status === 'PENDING') || dayCompOffs.length) pips.push('<span class="acal-pip pip-gold" title="Pending / Comp-Off"></span>');
      if (dayTravel.length) pips.push('<span class="acal-pip pip-blue" title="Travel Log"></span>');
      if (dayOutstation.length) pips.push('<span class="acal-pip pip-purple" title="Outstation Work"></span>');
      if (dayBirthdays.length) pips.push('<span class="acal-pip pip-purple" title="Birthday"></span>');
      if (info.category === 'BATCH_OFF_SATURDAY' && !pips.length) pips.push('<span class="acal-pip pip-muted" title="Batch Off Saturday"></span>');

      // Desktop inline event pills
      const deskTags = [];
      if (info.category === 'HOLIDAY') deskTags.push(`<div class="cal-tag hol">${esc(info.label)}</div>`);
      else if (info.category === 'BATCH_OFF_SATURDAY') deskTags.push(`<div class="cal-tag sat-off">${esc(info.label.split(' ')[0])} Sat Off</div>`);
      dayLeaves.slice(0, 2).forEach((l) => {
        const isPend = l.status === 'PENDING';
        const isMe = l.user_id === state.user.id;
        const lbl = isTeamView ? (isMe ? 'You' : l.full_name.split(' ')[0]) : 'My Leave';
        deskTags.push(`<div class="cal-tag ${isPend ? 'leave-pending' : 'leave'}">${esc(lbl)} &middot; ${esc(l.leave_type)}</div>`);
      });
      dayCompOffs.slice(0, 1).forEach((c) => {
        const isMe = c.user_id === state.user.id;
        const lbl = isTeamView ? (isMe ? 'You' : c.full_name.split(' ')[0]) : 'Holiday Work';
        deskTags.push(`<div class="cal-tag compoff">${esc(lbl)} &middot; +${c.credit_days} HW</div>`);
      });
      dayTravel.slice(0, 2).forEach((t) => {
        const isMe = t.user_id === state.user.id;
        const lbl = isTeamView ? (isMe ? 'You' : t.full_name.split(' ')[0]) : 'Travel';
        deskTags.push(`<div class="cal-tag travel">${esc(lbl)} &middot; ${Number(t.distance_km).toFixed(1)} km</div>`);
      });
      dayOutstation.slice(0, 2).forEach((o) => {
        const isMe = o.user_id === state.user.id;
        const lbl = isTeamView ? (isMe ? 'You' : o.full_name.split(' ')[0]) : 'Outstation';
        deskTags.push(`<div class="cal-tag birthday">${esc(lbl)} &middot; ${esc(o.location)}</div>`);
      });
      dayBirthdays.slice(0, 1).forEach((b) => {
        deskTags.push(`<div class="cal-tag birthday">${esc(b.full_name.split(' ')[0])} &#127874;</div>`);
      });

      cells.push(`
        <button type="button" class="${cellCls.join(' ')}" data-date="${ymd}" aria-pressed="${isSelected}">
          <span class="acal-num num">${d}</span>
          <span class="acal-pips">${pips.join('')}</span>
          <div class="acal-desk-tags">${deskTags.join('')}</div>
        </button>
      `);
    }
    lastDayDataMap = dayDataMap;

    const outTodayCount = leaves.filter((l) => l.status === 'APPROVED' && l.start_date <= today && l.end_date >= today).length;
    const monthName = MONTHS[curMonth - 1];
    const baseYear = Number(today.slice(0, 4));
    const yearOpts = [];
    for (let y = baseYear - 2; y <= baseYear + 3; y++) yearOpts.push(y);
    if (!yearOpts.includes(curYear)) yearOpts.push(curYear);
    yearOpts.sort((a, b) => a - b);

    container.innerHTML = `
      <div class="page-header" style="align-items:center;margin-bottom:14px;">
        <div>
          <h1 class="page-title">${isTeamView ? 'Team Calendar' : 'My Calendar'}</h1>
        </div>
        ${res.settings?.saturday_pause_active ? `
          <span class="badge badge-gold-soft" style="padding:5px 11px;font-size:11.5px;">
            Saturday Off Paused${res.settings.saturday_pause_end ? ` (${fmtDate(res.settings.saturday_pause_start)} – ${fmtDate(res.settings.saturday_pause_end)})` : ' (Until Resumed)'}
          </span>
        ` : ''}
      </div>

      <div class="grid-3" style="margin-bottom:14px;">
        ${isTeamView ? `
          <div class="kpi-card highlight">
            <div class="kpi-head">
              <span class="kpi-label">Out Today</span>
              <span class="kpi-icon">${icons.kpiOut}</span>
            </div>
            <span class="kpi-value num">${outTodayCount}</span>
            <span class="kpi-meta">${outTodayCount ? 'Approved leaves active' : 'Full team in'}</span>
          </div>
          <div class="kpi-card">
            <div class="kpi-head">
              <span class="kpi-label">Leaves (${monthName.slice(0, 3)})</span>
              <span class="kpi-icon">${icons.kpiCalendar}</span>
            </div>
            <span class="kpi-value num">${leaves.length}</span>
            <span class="kpi-meta">Team leaves</span>
          </div>
          <div class="kpi-card">
            <div class="kpi-head">
              <span class="kpi-label">Holiday Work (${monthName.slice(0, 3)})</span>
              <span class="kpi-icon">${icons.kpiCompOff}</span>
            </div>
            <span class="kpi-value num">${compOffs.length}</span>
            <span class="kpi-meta">${monthHolidays.length} ${monthHolidays.length === 1 ? 'holiday' : 'holidays'}</span>
          </div>
        ` : `
          <div class="kpi-card highlight">
            <div class="kpi-head">
              <span class="kpi-label">Paid Leave (PL)</span>
              <span class="kpi-icon">${icons.kpiCalendar}</span>
            </div>
            <span class="kpi-value num">${state.balances.pl_available}</span>
            <span class="kpi-meta num">Ledger ${state.balances.pl_balance}</span>
          </div>
          <div class="kpi-card">
            <div class="kpi-head">
              <span class="kpi-label">Holiday Work (HW)</span>
              <span class="kpi-icon">${icons.kpiCompOff}</span>
            </div>
            <span class="kpi-value num">${state.balances.co_available}</span>
            <span class="kpi-meta num">Ledger ${state.balances.co_balance}</span>
          </div>
          <div class="kpi-card">
            <div class="kpi-head">
              <span class="kpi-label">My Schedule</span>
              <span class="kpi-icon">${icons.kpiClock}</span>
            </div>
            <span class="kpi-value num">${esc(res.my_batch.replace('_', ' '))}</span>
            <span class="kpi-meta">${esc(batchLabel(res.my_batch))}</span>
          </div>
        `}
      </div>

      <div class="card acal-card">
        <div class="acal-toolbar">
          <div class="acal-title-group">
            <select id="cal-month-select" class="acal-month-select" aria-label="Select Month">
              ${MONTHS.map((mName, idx) => `<option value="${idx + 1}" ${idx + 1 === curMonth ? 'selected' : ''}>${mName}</option>`).join('')}
            </select>
            <select id="cal-year-select" class="acal-year-select num" aria-label="Select Year">
              ${yearOpts.map((y) => `<option value="${y}" ${y === curYear ? 'selected' : ''}>${y}</option>`).join('')}
            </select>
          </div>
          <div class="acal-nav-group">
            <button type="button" class="acal-pill-btn" id="cal-today">Today</button>
            <button type="button" class="acal-icon-btn" id="cal-prev" title="Previous Month" aria-label="Previous Month">&lsaquo;</button>
            <button type="button" class="acal-icon-btn" id="cal-next" title="Next Month" aria-label="Next Month">&rsaquo;</button>
          </div>
        </div>

        <div class="acal-dow-row">
          ${DOW_SHORT.map((s, i) => `
            <div class="acal-dow">
              <span class="acal-dow-s">${s}</span>
              <span class="acal-dow-l">${DOW_LONG[i]}</span>
            </div>
          `).join('')}
        </div>

        <div class="acal-grid">
          ${cells.join('')}
        </div>

        <div class="acal-legend">
          <span><i class="acal-pip pip-red"></i>Holiday</span>
          <span><i class="acal-pip pip-green"></i>Approved</span>
          <span><i class="acal-pip pip-gold"></i>Pending / HW</span>
          <span><i class="acal-pip pip-blue"></i>Travel</span>
          <span><i class="acal-pip pip-purple"></i>Birthday</span>
        </div>

        <div class="acal-agenda" id="acal-agenda"></div>
      </div>
    `;

    updateAgendaPanel();

    container.querySelector('#cal-prev').addEventListener('click', () => {
      curMonth--;
      if (curMonth < 1) { curMonth = 12; curYear--; }
      draw();
    });
    container.querySelector('#cal-next').addEventListener('click', () => {
      curMonth++;
      if (curMonth > 12) { curMonth = 1; curYear++; }
      draw();
    });
    container.querySelector('#cal-month-select').addEventListener('change', (e) => {
      curMonth = Number(e.target.value);
      draw();
    });
    container.querySelector('#cal-year-select').addEventListener('change', (e) => {
      curYear = Number(e.target.value);
      draw();
    });
    container.querySelector('#cal-today').addEventListener('click', () => {
      curYear = Number(today.slice(0, 4));
      curMonth = Number(today.slice(5, 7));
      selectedYmd = today;
      draw();
    });

    container.querySelectorAll('.acal-cell[data-date]').forEach((cell) => {
      cell.addEventListener('click', () => {
        const ymd = cell.dataset.date;
        selectedYmd = ymd;
        container.querySelectorAll('.acal-cell.is-selected').forEach((el) => {
          el.classList.remove('is-selected');
          el.setAttribute('aria-pressed', 'false');
        });
        cell.classList.add('is-selected');
        cell.setAttribute('aria-pressed', 'true');
        updateAgendaPanel();
        openDayPopover(cell, ymd);
      });
    });
  }

  function openDayModal(ymd, dayData, holidaysMap, calRes, isTeamView) {
    const { info, dayLeaves, dayCompOffs, dayBirthdays = [], dayTravel = [] } = dayData;
    const { user, balances, settings } = state;
    const isLeadershipAccount = ['ADMIN', 'DIRECTOR'].includes(user.role);
    const canLogEw = !isLeadershipAccount && !info.is_working && ymd <= today;
    const hasPendingOnDay = dayLeaves.some((l) => l.status === 'PENDING') || dayCompOffs.some((c) => c.status === 'PENDING');

    const bdayHtml = dayBirthdays.length
      ? `<div class="list-stack" style="margin-bottom:14px;">
           ${dayBirthdays.map((b) => `
             <div class="list-card" style="padding:10px 14px;">
               <div class="flex-between">
                 <span class="text-strong">${esc(b.full_name)}'s Birthday &#127874;</span>
                 <span class="badge badge-neutral">${esc(b.department)}</span>
               </div>
             </div>
           `).join('')}
         </div>`
      : '';

    const activityHtml = (dayLeaves.length || dayCompOffs.length || dayTravel.length)
      ? `<div class="list-stack" style="margin-bottom:16px;">
           <div class="field-hint" style="font-weight:700;color:var(--accent-text);">${isTeamView ? 'Team Schedule' : 'My Schedule'} on ${fmtDate(ymd)}</div>
           ${dayLeaves.map((l) => `
             <div class="list-card" style="padding:10px 14px;">
               <div class="flex-between">
                 <span class="text-strong">${isTeamView ? `${esc(l.full_name)} <span class="text-muted">(${esc(l.department)})</span>` : esc(leaveTypeLabel(l.leave_type))}</span>
                 ${statusBadge(l.status || 'APPROVED')}
               </div>
               ${isTeamView ? `<div class="text-muted" style="font-size:12px;">${esc(leaveTypeLabel(l.leave_type))} &middot; ${fmtDays(l.total_days)}</div>` : ''}
             </div>
           `).join('')}
           ${dayCompOffs.map((c) => `
             <div class="list-card" style="padding:10px 14px;">
               <div class="flex-between">
                 <span class="text-strong">${isTeamView ? `${esc(c.full_name)} &middot; ` : ''}+${c.credit_days} CO (${esc(c.project_or_event)})</span>
                 ${statusBadge(c.status)}
               </div>
             </div>
           `).join('')}
           ${dayTravel.map((t) => `
             <div class="list-card" style="padding:10px 14px;">
               <div class="flex-between">
                 <span class="text-strong">${isTeamView ? `${esc(t.full_name)} &mdash; ` : ''}${esc(t.from_location)} &rarr; ${esc(t.to_location)}</span>
                 <span class="badge badge-info num">${Number(t.distance_km).toFixed(1)} km</span>
               </div>
               <div class="text-muted" style="font-size:12px;">${fmtInr(t.amount_inr)}${t.reason ? ` &middot; ${esc(t.reason)}` : ''}</div>
             </div>
           `).join('')}
         </div>`
      : '';

    openModal({
      title: `${fmtDate(ymd)} — ${info.label}`,
      bodyHtml: `
        ${bdayHtml}
        ${activityHtml}
        ${isLeadershipAccount ? `
          ${(dayLeaves.length || dayCompOffs.length || dayTravel.length) ? '' : `<div class="empty-state" style="padding:14px 0;">No team leaves, travel, or Comp-Offs scheduled on ${fmtDate(ymd)}.</div>`}
          ${hasPendingOnDay ? `<div style="display:flex;justify-content:flex-end;"><a href="#/approvals" class="btn btn-gold btn-sm" id="cal-jump-approvals">Review Pending in Approvals &rarr;</a></div>` : ''}
        ` : info.is_working ? `
          <form id="cal-quick-leave" class="form-grid">
            <div class="field">
              <label>Leave Bucket</label>
              <div class="seg-group" id="cql-type-seg">
                 <button type="button" class="seg-btn active" data-val="PL">Paid Leave (${balances.pl_available})</button>
                 <button type="button" class="seg-btn" data-val="CO">Holiday Work (${balances.co_available})</button>
              </div>
              <input type="hidden" id="cql-type" value="PL" />
            </div>
            <div class="form-grid cols-2">
              <div class="field">
                <label>From Date</label>
                <input id="cql-start" type="date" class="input" value="${ymd}" required />
              </div>
              <div class="field">
                <label>To Date</label>
                <input id="cql-end" type="date" class="input" value="${ymd}" required />
              </div>
            </div>
            <div class="field">
              <label>Duration</label>
              <div class="seg-group" id="cql-ss-seg">
                <button type="button" class="seg-btn active" data-val="FULL">Full Day</button>
                <button type="button" class="seg-btn" data-val="FIRST_HALF">Half-Day</button>
              </div>
              <input type="hidden" id="cql-ss" value="FULL" />
            </div>
            <div class="field" id="cql-es-wrap" style="display:none;">
              <label>End Day</label>
              <div class="seg-group" id="cql-es-seg">
                <button type="button" class="seg-btn active" data-val="FULL">Full Day</button>
                <button type="button" class="seg-btn" data-val="FIRST_HALF">Half-Day</button>
              </div>
              <input type="hidden" id="cql-es" value="FULL" />
            </div>
            <div id="cql-preview"></div>
            <div class="field">
              <label>Reason / Handover Note</label>
              <textarea id="cql-reason" class="input" placeholder="Brief reason for leave" required></textarea>
            </div>
            <div class="flex-row" style="gap:10px;">
              <button type="submit" class="btn btn-gold" style="flex:1;" id="cql-submit">Submit</button>
              <button type="button" class="btn btn-outline" id="cql-cancel">Cancel</button>
            </div>
          </form>
        ` : `
          <div class="alert-box alert-danger" style="margin-top:0;margin-bottom:14px;">
            <strong>${esc(info.label)}</strong> &mdash; Off-day on your schedule (${esc(batchLabel(calRes.my_batch))}), so no leave deduction is needed.
          </div>
          ${canLogEw ? `
            <form id="cal-quick-ew" class="form-grid">
              <h3 class="section-title" style="margin:0;">Worked on this off-day? Log Holiday Work (HW)</h3>
              <div class="field">
                <label>Holiday Work Claimed</label>
                <div class="seg-group" id="cew-credit-seg">
                  <button type="button" class="seg-btn active" data-val="1">Full Day (+1.0 HW)</button>
                  <button type="button" class="seg-btn" data-val="0.5">Half Day (+0.5 HW)</button>
                </div>
                <input type="hidden" id="cew-credit" value="1" />
              </div>
              <div class="field">
                <label>Project / Event</label>
                <input id="cew-proj" type="text" class="input" placeholder="e.g., Expo Setup" required />
              </div>
              <div class="field">
                <label>Work Details</label>
                <textarea id="cew-reason" class="input" placeholder="Summary of off-day work done" required></textarea>
              </div>
              <div class="flex-row" style="gap:10px;">
                <button type="submit" class="btn btn-gold" style="flex:1;">Submit</button>
                <button type="button" class="btn btn-outline" id="cew-cancel">Cancel</button>
              </div>
            </form>
          ` : `<p class="text-muted" style="margin:0">You can log Holiday Work (HW) on or after this date if you work on this off-day.</p>`}
        `}
      `,
      onMount(box, close) {
        const jumpBtn = box.querySelector('#cal-jump-approvals');
        if (jumpBtn) jumpBtn.addEventListener('click', close);
        const wireSeg = (segId, hiddenId, onChange) => {
          const seg = box.querySelector(segId);
          const hid = box.querySelector(hiddenId);
          if (!seg || !hid) return;
          seg.querySelectorAll('.seg-btn').forEach((b) => {
            b.addEventListener('click', () => {
              seg.querySelectorAll('.seg-btn').forEach((x) => x.classList.remove('active'));
              b.classList.add('active');
              hid.value = b.dataset.val;
              if (onChange) onChange();
            });
          });
        };

        const leaveForm = box.querySelector('#cal-quick-leave');
        if (leaveForm) {
          box.querySelector('#cql-cancel').addEventListener('click', close);
          const sIn = box.querySelector('#cql-start');
          const eIn = box.querySelector('#cql-end');
          const ssIn = box.querySelector('#cql-ss');
          const esIn = box.querySelector('#cql-es');
          const esWrap = box.querySelector('#cql-es-wrap');
          const prev = box.querySelector('#cql-preview');

          const recalc = () => {
            if (eIn.value < sIn.value) eIn.value = sIn.value;
            const single = sIn.value === eIn.value;
            esWrap.style.display = single ? 'none' : 'flex';
            const calc = calculateLeaveDays(sIn.value, eIn.value, ssIn.value, single ? ssIn.value : esIn.value, user.saturday_batch, holidaysMap, settings.fifth_saturday_working);
            prev.innerHTML = `<div class="alert-box alert-warn" style="margin-top:0">Deductible Days: <strong class="num">${fmtDays(calc.total_days)}</strong></div>`;
          };

          wireSeg('#cql-type-seg', '#cql-type', recalc);
          wireSeg('#cql-ss-seg', '#cql-ss', recalc);
          wireSeg('#cql-es-seg', '#cql-es', recalc);
          [sIn, eIn].forEach((el) => el.addEventListener('change', recalc));
          recalc();

          leaveForm.addEventListener('submit', async (ev) => {
            ev.preventDefault();
            const btn = box.querySelector('#cql-submit');
            btn.disabled = true;
            try {
              const r = await api.post('leaves', {
                leave_type: box.querySelector('#cql-type').value,
                start_date: sIn.value,
                end_date: eIn.value,
                start_session: ssIn.value,
                end_session: sIn.value === eIn.value ? ssIn.value : esIn.value,
                reason: box.querySelector('#cql-reason').value
              });
              close();
              toast(r.message, 'success', 'Leave Application Submitted');
              if (refreshApp) await refreshApp();
              else await draw();
            } catch (err) {
              toast(err.message, 'error');
              btn.disabled = false;
            }
          });
        }

        const ewForm = box.querySelector('#cal-quick-ew');
        if (ewForm) {
          box.querySelector('#cew-cancel').addEventListener('click', close);
          wireSeg('#cew-credit-seg', '#cew-credit');
          ewForm.addEventListener('submit', async (ev) => {
            ev.preventDefault();
            try {
              const r = await api.post('extra-work', {
                work_date: ymd,
                credit_days: Number(box.querySelector('#cew-credit').value),
                project_or_event: box.querySelector('#cew-proj').value,
                reason: box.querySelector('#cew-reason').value
              });
              close();
              toast(r.message, 'success', 'Comp-Off Claim Submitted');
              if (refreshApp) await refreshApp();
              else await draw();
            } catch (err) { toast(err.message, 'error'); }
          });
        }
      }
    });
  }

  await draw();
}
