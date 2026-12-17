/**
 * Stark Apps & Access (#/apps)
 * - Admin / Directors: Option 4 — Minimal Dot Matrix + Click Popover across all Stark apps
 *   (StarkQuote & any future apps) with instant role popover (No Access | User | App Admin)
 *   and App Suite CRUD (+ Add App, Edit, Pause, Delete).
 * - Employees: Clean launcher showing only the apps they have been granted access to.
 */

import { api } from '../api.js';
import { esc, avatarHtml, icons, openModal, confirmModal, toast } from '../ui.js';

const POPOVER_ROLES = [
  { val: 'USER', label: 'User', code: '✓' },
  { val: 'ADMIN', label: 'App Admin', code: 'A' },
  { val: null, label: 'No Access', code: '·' }
];

function isTbcApp(app) {
  return !app?.app_url || String(app.app_url).trim() === '';
}

const APP_OPEN_ICON = `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>`;
const APP_CONFIG_ICON = `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>`;
const APP_PEOPLE_ICON = `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>`;

function hexToRgbTuple(hex) {
  const clean = String(hex || '').replace('#', '').trim();
  if (clean.length === 3) {
    return `${parseInt(clean[0] + clean[0], 16)}, ${parseInt(clean[1] + clean[1], 16)}, ${parseInt(clean[2] + clean[2], 16)}`;
  }
  if (clean.length === 6) {
    return `${parseInt(clean.slice(0, 2), 16)}, ${parseInt(clean.slice(2, 4), 16)}, ${parseInt(clean.slice(4, 6), 16)}`;
  }
  return '242, 174, 0';
}

function appGlowRgb(app) {
  if (app.app_key === 'teamsync') return '242, 174, 0';
  if (app.app_key === 'quotestation') return '10, 132, 255';
  if (app.app_key === 'protrack') return '139, 92, 246';
  return hexToRgbTuple(app.accent_color || '#F2AE00');
}

function appThemeColor(app) {
  if (app.app_key === 'teamsync') return '#F2AE00';
  if (app.app_key === 'quotestation') return '#0A84FF';
  if (app.app_key === 'protrack') return '#8B5CF6';
  return app.accent_color || '#F2AE00';
}

function appIconTileHtml(app) {
  if (app.app_key === 'teamsync') {
    return `
      <div class="app-suite-icon">
        <img src="assets/icons/teamsync-mark.png" alt="TeamSync" class="brand-logo-light" />
        <img src="assets/icons/teamsync-mark-dark.png" alt="TeamSync" class="brand-logo-dark" />
      </div>`;
  }
  if (app.app_key === 'quotestation') {
    return `
      <div class="app-suite-icon">
        <img src="assets/icons/quotestation-mark.png" alt="StarkQuote" />
      </div>`;
  }
  const letters = String(app.name || 'AP')
    .replace(/[^A-Za-z0-9 ]/g, '')
    .trim()
    .split(/\s+/)
    .map((w) => w[0])
    .join('')
    .slice(0, 2)
    .toUpperCase() || 'AP';
  const color = appThemeColor(app);
  return `<div class="app-suite-icon is-mono" style="color:${esc(color)};">${esc(letters)}</div>`;
}

function teamSyncPillHtml(user) {
  const role = String(user.role || 'EMPLOYEE').toUpperCase();
  if (role === 'ADMIN') {
    return `<button type="button" class="app-pill-btn is-admin ts-core-pill" data-ts-uid="${user.id}"
              style="background:var(--accent);border-color:var(--accent);" title="${esc(user.full_name)} · AvengersAssemble Admin (Admin-Managed)">Admin</button>`;
  }
  if (role === 'DIRECTOR') {
    return `<button type="button" class="app-pill-btn is-director ts-core-pill" data-ts-uid="${user.id}"
              title="${esc(user.full_name)} · AvengersAssemble Director (Admin-Managed)">Director</button>`;
  }
  return `<button type="button" class="app-pill-btn is-user ts-core-pill" data-ts-uid="${user.id}"
            title="${esc(user.full_name)} · AvengersAssemble User (Admin-Managed)">User</button>`;
}

