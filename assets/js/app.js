/**
 * AvengersAssemble — Main SPA Bootloader, Collapsible Light Frosted Sidebar,
 * Top-Right Desktop Utility Bar & Router
 */

import { api, detectApiMode, isDemoMode, resetDemoDatabase } from './api.js';
import { initTheme, renderThemeToggleHtml, bindThemeToggles, renderThemeSegHtml, bindThemeSegs } from './theme.js';
import { registerServiceWorker, getPushStatus, enablePushNotifications, autoActivatePushDefault } from './push.js';
import { setSaturdayPauseFromSettings } from './calendar-engine.js';
import { initRoundedSelects } from './select.js';
import { esc, avatarHtml, icons, dualIconHtml, fmtDate, openModal, shortName, toast, renderVersionPillHtml } from './ui.js';

import { renderLogin } from './views/login.js';
import { renderDashboard } from './views/dashboard.js';
import { renderLeaves } from './views/leaves.js';
import { renderExtraWork } from './views/extra-work.js';
import { renderPassbook } from './views/passbook.js';
import { renderCalendar } from './views/calendar.js';
import { renderApprovals } from './views/approvals.js';
import { renderPeople } from './views/people.js';
import { renderAdmin } from './views/admin.js';
import { renderAuditLog } from './views/audit-log.js';
import { renderNotifications } from './views/notifications.js';
import { renderNotices } from './views/notices.js';
import { renderProfile } from './views/profile.js';
import { renderTravel } from './views/travel.js';
import { renderApps } from './views/apps.js';

const SIDEBAR_PREF_KEY = 'ornate_sidebar_collapsed';
const appRoot = document.getElementById('app');
let state = null;
let appVersion = '1.0.0-beta.8';
let versionLoaded = false;
let deferredInstallPrompt = null;
let alertPollTimer = null;
let lastKnownNotifId = null;
let alertListenersBound = false;

async function loadAppVersion() {
  if (versionLoaded) return appVersion;
  versionLoaded = true;
  try {
    const res = await fetch('./version.json', { cache: 'no-cache' });
    if (res.ok) {
      const data = await res.json();
      if (data && data.version) appVersion = String(data.version).trim();
    }
  } catch (_) {}
  return appVersion;
}

initTheme();
initRoundedSelects();

window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredInstallPrompt = e;
});

function isSidebarCollapsed() {
  return localStorage.getItem(SIDEBAR_PREF_KEY) === '1';
}

function currentRoute() {
  const hash = (window.location.hash || '#/dashboard').replace(/^#\/?/, '').split('?')[0];
  return hash || 'dashboard';
}

function navigate(hash) {
  if (window.location.hash === hash) {
    renderCurrentView();
  } else {
    window.location.hash = hash;
  }
}

function updateUnreadBadgesInDom(unreadCount) {
  if (state) state.unread_notifs = unreadCount;
  // Desktop topbar bell badge
  const bellBtn = document.getElementById('btn-topbar-bell');
  if (bellBtn) {
    let badge = document.getElementById('topbar-bell-count');
    if (unreadCount > 0) {
      if (!badge) {
        badge = document.createElement('span');
        badge.className = 'dot-count num';
        badge.id = 'topbar-bell-count';
        bellBtn.appendChild(badge);
      }
      badge.textContent = String(unreadCount);
    } else if (badge) {
      badge.remove();
    }
  }
  // Mobile header bell badge
  const mobBell = document.querySelector('.mobile-topbar a[href="#/notifications"]');
  if (mobBell) {
    let mBadge = mobBell.querySelector('.dot-count');
    if (unreadCount > 0) {
      if (!mBadge) {
        mBadge = document.createElement('span');
        mBadge.className = 'dot-count num';
        mobBell.appendChild(mBadge);
      }
      mBadge.textContent = String(unreadCount);
    } else if (mBadge) {
      mBadge.remove();
    }
  }
}

async function pollLiveAlerts(silentInit = false) {
  if (!state) return;
  try {
    const res = await api.get('notifications');
    const items = res.notifications || [];
    const unreadCount = items.filter((x) => !x.is_read).length;
    const maxId = items.reduce((mx, x) => Math.max(mx, Number(x.id || 0)), 0);

    if (silentInit || lastKnownNotifId === null) {
      lastKnownNotifId = maxId;
      updateUnreadBadgesInDom(unreadCount);
      return;
    }

    if (maxId > lastKnownNotifId) {
      const fresh = items.filter((x) => Number(x.id || 0) > lastKnownNotifId && !x.is_read);
      lastKnownNotifId = maxId;
      updateUnreadBadgesInDom(unreadCount);
      if (fresh.length > 0) {
        const newest = fresh[0];
        const extraNote = fresh.length > 1 ? ` (+${fresh.length - 1} more)` : '';
        toast(newest.body, 'info', `${newest.title}${extraNote}`);
      }
    } else {
      updateUnreadBadgesInDom(unreadCount);
    }
  } catch (_) {}
}

function stopLiveAlertPoller() {
  if (alertPollTimer) {
    clearInterval(alertPollTimer);
    alertPollTimer = null;
  }
  lastKnownNotifId = null;
}

function startLiveAlertPoller() {
  stopLiveAlertPoller();
  pollLiveAlerts(true);
  alertPollTimer = setInterval(() => {
    if (document.visibilityState === 'visible' && state) {
      pollLiveAlerts(false);
    }
  }, 30000);

  if (!alertListenersBound) {
    alertListenersBound = true;
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && state) {
        pollLiveAlerts(false);
      }
    });
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('message', (ev) => {
        if (ev.data && ev.data.type === 'STARK_PUSH_RECEIVED' && state) {
          pollLiveAlerts(false);
        }
      });
    }
  }
}

