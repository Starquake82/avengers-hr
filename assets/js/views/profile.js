/**
 * User Profile, Interactive Avatar Photo Upload & Complete Self-Service Record (#/profile)
 * Matches the Redesigned Architectural Employee Dossier:
 * - Cool Grey Hero Card + Mobile Responsive Grid
 * - Collapsible Sub-Sections
 * - Per-section "Hide Sensitive Details" / "Reveal Sensitive Details" controls
 */

import { api } from '../api.js';
import { getPushStatus, enablePushNotifications, disablePushNotifications, sendTestPush } from '../push.js';
import { renderThemeSegHtml, bindThemeSegs } from '../theme.js';
import { batchLabel } from '../calendar-engine.js';
import { esc, avatarHtml, compressAvatarFile, icons, fmtDate, toast, splitFullName, combineFullName } from '../ui.js';

function maskVal(val, keep = 4) {
  const s = String(val || '').trim();
  if (!s) return '—';
  if (keep <= 0 || s.length <= keep) return '••••••••';
  return '••••' + s.slice(-keep);
}

function roCell(label, val, { mono = false, full = false } = {}) {
  const text = String(val ?? '').trim();
  const hasVal = text !== '' && text !== '—';
  return `
    <div class="spec-cell ${full ? 'full' : ''}">
      <span class="spec-label">${esc(label)}</span>
      <span class="spec-val ${mono && hasVal ? 'mono' : ''} ${hasVal ? '' : 'is-empty'}">${hasVal ? esc(text) : 'Not added'}</span>
    </div>
  `;
}

function profileCollapsibleHeader(secKey, title, iconSvg, rightHtml = '') {
  return `
    <div class="cat-header">
      <button type="button" class="cat-collapse-btn" data-pf-collapse="${esc(secKey)}" aria-expanded="true">
        ${iconSvg ? `<span class="cat-title-icon">${iconSvg}</span>` : ''}
        <span class="cat-title">${esc(title)}</span>
        <span class="cat-chevron" aria-hidden="true">${icons.chevronDown}</span>
      </button>
      ${rightHtml}
    </div>
  `;
}

function bindCollapsibleSections(root) {
  root.querySelectorAll('[data-pf-collapse]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const sec = btn.closest('.cat-section');
      if (!sec) return;
      const collapsed = sec.classList.toggle('is-collapsed');
      btn.setAttribute('aria-expanded', String(!collapsed));
    });
  });
}

function renderPushRowHtml(pushSt, srvPush) {
  let subText = 'Not supported on this browser';
  if (pushSt.iosNeedsInstall) {
    subText = 'On iPhone/iPad: tap Share → Add to Home Screen, then open from Home Screen to enable Push';
  } else if (pushSt.supported) {
    if (pushSt.subscribed) {
      const cnt = srvPush?.subscription_count;
      subText = typeof cnt === 'number'
        ? `Active on this device · ${cnt} device${cnt === 1 ? '' : 's'} registered`
        : 'Active on this device';
    } else if (pushSt.permission === 'denied') {
      subText = 'Blocked in browser/OS settings — allow notifications for this site to enable';
    } else {
      subText = `Not enabled on this device (Permission: ${pushSt.permission})`;
    }
  }

  return `
    <div class="compact-row">
      <div>
        <div class="compact-row-title">Browser / Mobile Push</div>
        <div class="compact-row-sub">${esc(subText)}</div>
      </div>
      ${pushSt.supported ? `
        <div class="flex-row" style="gap:6px;flex-wrap:wrap;">
          ${pushSt.subscribed ? '<button type="button" class="btn btn-outline btn-sm" id="pf-test-push">Send Test</button>' : ''}
          <button type="button" class="btn ${pushSt.subscribed ? 'btn-outline' : 'btn-gold'} btn-sm" id="pf-toggle-push">
            ${pushSt.subscribed ? 'Disable' : 'Enable Push'}
          </button>
        </div>` : ''}
    </div>
  `;
}

function bindPushRowActions(container, pushSt, vapidPublic, refreshApp) {
  const pushBtn = container.querySelector('#pf-toggle-push');
  if (pushBtn) {
    pushBtn.addEventListener('click', async () => {
      pushBtn.disabled = true;
      try {
        if (pushSt.subscribed) {
          await disablePushNotifications();
          toast('Push notifications disabled on this device.', 'info');
        } else {
          await enablePushNotifications(vapidPublic);
          toast('Push notifications enabled on this device!', 'success', 'Push Active');
        }
        await refreshApp();
      } catch (err) {
        toast(err.message, 'error');
        pushBtn.disabled = false;
      }
    });
  }
  const testBtn = container.querySelector('#pf-test-push');
  if (testBtn) {
    testBtn.addEventListener('click', async () => {
      testBtn.disabled = true;
      try {
        const res = await sendTestPush();
        const failed = (res.report?.results || []).filter((r) => !r.ok);
        if (res.report && res.report.sent === 0 && failed.length) {
          const diag = failed.map((f) => `${f.host}: ${f.error || ('HTTP ' + f.status)}`).join(' | ');
          toast(`Delivery failed — ${diag}`, 'error', 'Test Push Failed');
        } else {
          toast(res.message || 'Test push sent! Check your device notification tray.', 'success', 'Test Push Sent');
        }
      } catch (err) {
        toast(err.message, 'error', 'Test Push Failed');
      } finally {
        testBtn.disabled = false;
      }
    });
  }
}

