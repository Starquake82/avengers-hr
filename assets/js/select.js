/**
 * Stark Rounded Dropdowns — replaces every native <select> with the Stark design-language dropdown.
 * - Native <select> stays in the DOM (hidden) so `.value`, `required` and `change` events keep working.
 * - Option list opens in a rounded frosted panel (never clipped by modals) with keyboard support.
 */

let openState = null; // { wrap, panel, sel, cleanup }

function closeOpen() {
  if (!openState) return;
  openState.cleanup();
  openState = null;
}

function labelFor(sel) {
  const opt = sel.options[sel.selectedIndex];
  return opt ? opt.textContent.trim() : '';
}

function syncTrigger(sel) {
  const wrap = sel.closest('.cs-wrap');
  if (!wrap) return;
  const trig = wrap.querySelector('.cs-trigger');
  const text = trig.querySelector('.cs-label');
  const isPlaceholder = sel.value === '' || (sel.selectedIndex >= 0 && sel.options[sel.selectedIndex]?.disabled);
  text.textContent = labelFor(sel) || ' ';
  trig.classList.toggle('is-placeholder', Boolean(isPlaceholder));
  trig.disabled = sel.disabled;
}

function openPanel(sel) {
  closeOpen();
  const wrap = sel.closest('.cs-wrap');
  const trig = wrap.querySelector('.cs-trigger');
  const panel = document.createElement('div');
  panel.className = 'cs-panel';
  panel.setAttribute('role', 'listbox');

  const items = [];
  Array.from(sel.options).forEach((opt, idx) => {
    if (opt.disabled && opt.value === '') return; // placeholders are display-only
    const el = document.createElement('button');
    el.type = 'button';
    el.className = 'cs-option';
    el.setAttribute('role', 'option');
    if (opt.disabled) el.disabled = true;
    const selected = idx === sel.selectedIndex;
    if (selected) el.classList.add('is-selected');
    el.innerHTML = `<span class="cs-opt-text"></span><span class="cs-check" aria-hidden="true">✓</span>`;
    el.querySelector('.cs-opt-text').textContent = opt.textContent.trim();
    el.addEventListener('click', () => {
      sel.selectedIndex = idx;
      sel.dispatchEvent(new Event('input', { bubbles: true }));
      sel.dispatchEvent(new Event('change', { bubbles: true }));
      syncTrigger(sel);
      closeOpen();
      trig.focus();
    });
    items.push(el);
    panel.appendChild(el);
  });

  document.body.appendChild(panel);
  trig.classList.add('is-open');
  trig.setAttribute('aria-expanded', 'true');

  const place = () => {
    const r = trig.getBoundingClientRect();
    const panelH = Math.min(panel.scrollHeight, 288);
    const spaceBelow = window.innerHeight - r.bottom - 12;
    const openUp = spaceBelow < Math.min(panelH, 180) && r.top > spaceBelow;
    panel.style.minWidth = `${Math.max(r.width, 160)}px`;
    panel.style.left = `${Math.min(r.left, window.innerWidth - Math.max(r.width, 160) - 12)}px`;
    panel.style.maxHeight = `${Math.max(140, Math.min(288, openUp ? r.top - 16 : spaceBelow))}px`;
    if (openUp) {
      panel.style.top = '';
      panel.style.bottom = `${window.innerHeight - r.top + 6}px`;
    } else {
      panel.style.bottom = '';
      panel.style.top = `${r.bottom + 6}px`;
    }
  };
  place();

  const selectedEl = panel.querySelector('.is-selected');
  if (selectedEl) selectedEl.scrollIntoView({ block: 'nearest' });

  let focusIdx = Math.max(0, items.findIndex((el) => el.classList.contains('is-selected')));
  const setFocus = (i) => {
    if (!items.length) return;
    focusIdx = (i + items.length) % items.length;
    items.forEach((el, n) => el.classList.toggle('is-focus', n === focusIdx));
    items[focusIdx].scrollIntoView({ block: 'nearest' });
  };
  setFocus(focusIdx);

  const onKey = (e) => {
    if (e.key === 'Escape') { e.preventDefault(); closeOpen(); trig.focus(); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); setFocus(focusIdx + 1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setFocus(focusIdx - 1); }
    else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); items[focusIdx]?.click(); }
    else if (e.key === 'Tab') closeOpen();
  };
  const onOutside = (e) => {
    if (!panel.contains(e.target) && !wrap.contains(e.target)) closeOpen();
  };
  const onScroll = (e) => { if (!panel.contains(e.target)) closeOpen(); };

  document.addEventListener('keydown', onKey, true);
  document.addEventListener('mousedown', onOutside, true);
  window.addEventListener('scroll', onScroll, true);
  window.addEventListener('resize', closeOpen);

  openState = {
    wrap, panel, sel,
    cleanup() {
      document.removeEventListener('keydown', onKey, true);
      document.removeEventListener('mousedown', onOutside, true);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', closeOpen);
      panel.remove();
      trig.classList.remove('is-open');
      trig.setAttribute('aria-expanded', 'false');
    }
  };
}