function renderPushActivationBanner(mode) {
  const slot = document.getElementById('push-banner-slot');
  if (!slot || sessionStorage.getItem('ornate_push_banner_dismissed') === '1') return;

  if (mode === 'ios_needs_install') {
    slot.innerHTML = `
      <div class="alert-box alert-warn" style="margin:0 0 14px;display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;">
        <span style="font-size:13px;"><strong>Enable iPhone / iPad Push Alerts:</strong> Tap Safari <strong>Share</strong> &rarr; <strong>Add to Home Screen</strong>, then open AvengersAssemble from your Home Screen.</span>
        <button type="button" class="btn btn-outline btn-sm" id="btn-dismiss-push-banner">Got it</button>
      </div>
    `;
    slot.querySelector('#btn-dismiss-push-banner')?.addEventListener('click', () => {
      sessionStorage.setItem('ornate_push_banner_dismissed', '1');
      slot.innerHTML = '';
    });
    return;
  }

  if (mode === 'needs_gesture') {
    slot.innerHTML = `
      <div class="alert-box alert-warn" style="margin:0 0 14px;display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;">
        <span style="font-size:13px;"><strong>Push Notifications:</strong> Tap once to activate instant leave, approval &amp; notice alerts on this device.</span>
        <div class="flex-row" style="gap:8px;">
          <button type="button" class="btn btn-gold btn-sm" id="btn-banner-enable-push">Enable Alerts</button>
          <button type="button" class="btn btn-outline btn-sm" id="btn-dismiss-push-banner">Later</button>
        </div>
      </div>
    `;
    slot.querySelector('#btn-banner-enable-push')?.addEventListener('click', async (ev) => {
      const btn = ev.currentTarget;
      btn.disabled = true;
      try {
        await enablePushNotifications(state?.vapid_public);
        slot.innerHTML = '';
        toast('Push notifications enabled on this device!', 'success', 'Push Active');
      } catch (err) {
        toast(err.message, 'error');
        btn.disabled = false;
      }
    });
    slot.querySelector('#btn-dismiss-push-banner')?.addEventListener('click', () => {
      sessionStorage.setItem('ornate_push_banner_dismissed', '1');
      slot.innerHTML = '';
    });
  }
}

async function boot() {
  await Promise.all([detectApiMode(), loadAppVersion()]);
  registerServiceWorker();

  try {
    state = await api.get('auth/me');
    setSaturdayPauseFromSettings(state.settings);
    renderShell();
    await renderCurrentView();
    autoActivatePushDefault(state.vapid_public).then((res) => {
      if (res && (res.status === 'needs_gesture' || res.status === 'ios_needs_install')) {
        renderPushActivationBanner(res.status);
      }
    }).catch(() => {});
    startLiveAlertPoller();
    if (state.user.must_change_pin) {
      promptForcedPinChange();
    }
  } catch (_) {
    stopLiveAlertPoller();
    state = null;
    renderLogin(appRoot, async () => {
      window.location.hash = '#/dashboard';
      await boot();
    }, appVersion);
  }
}

async function refreshApp() {
  try {
    state = await api.get('auth/me');
    setSaturdayPauseFromSettings(state.settings);
    renderShell();
    await renderCurrentView();
  } catch (_) {
    await boot();
  }
}