function pillIndicatorHtml(role, color, appName, userName, appId, userId, tbc = false) {
  if (tbc) {
    return `<span class="badge badge-neutral mono" style="padding:4px 12px;font-size:11px;opacity:0.78;cursor:default;" title="${esc(appName)} is coming soon — access TBC">TBC</span>`;
  }
  const c = color || '#FBBA00';
  if (role === 'ADMIN') {
    return `<button type="button" class="app-pill-btn is-admin" data-app-id="${appId}" data-uid="${userId}" data-role="ADMIN"
              style="background:${esc(c)};border-color:${esc(c)};" title="${esc(userName)} · ${esc(appName)}: App Admin">Admin</button>`;
  }
  if (role === 'USER') {
    return `<button type="button" class="app-pill-btn is-user" data-app-id="${appId}" data-uid="${userId}" data-role="USER"
              title="${esc(userName)} · ${esc(appName)}: User">User</button>`;
  }
  return `<button type="button" class="app-pill-btn is-none" data-app-id="${appId}" data-uid="${userId}" data-role=""
            title="${esc(userName)} · ${esc(appName)}: No Access">+ Grant Access</button>`;
}

export async function renderApps(container, state, refreshApp) {
  const canManage = ['ADMIN', 'DIRECTOR'].includes(state.user.role);

  if (!canManage) {
    const res = await api.get('apps/my');
    const myApps = res.apps || [];
    container.innerHTML = `
      <div class="page-header">
        <div>
          <h1 class="page-title">My Apps</h1>
        </div>
      </div>
      ${myApps.length ? `
        <div class="grid-3">
          ${myApps.map((a) => `
            <div class="card" style="display:flex;flex-direction:column;justify-content:space-between;gap:14px;">
              <div>
                <div class="flex-between" style="gap:8px;margin-bottom:8px;">
                  <div class="flex-row" style="gap:10px;">
                    <span style="width:11px;height:11px;border-radius:50%;background:${esc(a.accent_color || '#FBBA00')};display:inline-block;flex-shrink:0;"></span>
                    <h2 class="card-title" style="margin:0;">${esc(a.name)}</h2>
                  </div>
                  <span class="badge badge-gold-soft mono" style="font-size:10.5px;">${esc(a.access_role || 'USER')}</span>
                </div>
                <p class="text-muted" style="margin:0;font-size:13px;line-height:1.5;">${esc(a.description || 'Stark connected workspace application.')}</p>
              </div>
              <div class="flex-between" style="padding-top:10px;border-top:1px solid var(--border-hairline);">
                <span class="mono text-muted" style="font-size:11.5px;">${esc(a.app_key)}</span>
                ${a.app_url
                  ? `<a href="${esc(a.app_url)}" target="_blank" rel="noopener" class="btn btn-gold btn-sm">Open App &nearr;</a>`
                  : '<span class="badge badge-neutral">Coming Soon</span>'}
              </div>
            </div>
          `).join('')}
        </div>
      ` : `
        <div class="card">
          <div class="empty-state">No connected apps have been assigned to your account yet. Contact HR or a Director if you need access to StarkQuote or other Stark tools.</div>
        </div>
      `}
    `;
    return;
  }

  let searchQ = '';
  let deptFilter = '';
  let appFilter = null; // null | 'teamsync' | String(app.id)
  let activePopoverEl = null;

  function closePopover() {
    if (activePopoverEl) {
      activePopoverEl.remove();
      activePopoverEl = null;
    }
  }

  function openAppModal(existing, onSaved) {
    closePopover();
    const isEdit = Boolean(existing);
    openModal({
      title: isEdit ? `Edit App — ${existing.name}` : 'Add Connected Stark App',
      bodyHtml: `
        <form id="app-modal-form" class="form-grid">
          <div class="form-grid cols-2">
            <div class="field">
              <label for="am-name">App Name</label>
              <input id="am-name" class="input" value="${esc(existing?.name || '')}" placeholder="e.g., StarkQuote" required />
            </div>
            <div class="field">
              <label for="am-key">App Key / Slug</label>
              <input id="am-key" class="input mono" value="${esc(existing?.app_key || '')}" placeholder="e.g., quotestation" ${isEdit ? 'disabled' : ''} />
            </div>
          </div>
          <div class="field">
            <label for="am-url">App URL (Relative or Full URL)</label>
            <input id="am-url" class="input" value="${esc(existing?.app_url || '')}" placeholder="e.g., /quotes/ or https://starkindustries.demo/quotes/" />
          </div>
          <div class="field">
            <label for="am-desc">Short Description</label>
            <input id="am-desc" class="input" value="${esc(existing?.description || '')}" placeholder="e.g., Quotation, costing & client proposal management" />
          </div>
          <div class="form-grid cols-2">
            <div class="field">
              <label for="am-color">Accent Color</label>
              <input id="am-color" type="color" class="input" style="height:40px;padding:4px 8px;" value="${esc(existing?.accent_color || '#FBBA00')}" />
            </div>
            ${isEdit ? `
              <div class="field">
                <label for="am-active">Status</label>
                <select id="am-active" class="input">
                  <option value="1" ${existing.is_active ? 'selected' : ''}>Active</option>
                  <option value="0" ${!existing.is_active ? 'selected' : ''}>Paused / Hidden</option>
                </select>
              </div>
            ` : '<div></div>'}
          </div>
          <div class="flex-row" style="justify-content:flex-end;gap:10px;margin-top:8px;">
            <button type="button" class="btn btn-outline" id="am-cancel">Cancel</button>
            <button type="submit" class="btn btn-gold" id="am-submit">${isEdit ? 'Save Changes' : 'Add App'}</button>
          </div>
        </form>
      `,
      onMount(box, close) {
        box.querySelector('#am-cancel').addEventListener('click', close);
        const nameIn = box.querySelector('#am-name');
        const keyIn = box.querySelector('#am-key');
        if (!isEdit) {
          let touchedKey = false;
          keyIn.addEventListener('input', () => { touchedKey = true; });
          nameIn.addEventListener('input', () => {
            if (!touchedKey) {
              keyIn.value = nameIn.value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
            }
          });
        }
        box.querySelector('#app-modal-form').addEventListener('submit', async (ev) => {
          ev.preventDefault();
          const btn = box.querySelector('#am-submit');
          btn.disabled = true;
          const payload = {
            name: nameIn.value.trim(),
            app_key: keyIn.value.trim(),
            app_url: box.querySelector('#am-url').value.trim(),
            description: box.querySelector('#am-desc').value.trim(),
            accent_color: box.querySelector('#am-color').value || '#FBBA00'
          };
          if (isEdit) payload.is_active = box.querySelector('#am-active').value === '1';
          try {
            const res = isEdit
              ? await api.put(`apps/${existing.id}`, payload)
              : await api.post('apps', payload);
            close();
            toast(res.message, 'success', isEdit ? 'App Updated' : 'App Added');
            if (onSaved) await onSaved();
          } catch (err) {
            toast(err.message, 'error');
            btn.disabled = false;
          }
        });
      }
    });
  }

  async function draw() {
    closePopover();
    const res = await api.get('apps');
    const apps = res.apps || [];
    const users = res.users || [];
    const accessMap = res.access || {};
    const departments = [...new Set(users.map((u) => u.department).filter(Boolean))].sort();

    let totalGrants = 0;
    const usersWithAny = new Set();
    Object.values(accessMap).forEach((uMap) => {
      Object.keys(uMap || {}).forEach((uid) => {
        totalGrants++;
        usersWithAny.add(uid);
      });
    });

    const totalUsers = users.length;
    const coreTeamSyncApp = {
      id: 'teamsync',
      app_key: 'teamsync',
      name: 'AvengersAssemble',
      description: 'Employee, HR, leaves & travel management',
      app_url: '#/dashboard',
      accent_color: '#F2AE00',
      is_active: true,
      is_core: true
    };
    const suiteCards = [coreTeamSyncApp, ...apps];

    container.innerHTML = `
      <div class="page-header" style="align-items:center;">
        <div>
          <h1 class="page-title">Apps &amp; Access</h1>
        </div>
        <div class="flex-row">
          <button type="button" class="btn btn-gold btn-sm" id="btn-add-app">+ Add App</button>
        </div>
      </div>

      <div class="grid-3 app-suite-grid" style="margin-bottom:20px;">
        ${suiteCards.map((a) => {
          const isCore = Boolean(a.is_core);
          const tbc = !isCore && isTbcApp(a);
          const cnt = isCore ? totalUsers : Object.keys(accessMap[String(a.id)] || {}).length;
          const pct = totalUsers > 0 && !tbc ? Math.min(100, Math.round((cnt / totalUsers) * 100)) : 0;
          const barColor = appThemeColor(a);
          const glowRgb = appGlowRgb(a);
          const filterKey = isCore ? 'teamsync' : String(a.id);
          const isSelected = appFilter === filterKey;
          const statusBadgeHtml = tbc
            ? '<span class="badge badge-status-tbc mono" style="font-size:10.5px;">TBC</span>'
            : (isCore || a.is_active)
              ? '<span class="badge badge-approved mono" style="font-size:10.5px;">Live</span>'
              : '<span class="badge badge-rejected mono" style="font-size:10.5px;">Offline</span>';
          const topActionHtml = isCore
            ? `<a href="#/people" class="icon-btn app-card-icon-btn app-card-action" title="Manage People" aria-label="Manage People">${APP_PEOPLE_ICON}</a>`
            : tbc
              ? `<button type="button" class="icon-btn app-card-icon-btn btn-edit-app app-card-action" data-edit-id="${a.id}" title="Configure ${esc(a.name)}" aria-label="Configure ${esc(a.name)}">${APP_CONFIG_ICON}</button>`
              : `<a href="${esc(a.app_url)}" target="_blank" rel="noopener" class="icon-btn app-card-icon-btn app-card-action" title="Open ${esc(a.name)}" aria-label="Open ${esc(a.name)}">${APP_OPEN_ICON}</a>`;
          return `
            <div class="card app-suite-card ${isSelected ? 'is-selected' : ''}" data-filter-app="${esc(filterKey)}" style="--app-glow:${glowRgb};" role="button" tabindex="0" title="Click to filter members with ${esc(a.name)} access">
              <div class="app-suite-head">
                <div class="flex-row" style="gap:11px;min-width:0;flex-wrap:nowrap;align-items:flex-start;">
                  ${appIconTileHtml(a)}
                  <div style="min-width:0;">
                    <div class="flex-row" style="gap:6px;flex-wrap:nowrap;align-items:center;">
                      <strong style="font-size:15px;color:var(--text-primary);white-space:nowrap;">${esc(a.name)}</strong>
                      ${statusBadgeHtml}
                    </div>
                    <div class="text-muted app-suite-desc">${esc(a.description || 'Stark internal application')}</div>
                  </div>
                </div>
                <div class="flex-row" style="gap:2px;flex-shrink:0;flex-wrap:nowrap;">
                  ${topActionHtml}
                  ${!isCore ? `<button type="button" class="icon-btn app-card-more-btn" data-more-app="${a.id}" title="App options" aria-label="App options">&hellip;</button>` : ''}
                </div>
              </div>

              <div class="app-suite-meter">
                <div class="flex-between" style="font-size:12px;margin-bottom:6px;">
                  <span class="text-strong num">${tbc ? 'Access TBC' : `${cnt} / ${totalUsers} ${isCore ? 'active' : 'users'}`}</span>
                  <span class="text-muted num">${isSelected ? 'Filtered' : (tbc ? 'Planned' : `${pct}%`)}</span>
                </div>
                <div class="app-suite-bar-track">
                  <div class="app-suite-bar-fill" style="width:${pct}%;background:${esc(barColor)};"></div>
                </div>
              </div>
            </div>
          `;
        }).join('')}
      </div>

      <div class="card">
        <div class="card-header" style="flex-wrap:wrap;gap:10px;">
          <div>
            <h2 class="card-title">Access Matrix</h2>
            <div class="text-muted" style="font-size:12.5px;margin-top:2px;">Click any app card above to filter &middot; Click add-on pills to grant or revoke</div>
          </div>
          <div class="app-legend">
            <span class="app-legend-item"><span class="badge" style="background:var(--accent);color:#141518;padding:3px 10px;font-size:10.5px;">Admin</span></span>
            <span class="app-legend-item"><span class="badge" style="background:var(--text-primary);color:var(--glass-bg-strong);padding:3px 10px;font-size:10.5px;">Director</span></span>
            <span class="app-legend-item"><span class="badge" style="background:var(--green);color:#0B2613;padding:3px 10px;font-size:10.5px;">User</span></span>
            <span class="app-legend-item"><span class="badge" style="background:var(--glass-bg-subtle);color:var(--text-muted);border:1px solid var(--glass-border-strong);padding:3px 10px;font-size:10.5px;">+ Grant Access</span></span>
            ${apps.some(isTbcApp) ? '<span class="app-legend-item"><span class="badge badge-neutral mono" style="padding:3px 10px;font-size:10.5px;">TBC</span></span>' : ''}
          </div>
        </div>

        <div class="flex-row" style="margin:12px 0 14px;gap:10px;flex-wrap:wrap;">
          <input id="app-user-search" type="search" class="input" style="flex:1;min-width:200px;" value="${esc(searchQ)}" placeholder="Search employee name or Emp No..." />
          <select id="app-user-dept" class="input" style="width:auto;min-width:165px;">
            <option value="">All Departments</option>
            ${departments.map((d) => `<option value="${esc(d)}" ${deptFilter === d ? 'selected' : ''}>${esc(d)}</option>`).join('')}
          </select>
          <button type="button" class="btn btn-outline btn-sm" id="btn-app-reset-filter">View All</button>
        </div>

        <div id="app-matrix-wrap"></div>
      </div>
    `;

    container.querySelector('#btn-add-app').addEventListener('click', () => {
      openAppModal(null, async () => { await draw(); if (refreshApp) await refreshApp(); });
    });

    const handleDeleteApp = async (target) => {
      const ok = await confirmModal({
        title: `Delete ${target.name}?`,
        message: `Remove "${target.name}" and revoke access for all assigned users? This is audited.`,
        confirmText: 'Delete App',
        cancelText: 'Cancel',
        danger: true
      });
      if (!ok) return;
      try {
        const r = await api.del(`apps/${target.id}`);
        toast(r.message, 'success', 'App Removed');
        await draw();
        if (refreshApp) await refreshApp();
      } catch (err) { toast(err.message, 'error'); }
    };

    container.querySelectorAll('.btn-edit-app').forEach((btn) => {
      btn.addEventListener('click', () => {
        const target = apps.find((a) => a.id === Number(btn.dataset.editId));
        if (target) openAppModal(target, async () => { await draw(); if (refreshApp) await refreshApp(); });
      });
    });

    container.querySelectorAll('.app-card-more-btn').forEach((btn) => {
      btn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        closePopover();
        const target = apps.find((a) => a.id === Number(btn.dataset.moreApp));
        if (!target) return;
        const rect = btn.getBoundingClientRect();
        const pop = document.createElement('div');
        pop.className = 'app-dot-popover';
        pop.innerHTML = `
          <div class="app-dot-pop-head">${esc(target.name)}</div>
          <button type="button" class="app-dot-pop-opt" data-act="edit"><span>Edit App</span></button>
          <button type="button" class="app-dot-pop-opt is-revoke" data-act="delete"><span>Delete App</span></button>
        `;
        document.body.appendChild(pop);
        const popW = pop.offsetWidth || 150;
        let left = Math.min(window.innerWidth - popW - 10, Math.max(10, rect.right - popW));
        pop.style.left = `${left}px`;
        pop.style.top = `${rect.bottom + 6}px`;
        activePopoverEl = pop;

        pop.querySelector('[data-act="edit"]').addEventListener('click', () => {
          closePopover();
          openAppModal(target, async () => { await draw(); if (refreshApp) await refreshApp(); });
        });
        pop.querySelector('[data-act="delete"]').addEventListener('click', () => {
          closePopover();
          handleDeleteApp(target);
        });
      });
    });

    container.querySelectorAll('.app-suite-card[data-filter-app]').forEach((card) => {
      const toggleFilter = (ev) => {
        if (ev.target.closest('.app-card-more-btn, .app-card-action, a, button')) return;
        const key = card.dataset.filterApp;
        appFilter = appFilter === key ? null : key;
        draw();
      };
      card.addEventListener('click', toggleFilter);
      card.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter' || ev.key === ' ') {
          ev.preventDefault();
          toggleFilter(ev);
        }
      });
    });

    const matrixWrap = container.querySelector('#app-matrix-wrap');

    function getFilteredUsers() {
      const q = searchQ.trim().toLowerCase();
      return users.filter((u) => {
        if (appFilter && appFilter !== 'teamsync') {
          const g = accessMap[String(appFilter)]?.[String(u.id)] || null;
          if (!g) return false;
        }
        if (deptFilter && u.department !== deptFilter) return false;
        if (q) {
          const hay = `${u.full_name} ${u.emp_code || ''} ${u.designation || ''} ${u.department || ''}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });
    }

    function openDotPopover(dotBtn, app, user, currentRole) {
      closePopover();
      const rect = dotBtn.getBoundingClientRect();
      const pop = document.createElement('div');
      pop.className = 'app-dot-popover';
      pop.innerHTML = `
        <div class="app-dot-pop-head" title="${esc(user.full_name)} · ${esc(app.name)}">${esc(app.name)}</div>
        ${POPOVER_ROLES.map((r) => {
          const isAct = (currentRole || null) === r.val;
          return `
            <button type="button" class="app-dot-pop-opt ${isAct ? 'is-active' : ''} ${r.val === null ? 'is-revoke' : ''}" data-pick="${r.val ?? ''}">
              <span>${esc(r.label)}</span>
              <span class="mono" style="font-size:11px;opacity:0.8;">${isAct ? '&check;' : r.code}</span>
            </button>
          `;
        }).join('')}
      `;
      document.body.appendChild(pop);

      const popW = pop.offsetWidth || 154;
      const popH = pop.offsetHeight || 170;
      let left = rect.left + rect.width / 2 - popW / 2;
      left = Math.max(10, Math.min(window.innerWidth - popW - 10, left));
      let top = rect.bottom + 6;
      if (top + popH > window.innerHeight - 10) {
        top = Math.max(10, rect.top - popH - 6);
      }
      pop.style.left = `${left}px`;
      pop.style.top = `${top}px`;
      activePopoverEl = pop;

      pop.querySelectorAll('.app-dot-pop-opt').forEach((optBtn) => {
        optBtn.addEventListener('click', async (ev) => {
          ev.stopPropagation();
          const picked = optBtn.dataset.pick || null;
          if (picked === (currentRole || null)) {
            closePopover();
            return;
          }
          closePopover();
          try {
            const r = await api.post(`apps/${app.id}/access`, {
              user_ids: [user.id],
              granted: Boolean(picked),
              access_role: picked || 'USER'
            });
            toast(r.message, 'success');
            await draw();
          } catch (err) {
            toast(err.message, 'error');
          }
        });
      });
    }

    function renderMatrix() {
      closePopover();
      const filtered = getFilteredUsers();
      if (!filtered.length) {
        matrixWrap.innerHTML = '<div class="empty-state">No employees match your filter.</div>';
        return;
      }

      matrixWrap.innerHTML = `
        <div class="table-wrap">
          <table class="data-table app-matrix-table">
            <thead>
              <tr>
                <th style="width:92px;">Emp No.</th>
                <th>Employee</th>
                <th class="app-matrix-cell" title="TeamSync — Core App (Admin-Managed)">
                  <div style="display:inline-flex;align-items:center;gap:6px;justify-content:center;">
                    <span style="width:8px;height:8px;border-radius:50%;background:#F2AE00;flex-shrink:0;"></span>
                    <span>AvengersAssemble</span>
                  </div>
                </th>
                ${apps.map((a) => `
                  <th class="app-matrix-cell" title="${esc(a.description || a.name)}">
                    <div style="display:inline-flex;align-items:center;gap:6px;justify-content:center;">
                      <span style="width:8px;height:8px;border-radius:50%;background:${esc(a.accent_color || '#FBBA00')};flex-shrink:0;"></span>
                      <span>${esc(a.name)}</span>
                    </div>
                  </th>
                `).join('')}
              </tr>
            </thead>
            <tbody>
              ${filtered.map((u) => `
                <tr>
                  <td class="mono text-strong" style="white-space:nowrap;font-size:12.5px;">${esc(u.emp_code || '—')}</td>
                  <td>
                    <div class="flex-row" style="gap:9px;flex-wrap:nowrap;">
                      ${avatarHtml(u.full_name, u.avatar_url, 'xs')}
                      <div style="min-width:0;">
                        <div class="text-strong" style="white-space:nowrap;">${esc(u.full_name)}</div>
                        <div class="text-muted" style="font-size:11.5px;">${esc(u.designation || u.role)}</div>
                      </div>
                    </div>
                  </td>
                  <td class="app-matrix-cell">${teamSyncPillHtml(u)}</td>
                  ${apps.map((a) => {
                    const g = accessMap[String(a.id)]?.[String(u.id)] || null;
                    return `<td class="app-matrix-cell">${pillIndicatorHtml(g?.access_role || null, a.accent_color, a.name, u.full_name, a.id, u.id, isTbcApp(a))}</td>`;
                  }).join('')}
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      `;

      matrixWrap.querySelectorAll('.ts-core-pill').forEach((btn) => {
        btn.addEventListener('click', (ev) => {
          ev.stopPropagation();
          closePopover();
          const user = users.find((u) => u.id === Number(btn.dataset.tsUid));
          if (!user) return;
          const rect = btn.getBoundingClientRect();
          const pop = document.createElement('div');
          pop.className = 'app-dot-popover';
          pop.style.minWidth = '210px';
          pop.innerHTML = `
            <div class="app-dot-pop-head">AvengersAssemble &middot; Admin-Managed</div>
            <div style="padding:8px 10px;font-size:12px;color:var(--text-muted);line-height:1.45;">
              <strong style="color:var(--text-primary);">${esc(user.full_name)}</strong> has active <span class="mono">${esc(user.role)}</span> access. New sign-ups require Admin/Director approval.
            </div>
            <a href="#/people" class="app-dot-pop-opt" style="text-decoration:none;font-weight:600;color:var(--accent-text);">
              <span>Manage in People</span>
              <span>&rarr;</span>
            </a>
          `;
          document.body.appendChild(pop);
          const popW = pop.offsetWidth || 210;
          const popH = pop.offsetHeight || 130;
          let left = Math.max(10, Math.min(window.innerWidth - popW - 10, rect.left + rect.width / 2 - popW / 2));
          let top = rect.bottom + 6;
          if (top + popH > window.innerHeight - 10) top = Math.max(10, rect.top - popH - 6);
          pop.style.left = `${left}px`;
          pop.style.top = `${top}px`;
          activePopoverEl = pop;
          pop.querySelector('a')?.addEventListener('click', closePopover);
        });
      });

      matrixWrap.querySelectorAll('.app-pill-btn:not(.ts-core-pill)').forEach((btn) => {
        btn.addEventListener('click', (ev) => {
          ev.stopPropagation();
          const app = apps.find((a) => a.id === Number(btn.dataset.appId));
          const user = users.find((u) => u.id === Number(btn.dataset.uid));
          if (app && user) {
            openDotPopover(btn, app, user, btn.dataset.role || null);
          }
        });
      });
    }

    if (document.documentElement.dataset.appPopBound !== '1') {
      document.documentElement.dataset.appPopBound = '1';
      document.addEventListener('click', (e) => {
        if (activePopoverEl && !e.target.closest('.app-dot-popover') && !e.target.closest('.app-pill-btn') && !e.target.closest('.app-card-more-btn')) {
          closePopover();
        }
      });
      document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') closePopover();
      });
      window.addEventListener('scroll', closePopover, true);
    }

    container.querySelector('#app-user-search').addEventListener('input', (e) => {
      searchQ = e.target.value;
      renderMatrix();
    });
    container.querySelector('#app-user-dept').addEventListener('change', (e) => {
      deptFilter = e.target.value;
      renderMatrix();
    });
    container.querySelector('#btn-app-reset-filter')?.addEventListener('click', () => {
      searchQ = '';
      deptFilter = '';
      appFilter = null;
      draw();
    });

    renderMatrix();
  }

  await draw();
}
