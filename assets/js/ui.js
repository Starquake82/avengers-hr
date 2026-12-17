/**
 * Shared Stark UI Helpers, Monochrome Icons, Profile Photo Compression, Modals, Toasts & CSV Export
 */

export function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function splitFullName(fullName) {
  const parts = String(fullName || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return { first: '', middle: '', surname: '' };
  if (parts.length === 1) return { first: parts[0], middle: '', surname: '' };
  if (parts.length === 2) return { first: parts[0], middle: '', surname: parts[1] };
  return {
    first: parts[0],
    middle: parts.slice(1, -1).join(' '),
    surname: parts[parts.length - 1]
  };
}

export function combineFullName(first, middle, surname) {
  return [first, middle, surname]
    .map((s) => String(s || '').trim())
    .filter(Boolean)
    .join(' ');
}

export function shortName(name) {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length <= 1) return parts[0] || '';
  return `${parts[0]} ${parts[parts.length - 1]}`;
}

export function initials(name) {
  const parts = String(name || 'O').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'O';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function avatarHtml(name, avatarUrl, size = '') {
  const cls = `avatar${size ? ' ' + size : ''}${avatarUrl ? ' has-photo' : ''}`;
  if (avatarUrl) {
    return `<div class="${cls}"><img src="${esc(avatarUrl)}" alt="${esc(name || 'Avatar')}" /></div>`;
  }
  return `<div class="${cls}">${esc(initials(name))}</div>`;
}

/**
 * Center-crops and compresses an uploaded image File into a crisp 256x256 JPEG data URI (~12-18KB).
 */
export function compressAvatarFile(file, maxSize = 256) {
  return new Promise((resolve, reject) => {
    if (!file || !file.type || !file.type.startsWith('image/')) {
      reject(new Error('Please select a valid JPG, PNG, or WebP image file.'));
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      reject(new Error('Image file is too large (max 8 MB).'));
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read the selected image.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Unsupported or corrupted image file.'));
      img.onload = () => {
        const side = Math.min(img.width, img.height);
        const sx = Math.floor((img.width - side) / 2);
        const sy = Math.floor((img.height - side) / 2);
        const canvas = document.createElement('canvas');
        canvas.width = maxSize;
        canvas.height = maxSize;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, maxSize, maxSize);
        ctx.drawImage(img, sx, sy, side, side, 0, 0, maxSize, maxSize);
        resolve(canvas.toDataURL('image/jpeg', 0.84));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

export function fmtDate(ymd) {
  if (!ymd) return '—';
  const [y, m, d] = String(ymd).slice(0, 10).split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' });
}

export function fmtDays(n) {
  const v = Number(n || 0);
  return `${Number.isInteger(v) ? v : v.toFixed(1)} ${Math.abs(v) === 1 ? 'day' : 'days'}`;
}

export function fmtInr(amount) {
  if (amount === null || amount === undefined || amount === '') return '—';
  return '₹' + Number(amount).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function statusBadge(status) {
  const s = String(status || '').toUpperCase();
  const cls = {
    PENDING: 'badge-pending',
    APPROVED: 'badge-approved',
    REJECTED: 'badge-rejected',
    CANCELLED: 'badge-cancelled'
  }[s] || 'badge-cancelled';
  return `<span class="badge ${cls}">${esc(s)}</span>`;
}

export function leaveTypeLabel(t) {
  return { PL: 'Paid Leave (PL)', CO: 'Holiday Work (HW)', HW: 'Holiday Work (HW)' }[t] || t;
}

export function bucketBadge(bucket) {
  const display = bucket === 'CO' ? 'HW' : bucket;
  const cls = { PL: 'badge-gold-soft', CO: 'badge-neutral', HW: 'badge-neutral' }[bucket] || 'badge-cancelled';
  return `<span class="badge ${cls}">${esc(display)}</span>`;
}

export function toast(message, type = 'info', customTitle = '') {
  const root = document.getElementById('toast-root');
  if (!root) return;
  const defaultTitles = {
    success: 'Completed',
    error: 'Action Could Not Be Completed',
    info: 'Notice'
  };
  const iconsMap = {
    success: '&#10003;',
    error: '!',
    info: 'i'
  };
  const titleText = customTitle || defaultTitles[type] || 'Notice';
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.setAttribute('role', 'status');
  el.innerHTML = `
    <div class="toast-icon">${iconsMap[type] || 'i'}</div>
    <div class="toast-content">
      <div class="toast-title">${esc(titleText)}</div>
      <div class="toast-msg">${esc(message)}</div>
    </div>
    <button type="button" class="toast-close" aria-label="Dismiss">&times;</button>
  `;
  const dismiss = () => {
    el.style.opacity = '0';
    el.style.transform = 'translateY(-8px) scale(0.98)';
    el.style.transition = 'opacity 0.22s ease, transform 0.22s ease';
    setTimeout(() => el.remove(), 230);
  };
  el.querySelector('.toast-close').addEventListener('click', dismiss);
  root.appendChild(el);
  setTimeout(dismiss, 4800);
}

export function confirmModal({ title, message, detailHtml = '', confirmText = 'Confirm', cancelText = 'Keep', danger = false }) {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (val) => {
      if (settled) return;
      settled = true;
      resolve(val);
    };
    // Rendered in its own top layer so an open form modal underneath is never lost when the user cancels
    const layer = document.createElement('div');
    layer.className = 'confirm-layer';
    layer.innerHTML = `
      <div class="modal-backdrop" style="z-index:130;">
        <div class="modal-box" role="alertdialog" aria-modal="true" style="max-width:440px;">
          <div class="modal-header" style="margin-bottom:12px;">
            <h3 class="modal-title">${esc(title)}</h3>
            <button type="button" class="icon-btn" data-cm="x" aria-label="Close">&times;</button>
          </div>
          <div class="modal-body">
            <p style="margin:0 0 12px;font-size:14.5px;color:var(--text-body);line-height:1.45;">${esc(message)}</p>
            ${detailHtml}
            <div class="flex-row mt-16" style="justify-content:flex-end;gap:10px;">
              <button type="button" class="btn btn-outline" data-cm="cancel">${esc(cancelText)}</button>
              <button type="button" class="btn ${danger ? 'btn-danger' : 'btn-gold'}" data-cm="ok">${esc(confirmText)}</button>
            </div>
          </div>
        </div>
      </div>
    `;
    document.body.appendChild(layer);
    const onKey = (e) => { if (e.key === 'Escape') close(false); };
    const close = (val) => {
      document.removeEventListener('keydown', onKey);
      layer.remove();
      finish(val);
    };
    document.addEventListener('keydown', onKey);
    layer.querySelector('[data-cm="x"]').addEventListener('click', () => close(false));
    layer.querySelector('[data-cm="cancel"]').addEventListener('click', () => close(false));
    layer.querySelector('[data-cm="ok"]').addEventListener('click', () => close(true));
    layer.querySelector('.modal-backdrop').addEventListener('click', (e) => {
      if (e.target.classList.contains('modal-backdrop')) close(false);
    });
    layer.querySelector('[data-cm="ok"]').focus();
  });
}

export function openModal({ title, bodyHtml, onMount, dismissible = true }) {
  const root = document.getElementById('modal-root');
  root.innerHTML = `
    <div class="modal-backdrop" id="active-modal-backdrop">
      <div class="modal-box" role="dialog" aria-modal="true">
        <div class="modal-header">
          <h3 class="modal-title">${esc(title)}</h3>
          ${dismissible ? '<button type="button" class="icon-btn" id="modal-close-btn" aria-label="Close">&times;</button>' : ''}
        </div>
        <div class="modal-body">${bodyHtml}</div>
      </div>
    </div>
  `;
  const close = () => { root.innerHTML = ''; };
  if (dismissible) {
    root.querySelector('#modal-close-btn')?.addEventListener('click', close);
    root.querySelector('#active-modal-backdrop').addEventListener('click', (e) => {
      if (e.target.id === 'active-modal-backdrop') close();
    });
  }
  if (onMount) onMount(root.querySelector('.modal-box'), close);
  return close;
}

export function downloadCsv(filename, headers, rows) {
  const escapeCell = (val) => `"${String(val ?? '').replace(/"/g, '""')}"`;
  const lines = [headers.map(escapeCell).join(','), ...rows.map((r) => r.map(escapeCell).join(','))];
  const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 100);
}

export const icons = {
  home: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 10.5L12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/></svg>`,
  leave: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18M9 15l2 2 4-4"/></svg>`,
  extra: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2M19 4l2 2"/></svg>`,
  passbook: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 5h14a2 2 0 0 1 2 2v12H6a2 2 0 0 1-2-2V5z"/><path d="M8 9h8M8 13h6"/></svg>`,
  calendar: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18M8 14h.01M12 14h.01M16 14h.01M8 18h.01M12 18h.01"/></svg>`,
  approve: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 11l3 3L22 4"/><path d="M21 12v7a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h11"/></svg>`,
  admin: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2"/><rect x="9" y="3" width="6" height="4" rx="1"/><path d="M9 14l2 2 4-4"/></svg>`,
  people: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>`,
  bell: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8a6 6 0 1 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/></svg>`,
  logout: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/></svg>`,
  // Solid Filled KPI & utility icons
  kpiUsers: `<svg viewBox="0 0 24 24" fill="currentColor"><circle cx="9" cy="7" r="4"/><path d="M1 21v-2a5 5 0 0 1 5-5h6a5 5 0 0 1 5 5v2H1z"/><path d="M16.5 3.25a4 4 0 0 1 0 7.5.75.75 0 0 1-.5-.7V4a.75.75 0 0 1 .5-.75z"/><path d="M18 14.3a5.5 5.5 0 0 1 5 5.45V21h-4v-2a6.9 6.9 0 0 0-1-3.6z"/></svg>`,
  kpiOut: `<svg viewBox="0 0 24 24" fill="currentColor"><path d="M7 2a1 1 0 0 1 1 1v1h8V3a1 1 0 1 1 2 0v1h1a3 3 0 0 1 3 3v2H2V7a3 3 0 0 1 3-3h1V3a1 1 0 0 1 1-1z"/><path d="M2 11h20v8a3 3 0 0 1-3 3H5a3 3 0 0 1-3-3v-8zm7.3 2.3a1 1 0 0 0-1.4 1.4L10.59 17l-2.7 2.3a1 1 0 1 0 1.4 1.4L12 18.41l2.7 2.29a1 1 0 0 0 1.4-1.4L13.41 17l2.7-2.3a1 1 0 0 0-1.4-1.4L12 15.59l-2.7-2.29z"/></svg>`,
  kpiInbox: `<svg viewBox="0 0 24 24" fill="currentColor"><path d="M6.8 3A3 3 0 0 0 4 4.88L2.09 10.6A2 2 0 0 0 2 11.22V19a3 3 0 0 0 3 3h14a3 3 0 0 0 3-3v-7.78c0-.21-.03-.42-.1-.62L20 4.88A3 3 0 0 0 17.2 3H6.8zM4.2 11l1.53-4.6A1 1 0 0 1 6.68 5.7h10.64a1 1 0 0 1 .95.7L19.8 11h-4.05a1.5 1.5 0 0 0-1.34.83l-.66 1.32a1 1 0 0 1-.9.55h-1.7a1 1 0 0 1-.9-.55l-.66-1.32A1.5 1.5 0 0 0 8.25 11H4.2z"/></svg>`,
  kpiClock: `<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm1 5a1 1 0 1 0-2 0v5a1 1 0 0 0 .45.83l3.2 2.13a1 1 0 1 0 1.1-1.66L13 11.46V7z"/></svg>`,
  kpiCalendar: `<svg viewBox="0 0 24 24" fill="currentColor"><path d="M7 2a1 1 0 0 1 1 1v1h8V3a1 1 0 1 1 2 0v1h1a3 3 0 0 1 3 3v2H2V7a3 3 0 0 1 3-3h1V3a1 1 0 0 1 1-1z"/><path d="M2 11h20v8a3 3 0 0 1-3 3H5a3 3 0 0 1-3-3v-8zm14.7 3.3a1 1 0 0 0-1.4-1.4L11 17.17l-2.3-2.3a1 1 0 1 0-1.4 1.42l3 3a1 1 0 0 0 1.4 0l5-5z"/></svg>`,
  kpiCompOff: `<svg viewBox="0 0 24 24" fill="currentColor"><path d="M17.2 1.8a1 1 0 0 1 1.4 0l3.2 3.2a1 1 0 0 1 0 1.4l-3.2 3.2a1 1 0 0 1-1.7-.7V7H7a2 2 0 0 0-2 2v2a1 1 0 1 1-2 0V9a4 4 0 0 1 4-4h9.9V2.5a1 1 0 0 1 .3-.7zM20 12a1 1 0 0 1 1 1v2a4 4 0 0 1-4 4H7.1v2.5a1 1 0 0 1-1.7.7l-3.2-3.2a1 1 0 0 1 0-1.4l3.2-3.2a1 1 0 0 1 1.7.7V17H17a2 2 0 0 0 2-2v-2a1 1 0 0 1 1-1z"/></svg>`,
  kpiLop: `<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm4 11H8a1 1 0 1 1 0-2h8a1 1 0 1 1 0 2z"/></svg>`,
  kpiBatch: `<svg viewBox="0 0 24 24" fill="currentColor"><rect x="3" y="3" width="8" height="8" rx="2"/><rect x="13" y="3" width="8" height="8" rx="2"/><rect x="3" y="13" width="8" height="8" rx="2"/><rect x="13" y="13" width="8" height="8" rx="2"/></svg>`,
  kpiBatchA: `<svg viewBox="0 0 24 24"><rect x="2" y="2" width="20" height="20" rx="5.5" fill="currentColor"/><text x="12" y="16.8" text-anchor="middle" font-family="-apple-system,BlinkMacSystemFont,Albert Sans,sans-serif" font-size="13.5" font-weight="800" fill="var(--glass-bg-strong)">A</text></svg>`,
  kpiBatchB: `<svg viewBox="0 0 24 24"><rect x="2" y="2" width="20" height="20" rx="5.5" fill="currentColor"/><text x="12" y="16.8" text-anchor="middle" font-family="-apple-system,BlinkMacSystemFont,Albert Sans,sans-serif" font-size="13.5" font-weight="800" fill="var(--glass-bg-strong)">B</text></svg>`,
  kpiProbation: `<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2L4 5v6.09c0 5.05 3.41 9.76 8 10.91 4.59-1.15 8-5.86 8-10.91V5l-8-3z"/></svg>`,
  kpiRoute: `<svg viewBox="0 0 24 24" fill="currentColor"><path d="M6 3a3 3 0 1 0 1 5.83V11a4 4 0 0 0 4 4h2a2 2 0 0 1 2 2v.17a3 3 0 1 0 2 0V17a4 4 0 0 0-4-4h-2a2 2 0 0 1-2-2V8.83A3 3 0 0 0 6 3z"/></svg>`,
  kpiFuel: `<svg viewBox="0 0 24 24" fill="currentColor"><path d="M4 4a2 2 0 0 1 2-2h7a2 2 0 0 1 2 2v7h1.5A2.5 2.5 0 0 1 19 13.5V17a1 1 0 1 0 2 0v-5.59l-1.7-1.7a1 1 0 1 1 1.4-1.42l2 2A1 1 0 0 1 23 11v6a3 3 0 0 1-6 0v-3.5a.5.5 0 0 0-.5-.5H15v7a1 1 0 0 1 1 1v1H3v-1a1 1 0 0 1 1-1V4zm2 1v5h7V5H6z"/></svg>`,
  kpiRupee: `<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm-3 5h6.5a1 1 0 1 1 0 2h-1.8c.26.45.44.96.5 1.5h1.3a1 1 0 1 1 0 2h-1.35a3.7 3.7 0 0 1-2.66 2.86l3.22 2.9a1 1 0 0 1-1.34 1.48l-4.5-4.05A1 1 0 0 1 9.54 14H10.5c.86 0 1.56-.56 1.77-1.5H9a1 1 0 1 1 0-2h3.27A1.75 1.75 0 0 0 10.5 9H9a1 1 0 1 1 0-2z"/></svg>`,
  travel: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20V5a2 2 0 0 1 2-2h7a2 2 0 0 1 2 2v15"/><path d="M2 20h15"/><path d="M7 7h5v4H7z"/><path d="M15 11h2a2 2 0 0 1 2 2v4a1.5 1.5 0 0 0 3 0V9.5a2 2 0 0 0-.59-1.41L19 5.5"/></svg>`,
  apps: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="7" rx="1.8"/><rect x="14" y="3" width="7" height="7" rx="1.8"/><rect x="3" y="14" width="7" height="7" rx="1.8"/><rect x="14" y="14" width="7" height="7" rx="1.8"/></svg>`,
  appLink: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="2.5"/><path d="M3 9h18"/><path d="M10 15l4-4m0 0h-3m3 0v3"/></svg>`,
  teamsync: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polygon points="2.5,13.6 6.7,11.2 6.7,18.2 2.5,20.6"/><polygon points="9.4,8.2 14.6,5.2 14.6,18.4 9.4,21.4"/><polygon points="17.3,5.2 21.5,2.8 21.5,12.6 17.3,15.0"/></svg>`,
  quotestation: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4.2 7.5 L8.1 5.3 C9.2 4.7 10.3 5.4 10.3 6.6 L10.3 12.7 C10.3 13.7 10.0 14.7 9.4 15.6 L6.6 19.9 C6.1 20.7 5.0 20.9 4.2 20.4 C3.4 19.9 3.2 18.8 3.7 18.0 L5.0 16.0 L4.3 16.3 C3.3 16.8 2.2 16.1 2.2 14.9 L2.2 10.5 C2.2 9.2 3.0 8.2 4.2 7.5 Z"/><path d="M15.4 6.2 L19.3 4.0 C20.4 3.4 21.5 4.1 21.5 5.3 L21.5 11.4 C21.5 12.4 21.2 13.4 20.6 14.3 L17.8 18.6 C17.3 19.4 16.2 19.6 15.4 19.1 C14.6 18.6 14.4 17.5 14.9 16.7 L16.2 14.7 L15.5 15.0 C14.5 15.5 13.4 14.8 13.4 13.6 L13.4 9.2 C13.4 7.9 14.2 6.9 15.4 6.2 Z"/></svg>`,
  edit: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/></svg>`,
  trash: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>`,
  camera: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/></svg>`,
  secWork: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="7" width="20" height="14" rx="2"/><path d="M16 7V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v2"/><line x1="2" y1="12" x2="22" y2="12"/></svg>`,
  secPersonal: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>`,
  secIdentity: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="5" width="20" height="14" rx="2"/><circle cx="8" cy="12" r="2"/><path d="M13 10h6M13 14h4"/></svg>`,
  secBank: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 2 7 22 7 12 2"/><line x1="6" y1="7" x2="6" y2="17"/><line x1="10" y1="7" x2="10" y2="17"/><line x1="14" y1="7" x2="14" y2="17"/><line x1="18" y1="7" x2="18" y2="17"/><line x1="3" y1="20" x2="21" y2="20"/></svg>`,
  megaphone: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 11l18-5v12L3 13v-2z"/><path d="M11.6 16.8a3 3 0 1 1-5.8-1.6"/></svg>`,
  mail: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="4" width="20" height="16" rx="2"/><path d="M22 7l-10 7L2 7"/></svg>`,
  printer: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 6 2 18 2 18 9"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/></svg>`,
  chevronDown: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg>`,
  shield: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="M9 12l2 2 4-4"/></svg>`,
  user: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>`,
  check: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>`,
  acceptCircle: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9.5"/><path d="M8.5 12.3l2.3 2.3 4.7-4.8"/></svg>`,
  rejectCircle: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9.5"/><path d="M9.5 9.5l5 5M14.5 9.5l-5 5"/></svg>`,
  cross: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>`,
  download: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>`,
  building: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="2" width="16" height="20" rx="2"/><path d="M9 22v-4h6v4M8 6h.01M16 6h.01M12 6h.01M12 10h.01M12 14h.01M16 10h.01M16 14h.01M8 10h.01M8 14h.01"/></svg>`,
  sidebarCollapse: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="3"/><line x1="9" y1="3" x2="9" y2="21"/><polyline points="15 15 12 12 15 9"/></svg>`,
  sidebarExpand: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="3"/><line x1="9" y1="3" x2="9" y2="21"/><polyline points="13 9 16 12 13 15"/></svg>`
};

export const iconsFilled = {
  home: `<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12.64 2.22a1 1 0 0 0-1.28 0l-9 7.5A1 1 0 0 0 2 10.5V20a2 2 0 0 0 2 2h5.5a.5.5 0 0 0 .5-.5V15a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1v6.5a.5.5 0 0 0 .5.5H20a2 2 0 0 0 2-2v-9.5a1 1 0 0 0-.36-.78l-9-7.5z"/></svg>`,
  people: `<svg viewBox="0 0 24 24" fill="currentColor"><circle cx="9" cy="7" r="4"/><path d="M1 21v-2a5 5 0 0 1 5-5h6a5 5 0 0 1 5 5v2H1z"/><path d="M16.5 3.25a4 4 0 0 1 0 7.5.75.75 0 0 1-.5-.7V4a.75.75 0 0 1 .5-.75z"/><path d="M18 14.3a5.5 5.5 0 0 1 5 5.45V21h-4v-2a6.9 6.9 0 0 0-1-3.6z"/></svg>`,
  approve: `<svg viewBox="0 0 24 24" fill="currentColor"><path d="M19 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V5a2 2 0 0 0-2-2zm-8.3 13.7a1 1 0 0 1-1.4 0l-3-3a1 1 0 1 1 1.4-1.4l2.3 2.29 5.3-5.3a1 1 0 0 1 1.4 1.42l-6 6z"/></svg>`,
  megaphone: `<svg viewBox="0 0 24 24" fill="currentColor"><path d="M21.2 4.55a1 1 0 0 0-.96-.08L3.4 10.3A1 1 0 0 0 2.7 11.25v1.5a1 1 0 0 0 .7.95l2.8.98a3.8 3.8 0 0 0 7.36 1.56l6.68 2.34a1 1 0 0 0 1.32-.95V5.35a1 1 0 0 0-.36-.8zM10.1 17.5a2 2 0 0 1-2.55-1.22l3.87 1.35a2 2 0 0 1-1.32-.13z"/></svg>`,
  passbook: `<svg viewBox="0 0 24 24" fill="currentColor"><path d="M5 4a2 2 0 0 0-2 2v12a3 3 0 0 0 3 3h14a1 1 0 0 0 1-1V7a3 3 0 0 0-3-3H5zm3 4h8a1 1 0 1 1 0 2H8a1 1 0 0 1 0-2zm0 4h6a1 1 0 1 1 0 2H8a1 1 0 0 1 0-2z"/></svg>`,
  calendar: `<svg viewBox="0 0 24 24" fill="currentColor"><path d="M7 2a1 1 0 0 1 1 1v1h8V3a1 1 0 1 1 2 0v1h1a3 3 0 0 1 3 3v2H2V7a3 3 0 0 1 3-3h1V3a1 1 0 0 1 1-1z"/><path d="M2 11h20v8a3 3 0 0 1-3 3H5a3 3 0 0 1-3-3v-8zm5 3a1 1 0 1 0 0 2 1 1 0 0 0 0-2zm5 0a1 1 0 1 0 0 2 1 1 0 0 0 0-2zm5 0a1 1 0 1 0 0 2 1 1 0 0 0 0-2z"/></svg>`,
  admin: `<svg viewBox="0 0 24 24" fill="currentColor"><path d="M9 2a1.5 1.5 0 0 0-1.5 1.5v1A1.5 1.5 0 0 0 9 6h6a1.5 1.5 0 0 0 1.5-1.5v-1A1.5 1.5 0 0 0 15 2H9z"/><path d="M6.2 4.5H5a2 2 0 0 0-2 2V19a3 3 0 0 0 3 3h12a3 3 0 0 0 3-3V6.5a2 2 0 0 0-2-2h-1.2a2.7 2.7 0 0 1-2.55 2.75H8.75A2.7 2.7 0 0 1 6.2 4.5zm9.5 7.2a1 1 0 0 1 0 1.4l-4.2 4.2a1 1 0 0 1-1.42 0l-2-2a1 1 0 1 1 1.42-1.4l1.29 1.3 3.5-3.5a1 1 0 0 1 1.41 0z"/></svg>`,
  shield: `<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2L4 5v6.09c0 5.05 3.41 9.76 8 10.91 4.59-1.15 8-5.86 8-10.91V5l-8-3zm-1 13.41l-3.71-3.7 1.42-1.42L11 12.59l4.79-4.8 1.42 1.42L11 15.41z"/></svg>`,
  bell: `<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2a6 6 0 0 0-6 6c0 4.86-1.93 7.22-2.74 8.06A1 1 0 0 0 4 17.75h16a1 1 0 0 0 .74-1.69C19.93 15.22 18 12.86 18 8a6 6 0 0 0-6-6zm-2.3 17a2.5 2.5 0 0 0 4.6 0H9.7z"/></svg>`,
  user: `<svg viewBox="0 0 24 24" fill="currentColor"><circle cx="12" cy="7" r="4"/><path d="M4 21v-2a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v2H4z"/></svg>`,
  travel: `<svg viewBox="0 0 24 24" fill="currentColor"><path d="M4 4a2 2 0 0 1 2-2h7a2 2 0 0 1 2 2v7h1.5A2.5 2.5 0 0 1 19 13.5V17a1 1 0 1 0 2 0v-5.59l-1.7-1.7a1 1 0 1 1 1.4-1.42l2 2A1 1 0 0 1 23 11v6a3 3 0 0 1-6 0v-3.5a.5.5 0 0 0-.5-.5H15v7a1 1 0 0 1 1 1v1H3v-1a1 1 0 0 1 1-1V4zm2 1v5h7V5H6z"/></svg>`,
  apps: `<svg viewBox="0 0 24 24" fill="currentColor"><rect x="3" y="3" width="7.5" height="7.5" rx="2"/><rect x="13.5" y="3" width="7.5" height="7.5" rx="2"/><rect x="3" y="13.5" width="7.5" height="7.5" rx="2"/><rect x="13.5" y="13.5" width="7.5" height="7.5" rx="2"/></svg>`,
  appLink: `<svg viewBox="0 0 24 24" fill="currentColor"><path d="M5.5 3A2.5 2.5 0 0 0 3 5.5V8h18V5.5A2.5 2.5 0 0 0 18.5 3h-13zM3 10v8.5A2.5 2.5 0 0 0 5.5 21h13a2.5 2.5 0 0 0 2.5-2.5V10H3zm11.75 2.25a.75.75 0 0 1 .75.75v3a.75.75 0 0 1-1.5 0v-1.19l-2.72 2.72a.75.75 0 1 1-1.06-1.06L12.94 13.75H11.75a.75.75 0 0 1 0-1.5h3z"/></svg>`,
  teamsync: `<svg viewBox="0 0 24 24" fill="currentColor"><path d="M2.7 13.0L6.3 10.9Q7.0 10.5 7.0 11.3V17.4Q7.0 18.2 6.3 18.6L2.7 20.7Q2.0 21.1 2.0 20.3V14.2Q2.0 13.4 2.7 13.0Z"/><path d="M9.75 7.56L14.25 4.94Q15.0 4.5 15.0 5.35V17.65Q15.0 18.5 14.25 18.94L9.75 21.56Q9.0 22.0 9.0 21.15V8.85Q9.0 8.0 9.75 7.56Z"/><path d="M17.7 4.7L21.3 2.6Q22.0 2.2 22.0 3.0V11.9Q22.0 12.7 21.3 13.1L17.7 15.2Q17.0 15.6 17.0 14.8V5.9Q17.0 5.1 17.7 4.7Z"/></svg>`,
  quotestation: `<svg viewBox="0 0 24 24" fill="currentColor"><path d="M4.0 7.1 L8.2 4.7 C9.5 4.0 10.7 4.8 10.7 6.2 L10.7 12.8 C10.7 13.9 10.4 15.0 9.7 16.0 L6.8 20.4 C6.2 21.3 5.0 21.5 4.1 20.9 C3.2 20.3 3.0 19.1 3.6 18.2 L4.9 16.2 L4.2 16.5 C3.1 17.1 1.9 16.3 1.9 15.0 L1.9 10.3 C1.9 8.9 2.7 7.8 4.0 7.1 Z"/><path d="M15.2 5.8 L19.4 3.4 C20.7 2.7 21.9 3.5 21.9 4.9 L21.9 11.5 C21.9 12.6 21.6 13.7 20.9 14.7 L18.0 19.1 C17.4 20.0 16.2 20.2 15.3 19.6 C14.4 19.0 14.2 17.8 14.8 16.9 L16.1 14.9 L15.4 15.2 C14.3 15.8 13.1 15.0 13.1 13.7 L13.1 9.0 C13.1 7.6 13.9 6.5 15.2 5.8 Z"/></svg>`
};

export function dualIconHtml(key) {
  const outline = icons[key] || '';
  const filled = iconsFilled[key] || outline;
  return `<span class="ico-wrap" aria-hidden="true"><span class="ico-outline">${outline}</span><span class="ico-filled">${filled}</span></span>`;
}

export function renderVersionPillHtml(ver = '1.0.0-beta.8') {
  const clean = String(ver || '1.0.0-beta.8').replace(/^v/i, '').trim();
  const lower = clean.toLowerCase();
  const channelCls = lower.includes('-alpha')
    ? 'is-alpha'
    : lower.includes('-beta')
      ? 'is-beta'
      : lower.includes('-rc')
        ? 'is-rc'
        : 'is-stable';
  return `<span class="app-version-pill ${channelCls} mono" title="AvengersAssemble v${esc(clean)}">v${esc(clean)}</span>`;
}