function buildNavGroups(user, counts, unread, unreadNotices = 0, myApps = []) {
  const connectedItems = (myApps || [])
    .filter((a) => a && a.app_url)
    .map((a) => ({
      id: `app-${a.app_key}`,
      label: a.name,
      iconKey: a.app_key === 'quotestation' ? 'quotestation' : 'appLink',
      href: a.app_url
    }));
  if (!connectedItems.length && user?.qs_role && user.qs_role !== 'NONE') {
    connectedItems.push({ id: 'quotestation', label: 'StarkQuote', iconKey: 'quotestation', href: '/quotes/' });
  }
  const qsGroup = connectedItems.length
    ? [{ label: 'Connected Apps', items: connectedItems }]
    : [];
  const pendingTotal =
    (user.role === 'DIRECTOR' ? (counts.leaves || 0) : 0) +
    (counts.extra_work || 0) +
    (counts.registrations || 0);

  const hrGroupItem = {
    id: 'admin',
    label: 'HR & Policy',
    iconKey: 'admin',
    children: [
      { id: 'admin/adjustments', label: 'Balance Adjustments' },
      { id: 'admin/settlements', label: 'Settlements' },
      { id: 'admin/policy', label: 'Leave Policy' },
      { id: 'admin/travel-rates', label: 'Travel Rates' },
      { id: 'admin/holidays', label: 'Holidays' },
      { id: 'admin/departments', label: 'Departments & Roles' },
      { id: 'admin/carryforward', label: 'Carry-Forward' }
    ]
  };

  if (user.role === 'ADMIN') {
    const adminItems = [
      { id: 'dashboard', label: 'Overview', iconKey: 'home' },
      { id: 'people', label: 'People', iconKey: 'people' },
      { id: 'approvals', label: 'Approvals', iconKey: 'approve', badge: pendingTotal || 0 },
      { id: 'travel', label: 'Travel Log', mobileLabel: 'Travel', iconKey: 'travel' },
      { id: 'notices', label: 'Notices', iconKey: 'megaphone', badge: unreadNotices || 0 },
      { id: 'calendar', label: 'Calendar', iconKey: 'calendar' },
      hrGroupItem,
      { id: 'apps', label: 'Apps & Access', iconKey: 'apps' }
    ];
    return {
      groups: [
        { label: 'HR Administration', items: adminItems },
        { label: 'Governance', items: [{ id: 'audit-log', label: 'Audit Log', iconKey: 'shield' }] },
        ...qsGroup
      ],
      mobileTabs: [adminItems[0], adminItems[1], adminItems[2], adminItems[3], adminItems[6]]
    };
  }

  if (user.role === 'DIRECTOR') {
    const directorItems = [
      { id: 'dashboard', label: 'Overview', iconKey: 'home' },
      { id: 'people', label: 'People', iconKey: 'people' },
      { id: 'approvals', label: 'Approvals', iconKey: 'approve', badge: pendingTotal || 0 },
      { id: 'travel', label: 'Travel Log', mobileLabel: 'Travel', iconKey: 'travel' },
      { id: 'notices', label: 'Notices', iconKey: 'megaphone', badge: unreadNotices || 0 },
      { id: 'calendar', label: 'Calendar', iconKey: 'calendar' },
      hrGroupItem,
      { id: 'apps', label: 'Apps & Access', iconKey: 'apps' }
    ];
    return {
      groups: [
        { label: 'Leadership', items: directorItems },
        { label: 'Governance', items: [{ id: 'audit-log', label: 'Audit Log', iconKey: 'shield' }] },
        ...qsGroup
      ],
      mobileTabs: [
        { id: 'dashboard', label: 'Overview', iconKey: 'home' },
        { id: 'people', label: 'People', iconKey: 'people' },
        { id: 'approvals', label: 'Approvals', iconKey: 'approve', badge: pendingTotal || 0 },
        { id: 'travel', label: 'Travel', iconKey: 'travel' },
        { id: 'admin', label: 'HR', iconKey: 'admin' }
      ]
    };
  }

  const empItems = [
    { id: 'dashboard', label: 'Overview', iconKey: 'home' },
    { id: 'travel', label: 'Travel Log', mobileLabel: 'Travel', iconKey: 'travel' },
    { id: 'notices', label: 'Notices', iconKey: 'megaphone', badge: unreadNotices || 0 },
    { id: 'passbook', label: 'Leave Statement', mobileLabel: 'Statement', iconKey: 'passbook' },
    { id: 'calendar', label: 'Calendar', iconKey: 'calendar' }
  ];
  const empSideItems = connectedItems.length
    ? [...empItems, { id: 'apps', label: 'My Apps', iconKey: 'apps' }]
    : empItems;
  return {
    groups: [{ label: null, items: empSideItems }, ...qsGroup],
    mobileTabs: empItems
  };
}

