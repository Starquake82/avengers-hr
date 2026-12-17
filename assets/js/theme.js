/**
 * AvengersAssemble — Simplified 1-Click Day / Night Theme Manager
 * Automatically adopts OS color scheme on first visit; 1 click flips Day <-> Night.
 */

const THEME_KEY = 'ornate_leave_theme_pref';
const mql = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
const listeners = new Set();

const SUN_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41"/></svg>`;
const MOON_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>`;

export function getThemePref() {
  const saved = localStorage.getItem(THEME_KEY);
  return saved === 'light' || saved === 'dark' ? saved : 'auto';
}

export function resolveTheme(pref = getThemePref()) {
  if (pref === 'light' || pref === 'dark') return pref;
  return mql && mql.matches ? 'dark' : 'light';
}

export function applyTheme(pref = getThemePref()) {
  const resolved = resolveTheme(pref);
  document.documentElement.setAttribute('data-theme', resolved);
  document.documentElement.setAttribute('data-theme-pref', pref);

  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', resolved === 'light' ? '#F2F4F7' : '#16171A');

  syncToggleButtons(resolved);
  listeners.forEach((fn) => fn(pref, resolved));
  return resolved;
}

export function setThemePref(pref) {
  const next = pref === 'light' || pref === 'dark' ? pref : 'auto';
  localStorage.setItem(THEME_KEY, next);
  return applyTheme(next);
}

export function toggleDayNight() {
  const cur = resolveTheme();
  return setThemePref(cur === 'dark' ? 'light' : 'dark');
}

export function initTheme() {
  applyTheme(getThemePref());
  if (mql) {
    const onChange = () => {
      if (getThemePref() === 'auto') applyTheme('auto');
    };
    if (mql.addEventListener) mql.addEventListener('change', onChange);
    else if (mql.addListener) mql.addListener(onChange);
  }
}

export function onThemeChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function syncToggleButtons(resolved) {
  document.querySelectorAll('[data-theme-toggle]').forEach((btn) => {
    const isDark = resolved === 'dark';
    const compact = btn.dataset.compact === '1';
    btn.title = isDark ? 'Switch to Day Mode' : 'Switch to Night Mode';
    btn.setAttribute('aria-label', btn.title);
    btn.innerHTML = isDark
      ? `${SUN_SVG}${compact ? '' : '<span>Day</span>'}`
      : `${MOON_SVG}${compact ? '' : '<span>Night</span>'}`;
  });
}

export function renderThemeToggleHtml(compact = false) {
  const resolved = resolveTheme();
  const isDark = resolved === 'dark';
  const title = isDark ? 'Switch to Day Mode' : 'Switch to Night Mode';
  return `
    <button type="button" class="theme-toggle-btn ${compact ? 'compact' : ''}" data-theme-toggle data-compact="${compact ? '1' : '0'}" title="${title}" aria-label="${title}">
      ${isDark ? SUN_SVG : MOON_SVG}${compact ? '' : `<span>${isDark ? 'Day' : 'Night'}</span>`}
    </button>
  `;
}

export function bindThemeToggles(root = document) {
  root.querySelectorAll('[data-theme-toggle]').forEach((btn) => {
    if (btn.dataset.bound === '1') return;
    btn.dataset.bound = '1';
    btn.addEventListener('click', () => {
      toggleDayNight();
    });
  });
}

export function renderThemeSegHtml() {
  const pref = getThemePref();
  const autoSvg = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="3" width="20" height="14" rx="2"/><line x1="8" y1="21" x2="16" y2="21"/><line x1="12" y1="17" x2="12" y2="21"/></svg>`;
  return `
    <div class="seg-group theme-seg-group" data-theme-seg>
      <button type="button" class="seg-btn ${pref === 'auto' ? 'active' : ''}" data-pref="auto" title="Match device theme">${autoSvg}<span>Auto</span></button>
      <button type="button" class="seg-btn ${pref === 'light' ? 'active' : ''}" data-pref="light" title="Day Mode">${SUN_SVG}<span>Day</span></button>
      <button type="button" class="seg-btn ${pref === 'dark' ? 'active' : ''}" data-pref="dark" title="Night Mode">${MOON_SVG}<span>Night</span></button>
    </div>
  `;
}

export function bindThemeSegs(root = document) {
  root.querySelectorAll('[data-theme-seg]').forEach((seg) => {
    if (seg.dataset.bound === '1') return;
    seg.dataset.bound = '1';
    seg.querySelectorAll('.seg-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const pref = btn.dataset.pref;
        setThemePref(pref);
        document.querySelectorAll('[data-theme-seg] .seg-btn').forEach((b) => {
          b.classList.toggle('active', b.dataset.pref === pref);
        });
      });
    });
  });
}
