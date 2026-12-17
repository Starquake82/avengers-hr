/**
 * Stark Calendar & Saturday Batch Engine (Client Mirror of api/lib/calendar.php)
 * Provides instant 0ms preview breakdown while PHP validates authoritatively on submit.
 *
 * Rules:
 *  - Mon–Fri: Working
 *  - Sunday: Off
 *  - BATCH_A: 1st & 3rd Saturdays OFF (2nd & 4th working)
 *  - BATCH_B: 2nd & 4th Saturdays OFF (1st & 3rd working)
 *  - 5th Saturday: Configurable via settings.fifth_saturday_working (default true = working)
 *  - No Sandwich Rule + Half-Day Support
 */

export function parseYmd(ymd) {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

export function formatYmd(dateObj) {
  const y = dateObj.getUTCFullYear();
  const m = String(dateObj.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dateObj.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function todayIstYmd() {
  const now = new Date();
  const ist = new Date(now.getTime() + (330 + now.getTimezoneOffset()) * 60000);
  const y = ist.getFullYear();
  const m = String(ist.getMonth() + 1).padStart(2, '0');
  const d = String(ist.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function saturdayIndexOfMonth(dateObj) {
  if (dateObj.getUTCDay() !== 6) return 0;
  return Math.ceil(dateObj.getUTCDate() / 7);
}

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const ORDINALS = ['1st', '2nd', '3rd', '4th', '5th'];

/**
 * HR-declared "Saturday Off Pause" window ({ active, start, end|null }).
 * While active, every Saturday inside [start, end] (end = null → indefinite) is a normal working day.
 * Kept at module level so the engine stays in sync with company settings everywhere it is used.
 */
let satPause = null;

export function setSaturdayPause(pause) {
  satPause = pause && pause.active && pause.start
    ? { active: true, start: pause.start, end: pause.end || null }
    : null;
}

export function getSaturdayPause() {
  return satPause;
}

export function setSaturdayPauseFromSettings(settings) {
  setSaturdayPause(settings ? {
    active: Boolean(settings.saturday_pause_active),
    start: settings.saturday_pause_start,
    end: settings.saturday_pause_end
  } : null);
}

function isPausedOn(ymd) {
  return Boolean(satPause && ymd >= satPause.start && (!satPause.end || ymd <= satPause.end));
}

export function classifyDate(ymd, saturdayBatch, holidaysMap = {}, fifthSaturdayWorking = true) {
  const dt = parseYmd(ymd);
  const dow = dt.getUTCDay(); // 0=Sun .. 6=Sat
  const day = DAY_NAMES[dow];

  if (holidaysMap[ymd]) {
    return { date: ymd, day, is_working: false, category: 'HOLIDAY', label: holidaysMap[ymd] };
  }
  if (dow === 0) {
    return { date: ymd, day, is_working: false, category: 'SUNDAY', label: 'Sunday Off' };
  }
  if (dow === 6) {
    const satNum = saturdayIndexOfMonth(dt);
    let isOff = false;
    if (saturdayBatch === 'ALL_OFF') isOff = true;
    else if (saturdayBatch === 'ALL_WORK') isOff = false;
    else if (satNum === 5) isOff = !fifthSaturdayWorking;
    else if (saturdayBatch === 'BATCH_A') isOff = satNum === 1 || satNum === 3;
    else if (saturdayBatch === 'BATCH_B') isOff = satNum === 2 || satNum === 4;

    const ord = ORDINALS[satNum - 1] || `${satNum}th`;
    if (isOff && isPausedOn(ymd)) {
      return { date: ymd, day, is_working: true, category: 'WORKING', label: `${ord} Sat Working (Saturday Off Paused)`, paused: true };
    }
    if (isOff) {
      return {
        date: ymd,
        day,
        is_working: false,
        category: 'BATCH_OFF_SATURDAY',
        label: `${ord} Sat Off (${saturdayBatch.replace('_', ' ')})`
      };
    }
    return { date: ymd, day, is_working: true, category: 'WORKING', label: `${ord} Sat Working` };
  }
  return { date: ymd, day, is_working: true, category: 'WORKING', label: 'Working Day' };
}

export function calculateLeaveDays(startDate, endDate, startSession, endSession, saturdayBatch, holidaysMap = {}, fifthSaturdayWorking = true) {
  if (!startDate || !endDate) return { total_days: 0, breakdown: [] };
  const start = parseYmd(startDate);
  const end = parseYmd(endDate);
  if (end < start) return { total_days: 0, breakdown: [], error: 'End date cannot be before start date.' };

  const singleDay = startDate === endDate;
  const breakdown = [];
  let total = 0;

  for (let cur = new Date(start); cur <= end; cur.setUTCDate(cur.getUTCDate() + 1)) {
    const ymd = formatYmd(cur);
    const info = classifyDate(ymd, saturdayBatch, holidaysMap, fifthSaturdayWorking);
    let weight = 0;
    let session = 'OFF';

    if (info.is_working) {
      if (singleDay || ymd === startDate) {
        session = startSession;
        weight = startSession === 'FULL' ? 1 : 0.5;
      } else if (ymd === endDate) {
        session = endSession;
        weight = endSession === 'FULL' ? 1 : 0.5;
      } else {
        session = 'FULL';
        weight = 1;
      }
    }

    total += weight;
    breakdown.push({ ...info, session, days: weight });
  }

  return { start_date: startDate, end_date: endDate, total_days: Math.round(total * 100) / 100, breakdown };
}

export function validateExtraWorkDate(workDate, saturdayBatch, holidaysMap = {}, fifthSaturdayWorking = true) {
  if (!workDate) return null;
  const info = classifyDate(workDate, saturdayBatch, holidaysMap, fifthSaturdayWorking);
  return {
    ...info,
    eligible: !info.is_working,
    day_category: !info.is_working ? info.category : 'WORKING'
  };
}

export function batchLabel(batch) {
  const map = {
    BATCH_A: 'Batch A (1st & 3rd Sat Off)',
    BATCH_B: 'Batch B (2nd & 4th Sat Off)',
    ALL_OFF: 'All Saturdays Off',
    ALL_WORK: 'All Saturdays Working'
  };
  return map[batch] || batch;
}