function renderShell() {
  const { user, pending_counts, unread_notifs, unread_notices, my_apps } = state;
  const route = currentRoute();
  const routeBase = route.split('/')[0];
  const { groups, mobileTabs } = buildNavGroups(user, pending_counts, unread_notifs, unread_notices || 0, my_apps || []);
  const roleLabel = user.role === 'ADMIN' ? 'System Account' : user.role.toLowerCase();
  const collapsed = isSidebarCollapsed();

  appRoot.innerHTML = `
    <div class="app-shell ${collapsed ? 'sidebar-collapsed' : ''}" id="app-shell-root">
      <aside class="sidebar">
        <div class="sidebar-brand">
          <a href="#/dashboard" class="sidebar-brand-logos" title="Go to Overview">
            <img src="assets/icons/teamsync-mark-dark.png" alt="AvengersAssemble" class="brand-mark-iso brand-logo-dark" />
            <img src="assets/icons/teamsync-mark.png" alt="AvengersAssemble" class="brand-mark-iso brand-logo-light" />
            <span class="brand-teamsync-hero">ASSEMBLE</span>
          </a>
          <button type="button" class="sidebar-toggle-btn" id="btn-toggle-sidebar"
                  title="${collapsed ? 'Expand sidebar' : 'Collapse sidebar'}"
                  aria-label="${collapsed ? 'Expand sidebar' : 'Collapse sidebar'}">
            ${collapsed ? icons.sidebarExpand : icons.sidebarCollapse}
          </button>
        </div>
        <nav class="sidebar-nav">
          ${(() => {
            const hrOpen = localStorage.getItem('ornate_hr_nav_open') !== '0' || routeBase === 'admin';
            return groups.map((g) => `
              ${g.label ? `<div class="nav-section-label">${esc(g.label)}</div>` : ''}
              ${g.items.map((item) => {
                if (item.children) {
                  return `
                    <div class="nav-group ${hrOpen ? 'is-open' : ''}" id="nav-group-hr">
                      <button type="button" class="nav-item nav-group-toggle ${routeBase === 'admin' ? 'active' : ''}" id="btn-hr-nav-toggle" data-ico="${esc(item.iconKey)}" aria-expanded="${hrOpen}" title="${esc(item.label)}">
                        ${dualIconHtml(item.iconKey)}
                        <span>${esc(item.label)}</span>
                        <span class="nav-group-chev">${icons.chevronDown}</span>
                      </button>
                      <div class="nav-sublist">
                        ${item.children.map((c) => {
                          const subActive = route === c.id || (c.id === 'admin/adjustments' && route === 'admin');
                          return `
                            <a href="#/${c.id}" class="nav-item nav-subitem ${subActive ? 'active' : ''}" title="${esc(c.label)}">
                              <span>${esc(c.label)}</span>
                            </a>
                          `;
                        }).join('')}
                      </div>
                    </div>
                  `;
                }
                if (item.href) {
                  const iconHtml = item.iconImg
                    ? `<span class="ico-wrap" aria-hidden="true"><img src="${esc(item.iconImg)}" alt="" style="width:18px;height:18px;border-radius:5px;object-fit:contain;display:block;" /></span>`
                    : dualIconHtml(item.iconKey);
                  return `
                    <a href="${esc(item.href)}" target="ornate_${esc(item.id)}" class="nav-item" title="${esc(item.label)} (Opens App)">
                      ${iconHtml}
                      <span>${esc(item.label)}</span>
                      <span style="margin-left:auto;font-size:11px;opacity:0.65;" aria-hidden="true">&nearr;</span>
                    </a>
                  `;
                }
                const isActive = routeBase === item.id;
                return `
                  <a href="#/${item.id}" class="nav-item ${isActive ? 'active' : ''}" data-ico="${esc(item.iconKey)}" title="${esc(item.label)}">
                    ${dualIconHtml(item.iconKey)}
                    <span>${esc(item.label)}</span>
                    ${item.badge ? `<span class="nav-badge num">${item.badge}</span>` : ''}
                  </a>
                `;
              }).join('')}
            `).join('');
          })()}
        </nav>
        <div class="sidebar-footer-brand">
          <a href="#/dashboard" class="sidebar-ornate-link" title="Stark Industries Pvt. Ltd.">
            <img src="assets/icons/logo-white.png" alt="STARK" class="sidebar-ornate-logo brand-logo-dark" />
            <img src="assets/icons/logo-dark.png" alt="STARK" class="sidebar-ornate-logo brand-logo-light" />
          </a>
          ${renderVersionPillHtml(appVersion)}
          <span class="sidebar-ornate-dot" aria-hidden="true"></span>
        </div>
      </aside>

      <header class="mobile-topbar">
        <a href="#/dashboard" class="mobile-topbar-left" title="Go to Overview" style="text-decoration:none;">
          <img src="assets/icons/teamsync-mark-dark.png" alt="" class="mobile-brand-mark brand-logo-dark" />
          <img src="assets/icons/teamsync-mark.png" alt="" class="mobile-brand-mark brand-logo-light" />
          <span class="mobile-brand-title">ASSEMBLE</span>
        </a>
        <div class="mobile-topbar-right">
          ${renderThemeToggleHtml(true)}
          ${deferredInstallPrompt ? '<button class="btn btn-gold btn-sm" id="btn-install-pwa">Install</button>' : ''}
          <a href="#/notifications" class="icon-btn" aria-label="Notifications">
            ${icons.bell}
            ${unread_notifs ? `<span class="dot-count num">${unread_notifs}</span>` : ''}
          </a>
          <a href="#/profile" title="Edit Profile" aria-label="Edit Profile" style="text-decoration:none;display:inline-flex;">
            ${avatarHtml(user.full_name, user.avatar_url, 'sm')}
          </a>
          <button class="icon-btn" id="btn-logout-mob" aria-label="Sign Out">${icons.logout}</button>
        </div>
      </header>

      <main class="main-content">
        <div class="desktop-topbar">
          ${isDemoMode() ? `
            <div class="preview-pill">
              <span class="preview-pill-dot"></span>
              <span>Preview Mode</span>
              <button type="button" class="preview-reset-btn" id="btn-reset-demo-desk">Reset Demo</button>
            </div>` : ''}

          <div class="topbar-capsule">
            <div class="topbar-pop-wrap" id="topbar-bell-wrap">
              <button type="button" class="topbar-cap-bell" id="btn-topbar-bell" aria-label="Notifications" aria-expanded="false" title="Notifications">
                ${dualIconHtml('bell')}
                ${unread_notifs ? `<span class="dot-count num" id="topbar-bell-count">${unread_notifs}</span>` : ''}
              </button>
              <div class="topbar-popover" id="topbar-notif-pop" style="display:none;">
                <div class="topbar-pop-head">
                  <span class="topbar-pop-title">Notifications</span>
                  <button type="button" class="preview-reset-btn" id="btn-pop-read-all" style="display:none;">Mark all read</button>
                </div>
                <div class="topbar-notif-list" id="topbar-notif-list">
                  <div class="empty-state" style="padding:18px 8px;">Loading...</div>
                </div>
                <div class="topbar-pop-foot">
                  <button type="button" class="btn btn-outline btn-sm" id="btn-pop-enable-push" style="display:none;">Enable Push</button>
                  <a href="#/notifications" id="btn-pop-view-all">View all &rarr;</a>
                </div>
              </div>
            </div>

            <span class="topbar-cap-divider" aria-hidden="true"></span>

            <div class="topbar-pop-wrap" id="topbar-profile-wrap">
              <button type="button" class="topbar-cap-profile ${routeBase === 'profile' ? 'active' : ''}" id="btn-topbar-profile" aria-expanded="false" title="Account &amp; Appearance">
                ${avatarHtml(user.full_name, user.avatar_url, 'xs')}
                <span class="topbar-profile-name">${esc(shortName(user.full_name) || user.full_name)}</span>
                <svg class="topbar-cap-chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg>
              </button>
              <div class="topbar-popover profile-menu" id="topbar-profile-pop" style="display:none;">
                <div class="topbar-menu-block">
                  <div class="topbar-menu-label">Appearance</div>
                  ${renderThemeSegHtml()}
                </div>
                <button type="button" class="topbar-menu-item" id="btn-menu-profile">
                  ${dualIconHtml('user')}
                  <span>${['DIRECTOR', 'ADMIN'].includes(user.role) ? 'Profile &amp; Settings' : 'View Profile'}</span>
                </button>
                <button type="button" class="topbar-menu-item danger" id="btn-logout-desk">
                  ${icons.logout}
                  <span>Log Out</span>
                </button>
              </div>
            </div>
          </div>
        </div>

        ${isDemoMode() ? `
          <div class="mobile-preview-bar">
            <span><strong class="text-gold">Preview</strong> &middot; ${esc(user.full_name)}</span>
            <button type="button" class="preview-reset-btn" id="btn-reset-demo-mob">Reset Demo</button>
          </div>` : ''}

        <div id="push-banner-slot"></div>
        <div id="view-stage"></div>
        <footer class="mobile-brand-footer no-print">
          <span class="mobile-brand-powered">Powered by</span>
          <img src="assets/icons/logo-white.png" alt="STARK" class="mobile-ornate-logo brand-logo-dark" />
          <img src="assets/icons/logo-dark.png" alt="STARK" class="mobile-ornate-logo brand-logo-light" />
          ${renderVersionPillHtml(appVersion)}
        </footer>
      </main>

      <nav class="mobile-bottombar">
        ${mobileTabs.map((item) => `
          <a href="#/${item.id}" class="bottom-tab ${routeBase === item.id ? 'active' : ''}">
            ${dualIconHtml(item.iconKey)}
            <span>${esc(item.mobileLabel || item.label)}</span>
            ${item.badge ? `<span class="tab-pill num">${item.badge}</span>` : ''}
          </a>
        `).join('')}
      </nav>
    </div>
  `;

  bindThemeToggles(appRoot);
  bindThemeSegs(appRoot);

  const bellBtn = appRoot.querySelector('#btn-topbar-bell');
  const bellPop = appRoot.querySelector('#topbar-notif-pop');
  const profBtn = appRoot.querySelector('#btn-topbar-profile');
  const profPop = appRoot.querySelector('#topbar-profile-pop');

  const closePopovers = () => {
    if (bellPop) bellPop.style.display = 'none';
    if (profPop) profPop.style.display = 'none';
    if (bellBtn) bellBtn.setAttribute('aria-expanded', 'false');
    if (profBtn) profBtn.setAttribute('aria-expanded', 'false');
  };

  async function loadBellPopover() {
    const listEl = appRoot.querySelector('#topbar-notif-list');
    const readAllBtn = appRoot.querySelector('#btn-pop-read-all');
    const popPushBtn = appRoot.querySelector('#btn-pop-enable-push');
    if (!listEl) return;
    if (popPushBtn) {
      getPushStatus().then((st) => {
        popPushBtn.style.display = (st.supported && !st.subscribed) ? '' : 'none';
      }).catch(() => {});
    }
    listEl.innerHTML = '<div class="empty-state" style="padding:16px 8px;">Loading...</div>';
    try {
      const nRes = await api.get('notifications');
      const items = nRes.notifications || [];
      const unreadCount = items.filter((x) => !x.is_read).length;
      if (readAllBtn) readAllBtn.style.display = unreadCount > 0 ? '' : 'none';

      const badgeEl = appRoot.querySelector('#topbar-bell-count');
      if (unreadCount > 0) {
        if (badgeEl) badgeEl.textContent = String(unreadCount);
      } else if (badgeEl) {
        badgeEl.remove();
      }

      if (!items.length) {
        listEl.innerHTML = '<div class="empty-state" style="padding:20px 12px;">All caught up — no notifications yet.</div>';
        return;
      }
      listEl.innerHTML = items.slice(0, 8).map((n) => `
        <div class="topbar-notif-item ${n.is_read ? '' : 'is-unread'}" data-nid="${n.id}" data-url="${esc(n.action_url || '#/notifications')}" role="button" tabindex="0">
          <div style="min-width:0;flex:1;">
            <div class="topbar-notif-item-row">
              <div class="topbar-notif-item-title">${esc(n.title)}</div>
              ${n.is_read ? '' : `<button type="button" class="btn-mark-read" data-read-id="${n.id}" title="Mark as read" aria-label="Mark as read"><svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg></button>`}
            </div>
            <div class="topbar-notif-item-sub">${esc(n.body)}</div>
            <div class="topbar-notif-date">${fmtDate(n.created_at)}</div>
          </div>
        </div>
      `).join('');

      listEl.querySelectorAll('.btn-mark-read').forEach((btn) => {
        btn.addEventListener('click', async (e) => {
          e.stopPropagation();
          await api.post(`notifications/${btn.dataset.readId}/read`).catch(() => {});
          state = await api.get('auth/me').catch(() => state);
          await loadBellPopover();
        });
      });

      listEl.querySelectorAll('.topbar-notif-item').forEach((row) => {
        row.addEventListener('click', async () => {
          closePopovers();
          await api.post(`notifications/${row.dataset.nid}/read`).catch(() => {});
          navigate(row.dataset.url || '#/notifications');
          state = await api.get('auth/me').catch(() => state);
          const cnt = state?.unread_notifs || 0;
          const b = appRoot.querySelector('#topbar-bell-count');
          if (b) {
            if (cnt > 0) b.textContent = String(cnt);
            else b.remove();
          }
        });
      });
    } catch (_) {
      listEl.innerHTML = '<div class="empty-state" style="padding:16px 12px;">Could not load notifications.</div>';
    }
  }

  if (bellBtn && bellPop) {
    bellBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const willOpen = bellPop.style.display === 'none';
      closePopovers();
      if (willOpen) {
        bellPop.style.display = 'block';
        bellBtn.setAttribute('aria-expanded', 'true');
        loadBellPopover();
      }
    });
  }
  const popReadAll = appRoot.querySelector('#btn-pop-read-all');
  if (popReadAll) {
    popReadAll.addEventListener('click', async () => {
      await api.post('notifications/read-all');
      toast('All notifications marked as read.', 'success', 'Notifications Cleared');
      closePopovers();
      await refreshApp();
    });
  }
  const popViewAll = appRoot.querySelector('#btn-pop-view-all');
  if (popViewAll) popViewAll.addEventListener('click', () => closePopovers());
  const popEnablePush = appRoot.querySelector('#btn-pop-enable-push');
  if (popEnablePush) {
    popEnablePush.addEventListener('click', async () => {
      try {
        await enablePushNotifications(state?.vapid_public);
        toast('Push notifications enabled on this device!', 'success', 'Push Active');
        popEnablePush.style.display = 'none';
      } catch (err) {
        toast(err.message, 'error');
      }
    });
  }

  if (profBtn && profPop) {
    profBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const willOpen = profPop.style.display === 'none';
      closePopovers();
      if (willOpen) {
        profPop.style.display = 'block';
        profBtn.setAttribute('aria-expanded', 'true');
      }
    });
  }
  const menuProfile = appRoot.querySelector('#btn-menu-profile');
  if (menuProfile) {
    menuProfile.addEventListener('click', () => {
      closePopovers();
      navigate('#/profile');
    });
  }

  if (document.documentElement.dataset.popBound !== '1') {
    document.documentElement.dataset.popBound = '1';
    document.addEventListener('click', (e) => {
      if (!e.target.closest('.topbar-pop-wrap')) {
        document.querySelectorAll('.topbar-popover').forEach((p) => { p.style.display = 'none'; });
        document.querySelectorAll('#btn-topbar-bell, #btn-topbar-profile').forEach((b) => b.setAttribute('aria-expanded', 'false'));
      }
    });
  }

  const hrGroupEl = appRoot.querySelector('#nav-group-hr');
  const hrToggleBtn = appRoot.querySelector('#btn-hr-nav-toggle');
  if (hrGroupEl && hrToggleBtn) {
    hrToggleBtn.addEventListener('click', () => {
      const next = !hrGroupEl.classList.contains('is-open');
      hrGroupEl.classList.toggle('is-open', next);
      hrToggleBtn.setAttribute('aria-expanded', String(next));
      localStorage.setItem('ornate_hr_nav_open', next ? '1' : '0');
    });
  }

  const shellEl = appRoot.querySelector('#app-shell-root');
  const toggleBtn = appRoot.querySelector('#btn-toggle-sidebar');
  if (toggleBtn && shellEl) {
    toggleBtn.addEventListener('click', () => {
      const next = !shellEl.classList.contains('sidebar-collapsed');
      shellEl.classList.toggle('sidebar-collapsed', next);
      localStorage.setItem(SIDEBAR_PREF_KEY, next ? '1' : '0');
      toggleBtn.title = next ? 'Expand sidebar' : 'Collapse sidebar';
      toggleBtn.setAttribute('aria-label', toggleBtn.title);
      toggleBtn.innerHTML = next ? icons.sidebarExpand : icons.sidebarCollapse;
    });
  }

  const doLogout = async () => {
    await api.post('auth/logout');
    toast('You have signed out.', 'info', 'Signed Out');
    await boot();
  };
  appRoot.querySelector('#btn-logout-desk').addEventListener('click', doLogout);
  appRoot.querySelector('#btn-logout-mob').addEventListener('click', doLogout);

  const doReset = async () => {
    if (!confirm('Reset all local preview data back to the seeded Stark Industries dataset?')) return;
    resetDemoDatabase();
    toast('Preview data restored to default Stark Industries dataset.', 'info', 'Demo Reset');
    await boot();
  };
  const resetDesk = appRoot.querySelector('#btn-reset-demo-desk');
  if (resetDesk) resetDesk.addEventListener('click', doReset);
  const resetMob = appRoot.querySelector('#btn-reset-demo-mob');
  if (resetMob) resetMob.addEventListener('click', doReset);

  const instBtn = appRoot.querySelector('#btn-install-pwa');
  if (instBtn && deferredInstallPrompt) {
    instBtn.addEventListener('click', async () => {
      deferredInstallPrompt.prompt();
      await deferredInstallPrompt.userChoice;
      deferredInstallPrompt = null;
      instBtn.remove();
    });
  }
}