function enhance(sel) {
  if (sel.dataset.cs === '1' || sel.multiple || sel.size > 1 || sel.hasAttribute('data-native')) return;
  sel.dataset.cs = '1';

  const wrap = document.createElement('div');
  wrap.className = 'cs-wrap';
  if (sel.classList.contains('cal-select-pill')) wrap.classList.add('cs-pill');
  if (sel.classList.contains('cal-year-pill')) wrap.classList.add('cs-pill-year');
  if (sel.style.cssText) {
    wrap.style.cssText = sel.style.cssText;
    sel.style.cssText = '';
  }

  const trig = document.createElement('button');
  trig.type = 'button';
  trig.className = `cs-trigger ${Array.from(sel.classList).filter((c) => c !== 'cs-native').join(' ')}`.trim();
  trig.setAttribute('aria-haspopup', 'listbox');
  trig.setAttribute('aria-expanded', 'false');
  const ariaLabel = sel.getAttribute('aria-label');
  if (ariaLabel) trig.setAttribute('aria-label', ariaLabel);
  const iconHtml = sel.dataset.icon ? `<span class="cs-trigger-icon" aria-hidden="true">${sel.dataset.icon}</span>` : '';
  trig.innerHTML = `${iconHtml}<span class="cs-label"></span><span class="cs-caret" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg></span>`;

  sel.parentNode.insertBefore(wrap, sel);
  wrap.appendChild(trig);
  wrap.appendChild(sel);
  sel.classList.add('cs-native');
  sel.tabIndex = -1;
  sel.setAttribute('aria-hidden', 'true');

  syncTrigger(sel);

  trig.addEventListener('click', () => {
    if (openState && openState.sel === sel) { closeOpen(); return; }
    syncTrigger(sel);
    openPanel(sel);
  });
  trig.addEventListener('keydown', (e) => {
    if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key)) {
      e.preventDefault();
      if (!openState || openState.sel !== sel) { syncTrigger(sel); openPanel(sel); }
    }
  });
  sel.addEventListener('change', () => syncTrigger(sel));
  // If the native <select> is invalid on submit (placeholder still chosen), jump focus to the visible trigger
  sel.addEventListener('invalid', () => { trig.classList.add('is-invalid'); trig.focus(); });
  sel.addEventListener('change', () => trig.classList.remove('is-invalid'));
}

function scan(root) {
  if (root.nodeType !== 1 && root.nodeType !== 9) return;
  if (root.matches && root.matches('select')) enhance(root);
  root.querySelectorAll && root.querySelectorAll('select:not([data-cs])').forEach(enhance);
}

export function initRoundedSelects() {
  scan(document);
  const mo = new MutationObserver((mutations) => {
    for (const m of mutations) {
      m.addedNodes.forEach((n) => { if (n.nodeType === 1) scan(n); });
    }
  });
  mo.observe(document.body, { childList: true, subtree: true });
}