export async function renderProfile(container, state, refreshApp) {
  const { user, balances, settings, vapid_public } = state;
  const [pushSt, srvPush] = await Promise.all([
    getPushStatus(),
    api.get('push/status').catch(() => null)
  ]);
  const isSystemAdmin = user.role === 'ADMIN';
  const year = settings.current_active_year;
  const isIntern = user.employment_type === 'INTERN';
  const isProbation = user.employment_type === 'PROBATION';

  async function saveAvatarImmediately(nextAvatarUrl) {
    const res = await api.post('auth/profile', {
      full_name: user.full_name,
      avatar_url: nextAvatarUrl
    });
    toast(nextAvatarUrl ? 'Profile photo updated!' : 'Profile photo removed.', 'success', 'Profile Photo');
    await refreshApp();
    return res;
  }

  if (isSystemAdmin) {
    container.innerHTML = `
      <div class="page-header">
        <div>
          <h1 class="page-title">HR Admin Account Settings</h1>
        </div>
        <span class="badge badge-gold-soft">System Admin Account</span>
      </div>

      <div class="card dossier-hero-card">
        <div class="emp-hero">
          <div class="avatar-edit-wrap">
            <button type="button" class="avatar-edit-btn" id="pf-photo-pick" title="Add or change photo">
              ${avatarHtml(user.full_name, user.avatar_url, 'hero')}
              <span class="avatar-edit-overlay">
                ${icons.camera}
                <span>${user.avatar_url ? 'Change' : 'Add Photo'}</span>
              </span>
              <span class="avatar-cam-pill" aria-hidden="true">${icons.camera}</span>
            </button>
            ${user.avatar_url ? '<button type="button" class="avatar-remove-link" id="pf-photo-clear">Remove photo</button>' : ''}
            <input type="file" id="pf-photo-file" accept="image/*" style="display:none;" />
          </div>
          <div class="emp-hero-heading">
            <h2 class="emp-hero-name">${esc(user.full_name)}</h2>
            <div class="emp-hero-role">System Administration</div>
          </div>
          <div class="hero-fact-strip">
            <span class="hero-fact num">Login ID <strong>${esc(user.mobile)}</strong></span>
            <span class="hero-fact">Role <strong>HR Admin</strong></span>
          </div>
        </div>
      </div>

      <div class="grid-2 mt-20">
        <div class="cat-section">
          ${profileCollapsibleHeader('adm-id', 'Account Identity', icons.secWork)}
          <div class="cat-body">
            <div class="card">
              <div class="callout callout-gold" style="margin-bottom:16px;">
                <span class="callout-eyebrow">System Role Account</span>
                <div class="callout-body">This is a role-based <strong>HR Administration</strong> login. Personal leaves, Holiday Work, and personal HR records belong to each person's individual Employee account.</div>
              </div>
              <form id="profile-edit-form" class="form-grid">
                <div class="field">
                  <label for="pf-name">Admin Account Display Name</label>
                  <input id="pf-name" type="text" class="input" value="${esc(user.full_name)}" required />
                </div>
                <div class="field">
                  <label for="pf-email">HR Notification Email</label>
                  <input id="pf-email" type="email" class="input" value="${esc(user.email || '')}" placeholder="jarvis@starkindustries.demo" />
                </div>
                <button type="submit" class="btn btn-gold btn-block" id="pf-save-btn">Save Account Settings</button>
              </form>
            </div>
          </div>
        </div>

        <div>
          <div class="cat-section">
            ${profileCollapsibleHeader('adm-app', 'Appearance & Notifications', icons.bell)}
            <div class="cat-body">
              <div class="card">
                <div class="compact-list">
                  <div class="compact-row">
                    <div>
                      <div class="compact-row-title">Appearance Mode</div>
                      <div class="compact-row-sub">Auto follows your device, or pick Day / Night</div>
                    </div>
                    ${renderThemeSegHtml()}
                  </div>
                  ${renderPushRowHtml(pushSt, srvPush)}
                  <div class="compact-row">
                    <div>
                      <div class="compact-row-title">Email Notifications</div>
                      <div class="compact-row-sub">${esc(user.email || 'jarvis@starkindustries.demo')}</div>
                    </div>
                    <button class="btn ${user.email_opt_in ? 'btn-success' : 'btn-outline'} btn-sm" id="pf-toggle-email">
                      ${user.email_opt_in ? 'Enabled' : 'Paused'}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div class="cat-section">
            ${profileCollapsibleHeader('adm-pin', 'Rotate Admin PIN', icons.secIdentity)}
            <div class="cat-body">
              <div class="card">
                <form id="pf-pin-form" class="form-grid">
                  <div class="field"><label for="pf-cur-pin">Current Admin PIN</label><input id="pf-cur-pin" type="password" class="input" required /></div>
                  <div class="field"><label for="pf-new-pin">New Admin PIN (min 4 chars)</label><input id="pf-new-pin" type="password" class="input" minlength="4" required /></div>
                  <button type="submit" class="btn btn-outline btn-block">Update Admin PIN</button>
                </form>
              </div>
            </div>
          </div>
        </div>
      </div>
    `;

    bindThemeSegs(container);
    bindCollapsibleSections(container);
    bindPushRowActions(container, pushSt, vapid_public, refreshApp);

    const fileIn = container.querySelector('#pf-photo-file');
    container.querySelector('#pf-photo-pick').addEventListener('click', () => fileIn.click());
    fileIn.addEventListener('change', async () => {
      const f = fileIn.files?.[0];
      if (!f) return;
      try { await saveAvatarImmediately(await compressAvatarFile(f, 256)); } catch (err) { toast(err.message, 'error'); }
    });
    const clearBtn = container.querySelector('#pf-photo-clear');
    if (clearBtn) clearBtn.addEventListener('click', async () => { try { await saveAvatarImmediately(''); } catch (err) { toast(err.message, 'error'); } });

    container.querySelector('#profile-edit-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        const res = await api.post('auth/profile', {
          full_name: container.querySelector('#pf-name').value,
          email: container.querySelector('#pf-email').value
        });
        toast(res.message, 'success');
        await refreshApp();
      } catch (err) { toast(err.message, 'error'); }
    });
    container.querySelector('#pf-toggle-email').addEventListener('click', async () => {
      try {
        await api.post('auth/preferences', { email_opt_in: !user.email_opt_in, push_opt_in: user.push_opt_in });
        toast(`Email notifications ${!user.email_opt_in ? 'enabled' : 'paused'}.`, 'success');
        await refreshApp();
      } catch (err) { toast(err.message, 'error'); }
    });
    container.querySelector('#pf-pin-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        const r = await api.post('auth/change-pin', {
          current_pin: container.querySelector('#pf-cur-pin').value,
          new_pin: container.querySelector('#pf-new-pin').value
        });
        toast(r.message, 'success');
        e.target.reset();
      } catch (err) { toast(err.message, 'error'); }
    });
    return;
  }

  const statusTag = isIntern
    ? '<span class="badge badge-intern">Intern</span>'
    : isProbation
      ? '<span class="badge badge-gold-soft">On Probation</span>'
      : '<span class="status-live-dot"><span class="dot"></span>Active</span>';

  const canEditProfile = ['DIRECTOR', 'ADMIN'].includes(user.role);

  if (!canEditProfile) {
    const revealed = { personal: false, identity: false, banking: false };
    const collapsed = new Set();
    const familyDisplay = user.emergency_name
      ? `${user.emergency_name}${user.emergency_relation ? ` (${user.emergency_relation})` : ''}`
      : '';

    function paintViewOnly() {
      const pShown = revealed.personal;
      const iShown = revealed.identity;
      const bShown = revealed.banking;

      const sensBtn = (key) => `
        <button type="button" class="btn btn-outline btn-sm pf-ro-sens" data-sens="${key}">
          ${revealed[key] ? 'Hide Sensitive Details' : 'Reveal Sensitive Details'}
        </button>
      `;

      container.innerHTML = `
        <div class="page-header" style="align-items:center;">
          <div>
            <h1 class="page-title">My Profile</h1>
          </div>
          <div class="flex-row" style="gap:8px;">
            <span class="meta-chip">View Only &middot; Contact HR to update</span>
            ${user.docs_drive_url ? `<a href="${esc(user.docs_drive_url)}" target="_blank" rel="noopener" class="btn btn-outline btn-sm">My Docs (Drive) &nearr;</a>` : ''}
          </div>
        </div>

        <div class="card dossier-hero-card">
          <div class="emp-hero">
            <div class="avatar-edit-wrap">
              ${avatarHtml(user.full_name, user.avatar_url, 'hero')}
            </div>

            <div class="emp-hero-heading">
              <div class="emp-hero-title-row">
                <h2 class="emp-hero-name">${esc(user.full_name)}</h2>
                ${statusTag}
              </div>
              <div class="emp-hero-role">
                ${esc(user.designation || user.role)} &middot; <span class="text-muted">${esc(user.department)}</span>
              </div>
            </div>

            <div class="hero-fact-strip">
              ${(!isIntern && user.emp_code) ? `<span class="hero-fact num">Emp No. <strong>${esc(user.emp_code)}</strong></span>` : ''}
              <span class="hero-fact">${esc(['DIRECTOR', 'ADMIN'].includes(user.role) ? 'Batch: NA' : batchLabel(user.saturday_batch))}</span>
              <span class="hero-fact num">Joined <strong>${fmtDate(user.joining_date)}</strong></span>
            </div>

            <div class="hero-quick-contact">
              <span class="hero-contact-link num">${esc(user.mobile)}</span>
              ${user.work_email ? `<span class="hero-contact-link">${esc(user.work_email)}</span>` : (user.email ? `<span class="hero-contact-link">${esc(user.email)}</span>` : '')}
            </div>
          </div>
        </div>

        <div class="cat-section mt-20 ${collapsed.has('bal') ? 'is-collapsed' : ''}">
          ${profileCollapsibleHeader('bal', `My Leave Balances (${year})`, icons.kpiCalendar)}
          <div class="cat-body">
            <div class="grid-3">
              <div class="kpi-card highlight">
                <div class="kpi-head"><span class="kpi-label">Paid Leave (PL)</span><span class="kpi-icon">${icons.kpiCalendar}</span></div>
                <span class="kpi-value num">${balances.pl_available}</span>
                <span class="kpi-meta num">Ledger ${balances.pl_balance}</span>
              </div>
              <div class="kpi-card">
                <div class="kpi-head"><span class="kpi-label">Holiday Work (HW)</span><span class="kpi-icon">${icons.kpiCompOff}</span></div>
                <span class="kpi-value num">${balances.co_available}</span>
                <span class="kpi-meta num">Ledger ${balances.co_balance}</span>
              </div>
              <div class="kpi-card">
                <div class="kpi-head"><span class="kpi-label">Total Available</span><span class="kpi-icon">${icons.kpiClock}</span></div>
                <span class="kpi-value num">${Math.round((balances.pl_available + balances.co_available) * 100) / 100}</span>
                <span class="kpi-meta">Combined PL + HW days</span>
              </div>
            </div>
          </div>
        </div>

        <div class="dossier-grid mt-20">
          <div class="cat-section ${collapsed.has('work') ? 'is-collapsed' : ''}">
            ${profileCollapsibleHeader('work', 'Work & Schedule', icons.secWork)}
            <div class="cat-body">
              <div class="card dossier-card">
                <div class="spec-grid">
                  ${(() => {
                    const np = splitFullName(user.full_name);
                    return `
                      ${roCell('First Name', np.first)}
                      ${roCell('Middle Name', np.middle)}
                      ${roCell('Surname', np.surname)}
                    `;
                  })()}
                  ${roCell('Employee No.', isIntern ? 'Not Assigned (Intern)' : (user.emp_code || ''), { mono: !isIntern })}
                  ${roCell('Department', user.department)}
                  ${roCell('Designation', user.designation || user.role)}
                  ${roCell('Saturday Schedule', ['DIRECTOR', 'ADMIN'].includes(user.role) ? 'NA' : batchLabel(user.saturday_batch))}
                  ${roCell('Reporting Manager', user.reporting_manager)}
                  ${roCell('Joining Date', user.joining_date ? fmtDate(user.joining_date) : '')}
                  ${roCell('Work Email (Alerts)', user.work_email)}
                  ${roCell('Personal Email', user.email)}
                </div>
              </div>
            </div>
          </div>

          <div class="cat-section ${collapsed.has('personal') ? 'is-collapsed' : ''}">
            ${profileCollapsibleHeader('personal', 'Personal, Family & Contact', icons.secPersonal, sensBtn('personal'))}
            <div class="cat-body">
              <div class="card dossier-card">
                <div class="spec-grid">
                  ${roCell('Phone 1 (Primary)', pShown ? user.mobile : maskVal(user.mobile, 4))}
                  ${roCell('Phone 2 (Alternate)', pShown ? user.alt_phone : maskVal(user.alt_phone, 4))}
                  ${roCell('Spouse / Parents Name', pShown ? familyDisplay : maskVal(familyDisplay, 0))}
                  ${roCell('Phone 3 (Spouse / Parents)', pShown ? user.emergency_phone : maskVal(user.emergency_phone, 4))}
                  ${roCell('Birth Date', user.date_of_birth ? (pShown ? fmtDate(user.date_of_birth) : '•• ••• ••••') : '')}
                  ${roCell('Anniversary', user.anniversary_date ? (pShown ? fmtDate(user.anniversary_date) : '•• ••• ••••') : '')}
                  ${roCell('Blood Group', user.blood_group)}
                  ${roCell('Qualification', user.qualification)}
                  ${roCell('Address', pShown ? user.current_address : maskVal(user.current_address, 0), { full: true })}
                </div>
              </div>
            </div>
          </div>

          <div class="cat-section ${collapsed.has('identity') ? 'is-collapsed' : ''}">
            ${profileCollapsibleHeader('identity', 'Identity, KYC & Insurance', icons.secIdentity, sensBtn('identity'))}
            <div class="cat-body">
              <div class="card dossier-card">
                <div class="spec-grid">
                  ${roCell('PAN No.', iShown ? user.pan_number : maskVal(user.pan_number, 4), { mono: true })}
                  ${roCell('Aadhaar No.', iShown ? user.aadhaar_number : maskVal(user.aadhaar_number, 4), { mono: true })}
                  ${roCell('Driving License', iShown ? user.driving_license : maskVal(user.driving_license, 4), { mono: true })}
                  ${roCell('Passport No.', iShown ? user.passport_number : maskVal(user.passport_number, 4), { mono: true })}
                  ${roCell('Insurance', iShown ? user.insurance_details : maskVal(user.insurance_details, 4), { full: true })}
                </div>
              </div>
            </div>
          </div>

          <div class="cat-section ${collapsed.has('banking') ? 'is-collapsed' : ''}">
            ${profileCollapsibleHeader('banking', 'Banking & Statutory', icons.secBank, sensBtn('banking'))}
            <div class="cat-body">
              <div class="card dossier-card">
                <div class="spec-grid">
                  ${roCell('Bank Name', user.bank_name)}
                  ${roCell('IFSC Code', bShown ? user.bank_ifsc : maskVal(user.bank_ifsc, 4), { mono: true })}
                  ${roCell('Bank Account No.', bShown ? user.bank_account_no : maskVal(user.bank_account_no, 4), { mono: true })}
                  ${roCell('UAN (PF)', bShown ? user.uan_number : maskVal(user.uan_number, 4), { mono: true })}
                  ${roCell('ESIC No.', bShown ? user.esic_number : maskVal(user.esic_number, 4), { mono: true, full: true })}
                </div>
              </div>
            </div>
          </div>
        </div>

        <div class="grid-2 mt-20">
          <div class="cat-section">
            ${profileCollapsibleHeader('pf-app', 'Appearance & Notifications', icons.bell)}
            <div class="cat-body">
              <div class="card">
                <div class="compact-list">
                  <div class="compact-row">
                    <div>
                      <div class="compact-row-title">Appearance Mode</div>
                      <div class="compact-row-sub">Auto follows your device, or pick Day / Night</div>
                    </div>
                    ${renderThemeSegHtml()}
                  </div>
                  ${renderPushRowHtml(pushSt, srvPush)}
                  <div class="compact-row">
                    <div>
                      <div class="compact-row-title">Email Notifications</div>
                      <div class="compact-row-sub">${esc(user.email || 'No work email on file')}</div>
                    </div>
                    <button type="button" class="btn ${user.email_opt_in ? 'btn-success' : 'btn-outline'} btn-sm" id="pf-toggle-email">${user.email_opt_in ? 'Enabled' : 'Paused'}</button>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div class="cat-section">
            ${profileCollapsibleHeader('pf-sec', 'Security & Login PIN', icons.secIdentity)}
            <div class="cat-body">
              <div class="card">
                <form id="pf-pin-form" class="form-grid">
                  <div class="form-grid cols-2">
                    <div class="field"><label for="pf-cur-pin">Current PIN</label><input id="pf-cur-pin" type="password" class="input" required /></div>
                    <div class="field"><label for="pf-new-pin">New PIN (min 4 chars)</label><input id="pf-new-pin" type="password" class="input" minlength="4" required /></div>
                  </div>
                  <button type="submit" class="btn btn-outline btn-block">Update Login PIN</button>
                </form>
              </div>
            </div>
          </div>
        </div>
      `;

      bindThemeSegs(container);
      container.querySelectorAll('[data-pf-collapse]').forEach((btn) => {
        const k = btn.dataset.pfCollapse;
        btn.addEventListener('click', () => {
          const sec = btn.closest('.cat-section');
          if (!sec) return;
          const isCol = sec.classList.toggle('is-collapsed');
          btn.setAttribute('aria-expanded', String(!isCol));
          if (isCol) collapsed.add(k); else collapsed.delete(k);
        });
      });
      container.querySelectorAll('.pf-ro-sens').forEach((btn) => {
        btn.addEventListener('click', () => {
          const k = btn.dataset.sens;
          revealed[k] = !revealed[k];
          paintViewOnly();
        });
      });

      bindPushRowActions(container, pushSt, vapid_public, refreshApp);
      container.querySelector('#pf-toggle-email').addEventListener('click', async () => {
        try {
          await api.post('auth/preferences', { email_opt_in: !user.email_opt_in, push_opt_in: user.push_opt_in });
          toast(`Email notifications ${!user.email_opt_in ? 'enabled' : 'paused'}.`, 'success');
          await refreshApp();
        } catch (err) { toast(err.message, 'error'); }
      });
      container.querySelector('#pf-pin-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        try {
          const r = await api.post('auth/change-pin', {
            current_pin: container.querySelector('#pf-cur-pin').value,
            new_pin: container.querySelector('#pf-new-pin').value
          });
          toast(r.message, 'success');
          e.target.reset();
        } catch (err) { toast(err.message, 'error'); }
      });
    }

    paintViewOnly();
    return;
  }

  container.innerHTML = `
    <div class="page-header">
      <div>
        <h1 class="page-title">My Profile</h1>
      </div>
      ${user.docs_drive_url ? `<a href="${esc(user.docs_drive_url)}" target="_blank" rel="noopener" class="btn btn-outline btn-sm">My Docs (Drive) &nearr;</a>` : ''}
    </div>

    <div class="card dossier-hero-card">
      <div class="emp-hero">
        <div class="avatar-edit-wrap">
          <button type="button" class="avatar-edit-btn" id="pf-photo-pick" title="${user.avatar_url ? 'Change profile photo' : 'Add profile photo'}">
            ${avatarHtml(user.full_name, user.avatar_url, 'hero')}
            <span class="avatar-edit-overlay">
              ${icons.camera}
              <span>${user.avatar_url ? 'Change' : 'Add Photo'}</span>
            </span>
            <span class="avatar-cam-pill" aria-hidden="true">${icons.camera}</span>
          </button>
          ${user.avatar_url ? '<button type="button" class="avatar-remove-link" id="pf-photo-clear">Remove photo</button>' : ''}
          <input type="file" id="pf-photo-file" accept="image/*" style="display:none;" />
        </div>

        <div class="emp-hero-heading">
          <div class="emp-hero-title-row">
            <h2 class="emp-hero-name">${esc(user.full_name)}</h2>
            ${statusTag}
          </div>
          <div class="emp-hero-role">
            ${esc(user.designation || user.role)} &middot; <span class="text-muted">${esc(user.department)}</span>
          </div>
        </div>

        <div class="hero-fact-strip">
          ${(!isIntern && user.emp_code) ? `<span class="hero-fact num">Emp No. <strong>${esc(user.emp_code)}</strong></span>` : ''}
          <span class="hero-fact">${esc(batchLabel(user.saturday_batch))}</span>
          <span class="hero-fact num">Joined <strong>${fmtDate(user.joining_date)}</strong></span>
        </div>

        <div class="hero-quick-contact">
          <span class="hero-contact-link num">${esc(user.mobile)}</span>
          ${user.email ? `<span class="hero-contact-link">${esc(user.email)}</span>` : ''}
        </div>
      </div>
    </div>

    ${user.role !== 'DIRECTOR' ? `
      <div class="cat-section mt-20">
        ${profileCollapsibleHeader('pf-bal', `My Leave Balances (${year})`, icons.kpiCalendar)}
        <div class="cat-body">
          <div class="grid-3">
            <div class="kpi-card highlight">
              <div class="kpi-head">
                <span class="kpi-label">Paid Leave (PL)</span>
                <span class="kpi-icon">${icons.kpiCalendar}</span>
              </div>
              <span class="kpi-value num">${balances.pl_available}</span>
              <span class="kpi-meta num">Ledger ${balances.pl_balance}</span>
            </div>
            <div class="kpi-card">
              <div class="kpi-head">
                <span class="kpi-label">Comp-Off (CO)</span>
                <span class="kpi-icon">${icons.kpiCompOff}</span>
              </div>
              <span class="kpi-value num">${balances.co_available}</span>
              <span class="kpi-meta num">Ledger ${balances.co_balance}</span>
            </div>
            <div class="kpi-card">
              <div class="kpi-head">
                <span class="kpi-label">Total Available</span>
                <span class="kpi-icon">${icons.kpiClock}</span>
              </div>
              <span class="kpi-value num">${Math.round((balances.pl_available + balances.co_available) * 100) / 100}</span>
              <span class="kpi-meta">Combined PL + CO days</span>
            </div>
          </div>
        </div>
      </div>
    ` : ''}

    <form id="profile-edit-form">
      <div class="dossier-grid mt-20">
        <div class="cat-section">
          ${profileCollapsibleHeader('pf-work', 'Work & Personal Details', icons.secWork)}
          <div class="cat-body">
            <div class="card">
              <div class="form-grid">
                <div class="form-grid cols-2">
                  <div class="field">
                    <label for="pf-name">Full Name</label>
                    <input id="pf-name" type="text" class="input" value="${esc(user.full_name)}" required />
                  </div>
                  <div class="field">
                    <label for="pf-email">Email Address</label>
                    <input id="pf-email" type="email" class="input" value="${esc(user.email || '')}" placeholder="name@starkindustries.demo" />
                  </div>
                </div>
                <div class="form-grid cols-2">
                  <div class="field">
                    <label for="pf-dept">Department</label>
                    <input id="pf-dept" type="text" class="input" value="${esc(user.department || '')}" required />
                  </div>
                  <div class="field">
                    <label for="pf-desig">Designation</label>
                    <input id="pf-desig" type="text" class="input" value="${esc(user.designation || '')}" />
                  </div>
                </div>
                <div class="form-grid cols-2">
                  <div class="field">
                    <label for="pf-dob">Birth Date</label>
                    <input id="pf-dob" type="date" class="input" value="${esc(user.date_of_birth || '')}" />
                  </div>
                  <div class="field">
                    <label for="pf-anniv">Anniversary Date</label>
                    <input id="pf-anniv" type="date" class="input" value="${esc(user.anniversary_date || '')}" />
                  </div>
                </div>
                <div class="form-grid cols-2">
                  <div class="field">
                    <label for="pf-blood">Blood Group</label>
                    <select id="pf-blood" class="input">
                      <option value="">Select</option>
                      ${['A+', 'A-', 'B+', 'B-', 'O+', 'O-', 'AB+', 'AB-'].map((bg) => `<option value="${bg}" ${user.blood_group === bg ? 'selected' : ''}>${bg}</option>`).join('')}
                    </select>
                  </div>
                  <div class="field">
                    <label for="pf-qual">Qualification</label>
                    <input id="pf-qual" type="text" class="input" value="${esc(user.qualification || '')}" placeholder="e.g., B.Des / MBA" />
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        <div class="cat-section" data-sens-group="family">
          ${profileCollapsibleHeader(
            'pf-family',
            'Family, Contact & Address',
            icons.secPersonal,
            '<button type="button" class="btn btn-outline btn-sm pf-sens-btn" data-target="family" data-shown="1">Hide Sensitive Details</button>'
          )}
          <div class="cat-body">
            <div class="card">
              <div class="form-grid">
                <div class="form-grid cols-2">
                  <div class="field">
                    <label>Phone 1 (Login Mobile)</label>
                    <input type="text" class="input num sens-input" value="${esc(user.mobile)}" disabled />
                  </div>
                  <div class="field">
                    <label for="pf-alt-phone">Phone 2 (Alternate)</label>
                    <input id="pf-alt-phone" type="text" class="input num sens-input" value="${esc(user.alt_phone || '')}" placeholder="Secondary phone" />
                  </div>
                </div>
                <div class="form-grid cols-2">
                  <div class="field">
                    <label for="pf-em-name">Spouse / Parents Name</label>
                    <input id="pf-em-name" type="text" class="input sens-input" value="${esc(user.emergency_name || '')}" placeholder="e.g., Betty Ross" />
                  </div>
                  <div class="field">
                    <label for="pf-em-rel">Relation</label>
                    <input id="pf-em-rel" type="text" class="input" value="${esc(user.emergency_relation || '')}" placeholder="Spouse / Father / Mother" />
                  </div>
                </div>
                <div class="field">
                  <label for="pf-em-phone">Phone 3 (Spouse / Parents)</label>
                  <input id="pf-em-phone" type="text" class="input num sens-input" value="${esc(user.emergency_phone || '')}" placeholder="10-digit family / emergency phone" />
                </div>
                <div class="field">
                  <label for="pf-addr">Address</label>
                  <textarea id="pf-addr" class="input" style="min-height:66px" placeholder="Flat / Area, City, PIN">${esc(user.current_address || '')}</textarea>
                </div>
              </div>
            </div>
          </div>
        </div>

        <div class="cat-section" data-sens-group="identity">
          ${profileCollapsibleHeader(
            'pf-id',
            'Identity, KYC & Insurance',
            icons.secIdentity,
            '<button type="button" class="btn btn-outline btn-sm pf-sens-btn" data-target="identity" data-shown="0">Reveal Sensitive Details</button>'
          )}
          <div class="cat-body">
            <div class="card">
              <div class="form-grid">
                <div class="form-grid cols-2">
                  <div class="field">
                    <label for="pf-pan">PAN No.</label>
                    <input id="pf-pan" type="password" class="input num sens-input" value="${esc(user.pan_number || '')}" placeholder="ABCDE1234F" />
                  </div>
                  <div class="field">
                    <label for="pf-aadhaar">Aadhaar No.</label>
                    <input id="pf-aadhaar" type="password" class="input num sens-input" value="${esc(user.aadhaar_number || '')}" placeholder="XXXX-XXXX-XXXX" />
                  </div>
                </div>
                <div class="form-grid cols-2">
                  <div class="field">
                    <label for="pf-license">Driving License</label>
                    <input id="pf-license" type="password" class="input num sens-input" value="${esc(user.driving_license || '')}" placeholder="e.g., MH12-20160077412" />
                  </div>
                  <div class="field">
                    <label for="pf-passport">Passport No.</label>
                    <input id="pf-passport" type="password" class="input num sens-input" value="${esc(user.passport_number || '')}" placeholder="Optional" />
                  </div>
                </div>
                <div class="field">
                  <label for="pf-insurance">Insurance</label>
                  <input id="pf-insurance" type="password" class="input sens-input" value="${esc(user.insurance_details || '')}" placeholder="Group / Personal insurance details" />
                </div>
              </div>
            </div>
          </div>
        </div>

        <div class="cat-section" data-sens-group="banking">
          ${profileCollapsibleHeader(
            'pf-bank-sec',
            'Banking Details',
            icons.secBank,
            '<button type="button" class="btn btn-outline btn-sm pf-sens-btn" data-target="banking" data-shown="0">Reveal Sensitive Details</button>'
          )}
          <div class="cat-body">
            <div class="card">
              <div class="form-grid">
                <div class="form-grid cols-2">
                  <div class="field">
                    <label for="pf-bank">Bank Name</label>
                    <input id="pf-bank" type="text" class="input" value="${esc(user.bank_name || '')}" placeholder="e.g., HDFC Bank" />
                  </div>
                  <div class="field">
                    <label for="pf-ifsc">IFSC Code</label>
                    <input id="pf-ifsc" type="password" class="input num sens-input" value="${esc(user.bank_ifsc || '')}" placeholder="e.g., HDFC0000148" />
                  </div>
                </div>
                <div class="field">
                  <label for="pf-acct">Bank Account Number</label>
                  <input id="pf-acct" type="password" class="input num sens-input" value="${esc(user.bank_account_no || '')}" placeholder="Account number" />
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div class="mt-16" style="display:flex;justify-content:flex-end;">
        <button type="submit" class="btn btn-gold" id="pf-save-btn">Save Profile Changes</button>
      </div>
    </form>

    <div class="grid-2 mt-20">
      <div class="cat-section">
        ${profileCollapsibleHeader('pf-app', 'Appearance & Notifications', icons.bell)}
        <div class="cat-body">
          <div class="card">
            <div class="compact-list">
              <div class="compact-row">
                <div>
                  <div class="compact-row-title">Appearance Mode</div>
                  <div class="compact-row-sub">Auto follows your device, or pick Day / Night</div>
                </div>
                ${renderThemeSegHtml()}
              </div>

              ${renderPushRowHtml(pushSt, srvPush)}

              <div class="compact-row">
                <div>
                  <div class="compact-row-title">Email Notifications</div>
                  <div class="compact-row-sub">${esc(user.email || 'Add your work email above')}</div>
                </div>
                <button type="button" class="btn ${user.email_opt_in ? 'btn-success' : 'btn-outline'} btn-sm" id="pf-toggle-email">
                  ${user.email_opt_in ? 'Enabled' : 'Paused'}
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div class="cat-section">
        ${profileCollapsibleHeader('pf-sec', 'Security & Login PIN', icons.secIdentity)}
        <div class="cat-body">
          <div class="card">
            <form id="pf-pin-form" class="form-grid">
              <div class="form-grid cols-2">
                <div class="field">
                  <label for="pf-cur-pin">Current PIN</label>
                  <input id="pf-cur-pin" type="password" class="input" required />
                </div>
                <div class="field">
                  <label for="pf-new-pin">New PIN (min 4 chars)</label>
                  <input id="pf-new-pin" type="password" class="input" minlength="4" required />
                </div>
              </div>
              <button type="submit" class="btn btn-outline btn-block">Update Login PIN</button>
            </form>
          </div>
        </div>
      </div>
    </div>
  `;

  bindThemeSegs(container);
  bindCollapsibleSections(container);

  container.querySelectorAll('.pf-sens-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const grp = container.querySelector(`[data-sens-group="${btn.dataset.target}"]`);
      if (!grp) return;
      const nextShown = btn.dataset.shown !== '1';
      btn.dataset.shown = nextShown ? '1' : '0';
      btn.textContent = nextShown ? 'Hide Sensitive Details' : 'Reveal Sensitive Details';
      grp.querySelectorAll('.sens-input').forEach((inp) => {
        inp.type = nextShown ? 'text' : 'password';
      });
      const addrArea = grp.querySelector('textarea');
      if (addrArea) {
        addrArea.style.webkitTextSecurity = nextShown ? 'none' : 'disc';
      }
    });
  });

  const fileIn = container.querySelector('#pf-photo-file');
  container.querySelector('#pf-photo-pick').addEventListener('click', () => fileIn.click());
  fileIn.addEventListener('change', async () => {
    const f = fileIn.files?.[0];
    if (!f) return;
    try { await saveAvatarImmediately(await compressAvatarFile(f, 256)); } catch (err) { toast(err.message, 'error'); }
  });
  const clearBtn = container.querySelector('#pf-photo-clear');
  if (clearBtn) clearBtn.addEventListener('click', async () => { try { await saveAvatarImmediately(''); } catch (err) { toast(err.message, 'error'); } });

  container.querySelector('#profile-edit-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = container.querySelector('#pf-save-btn');
    btn.disabled = true;
    try {
      const res = await api.post('auth/profile', {
        full_name: container.querySelector('#pf-name').value,
        email: container.querySelector('#pf-email').value,
        department: container.querySelector('#pf-dept').value,
        designation: container.querySelector('#pf-desig').value,
        date_of_birth: container.querySelector('#pf-dob').value,
        anniversary_date: container.querySelector('#pf-anniv').value,
        blood_group: container.querySelector('#pf-blood').value,
        qualification: container.querySelector('#pf-qual').value,
        alt_phone: container.querySelector('#pf-alt-phone').value,
        current_address: container.querySelector('#pf-addr').value,
        emergency_name: container.querySelector('#pf-em-name').value,
        emergency_relation: container.querySelector('#pf-em-rel').value,
        emergency_phone: container.querySelector('#pf-em-phone').value,
        pan_number: container.querySelector('#pf-pan').value,
        aadhaar_number: container.querySelector('#pf-aadhaar').value,
        driving_license: container.querySelector('#pf-license').value,
        passport_number: container.querySelector('#pf-passport').value,
        insurance_details: container.querySelector('#pf-insurance').value,
        bank_name: container.querySelector('#pf-bank').value,
        bank_ifsc: container.querySelector('#pf-ifsc').value,
        bank_account_no: container.querySelector('#pf-acct').value
      });
      toast(res.message, 'success', 'Profile Saved');
      await refreshApp();
    } catch (err) {
      toast(err.message, 'error');
      btn.disabled = false;
    }
  });

  bindPushRowActions(container, pushSt, vapid_public, refreshApp);

  container.querySelector('#pf-toggle-email').addEventListener('click', async () => {
    try {
      await api.post('auth/preferences', { email_opt_in: !user.email_opt_in, push_opt_in: user.push_opt_in });
      toast(`Email notifications ${!user.email_opt_in ? 'enabled' : 'paused'}.`, 'success');
      await refreshApp();
    } catch (err) { toast(err.message, 'error'); }
  });

  container.querySelector('#pf-pin-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const r = await api.post('auth/change-pin', {
        current_pin: container.querySelector('#pf-cur-pin').value,
        new_pin: container.querySelector('#pf-new-pin').value
      });
      toast(r.message, 'success');
      e.target.reset();
    } catch (err) { toast(err.message, 'error'); }
  });
}