function scrollPageToTop() {
  try { window.scrollTo({ top: 0, left: 0, behavior: 'instant' }); } catch (_) { window.scrollTo(0, 0); }
  document.documentElement.scrollTop = 0;
  document.body.scrollTop = 0;
}

async function renderCurrentView() {
  if (!state) return;
  const stage = document.getElementById('view-stage');
  if (!stage) return;

  scrollPageToTop();

  const route = currentRoute();
  const routeBase = route.split('/')[0];
  document.querySelectorAll('.nav-item, .bottom-tab, .topbar-profile-pill').forEach((a) => {
    const href = a.getAttribute('href');
    if (a.classList.contains('nav-group-toggle')) {
      a.classList.toggle('active', routeBase === 'admin');
    } else if (a.classList.contains('nav-subitem')) {
      a.classList.toggle('active', href === `#/${route}` || (href === '#/admin/adjustments' && route === 'admin'));
    } else {
      a.classList.toggle('active', href === `#/${routeBase}`);
    }
  });
  if (routeBase === 'admin') {
    const hrGrp = document.querySelector('#nav-group-hr');
    const hrBtn = document.querySelector('#btn-hr-nav-toggle');
    if (hrGrp) hrGrp.classList.add('is-open');
    if (hrBtn) hrBtn.setAttribute('aria-expanded', 'true');
  }

  stage.innerHTML = '<div class="empty-state">Loading...</div>';

  try {
    switch (routeBase) {
      case 'people':
        if (['DIRECTOR', 'ADMIN'].includes(state.user.role)) {
          const empId = route.includes('/') ? Number(route.split('/')[1]) || null : null;
          await renderPeople(stage, state, refreshApp, navigate, empId);
        } else {
          navigate('#/dashboard');
        }
        break;
      case 'leaves':
        if (['ADMIN', 'DIRECTOR'].includes(state.user.role)) { navigate('#/dashboard'); break; }
        await renderDashboard(stage, state, navigate, refreshApp, { initialTab: 'leaves' });
        break;
      case 'extra-work':
        if (['ADMIN', 'DIRECTOR'].includes(state.user.role)) { navigate('#/dashboard'); break; }
        await renderDashboard(stage, state, navigate, refreshApp, { initialTab: 'compoff' });
        break;
      case 'passbook':
        if (['ADMIN', 'DIRECTOR'].includes(state.user.role)) { navigate('#/dashboard'); break; }
        await renderPassbook(stage, state);
        break;
      case 'calendar':
        await renderCalendar(stage, state, refreshApp);
        break;
      case 'travel':
        await renderTravel(stage, state);
        break;
      case 'apps':
        await renderApps(stage, state, refreshApp);
        break;
      case 'profile':
        await renderProfile(stage, state, refreshApp);
        break;
      case 'approvals':
        if (['DIRECTOR', 'ADMIN'].includes(state.user.role)) {
          await renderApprovals(stage, state, refreshApp);
        } else {
          navigate('#/dashboard');
        }
        break;
      case 'admin':
        if (['DIRECTOR', 'ADMIN'].includes(state.user.role)) {
          const adminTab = route.includes('/') ? route.split('/')[1] : 'adjustments';
          await renderAdmin(stage, state, refreshApp, adminTab);
        } else {
          navigate('#/dashboard');
        }
        break;
      case 'audit-log':
        if (['DIRECTOR', 'ADMIN'].includes(state.user.role)) {
          await renderAuditLog(stage);
        } else {
          navigate('#/dashboard');
        }
        break;
      case 'notifications':
        await renderNotifications(stage, state, refreshApp, navigate);
        break;
      case 'notices': {
        const noticeId = route.includes('/') ? Number(route.split('/')[1]) || null : null;
        await renderNotices(stage, state, refreshApp, navigate, noticeId);
        break;
      }
      case 'dashboard':
      default:
        await renderDashboard(stage, state, navigate, refreshApp);
        break;
    }
    requestAnimationFrame(() => scrollPageToTop());
  } catch (err) {
    if (err.status === 401) {
      await boot();
    } else {
      stage.innerHTML = `<div class="alert-box alert-danger">${esc(err.message)}</div>`;
    }
  }
}

function promptForcedPinChange() {
  openModal({
    title: 'Set Your Personal PIN',
    dismissible: false,
    bodyHtml: `
      <form id="force-pin-form" class="form-grid">
        <p class="text-muted" style="margin:0">For security, please change your initial temporary PIN before continuing.</p>
        <div class="field"><label for="fp-cur">Current Temporary PIN</label><input id="fp-cur" type="password" class="input" autocomplete="current-password" required /></div>
        <div class="field"><label for="fp-new">New Personal PIN / Password (min 4 chars)</label><input id="fp-new" type="password" class="input" minlength="4" maxlength="32" autocomplete="new-password" required /></div>
        <div class="field"><label for="fp-confirm">Confirm New PIN / Password</label><input id="fp-confirm" type="password" class="input" minlength="4" maxlength="32" autocomplete="new-password" required /></div>
        <button type="submit" class="btn btn-gold btn-block" id="fp-submit">Save New PIN</button>
      </form>
    `,
    onMount(box, close) {
      box.querySelector('#force-pin-form').addEventListener('submit', async (ev) => {
        ev.preventDefault();
        const cur = box.querySelector('#fp-cur').value;
        const nextPin = box.querySelector('#fp-new').value;
        const confirmPin = box.querySelector('#fp-confirm').value;
        if (nextPin !== confirmPin) {
          toast('New PIN and Confirm PIN do not match.', 'error');
          return;
        }
        const btn = box.querySelector('#fp-submit');
        btn.disabled = true;
        try {
          await api.post('auth/change-pin', {
            current_pin: cur,
            new_pin: nextPin
          });
          toast('Personal PIN saved!', 'success');
          close();
          await refreshApp();
        } catch (err) {
          toast(err.message, 'error');
          btn.disabled = false;
        }
      });
    }
  });
}

window.addEventListener('hashchange', () => {
  if (state) renderCurrentView();
});

boot();
