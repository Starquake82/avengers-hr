/**
 * Travel & Fuel Log View (#/travel)
 * - 2-wheeler official travel register with multi-destination stops & 1-tap Return to Start
 * - Single Total KMs field (no hidden Round-Trip multiplier)
 * - Saved Frequent Routes pills show From → To only (leaves KMs blank on 1-tap fill)
 * - Employees can add/edit/delete only within the current calendar month
 * - HR Admin (separate account) has full access to Company Register & can log/edit/delete for employees
 * - Directors view Company Register & can edit/delete employee logs (do not log their own travel)
 * - HR/Director edits & deletes on employee logs require a mandatory reason, are audited, and notify Employee + HR
 */

import { api } from '../api.js';
import { todayIstYmd } from '../calendar-engine.js';
import { esc, avatarHtml, fmtDate, fmtInr, icons, openModal, confirmModal, toast, downloadCsv, splitFullName } from '../ui.js';

const SHORT_MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function monthLabel(ym) {
  const [y, m] = String(ym).split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, 1));
  return dt.toLocaleDateString('en-IN', { month: 'short', year: 'numeric', timeZone: 'UTC' });
}

function shiftMonth(ym, delta) {
  const [y, m] = String(ym).split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1 + delta, 1));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}`;
}

function monthBounds(ym) {
  const [y, m] = String(ym).split('-').map(Number);
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return {
    min: `${ym}-01`,
    max: `${ym}-${String(lastDay).padStart(2, '0')}`
  };
}

function fmtLoggedAt(ts) {
  if (!ts) return '—';
  const clean = String(ts).replace('T', ' ');
  const datePart = clean.slice(0, 10);
  const timePart = clean.slice(11, 16);
  return `${fmtDate(datePart)}${timePart ? ', ' + timePart : ''}`;
}

function fmtKm(val) {
  const n = Number(val || 0);
  return Number.isInteger(n) ? `${n} km` : `${n.toFixed(1)} km`;
}

function tileParts(ymd) {
  const [, m, d] = String(ymd || '').slice(0, 10).split('-').map(Number);
  if (!m || !d) return { mon: '—', day: '—' };
  return { mon: SHORT_MON[m - 1] || '', day: String(d).padStart(2, '0') };
}

export function splitDestinations(toStr) {
  const parts = String(toStr || '').split(/\s*(?:→|->)\s*/).map((s) => s.trim()).filter(Boolean);
  return parts.length ? parts : [''];
}

export function renderRouteChainHtml(fromLoc, toLoc) {
  const stops = [String(fromLoc || '').trim(), ...splitDestinations(toLoc)].filter(Boolean);
  return stops.map((s) => `<span class="text-strong">${esc(s)}</span>`).join('<span class="travel-arrow" aria-hidden="true">&rarr;</span>');
}

function routePillLabel(rt) {
  const stops = [String(rt.from_location || '').trim(), ...splitDestinations(rt.to_location)].filter(Boolean);
  return stops.length >= 2 ? stops.join(' → ') : (rt.label || '');
}

/**
 * Reusable Delete Travel Modal (enforces mandatory reason + audit/notification when HR/Director deletes an employee's log)
 */
export async function openTravelDeleteModal({ entry, me, onDone }) {
  const isAdminOrDirector = ['ADMIN', 'DIRECTOR'].includes(me.role);
  const isOtherUser = Number(entry.user_id) !== Number(me.id);
  const needsReason = isAdminOrDirector && isOtherUser;

  if (!needsReason) {
    const ok = await confirmModal({
      title: 'Delete Travel Entry?',
      message: `Remove the ${fmtDate(entry.travel_date)} trip (${entry.from_location} → ${entry.to_location}, ${Number(entry.distance_km).toFixed(1)} km · ${fmtInr(entry.amount_inr)})?`,
      confirmText: 'Delete Entry',
      cancelText: 'Keep',
      danger: true
    });
    if (!ok) return;
    try {
      const res = await api.del(`travel/${entry.id}`);
      toast(res.message, 'success', 'Entry Deleted');
      if (onDone) await onDone();
    } catch (err) {
      toast(err.message, 'error');
    }
    return;
  }

  openModal({
    title: 'Delete Employee Travel Entry',
    bodyHtml: `
      <form id="travel-del-form" class="form-grid">
        <div class="callout callout-red">
          <span class="callout-eyebrow">Delete Audit Warning</span>
          <div class="callout-body">
            <strong>${esc(entry.full_name || 'Employee')}</strong> &middot; <span class="mono">${fmtDate(entry.travel_date)}</span><br/>
            ${esc(entry.from_location)} &rarr; ${esc(entry.to_location)} (<span class="mono">${Number(entry.distance_km).toFixed(1)} km &middot; ${fmtInr(entry.amount_inr)}</span>)
          </div>
        </div>
        <div class="field">
          <label for="tf-del-reason">Reason for Deleting <span style="color:var(--red-text);">*</span></label>
          <textarea id="tf-del-reason" class="input" rows="3" minlength="3" placeholder="Explain why this travel log is being removed..." required></textarea>
          <span class="field-hint">Mandatory. Recorded in Audit Log and notified to the employee and HR.</span>
        </div>
        <div class="flex-row" style="justify-content:flex-end;gap:10px;margin-top:4px;">
          <button type="button" class="btn btn-outline" id="btn-tdel-cancel">Cancel</button>
          <button type="submit" class="btn btn-danger" id="btn-tdel-confirm">Delete Entry</button>
        </div>
      </form>
    `,
    onMount(box, close) {
      box.querySelector('#btn-tdel-cancel').addEventListener('click', close);
      box.querySelector('#tf-del-reason').focus();
      box.querySelector('#travel-del-form').addEventListener('submit', async (ev) => {
        ev.preventDefault();
        const reason = box.querySelector('#tf-del-reason').value.trim();
        if (reason.length < 3) {
          toast('Please enter a reason (at least 3 characters).', 'error');
          return;
        }
        const btn = box.querySelector('#btn-tdel-confirm');
        btn.disabled = true;
        try {
          const res = await api.del(`travel/${entry.id}`, { delete_reason: reason });
          toast(res.message, 'success', 'Entry Deleted');
          close();
          if (onDone) await onDone();
        } catch (err) {
          toast(err.message, 'error');
          btn.disabled = false;
        }
      });
    }
  });
}

/**
 * Reusable Add / Edit Travel Entry Modal (used by both #/travel and #/calendar)
 */
export function openTravelEntryModal({
  existing = null,
  me,
  activeRate = 4.0,
  curYm = todayIstYmd().slice(0, 7),
  defaultDate = todayIstYmd(),
  savedRoutes = [],
  members = [],
  defaultUserId = '',
  onDone
}) {
  const isEdit = Boolean(existing);
  const isAdmin = me.role === 'ADMIN';
  const isAdminOrDirector = ['ADMIN', 'DIRECTOR'].includes(me.role);
  const isOtherUser = isEdit && Number(existing.user_id) !== Number(me.id);
  const needsEditReason = isEdit && isAdminOrDirector && isOtherUser;

  if (!isEdit && me.role === 'DIRECTOR') {
    toast('Directors do not log travel entries.', 'info');
    return;
  }

  const rate = isEdit ? Number(existing.rate_per_km) : Number(activeRate || 4.0);
  const bounds = monthBounds(curYm);
  const resolvedDate = isEdit ? existing.travel_date : defaultDate;
  let destinations = isEdit ? splitDestinations(existing.to_location) : [''];

  openModal({
    title: isEdit ? 'Edit Travel Entry' : 'Log 2-Wheeler Travel',
    bodyHtml: `
      <form id="travel-entry-form" class="form-grid">
        ${!isEdit && !isAdmin && savedRoutes.length ? `
          <div class="field">
            <label>Saved Frequent Routes (1-Tap Fill)</label>
            <div class="travel-route-chips">
              ${savedRoutes.map((rt) => `
                <div class="travel-route-chip-wrap">
                  <button type="button" class="travel-route-chip" data-fill-route="${rt.id}">
                    ${esc(routePillLabel(rt))}
                  </button>
                  <button type="button" class="travel-route-del" data-del-route="${rt.id}" title="Remove saved route" aria-label="Remove saved route">&times;</button>
                </div>
              `).join('')}
            </div>
          </div>
        ` : ''}

        ${!isEdit && isAdmin && members.length ? `
          <div class="field">
            <label for="tf-user">Employee</label>
            <select id="tf-user" class="input" required>
              <option value="">Select Employee...</option>
              ${members.map((m) => `<option value="${m.id}" ${String(defaultUserId) === String(m.id) ? 'selected' : ''}>${esc(m.full_name)}${m.department ? ` (${esc(m.department)})` : ''}</option>`).join('')}
            </select>
          </div>
        ` : ''}

        ${isEdit && isOtherUser ? `
          <div class="callout callout-gold">
            <span class="callout-eyebrow">HR Edit Audit Notice</span>
            <div class="callout-body">
              Editing travel entry for <strong>${esc(existing.full_name || 'Employee')}</strong>. A mandatory reason is required and will be notified to the employee and HR.
            </div>
          </div>
        ` : ''}

        <div class="form-grid cols-2">
          <div class="field">
            <label for="tf-date">Date of Travel</label>
            <input id="tf-date" type="date" class="input" value="${esc(resolvedDate)}"
              ${!isAdminOrDirector ? `min="${bounds.min}" max="${bounds.max}"` : ''} required />
          </div>
          <div class="field">
            <label for="tf-km">Total Distance (KMs)</label>
            <input id="tf-km" type="number" step="0.1" min="0.1" max="1000" class="input num" value="${existing ? Number(existing.distance_km) : ''}" placeholder="e.g., 18.5" required />
          </div>
        </div>

        <div class="field">
          <label for="tf-from">From (Start Location)</label>
          <input id="tf-from" type="text" class="input" value="${esc(existing?.from_location || 'Stark Tower')}" placeholder="e.g., Stark Tower" required />
        </div>

        <div class="field">
          <label>Destinations</label>
          <div id="tf-stops-mount" class="travel-stops-list"></div>
          <div class="flex-row" style="gap:8px;margin-top:6px;">
            <button type="button" class="btn btn-outline btn-sm" id="btn-tf-add-stop">+ Add Stop</button>
            <button type="button" class="btn btn-outline btn-sm" id="btn-tf-return-start">+ Return to Start</button>
          </div>
        </div>

        <div class="travel-calc-bar num" id="tf-calc-preview"></div>

        <div class="field">
          <label for="tf-reason">Reason / Purpose of Travel</label>
          <input id="tf-reason" type="text" class="input" value="${esc(existing?.reason || '')}" placeholder="e.g., Client presentation, Site inspection, Bank work" required />
        </div>

        <div class="field">
          <label for="tf-remarks">Remarks (Optional)</label>
          <textarea id="tf-remarks" class="input" rows="2" placeholder="Any extra notes..." style="min-height:60px;">${esc(existing?.remarks || '')}</textarea>
        </div>

        ${needsEditReason ? `
          <div class="field">
            <label for="tf-edit-reason">Reason for Edit <span style="color:var(--red-text);">*</span></label>
            <textarea id="tf-edit-reason" class="input" rows="2" minlength="3" placeholder="Explain why this employee's travel entry is being modified..." style="min-height:64px;" required></textarea>
            <span class="field-hint">Mandatory. Logged in Audit Log and notified to ${esc(existing.full_name || 'the employee')} and HR.</span>
          </div>
        ` : ''}

        ${!isEdit && !isAdmin ? `
          <label class="flex-row" style="gap:8px;font-size:13px;cursor:pointer;">
            <input type="checkbox" id="tf-save-route" />
            <span>Save this route as a frequent shortcut</span>
          </label>
        ` : ''}

        <div class="flex-row" style="justify-content:flex-end;gap:10px;margin-top:4px;">
          <button type="button" class="btn btn-outline" id="btn-tf-cancel">Cancel</button>
          <button type="submit" class="btn btn-gold" id="btn-tf-submit">${isEdit ? 'Save Changes' : 'Save Travel Log'}</button>
        </div>
      </form>
    `,
    onMount(box, close) {
      const fromIn = box.querySelector('#tf-from');
      const kmInput = box.querySelector('#tf-km');
      const preview = box.querySelector('#tf-calc-preview');
      const stopsMount = box.querySelector('#tf-stops-mount');
      const returnBtn = box.querySelector('#btn-tf-return-start');

      const syncReturnBtn = () => {
        const startVal = fromIn.value.trim();
        const lastVal = (destinations[destinations.length - 1] || '').trim();
        const alreadyEndsAtStart = Boolean(startVal && lastVal && startVal.toLowerCase() === lastVal.toLowerCase());
        returnBtn.disabled = !startVal || alreadyEndsAtStart;
      };

      const renderStops = (focusLast = false) => {
        stopsMount.innerHTML = destinations.map((val, idx) => `
          <div class="travel-stop-row">
            <span class="travel-stop-idx num">${idx + 1}</span>
            <input type="text" class="input tf-stop-input" data-idx="${idx}" value="${esc(val)}" placeholder="${idx === 0 ? 'e.g., Client Site / Bank' : 'Next destination...'}" required />
            ${destinations.length > 1 ? `<button type="button" class="travel-stop-rm" data-rm-idx="${idx}" title="Remove stop" aria-label="Remove stop">&times;</button>` : ''}
          </div>
        `).join('');

        stopsMount.querySelectorAll('.tf-stop-input').forEach((inp) => {
          inp.addEventListener('input', () => {
            destinations[Number(inp.dataset.idx)] = inp.value;
            syncReturnBtn();
          });
        });
        stopsMount.querySelectorAll('.travel-stop-rm').forEach((btn) => {
          btn.addEventListener('click', () => {
            destinations.splice(Number(btn.dataset.rmIdx), 1);
            if (!destinations.length) destinations = [''];
            renderStops();
          });
        });

        if (focusLast) {
          const all = stopsMount.querySelectorAll('.tf-stop-input');
          all[all.length - 1]?.focus();
        }
        syncReturnBtn();
      };

      const updateCalc = () => {
        const totalKm = Number(kmInput.value || 0);
        if (!totalKm || totalKm <= 0) {
          preview.innerHTML = `<span class="text-muted">Fuel Allowance: enter total KMs &middot; Rate ₹${rate.toFixed(2)}/km</span>`;
          return;
        }
        const amt = Math.round(totalKm * rate * 100) / 100;
        preview.innerHTML = `<span class="text-muted">Fuel Allowance:</span> <strong>${totalKm.toFixed(1)} km</strong> &times; ₹${rate.toFixed(2)} = <strong class="text-strong">${fmtInr(amt)}</strong>`;
      };

      renderStops();
      updateCalc();

      fromIn.addEventListener('input', syncReturnBtn);
      kmInput.addEventListener('input', updateCalc);

      box.querySelector('#btn-tf-add-stop').addEventListener('click', () => {
        if (destinations.length >= 8) {
          toast('Maximum 8 stops per trip.', 'info');
          return;
        }
        destinations.push('');
        renderStops(true);
      });

      returnBtn.addEventListener('click', () => {
        const startVal = fromIn.value.trim();
        if (!startVal) return;
        const lastIdx = destinations.length - 1;
        if (destinations[lastIdx] && destinations[lastIdx].trim() !== '') {
          destinations.push(startVal);
        } else {
          destinations[lastIdx] = startVal;
        }
        renderStops();
      });

      // Saved route pills: fill From & Destinations ONLY (leave KMs blank)
      box.querySelectorAll('[data-fill-route]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const rt = savedRoutes.find((r) => String(r.id) === btn.dataset.fillRoute);
          if (!rt) return;
          fromIn.value = rt.from_location || '';
          destinations = splitDestinations(rt.to_location);
          if (rt.default_reason) box.querySelector('#tf-reason').value = rt.default_reason;
          kmInput.value = '';
          renderStops();
          updateCalc();
          kmInput.focus();
        });
      });

      box.querySelectorAll('[data-del-route]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          try {
            await api.del(`travel/routes/${btn.dataset.delRoute}`);
            btn.closest('.travel-route-chip-wrap')?.remove();
            toast('Saved route removed.', 'info');
          } catch (err) { toast(err.message, 'error'); }
        });
      });

      box.querySelector('#btn-tf-cancel').addEventListener('click', close);

      box.querySelector('#travel-entry-form').addEventListener('submit', async (ev) => {
        ev.preventDefault();
        const cleanStops = destinations.map((s) => s.trim()).filter(Boolean);
        if (!cleanStops.length) {
          toast('Enter at least one destination.', 'error');
          return;
        }
        const toJoined = cleanStops.join(' → ');
        if (toJoined.length > 160) {
          toast('Combined destinations are too long (max 160 characters). Use shorter stop names.', 'error');
          return;
        }
        const totalKm = Number(kmInput.value);
        const payload = {
          travel_date: box.querySelector('#tf-date').value,
          from_location: fromIn.value.trim(),
          to_location: toJoined,
          is_round_trip: false,
          one_way_km: totalKm,
          distance_km: totalKm,
          reason: box.querySelector('#tf-reason').value.trim(),
          remarks: box.querySelector('#tf-remarks').value.trim()
        };
        const userSel = box.querySelector('#tf-user');
        if (userSel) {
          if (!userSel.value) {
            toast('Please select an employee.', 'error');
            return;
          }
          payload.user_id = Number(userSel.value);
        }
        if (needsEditReason) {
          const editReason = (box.querySelector('#tf-edit-reason')?.value || '').trim();
          if (editReason.length < 3) {
            toast('Please provide a reason for editing (at least 3 characters).', 'error');
            return;
          }
          payload.edit_reason = editReason;
        }
        const saveRt = box.querySelector('#tf-save-route');
        if (saveRt && saveRt.checked) {
          payload.save_route = true;
          payload.route_label = `${payload.from_location} → ${toJoined}`;
        }

        const submitBtn = box.querySelector('#btn-tf-submit');
        submitBtn.disabled = true;
        try {
          const res = isEdit
            ? await api.put(`travel/${existing.id}`, payload)
            : await api.post('travel', payload);
          toast(res.message, 'success', isEdit ? 'Entry Updated' : 'Travel Logged');
          close();
          if (onDone) await onDone();
        } catch (err) {
          toast(err.message, 'error');
          submitBtn.disabled = false;
        }
      });
    }
  });
}

/**
 * Reusable Trip Detail Modal (opens on table row click or calendar agenda trip click)
 */
export function openTravelDetailModal({ entry, me, curYm = todayIstYmd().slice(0, 7), onEdit, onDelete }) {
  const isAdminOrDirector = ['ADMIN', 'DIRECTOR'].includes(me.role);
  const canEdit = isAdminOrDirector || (Number(entry.user_id) === Number(me.id) && String(entry.travel_date).slice(0, 7) === curYm);

  openModal({
    title: `Trip Details — ${fmtDate(entry.travel_date)}`,
    bodyHtml: `
      <div class="form-grid" style="gap:14px;">
        ${entry.full_name ? `
          <div class="flex-row" style="gap:10px;padding-bottom:10px;border-bottom:1px solid var(--divider);">
            ${avatarHtml(entry.full_name, entry.avatar_url || null, 'sm')}
            <div>
              <div class="text-strong" style="font-size:14.5px;">${esc(entry.full_name)}</div>
              <div class="text-muted" style="font-size:12px;">${esc(entry.department || '')}${entry.emp_code ? ` &middot; ${esc(entry.emp_code)}` : ''}</div>
            </div>
          </div>
        ` : ''}

        <div class="travel-detail-route">
          <div class="field-hint" style="margin-bottom:4px;">Route</div>
          <div class="travel-route-cell" style="font-size:14.5px;">${renderRouteChainHtml(entry.from_location, entry.to_location)}</div>
        </div>

        <div class="form-grid cols-2" style="gap:10px;">
          <div class="travel-detail-stat">
            <span class="field-hint">Total Distance</span>
            <strong class="num" style="font-size:17px;color:var(--text-primary);">${Number(entry.distance_km).toFixed(1)} km</strong>
          </div>
          <div class="travel-detail-stat">
            <span class="field-hint">Fuel Allowance</span>
            <strong class="num" style="font-size:17px;color:var(--text-primary);">${fmtInr(entry.amount_inr)}</strong>
            <span class="text-muted num" style="font-size:11.5px;">@ ₹${Number(entry.rate_per_km).toFixed(2)}/km</span>
          </div>
        </div>

        <div>
          <div class="field-hint" style="margin-bottom:3px;">Purpose of Travel</div>
          <div style="font-size:14px;color:var(--text-primary);">${esc(entry.reason || '—')}</div>
        </div>

        ${entry.remarks ? `
          <div>
            <div class="field-hint" style="margin-bottom:3px;">Remarks</div>
            <div style="font-size:13.5px;color:var(--text-body);">${esc(entry.remarks)}</div>
          </div>
        ` : ''}

        <div class="mono-id">
          Logged on ${fmtLoggedAt(entry.logged_at)}
        </div>

        ${entry.updated_at ? `
          <div class="callout callout-gold">
            <span class="callout-eyebrow">HR Edit Audit Record</span>
            <div class="callout-body">
              <strong>Edited${entry.updated_by_name ? ` by ${esc(entry.updated_by_name)}` : ''}</strong> on <span class="mono">${fmtLoggedAt(entry.updated_at)}</span>
              ${entry.last_edit_reason ? `<div style="margin-top:4px;">Reason: ${esc(entry.last_edit_reason)}</div>` : ''}
            </div>
          </div>
        ` : ''}

        <div class="flex-row" style="justify-content:flex-end;gap:8px;margin-top:4px;">
          <button type="button" class="btn btn-outline" id="btn-td-close">Close</button>
          ${canEdit ? `
            <button type="button" class="btn btn-outline" id="btn-td-edit">Edit</button>
            <button type="button" class="btn btn-danger" id="btn-td-del">Delete</button>
          ` : ''}
        </div>
      </div>
    `,
    onMount(box, close) {
      box.querySelector('#btn-td-close').addEventListener('click', close);
      box.querySelector('#btn-td-edit')?.addEventListener('click', () => {
        close();
        if (onEdit) onEdit(entry);
      });
      box.querySelector('#btn-td-del')?.addEventListener('click', () => {
        close();
        if (onDelete) onDelete(entry);
      });
    }
  });
}

function fmtDateSpan(startDate, endDate) {
  if (!startDate) return '—';
  if (!endDate || startDate === endDate) return fmtDate(startDate);
  return `${fmtDate(startDate)} – ${fmtDate(endDate)}`;
}

function calcInclusiveDays(startDate, endDate) {
  if (!startDate) return 0;
  const e = endDate || startDate;
  if (e < startDate) return 0;
  const [sy, sm, sd] = String(startDate).split('-').map(Number);
  const [ey, em, ed] = String(e).split('-').map(Number);
  return Math.round((Date.UTC(ey, (em || 1) - 1, ed || 1) - Date.UTC(sy, (sm || 1) - 1, sd || 1)) / 86400000) + 1;
}

/**
 * Reusable Delete Outstation Work Modal
 */
export async function openOutstationDeleteModal({ entry, me, onDone }) {
  const isAdminOrDirector = ['ADMIN', 'DIRECTOR'].includes(me.role);
  const isOtherUser = Number(entry.user_id) !== Number(me.id);
  const needsReason = isAdminOrDirector && isOtherUser;

  if (!needsReason) {
    const ok = await confirmModal({
      title: 'Delete Outstation Work Entry?',
      message: `Remove ${fmtDateSpan(entry.start_date, entry.end_date)} (${entry.location}, ${entry.days_count} ${entry.days_count === 1 ? 'day' : 'days'} · ${fmtInr(entry.amount_inr)})?`,
      confirmText: 'Delete Entry',
      cancelText: 'Keep',
      danger: true
    });
    if (!ok) return;
    try {
      const res = await api.del(`outstation/${entry.id}`);
      toast(res.message, 'success', 'Entry Deleted');
      if (onDone) await onDone();
    } catch (err) {
      toast(err.message, 'error');
    }
    return;
  }

  openModal({
    title: 'Delete Employee Outstation Entry',
    bodyHtml: `
      <form id="os-del-form" class="form-grid">
        <div class="callout callout-red">
          <span class="callout-eyebrow">Delete Audit Warning</span>
          <div class="callout-body">
            <strong>${esc(entry.full_name || 'Employee')}</strong> &middot; <span class="mono">${fmtDateSpan(entry.start_date, entry.end_date)}</span><br/>
            ${esc(entry.location)} &mdash; ${esc(entry.project_reason)} (<span class="mono">${entry.days_count} ${entry.days_count === 1 ? 'day' : 'days'} &middot; ${fmtInr(entry.amount_inr)}</span>)
          </div>
        </div>
        <div class="field">
          <label for="os-del-reason">Reason for Deleting <span style="color:var(--red-text);">*</span></label>
          <textarea id="os-del-reason" class="input" rows="3" minlength="3" placeholder="Explain why this outstation work log is being removed..." required></textarea>
          <span class="field-hint">Mandatory. Recorded in Audit Log and notified to the employee and HR.</span>
        </div>
        <div class="flex-row" style="justify-content:flex-end;gap:10px;margin-top:4px;">
          <button type="button" class="btn btn-outline" id="btn-osdel-cancel">Cancel</button>
          <button type="submit" class="btn btn-danger" id="btn-osdel-confirm">Delete Entry</button>
        </div>
      </form>
    `,
    onMount(box, close) {
      box.querySelector('#btn-osdel-cancel').addEventListener('click', close);
      box.querySelector('#os-del-reason').focus();
      box.querySelector('#os-del-form').addEventListener('submit', async (ev) => {
        ev.preventDefault();
        const reason = box.querySelector('#os-del-reason').value.trim();
        if (reason.length < 3) {
          toast('Please enter a reason (at least 3 characters).', 'error');
          return;
        }
        const btn = box.querySelector('#btn-osdel-confirm');
        btn.disabled = true;
        try {
          const res = await api.del(`outstation/${entry.id}`, { delete_reason: reason });
          toast(res.message, 'success', 'Entry Deleted');
          close();
          if (onDone) await onDone();
        } catch (err) {
          toast(err.message, 'error');
          btn.disabled = false;
        }
      });
    }
  });
}

/**
 * Reusable Add / Edit Outstation Work Modal (used by both #/travel and #/calendar)
 */
export function openOutstationEntryModal({
  existing = null,
  me,
  dailyRate = 400.0,
  curYm = todayIstYmd().slice(0, 7),
  defaultDate = todayIstYmd(),
  members = [],
  defaultUserId = '',
  onDone
}) {
  const isEdit = Boolean(existing);
  const isAdmin = me.role === 'ADMIN';
  const isAdminOrDirector = ['ADMIN', 'DIRECTOR'].includes(me.role);
  const isOtherUser = isEdit && Number(existing.user_id) !== Number(me.id);
  const needsEditReason = isEdit && isAdminOrDirector && isOtherUser;

  if (!isEdit && me.role === 'DIRECTOR') {
    toast('Directors do not log outstation entries.', 'info');
    return;
  }

  const rate = isEdit ? Number(existing.daily_rate) : Number(dailyRate || 400.0);
  const bounds = monthBounds(curYm);
  const initStart = isEdit ? existing.start_date : defaultDate;
  const initEnd = isEdit ? existing.end_date : defaultDate;

  openModal({
    title: isEdit ? 'Edit Outstation Work' : 'Log Outstation Work',
    bodyHtml: `
      <form id="os-entry-form" class="form-grid">
        ${isAdmin && !isEdit && members.length ? `
          <div class="field">
            <label for="os-user">Employee <span style="color:var(--red-text);">*</span></label>
            <select id="os-user" class="input" required>
              <option value="">Select Employee...</option>
              ${members.map((m) => `<option value="${m.id}" ${String(defaultUserId) === String(m.id) ? 'selected' : ''}>${esc(m.full_name)}${m.emp_code ? ` (${esc(m.emp_code)})` : ''}</option>`).join('')}
            </select>
          </div>
        ` : ''}

        <div class="form-row">
          <div class="field">
            <label for="os-start">From Date <span style="color:var(--red-text);">*</span></label>
            <input id="os-start" type="date" class="input num" value="${esc(initStart)}" ${!isAdminOrDirector ? `min="${bounds.min}" max="${bounds.max}"` : ''} required />
          </div>
          <div class="field">
            <label for="os-end">To Date <span style="color:var(--red-text);">*</span></label>
            <input id="os-end" type="date" class="input num" value="${esc(initEnd)}" ${!isAdminOrDirector ? `min="${bounds.min}" max="${bounds.max}"` : ''} required />
          </div>
        </div>
        <span class="field-hint" style="margin-top:-6px;">Leave To Date same as From Date for a 1-day trip. Cross-month trips should be logged per calendar month.</span>

        <div id="os-calc-banner" class="callout callout-gold" style="padding:10px 14px;">
          <div class="flex-between" style="gap:8px;flex-wrap:wrap;">
            <span class="text-strong" id="os-calc-days">1 day</span>
            <span class="mono text-strong" id="os-calc-amt" style="font-size:15px;">${fmtInr(rate)}</span>
          </div>
          <div class="text-muted" style="font-size:11.5px;margin-top:2px;">Fixed Outstation Allowance @ ₹${rate.toFixed(2)}/day</div>
        </div>

        <div class="field">
          <label for="os-location">Location <span style="color:var(--red-text);">*</span></label>
          <input id="os-location" type="text" class="input" value="${esc(existing?.location || '')}" placeholder="e.g., Los Angeles (Malibu Lab), Boston (MIT Robotics Lab), Bengaluru" required />
        </div>

        <div class="field">
          <label for="os-project">Project / Reason <span style="color:var(--red-text);">*</span></label>
          <input id="os-project" type="text" class="input" value="${esc(existing?.project_reason || '')}" placeholder="e.g., Client Expo Stall Installation & Handover" required />
        </div>

        <div class="field">
          <label for="os-remarks">Remarks <span class="text-muted" style="font-weight:400;">(Optional)</span></label>
          <textarea id="os-remarks" class="input" rows="2" placeholder="Additional site notes, client contact, etc.">${esc(existing?.remarks || '')}</textarea>
        </div>

        ${needsEditReason ? `
          <div class="field">
            <label for="os-edit-reason">Reason for Editing <span style="color:var(--red-text);">*</span></label>
            <textarea id="os-edit-reason" class="input" rows="2" minlength="3" placeholder="Explain why this employee's outstation log is being modified..." required></textarea>
            <span class="field-hint">Mandatory. Logged in Audit Log and notified to the employee and HR.</span>
          </div>
        ` : ''}

        <div class="flex-row" style="justify-content:flex-end;gap:10px;margin-top:4px;">
          <button type="button" class="btn btn-outline" id="btn-os-cancel">Cancel</button>
          <button type="submit" class="btn btn-gold" id="btn-os-save">${isEdit ? 'Save Changes' : 'Log Outstation'}</button>
        </div>
      </form>
    `,
    onMount(box, close) {
      const startEl = box.querySelector('#os-start');
      const endEl = box.querySelector('#os-end');
      const daysEl = box.querySelector('#os-calc-days');
      const amtEl = box.querySelector('#os-calc-amt');
      let endTouched = isEdit && initEnd !== initStart;

      const recalc = () => {
        const s = startEl.value;
        const e = endEl.value || s;
        if (!s || !e || e < s) {
          daysEl.textContent = 'Invalid date range';
          amtEl.textContent = '—';
          return;
        }
        if (s.slice(0, 7) !== e.slice(0, 7)) {
          daysEl.textContent = 'Must stay within 1 calendar month';
          amtEl.textContent = '—';
          return;
        }
        const d = calcInclusiveDays(s, e);
        daysEl.textContent = `${d} ${d === 1 ? 'day' : 'days'} (${fmtDateSpan(s, e)})`;
        amtEl.textContent = fmtInr(d * rate);
      };

      startEl.addEventListener('change', () => {
        if (!endTouched || !endEl.value || endEl.value < startEl.value) {
          endEl.value = startEl.value;
        }
        recalc();
      });
      endEl.addEventListener('change', () => {
        endTouched = true;
        recalc();
      });
      recalc();

      box.querySelector('#btn-os-cancel').addEventListener('click', close);
      box.querySelector('#os-entry-form').addEventListener('submit', async (ev) => {
        ev.preventDefault();
        const startDate = startEl.value;
        const endDate = endEl.value || startDate;
        const location = box.querySelector('#os-location').value.trim();
        const projectReason = box.querySelector('#os-project').value.trim();
        const remarks = box.querySelector('#os-remarks').value.trim();
        const editReason = needsEditReason ? box.querySelector('#os-edit-reason').value.trim() : '';

        if (!startDate || !endDate || endDate < startDate) {
          toast('Please select a valid From and To date.', 'error');
          return;
        }
        if (startDate.slice(0, 7) !== endDate.slice(0, 7)) {
          toast('Outstation trips crossing a month boundary should be logged per calendar month.', 'error');
          return;
        }
        if (location.length < 2) {
          toast('Please enter the Outstation Location.', 'error');
          return;
        }
        if (projectReason.length < 2) {
          toast('Please enter the Project / Reason.', 'error');
          return;
        }
        if (needsEditReason && editReason.length < 3) {
          toast('Please enter a reason for editing (at least 3 characters).', 'error');
          return;
        }

        const btn = box.querySelector('#btn-os-save');
        btn.disabled = true;
        try {
          const payload = {
            start_date: startDate,
            end_date: endDate,
            location,
            project_reason: projectReason,
            remarks
          };
          if (isAdmin && !isEdit) {
            const uid = box.querySelector('#os-user')?.value;
            if (!uid) {
              toast('Please select an employee.', 'error');
              btn.disabled = false;
              return;
            }
            payload.user_id = Number(uid);
          }
          if (needsEditReason) payload.edit_reason = editReason;

          const res = isEdit
            ? await api.put(`outstation/${existing.id}`, payload)
            : await api.post('outstation', payload);
          toast(res.message, res.leave_warning ? 'info' : 'success', isEdit ? 'Outstation Updated' : 'Outstation Logged');
          close();
          if (onDone) await onDone();
        } catch (err) {
          toast(err.message, 'error');
          btn.disabled = false;
        }
      });
    }
  });
}

/**
 * Reusable Outstation Work Detail Modal
 */
export function openOutstationDetailModal({ entry, me, curYm, onEdit, onDelete }) {
  const isAdminOrDirector = ['ADMIN', 'DIRECTOR'].includes(me.role);
  const canEdit = isAdminOrDirector || (Number(entry.user_id) === Number(me.id) && String(entry.start_date).slice(0, 7) === curYm);

  openModal({
    title: `Outstation Work — ${fmtDateSpan(entry.start_date, entry.end_date)}`,
    bodyHtml: `
      <div class="form-grid" style="gap:14px;">
        ${entry.full_name ? `
          <div class="flex-row" style="gap:10px;align-items:center;">
            ${avatarHtml(entry.full_name, entry.avatar_url || null, 'sm')}
            <div>
              <div class="text-strong" style="font-size:14.5px;">${esc(entry.full_name)}</div>
              <div class="text-muted" style="font-size:12px;">${esc(entry.department || '')}${entry.emp_code ? ` &middot; ${esc(entry.emp_code)}` : ''}</div>
            </div>
          </div>
        ` : ''}

        <div class="travel-detail-route">
          <div class="field-hint" style="margin-bottom:4px;">Location</div>
          <div class="text-strong" style="font-size:15px;">${esc(entry.location)}</div>
        </div>

        <div class="form-grid cols-2" style="gap:10px;">
          <div class="travel-detail-stat">
            <span class="field-hint">Duration</span>
            <strong class="num" style="font-size:17px;color:var(--text-primary);">${entry.days_count} ${entry.days_count === 1 ? 'day' : 'days'}</strong>
            <span class="text-muted mono" style="font-size:11.5px;">${fmtDateSpan(entry.start_date, entry.end_date)}</span>
          </div>
          <div class="travel-detail-stat">
            <span class="field-hint">Outstation Allowance</span>
            <strong class="num" style="font-size:17px;color:var(--text-primary);">${fmtInr(entry.amount_inr)}</strong>
            <span class="text-muted num" style="font-size:11.5px;">@ ₹${Number(entry.daily_rate).toFixed(2)}/day</span>
          </div>
        </div>

        <div>
          <div class="field-hint" style="margin-bottom:3px;">Project / Reason</div>
          <div style="font-size:14px;color:var(--text-primary);">${esc(entry.project_reason || '—')}</div>
        </div>

        ${entry.remarks ? `
          <div>
            <div class="field-hint" style="margin-bottom:3px;">Remarks</div>
            <div style="font-size:13.5px;color:var(--text-body);">${esc(entry.remarks)}</div>
          </div>
        ` : ''}

        <div class="mono-id">Logged on ${fmtLoggedAt(entry.logged_at)}</div>

        ${entry.updated_at ? `
          <div class="callout callout-gold">
            <span class="callout-eyebrow">HR Edit Audit Record</span>
            <div class="callout-body">
              <strong>Edited${entry.updated_by_name ? ` by ${esc(entry.updated_by_name)}` : ''}</strong> on <span class="mono">${fmtLoggedAt(entry.updated_at)}</span>
              ${entry.last_edit_reason ? `<div style="margin-top:4px;">Reason: ${esc(entry.last_edit_reason)}</div>` : ''}
            </div>
          </div>
        ` : ''}

        <div class="flex-row" style="justify-content:flex-end;gap:8px;margin-top:4px;">
          <button type="button" class="btn btn-outline" id="btn-osd-close">Close</button>
          ${canEdit ? `
            <button type="button" class="btn btn-outline" id="btn-osd-edit">Edit</button>
            <button type="button" class="btn btn-danger" id="btn-osd-del">Delete</button>
          ` : ''}
        </div>
      </div>
    `,
    onMount(box, close) {
      box.querySelector('#btn-osd-close').addEventListener('click', close);
      box.querySelector('#btn-osd-edit')?.addEventListener('click', () => {
        close();
        if (onEdit) onEdit(entry);
      });
      box.querySelector('#btn-osd-del')?.addEventListener('click', () => {
        close();
        if (onDelete) onDelete(entry);
      });
    }
  });
}

export async function renderTravel(container, state) {
  const me = state.user;
  const isAdmin = me.role === 'ADMIN';
  const isDirector = me.role === 'DIRECTOR';
  const isAdminOrDirector = isAdmin || isDirector;
  const todayYmd = todayIstYmd();
  const currentMonth = todayYmd.slice(0, 7);

  let activeTab = isAdminOrDirector ? 'register' : 'mine';
  let reportView = 'register'; // 'register' (Unified Travel Register) | 'monthly' (Monthly Payroll Report)
  let typeFilter = 'all';      // 'all' | 'fuel' | 'outstation' (Unified Register filter pills)
  let registerSort = 'date_desc'; // 'date_desc' | 'date_asc' | 'amount_desc'
  let reportMode = 'combined'; // 'combined' | 'fuel' | 'outstation' (Monthly Report pills)
  let reportSort = 'name';     // 'name' | 'amount'
  let selectedMonth = currentMonth;
  let searchQuery = '';
  let filterUserId = '';
  let filterDept = '';
  let mineData = null;
  let regData = null;
  let outMineData = null;
  let outRegData = null;

  async function loadAndRender() {
    container.innerHTML = `
      <div class="page-header" style="align-items:center;">
        <div>
          <h1 class="page-title">Travel &amp; Fuel Log</h1>
          <p class="page-subtitle">Loading travel register...</p>
        </div>
      </div>`;

    try {
      if (isAdminOrDirector) {
        const qs = new URLSearchParams({ month: selectedMonth });
        if (filterUserId) qs.set('user_id', filterUserId);
        if (filterDept) qs.set('department', filterDept);
        const [fReg, oReg] = await Promise.all([
          api.get(`travel/register?${qs.toString()}`),
          api.get(`outstation/register?${qs.toString()}`)
        ]);
        regData = fReg;
        outRegData = oReg;
        mineData = null;
        outMineData = null;
      } else {
        const [fMine, oMine] = await Promise.all([
          api.get(`travel/mine?month=${encodeURIComponent(selectedMonth)}`),
          api.get(`outstation/mine?month=${encodeURIComponent(selectedMonth)}`)
        ]);
        mineData = fMine;
        outMineData = oMine;
        const canViewTeam = Boolean(mineData.can_view_team || outMineData.can_view_team);
        if (!canViewTeam && activeTab === 'register') activeTab = 'mine';
        if (activeTab === 'register' && canViewTeam) {
          const qs = new URLSearchParams({ month: selectedMonth });
          if (filterUserId) qs.set('user_id', filterUserId);
          if (filterDept) qs.set('department', filterDept);
          const [fReg, oReg] = await Promise.all([
            api.get(`travel/register?${qs.toString()}`),
            api.get(`outstation/register?${qs.toString()}`)
          ]);
          regData = fReg;
          outRegData = oReg;
        } else {
          regData = null;
          outRegData = null;
        }
      }
    } catch (err) {
      container.innerHTML = `<div class="alert-box alert-danger">${esc(err.message)}</div>`;
      return;
    }

    const canViewTeam = !isAdminOrDirector && Boolean(mineData?.can_view_team || outMineData?.can_view_team);
    const activeRate = Number((activeTab === 'register' ? regData?.rate_per_km : mineData?.rate_per_km) ?? state.settings?.fuel_rate_per_km ?? 4.0);
    const activeOutRate = Number((activeTab === 'register' ? outRegData?.daily_rate : outMineData?.daily_rate) ?? state.settings?.outstation_daily_rate ?? 400.0);
    const curYm = (activeTab === 'register' ? regData?.current_month : mineData?.current_month) || currentMonth;
    const isPastOrFutureForEmp = !isAdminOrDirector && selectedMonth !== curYm;
    const isMonthlyReport = isAdminOrDirector && reportView === 'monthly';

    const rawFuel = activeTab === 'register' ? (regData?.entries || []) : (mineData?.entries || []);
    const rawOut = activeTab === 'register' ? (outRegData?.entries || []) : (outMineData?.entries || []);

    const members = regData?.members || outRegData?.members || [];
    const depts = [...new Set(members.map((m) => m.department).filter(Boolean))].sort();
    const empTotals = regData?.employee_totals || [];
    const outByEmp = outRegData?.by_employee || [];

    // Build Unified Register entries (Fuel + Outstation together)
    const allUnified = [
      ...rawFuel.map((e) => ({
        kind: 'fuel',
        uid: `fuel-${e.id}`,
        id: e.id,
        user_id: e.user_id,
        sort_date: e.travel_date,
        date_display: fmtDate(e.travel_date),
        full_name: e.full_name || me.full_name,
        emp_code: e.emp_code || '',
        department: e.department || '',
        avatar_url: e.avatar_url || null,
        amount_inr: Number(e.amount_inr || 0),
        distance_km: Number(e.distance_km || 0),
        days_count: 0,
        purpose: e.reason || '',
        remarks: e.remarks || '',
        logged_at: e.logged_at,
        updated_at: e.updated_at,
        last_edit_reason: e.last_edit_reason,
        raw: e
      })),
      ...rawOut.map((e) => ({
        kind: 'outstation',
        uid: `out-${e.id}`,
        id: e.id,
        user_id: e.user_id,
        sort_date: e.start_date,
        date_display: fmtDateSpan(e.start_date, e.end_date),
        full_name: e.full_name || me.full_name,
        emp_code: e.emp_code || '',
        department: e.department || '',
        avatar_url: e.avatar_url || null,
        amount_inr: Number(e.amount_inr || 0),
        distance_km: 0,
        days_count: Number(e.days_count || 0),
        purpose: e.project_reason || '',
        remarks: e.remarks || '',
        logged_at: e.logged_at,
        updated_at: e.updated_at,
        last_edit_reason: e.last_edit_reason,
        raw: e
      }))
    ];

    const q = searchQuery.trim().toLowerCase();
    const searchMatched = q
      ? allUnified.filter((u) => {
          const hay = u.kind === 'fuel'
            ? [u.full_name, u.emp_code, u.department, u.raw.from_location, u.raw.to_location, u.purpose, u.remarks, u.sort_date, 'fuel', '2-wheeler']
            : [u.full_name, u.emp_code, u.department, u.raw.location, u.purpose, u.remarks, u.raw.start_date, u.raw.end_date, 'outstation'];
          return hay.some((v) => String(v || '').toLowerCase().includes(q));
        })
      : allUnified;

    const fuelCount = searchMatched.filter((u) => u.kind === 'fuel').length;
    const outCount = searchMatched.filter((u) => u.kind === 'outstation').length;

    const unifiedEntries = searchMatched.filter((u) => {
      if (typeFilter === 'fuel') return u.kind === 'fuel';
      if (typeFilter === 'outstation') return u.kind === 'outstation';
      return true;
    });

    if (registerSort === 'date_asc') {
      unifiedEntries.sort((a, b) => a.sort_date.localeCompare(b.sort_date) || a.id - b.id);
    } else if (registerSort === 'amount_desc') {
      unifiedEntries.sort((a, b) => b.amount_inr - a.amount_inr || b.sort_date.localeCompare(a.sort_date));
    } else {
      unifiedEntries.sort((a, b) => b.sort_date.localeCompare(a.sort_date) || b.id - a.id);
    }

    const filteredFuelKm = Math.round(unifiedEntries.reduce((s, x) => s + x.distance_km, 0) * 100) / 100;
    const filteredOutDays = unifiedEntries.reduce((s, x) => s + x.days_count, 0);
    const filteredTotalAmt = Math.round(unifiedEntries.reduce((s, x) => s + x.amount_inr, 0) * 100) / 100;

    // Totals for KPI cards
    const regFuelTrips = Number(regData?.summary?.total_trips || 0);
    const regFuelKm = Number(regData?.summary?.total_km || 0);
    const regFuelAmt = Number(regData?.summary?.total_amount || 0);
    const regOutEntries = Number(outRegData?.totals?.entries || 0);
    const regOutDays = Number(outRegData?.totals?.total_days || 0);
    const regOutAmt = Number(outRegData?.totals?.total_amount || 0);
    const regGrandAmt = Math.round((regFuelAmt + regOutAmt) * 100) / 100;

    const mineFuelTrips = Number(mineData?.summary?.month_trips || 0);
    const mineFuelKm = Number(mineData?.summary?.month_km || 0);
    const mineFuelAmt = Number(mineData?.summary?.month_amount || 0);
    const mineOutEntries = Number(outMineData?.summary?.month_entries || 0);
    const mineOutDays = Number(outMineData?.summary?.month_days || 0);
    const mineOutAmt = Number(outMineData?.summary?.month_amount || 0);
    const mineGrandAmt = Math.round((mineFuelAmt + mineOutAmt) * 100) / 100;
    const mineYtdAmt = Math.round((Number(mineData?.summary?.ytd_amount || 0) + Number(outMineData?.summary?.ytd_amount || 0)) * 100) / 100;

    // Build person-wise Combined Monthly Payroll Report rows (HR Admin & Directors)
    let reportRows = [];
    if (isAdminOrDirector) {
      const mergedMap = new Map();
      const upsertRow = (uid, base) => {
        const key = String(uid);
        if (!mergedMap.has(key)) {
          const m = members.find((x) => String(x.id) === key);
          mergedMap.set(key, {
            user_id: Number(uid),
            full_name: base.full_name || m?.full_name || 'Employee',
            emp_code: base.emp_code || m?.emp_code || '',
            department: base.department || m?.department || '',
            designation: base.designation || m?.designation || '',
            avatar_url: base.avatar_url || m?.avatar_url || null,
            trips: 0,
            total_km: 0,
            fuel_amount: 0,
            out_entries: 0,
            out_days: 0,
            out_amount: 0,
            total_amount: 0
          });
        }
        return mergedMap.get(key);
      };

      empTotals.forEach((et) => {
        const r = upsertRow(et.user_id, et);
        r.trips = Number(et.trips || 0);
        r.total_km = Number(et.total_km || 0);
        r.fuel_amount = Number(et.total_amount || 0);
      });
      outByEmp.forEach((oe) => {
        if (Number(oe.entries || 0) <= 0 && !mergedMap.has(String(oe.user_id))) return;
        const r = upsertRow(oe.user_id, oe);
        r.out_entries = Number(oe.entries || 0);
        r.out_days = Number(oe.total_days || 0);
        r.out_amount = Number(oe.total_amount || 0);
      });

      const baseList = [...mergedMap.values()].map((r) => ({
        ...r,
        total_amount: Math.round((r.fuel_amount + r.out_amount) * 100) / 100
      })).filter((r) => {
        if (reportMode === 'fuel') return r.trips > 0;
        if (reportMode === 'outstation') return r.out_entries > 0;
        return r.trips > 0 || r.out_entries > 0;
      });

      reportRows = baseList.filter((r) => {
        if (filterDept && r.department !== filterDept) return false;
        if (q) {
          const hay = `${r.full_name} ${r.emp_code} ${r.department} ${r.designation}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });

      const amtForSort = (r) => (reportMode === 'fuel' ? r.fuel_amount : reportMode === 'outstation' ? r.out_amount : r.total_amount);
      if (reportSort === 'amount') {
        reportRows.sort((a, b) => amtForSort(b) - amtForSort(a) || a.full_name.localeCompare(b.full_name));
      } else {
        reportRows.sort((a, b) => a.full_name.localeCompare(b.full_name));
      }
    }
    const reportTotTrips = reportRows.reduce((s, r) => s + r.trips, 0);
    const reportTotKm = Math.round(reportRows.reduce((s, r) => s + r.total_km, 0) * 100) / 100;
    const reportTotFuelAmt = Math.round(reportRows.reduce((s, r) => s + r.fuel_amount, 0) * 100) / 100;
    const reportTotOutEntries = reportRows.reduce((s, r) => s + r.out_entries, 0);
    const reportTotOutDays = reportRows.reduce((s, r) => s + r.out_days, 0);
    const reportTotOutAmt = Math.round(reportRows.reduce((s, r) => s + r.out_amount, 0) * 100) / 100;
    const reportTotAmt = Math.round((reportMode === 'fuel' ? reportTotFuelAmt : reportMode === 'outstation' ? reportTotOutAmt : (reportTotFuelAmt + reportTotOutAmt)) * 100) / 100;
    const combinedEmpCount = isAdminOrDirector
      ? new Set([
          ...empTotals.filter((x) => Number(x.trips || 0) > 0).map((x) => String(x.user_id)),
          ...outByEmp.filter((x) => Number(x.entries || 0) > 0).map((x) => String(x.user_id))
        ]).size
      : 0;

    // Unified 4 KPI Cards (shown on BOTH Travel Register AND Monthly Report!)
    const kpiHtml = isMonthlyReport
      ? `
        <div class="grid-4" style="margin-bottom:18px;">
          <div class="kpi-card">
            <div class="kpi-head">
              <span class="kpi-label">Employees (${esc(monthLabel(selectedMonth))})</span>
              <span class="kpi-icon">${icons.kpiUsers}</span>
            </div>
            <span class="kpi-value num">${reportRows.length}</span>
            <span class="kpi-meta">${reportTotTrips} fuel &middot; ${reportTotOutEntries} outstation</span>
          </div>
          <div class="kpi-card">
            <div class="kpi-head">
              <span class="kpi-label">2-Wheeler Fuel</span>
              <span class="kpi-icon">${icons.kpiFuel}</span>
            </div>
            <span class="kpi-value num">${fmtInr(reportTotFuelAmt)}</span>
            <span class="kpi-meta num">${fmtKm(reportTotKm)} @ ₹${activeRate.toFixed(2)}/km</span>
          </div>
          <div class="kpi-card">
            <div class="kpi-head">
              <span class="kpi-label">Outstation Work</span>
              <span class="kpi-icon">${icons.kpiCalendar}</span>
            </div>
            <span class="kpi-value num">${fmtInr(reportTotOutAmt)}</span>
            <span class="kpi-meta num">${reportTotOutDays} ${reportTotOutDays === 1 ? 'day' : 'days'} @ ₹${activeOutRate.toFixed(0)}/day</span>
          </div>
          <div class="kpi-card highlight">
            <div class="kpi-head">
              <span class="kpi-label">Total Payable</span>
              <span class="kpi-icon">${icons.kpiRupee}</span>
            </div>
            <span class="kpi-value num">${fmtInr(reportTotAmt)}</span>
            <span class="kpi-meta">${esc(monthLabel(selectedMonth))} payroll total</span>
          </div>
        </div>
      `
      : (activeTab === 'register'
        ? `
          <div class="grid-4" style="margin-bottom:18px;">
            <div class="kpi-card">
              <div class="kpi-head">
                <span class="kpi-label">Entries (${esc(monthLabel(selectedMonth))})</span>
                <span class="kpi-icon">${icons.kpiRoute}</span>
              </div>
              <span class="kpi-value num">${regFuelTrips + regOutEntries}</span>
              <span class="kpi-meta num">${regFuelTrips} fuel &middot; ${regOutEntries} outstation</span>
            </div>
            <div class="kpi-card">
              <div class="kpi-head">
                <span class="kpi-label">2-Wheeler Fuel</span>
                <span class="kpi-icon">${icons.kpiFuel}</span>
              </div>
              <span class="kpi-value num">${fmtInr(regFuelAmt)}</span>
              <span class="kpi-meta num">${fmtKm(regFuelKm)} @ ₹${activeRate.toFixed(2)}/km</span>
            </div>
            <div class="kpi-card">
              <div class="kpi-head">
                <span class="kpi-label">Outstation Work</span>
                <span class="kpi-icon">${icons.kpiCalendar}</span>
              </div>
              <span class="kpi-value num">${fmtInr(regOutAmt)}</span>
              <span class="kpi-meta num">${regOutDays} ${regOutDays === 1 ? 'day' : 'days'} @ ₹${activeOutRate.toFixed(0)}/day</span>
            </div>
            <div class="kpi-card highlight">
              <div class="kpi-head">
                <span class="kpi-label">Total Payable</span>
                <span class="kpi-icon">${icons.kpiRupee}</span>
              </div>
              <span class="kpi-value num">${fmtInr(regGrandAmt)}</span>
              <span class="kpi-meta">${combinedEmpCount} staff logged</span>
            </div>
          </div>
        `
        : `
          <div class="grid-4" style="margin-bottom:18px;">
            <div class="kpi-card">
              <div class="kpi-head">
                <span class="kpi-label">Entries (${esc(monthLabel(selectedMonth))})</span>
                <span class="kpi-icon">${icons.kpiRoute}</span>
              </div>
              <span class="kpi-value num">${mineFuelTrips + mineOutEntries}</span>
              <span class="kpi-meta num">${mineFuelTrips} fuel &middot; ${mineOutEntries} outstation</span>
            </div>
            <div class="kpi-card">
              <div class="kpi-head">
                <span class="kpi-label">2-Wheeler Fuel</span>
                <span class="kpi-icon">${icons.kpiFuel}</span>
              </div>
              <span class="kpi-value num">${fmtInr(mineFuelAmt)}</span>
              <span class="kpi-meta num">${fmtKm(mineFuelKm)} @ ₹${activeRate.toFixed(2)}/km</span>
            </div>
            <div class="kpi-card">
              <div class="kpi-head">
                <span class="kpi-label">Outstation Work</span>
                <span class="kpi-icon">${icons.kpiCalendar}</span>
              </div>
              <span class="kpi-value num">${fmtInr(mineOutAmt)}</span>
              <span class="kpi-meta num">${mineOutDays} ${mineOutDays === 1 ? 'day' : 'days'} @ ₹${activeOutRate.toFixed(0)}/day</span>
            </div>
            <div class="kpi-card highlight">
              <div class="kpi-head">
                <span class="kpi-label">Total Allowance</span>
                <span class="kpi-icon">${icons.kpiRupee}</span>
              </div>
              <span class="kpi-value num">${fmtInr(mineGrandAmt)}</span>
              <span class="kpi-meta num">YTD (${esc(selectedMonth.slice(0, 4))}): ${fmtInr(mineYtdAmt)}</span>
            </div>
          </div>
        `);

    const canAddInCurrentView = isAdmin || (!isDirector && selectedMonth === curYm);
    const activeEmpObj = filterUserId ? members.find((m) => String(m.id) === String(filterUserId)) : null;

    container.innerHTML = `
      <div class="page-header no-print" style="align-items:center;">
        <div>
          <h1 class="page-title">Travel &amp; Fuel Log</h1>
        </div>
        <div class="flex-row" style="gap:8px;flex-wrap:wrap;">
          ${isMonthlyReport ? `
            <button type="button" class="btn btn-outline btn-sm" id="btn-print-travel-report" ${reportRows.length ? '' : 'disabled'}>
              ${icons.printer}
              <span>Print / PDF</span>
            </button>
            <button type="button" class="btn btn-gold btn-sm" id="btn-export-payroll-csv" ${reportRows.length ? '' : 'disabled'}>
              ${icons.download}
              <span>Export Payroll CSV</span>
            </button>
          ` : `
            <button type="button" class="btn btn-outline btn-sm" id="btn-export-travel-csv" ${unifiedEntries.length ? '' : 'disabled'}>
              ${icons.download}
              <span>Export CSV</span>
            </button>
            ${canAddInCurrentView ? `
              <button type="button" class="btn btn-outline" id="btn-new-outstation">+ Log Outstation Work</button>
              <button type="button" class="btn btn-gold" id="btn-new-travel">+ Log Travel</button>
            ` : ''}
          `}
        </div>
      </div>

      ${kpiHtml}

      ${isAdminOrDirector ? `
        <div class="tabs-row no-print" style="margin-bottom:16px;">
          <div class="tabs" style="margin-bottom:0;">
            <button type="button" class="tab-btn ${reportView === 'register' ? 'active' : ''}" data-report-view="register">
              <span>Travel Register</span>
              <span class="tab-count num">${regFuelTrips + regOutEntries}</span>
            </button>
            <button type="button" class="tab-btn ${reportView === 'monthly' ? 'active' : ''}" data-report-view="monthly">
              <span>Monthly Report</span>
              <span class="tab-count num">${combinedEmpCount}</span>
            </button>
          </div>
        </div>
      ` : (canViewTeam ? `
        <div class="tabs-row no-print" style="margin-bottom:16px;">
          <div class="tabs" style="margin-bottom:0;">
            <button type="button" class="tab-btn ${activeTab === 'mine' ? 'active' : ''}" data-travel-tab="mine">
              <span>My Travel Log</span>
              <span class="tab-count num">${mineFuelTrips + mineOutEntries}</span>
            </button>
            <button type="button" class="tab-btn ${activeTab === 'register' ? 'active' : ''}" data-travel-tab="register">
              <span>Team Register</span>
              ${activeTab === 'register' ? `<span class="tab-count num">${regFuelTrips + regOutEntries}</span>` : ''}
            </button>
          </div>
        </div>
      ` : '')}

      ${isMonthlyReport ? `
        <div class="card">
          <div class="flex-row no-print" style="margin-bottom:12px;gap:10px;flex-wrap:wrap;align-items:center;">
            <div class="travel-month-nav">
              <button type="button" class="cal-nav-arrow" id="btn-tr-prev" title="Previous Month" aria-label="Previous Month">&lsaquo;</button>
              <span class="travel-month-label mono">${esc(monthLabel(selectedMonth))}</span>
              <button type="button" class="cal-nav-arrow" id="btn-tr-next" title="Next Month" aria-label="Next Month">&rsaquo;</button>
              ${selectedMonth !== curYm ? `<button type="button" class="btn btn-outline btn-sm" id="btn-tr-today" style="margin-left:4px;">This Month</button>` : ''}
            </div>
            <input type="search" class="input" id="tr-search" placeholder="Search employee, emp no., dept..." value="${esc(searchQuery)}" style="flex:1;min-width:170px;" />
            <select class="input" id="tr-filter-dept" style="width:auto;min-width:145px;" data-icon='${icons.building}'>
              <option value="">All Departments</option>
              ${depts.map((d) => `<option value="${esc(d)}" ${filterDept === d ? 'selected' : ''}>${esc(d)}</option>`).join('')}
            </select>
            <select class="input" id="tr-report-sort" style="width:auto;min-width:145px;" aria-label="Sort report">
              <option value="name" ${reportSort === 'name' ? 'selected' : ''}>Sort: Name (A–Z)</option>
              <option value="amount" ${reportSort === 'amount' ? 'selected' : ''}>Sort: Highest ₹</option>
            </select>
          </div>

          <div class="tr-filter-pills no-print" style="margin-bottom:14px;">
            <button type="button" class="tr-pill-btn is-all ${reportMode === 'combined' ? 'active' : ''}" data-report-mode="combined">
              <span>Combined</span>
            </button>
            <button type="button" class="tr-pill-btn is-fuel ${reportMode === 'fuel' ? 'active' : ''}" data-report-mode="fuel">
              <span class="tr-pill-dot"></span>
              <span>Fuel Only</span>
            </button>
            <button type="button" class="tr-pill-btn is-outstation ${reportMode === 'outstation' ? 'active' : ''}" data-report-mode="outstation">
              <span class="tr-pill-dot"></span>
              <span>Outstation Only</span>
            </button>
          </div>

          ${reportRows.length ? `
            <div class="desktop-table travel-desktop-table">
              <div class="table-wrap">
                <table class="data-table people-table">
                  <thead>
                    <tr>
                      <th style="width:52px;white-space:nowrap;">Sr.</th>
                      <th>Employee</th>
                      ${reportMode !== 'outstation' ? '<th style="text-align:right;white-space:nowrap;">Fuel KMs</th><th style="text-align:right;white-space:nowrap;">Fuel Due</th>' : ''}
                      ${reportMode !== 'fuel' ? '<th style="text-align:right;white-space:nowrap;">Outstation</th><th style="text-align:right;white-space:nowrap;">Outstation Due</th>' : ''}
                      ${reportMode === 'combined' ? '<th style="text-align:right;white-space:nowrap;">Total Payable</th>' : ''}
                    </tr>
                  </thead>
                  <tbody>
                    ${reportRows.map((r, i) => `
                      <tr class="clickable-row" data-rep-uid="${r.user_id}" title="Click to view ${esc(r.full_name)}'s combined Fuel & Outstation entries" style="cursor:pointer;">
                        <td class="mono-index">${String(i + 1).padStart(2, '0')}</td>
                        <td>
                          <div class="flex-row" style="gap:8px;flex-wrap:nowrap;">
                            ${avatarHtml(r.full_name, r.avatar_url, 'xs')}
                            <span class="text-strong" style="white-space:nowrap;">${esc(r.full_name)}</span>
                          </div>
                        </td>
                        ${reportMode !== 'outstation' ? `
                          <td class="mono" style="text-align:right;white-space:nowrap;">${r.total_km > 0 ? `${r.total_km.toFixed(1)} km` : '—'}</td>
                          <td class="mono ${reportMode === 'fuel' ? 'text-strong' : ''}" style="text-align:right;white-space:nowrap;${reportMode === 'fuel' ? 'font-weight:700;color:var(--accent-text);' : ''}">${r.fuel_amount > 0 ? fmtInr(r.fuel_amount) : '—'}</td>
                        ` : ''}
                        ${reportMode !== 'fuel' ? `
                          <td class="mono" style="text-align:right;white-space:nowrap;">${r.out_days > 0 ? `${r.out_days} ${r.out_days === 1 ? 'day' : 'days'}` : '—'}</td>
                          <td class="mono ${reportMode === 'outstation' ? 'text-strong' : ''}" style="text-align:right;white-space:nowrap;${reportMode === 'outstation' ? 'font-weight:700;color:var(--accent-text);' : ''}">${r.out_amount > 0 ? fmtInr(r.out_amount) : '—'}</td>
                        ` : ''}
                        ${reportMode === 'combined' ? `
                          <td class="mono text-strong" style="text-align:right;white-space:nowrap;font-weight:700;color:var(--accent-text);">${fmtInr(r.total_amount)}</td>
                        ` : ''}
                      </tr>
                    `).join('')}
                  </tbody>
                  <tfoot>
                    <tr style="background:var(--glass-bg-subtle);font-weight:700;">
                      <td colspan="2" class="mono-eyebrow" style="color:var(--text-primary);">Grand Total (${reportRows.length} ${reportRows.length === 1 ? 'Employee' : 'Employees'})</td>
                      ${reportMode !== 'outstation' ? `
                        <td class="mono text-strong" style="text-align:right;white-space:nowrap;">${reportTotKm.toFixed(1)} km</td>
                        <td class="mono" style="text-align:right;white-space:nowrap;${reportMode === 'fuel' ? 'color:var(--accent-text);font-size:13.5px;' : ''}">${fmtInr(reportTotFuelAmt)}</td>
                      ` : ''}
                      ${reportMode !== 'fuel' ? `
                        <td class="mono text-strong" style="text-align:right;white-space:nowrap;">${reportTotOutDays} ${reportTotOutDays === 1 ? 'day' : 'days'}</td>
                        <td class="mono" style="text-align:right;white-space:nowrap;${reportMode === 'outstation' ? 'color:var(--accent-text);font-size:13.5px;' : ''}">${fmtInr(reportTotOutAmt)}</td>
                      ` : ''}
                      ${reportMode === 'combined' ? `
                        <td class="mono" style="text-align:right;white-space:nowrap;color:var(--accent-text);font-size:13.5px;">${fmtInr(reportTotAmt)}</td>
                      ` : ''}
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>

            <div class="mobile-cards travel-mobile-list">
              ${reportRows.map((r) => {
                const dispAmt = reportMode === 'fuel' ? r.fuel_amount : reportMode === 'outstation' ? r.out_amount : r.total_amount;
                const subParts = [];
                if (reportMode !== 'outstation' && r.total_km > 0) subParts.push(`Fuel: ${r.total_km.toFixed(1)} km (${fmtInr(r.fuel_amount)})`);
                if (reportMode !== 'fuel' && r.out_days > 0) subParts.push(`Outstation: ${r.out_days}d (${fmtInr(r.out_amount)})`);
                return `
                  <div class="travel-mob-card" data-rep-uid="${r.user_id}" style="cursor:pointer;">
                    <div class="flex-between" style="gap:8px;">
                      <div class="flex-row" style="gap:8px;min-width:0;">
                        ${avatarHtml(r.full_name, r.avatar_url, 'xs')}
                        <div style="min-width:0;">
                          <div class="text-strong" style="font-size:13.5px;">${esc(r.full_name)}</div>
                          <div class="mono-id" style="margin-top:2px;">${subParts.join(' · ') || '—'}</div>
                        </div>
                      </div>
                      <div style="text-align:right;flex-shrink:0;">
                        <div class="mono text-strong" style="font-size:14px;font-weight:700;color:var(--accent-text);">${fmtInr(dispAmt)}</div>
                      </div>
                    </div>
                  </div>
                `;
              }).join('')}
              <div class="travel-mob-total">
                <span>Grand Total (${reportRows.length})</span>
                <span class="mono">${fmtInr(reportTotAmt)}</span>
              </div>
            </div>
          ` : `
            <div class="empty-state">
              <p style="margin:0;">No employee travel totals recorded for <strong>${esc(monthLabel(selectedMonth))}</strong>.</p>
            </div>
          `}
        </div>
      ` : `
        <div class="card">
          ${activeEmpObj ? `
            <div class="flex-between no-print" style="margin-bottom:12px;padding:10px 14px;border-radius:12px;background:var(--glass-bg-subtle);border:1px solid var(--glass-border);gap:10px;flex-wrap:wrap;">
              <div class="flex-row" style="gap:9px;">
                ${avatarHtml(activeEmpObj.full_name, activeEmpObj.avatar_url, 'xs')}
                <div>
                  <span class="text-strong" style="font-size:13.5px;">${esc(activeEmpObj.full_name)}</span>
                  <span class="text-muted" style="font-size:12px;margin-left:6px;">Combined Fuel &amp; Outstation Report (${esc(monthLabel(selectedMonth))})</span>
                </div>
              </div>
              <div class="flex-row" style="gap:8px;">
                <button type="button" class="btn btn-outline btn-sm" id="btn-back-to-monthly">&larr; Monthly Report</button>
                <button type="button" class="btn btn-outline btn-sm" id="btn-clear-emp-filter">Show All Staff</button>
              </div>
            </div>
          ` : ''}

          <div class="flex-row" style="margin-bottom:12px;gap:10px;flex-wrap:wrap;align-items:center;">
            <div class="travel-month-nav">
              <button type="button" class="cal-nav-arrow" id="btn-tr-prev" title="Previous Month" aria-label="Previous Month">&lsaquo;</button>
              <span class="travel-month-label num">${esc(monthLabel(selectedMonth))}</span>
              <button type="button" class="cal-nav-arrow" id="btn-tr-next" title="Next Month" aria-label="Next Month">&rsaquo;</button>
              ${selectedMonth !== curYm ? `<button type="button" class="btn btn-outline btn-sm" id="btn-tr-today" style="margin-left:4px;">This Month</button>` : ''}
            </div>
            <input type="search" class="input" id="tr-search" placeholder="Search route, location, project, employee..." value="${esc(searchQuery)}" style="flex:1;min-width:190px;" />
            ${activeTab === 'register' ? `
              <select class="input" id="tr-filter-user" style="width:auto;min-width:160px;" data-icon='${icons.user}'>
                <option value="">All Employees</option>
                ${members.map((m) => `<option value="${m.id}" ${String(filterUserId) === String(m.id) ? 'selected' : ''}>${esc(m.full_name)}${m.emp_code ? ` (${esc(m.emp_code)})` : ''}</option>`).join('')}
              </select>
              <select class="input" id="tr-filter-dept" style="width:auto;min-width:145px;" data-icon='${icons.building}'>
                <option value="">All Departments</option>
                ${depts.map((d) => `<option value="${esc(d)}" ${filterDept === d ? 'selected' : ''}>${esc(d)}</option>`).join('')}
              </select>
            ` : ''}
            <select class="input" id="tr-reg-sort" style="width:auto;min-width:145px;" aria-label="Sort entries">
              <option value="date_desc" ${registerSort === 'date_desc' ? 'selected' : ''}>Sort: Newest Date</option>
              <option value="date_asc" ${registerSort === 'date_asc' ? 'selected' : ''}>Sort: Oldest Date</option>
              <option value="amount_desc" ${registerSort === 'amount_desc' ? 'selected' : ''}>Sort: Highest ₹</option>
            </select>
            <button type="button" class="btn btn-outline btn-sm" id="btn-tr-reset" title="Reset filters">
              <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" style="margin-right:4px;"><polyline points="1 4 1 10 7 10"/><path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10"/></svg>
              Reset
            </button>
          </div>

          <div class="tr-filter-pills" style="margin-bottom:14px;">
            <button type="button" class="tr-pill-btn is-all ${typeFilter === 'all' ? 'active' : ''}" data-type-filter="all">
              <span>All</span>
              <span class="tr-pill-cnt num">${searchMatched.length}</span>
            </button>
            <button type="button" class="tr-pill-btn is-fuel ${typeFilter === 'fuel' ? 'active' : ''}" data-type-filter="fuel">
              <span class="tr-pill-dot"></span>
              <span>2-Wheeler Fuel</span>
              <span class="tr-pill-cnt num">${fuelCount}</span>
            </button>
            <button type="button" class="tr-pill-btn is-outstation ${typeFilter === 'outstation' ? 'active' : ''}" data-type-filter="outstation">
              <span class="tr-pill-dot"></span>
              <span>Outstation Work</span>
              <span class="tr-pill-cnt num">${outCount}</span>
            </button>
          </div>

          ${isPastOrFutureForEmp ? `
            <div class="callout callout-gold" style="margin-bottom:14px;">
              <span class="callout-eyebrow">Month Locked &middot; Read-Only</span>
              <div class="callout-body">
                Employees can only add, edit, or delete entries for the current month (<strong>${esc(monthLabel(curYm))}</strong>). Contact HR Admin or Director for other months.
              </div>
            </div>
          ` : ''}

          ${unifiedEntries.length ? `
            <div class="desktop-table travel-desktop-table">
              <div class="table-wrap">
                <table class="data-table people-table travel-table">
                  <thead>
                    <tr>
                      <th style="width:52px;white-space:nowrap;">Sr.</th>
                      <th>Date</th>
                      <th>Type</th>
                      ${activeTab === 'register' ? '<th>Employee</th>' : ''}
                      <th>Route / Location</th>
                      <th style="text-align:right;white-space:nowrap;">KMs / Days</th>
                      <th style="text-align:right;">Amount</th>
                      <th>Purpose / Project</th>
                      <th style="text-align:right;width:84px;">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${unifiedEntries.map((u, idx) => {
                      const canEdit = isAdminOrDirector || (Number(u.user_id) === Number(me.id) && String(u.sort_date).slice(0, 7) === curYm);
                      const isFuel = u.kind === 'fuel';
                      return `
                        <tr class="tr-row" data-uni-kind="${u.kind}" data-uni-id="${u.id}" style="cursor:pointer;" title="Click to view details">
                          <td class="mono-index">${String(idx + 1).padStart(2, '0')}</td>
                          <td class="mono text-strong" style="white-space:nowrap;font-size:12.5px;">${u.date_display}</td>
                          <td style="white-space:nowrap;">
                            ${isFuel
                              ? '<span class="badge badge-blue-soft">Fuel</span>'
                              : '<span class="badge badge-purple-soft">Outstation</span>'}
                          </td>
                          ${activeTab === 'register' ? `
                            <td>
                              <div class="flex-row" style="gap:8px;flex-wrap:nowrap;">
                                ${avatarHtml(u.full_name, u.avatar_url || null, 'sm')}
                                <div style="min-width:0;">
                                  <div class="text-strong" style="white-space:nowrap;">${esc(u.full_name)}</div>
                                  <div class="text-muted" style="font-size:11.5px;white-space:nowrap;">${esc(u.department || '')}${u.emp_code ? ` &middot; <span class="mono-id">${esc(u.emp_code)}</span>` : ''}</div>
                                </div>
                              </div>
                            </td>
                          ` : ''}
                          <td>
                            ${isFuel
                              ? `<div class="travel-route-cell">${renderRouteChainHtml(u.raw.from_location, u.raw.to_location)}</div>`
                              : `<div class="text-strong">${esc(u.raw.location)}</div>${u.remarks ? `<div class="text-muted" style="font-size:11.5px;max-width:200px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(u.remarks)}</div>` : ''}`}
                          </td>
                          <td class="mono text-strong" style="text-align:right;white-space:nowrap;font-size:12.5px;">
                            ${isFuel ? `${u.distance_km.toFixed(1)} km` : `${u.days_count} ${u.days_count === 1 ? 'day' : 'days'}`}
                          </td>
                          <td class="mono text-strong" style="text-align:right;white-space:nowrap;font-size:12.5px;">${fmtInr(u.amount_inr)}</td>
                          <td style="max-width:220px;">
                            <div class="travel-purpose-cell">${esc(u.purpose)}</div>
                            ${u.updated_at ? `<span class="badge badge-gold-soft" style="padding:1px 6px;font-size:10px;margin-top:2px;" title="${esc(u.last_edit_reason ? `Edited: ${u.last_edit_reason}` : `Edited ${fmtDate(u.updated_at)}`)}">Edited</span>` : ''}
                          </td>
                          <td style="text-align:right;white-space:nowrap;">
                            ${canEdit ? `
                              <div class="tr-row-actions">
                                <button type="button" class="tr-icon-btn" data-uni-edit="${u.uid}" title="Edit entry" aria-label="Edit entry">${icons.edit}</button>
                                <button type="button" class="tr-icon-btn is-danger" data-uni-del="${u.uid}" title="Delete entry" aria-label="Delete entry">${icons.trash}</button>
                              </div>
                            ` : `<span class="badge badge-neutral" style="font-size:10.5px;">Locked</span>`}
                          </td>
                        </tr>
                      `;
                    }).join('')}
                  </tbody>
                  <tfoot>
                    <tr class="travel-total-row">
                      <td colspan="${activeTab === 'register' ? 5 : 4}" class="text-strong">Total (${unifiedEntries.length} ${unifiedEntries.length === 1 ? 'entry' : 'entries'})</td>
                      <td class="num text-strong" style="text-align:right;white-space:nowrap;">
                        ${[filteredFuelKm > 0 ? `${filteredFuelKm.toFixed(1)} km` : '', filteredOutDays > 0 ? `${filteredOutDays}d` : ''].filter(Boolean).join(' · ') || '—'}
                      </td>
                      <td class="num text-strong" style="text-align:right;">${fmtInr(filteredTotalAmt)}</td>
                      <td colspan="2"></td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>

            <div class="travel-mobile-list">
              ${unifiedEntries.map((u) => {
                const canEdit = isAdminOrDirector || (Number(u.user_id) === Number(me.id) && String(u.sort_date).slice(0, 7) === curYm);
                const tp = tileParts(u.sort_date);
                const isFuel = u.kind === 'fuel';
                return `
                  <div class="travel-mob-card" data-uni-kind="${u.kind}" data-uni-id="${u.id}" style="cursor:pointer;">
                    <div class="travel-mob-top">
                      <div class="req-date-tile" style="width:54px;height:54px;border-radius:13px;">
                        <span class="req-date-mon">${esc(tp.mon)}</span>
                        <span class="req-date-day num" style="font-size:17px;">${esc(tp.day)}</span>
                      </div>
                      <div style="flex:1;min-width:0;">
                        <div class="travel-mob-route">
                          ${isFuel ? renderRouteChainHtml(u.raw.from_location, u.raw.to_location) : `<span class="text-strong">${esc(u.raw.location)}</span>`}
                        </div>
                        <div class="flex-row" style="gap:6px;margin-top:4px;flex-wrap:wrap;">
                          ${isFuel
                            ? `<span class="badge badge-blue-soft num">Fuel &middot; ${u.distance_km.toFixed(1)} km</span>`
                            : `<span class="badge badge-purple-soft num">Outstation &middot; ${u.days_count} ${u.days_count === 1 ? 'day' : 'days'}</span>`}
                          ${activeTab === 'register' ? `<span class="text-muted" style="font-size:12px;">${esc(u.full_name)}</span>` : ''}
                          ${u.updated_at ? `<span class="badge badge-gold-soft" style="padding:1px 6px;font-size:10px;">Edited</span>` : ''}
                        </div>
                      </div>
                      <div style="text-align:right;flex-shrink:0;">
                        <div class="text-strong num" style="font-size:15px;">${fmtInr(u.amount_inr)}</div>
                        <div class="text-muted num" style="font-size:11px;">${isFuel ? `₹${Number(u.raw.rate_per_km).toFixed(2)}/km` : `₹${Number(u.raw.daily_rate).toFixed(0)}/day`}</div>
                      </div>
                    </div>
                    <div style="font-size:13px;color:var(--text-body);">${esc(u.purpose)}</div>
                    <div class="flex-between" style="padding-top:8px;border-top:1px solid var(--divider);gap:8px;">
                      <span class="text-muted num" style="font-size:11.5px;">Logged ${fmtLoggedAt(u.logged_at)}</span>
                      ${canEdit ? `
                        <div class="tr-row-actions">
                          <button type="button" class="tr-icon-btn" data-uni-edit="${u.uid}" title="Edit entry" aria-label="Edit entry">${icons.edit}</button>
                          <button type="button" class="tr-icon-btn is-danger" data-uni-del="${u.uid}" title="Delete entry" aria-label="Delete entry">${icons.trash}</button>
                        </div>
                      ` : `<span class="badge badge-neutral" style="font-size:10.5px;">Locked</span>`}
                    </div>
                  </div>
                `;
              }).join('')}
              <div class="travel-mob-total">
                <span>Total (${unifiedEntries.length} ${unifiedEntries.length === 1 ? 'entry' : 'entries'})</span>
                <span class="num"><strong>${fmtInr(filteredTotalAmt)}</strong></span>
              </div>
            </div>
          ` : `
            <div class="empty-state">
              <p style="margin:0 0 12px;">No travel or outstation entries logged for <strong>${esc(monthLabel(selectedMonth))}</strong>.</p>
              ${canAddInCurrentView ? `
                <div class="flex-row" style="justify-content:center;gap:8px;flex-wrap:wrap;">
                  <button type="button" class="btn btn-gold" id="btn-empty-log-travel">+ Log Travel</button>
                  <button type="button" class="btn btn-outline" id="btn-empty-log-outstation">+ Log Outstation Work</button>
                </div>
              ` : ''}
            </div>
          `}
        </div>
      `}
    `;

    // Bind HR/Director tabs (Travel Register | Monthly Report)
    container.querySelectorAll('[data-report-view]').forEach((btn) => {
      btn.addEventListener('click', () => {
        reportView = btn.dataset.reportView;
        if (reportView === 'monthly') filterUserId = '';
        loadAndRender();
      });
    });

    // Bind employee My Log / Team Register tabs
    container.querySelectorAll('[data-travel-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeTab = btn.dataset.travelTab;
        filterUserId = '';
        filterDept = '';
        searchQuery = '';
        loadAndRender();
      });
    });

    // Bind color-coded Register Type filter pills
    container.querySelectorAll('[data-type-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        typeFilter = btn.dataset.typeFilter;
        loadAndRender();
      });
    });

    // Bind Monthly Report color-coded filter pills & sort
    container.querySelectorAll('[data-report-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        reportMode = btn.dataset.reportMode;
        loadAndRender();
      });
    });
    container.querySelector('#tr-report-sort')?.addEventListener('change', (e) => {
      reportSort = e.target.value;
      loadAndRender();
    });
    container.querySelector('#tr-reg-sort')?.addEventListener('change', (e) => {
      registerSort = e.target.value;
      loadAndRender();
    });
    container.querySelector('#btn-print-travel-report')?.addEventListener('click', () => window.print());

    container.querySelector('#btn-export-payroll-csv')?.addEventListener('click', () => {
      const headers = [
        'Sr. No.', 'Emp No.', 'First Name', 'Middle Name', 'Surname', 'Department',
        'Fuel Trips', 'Fuel KMs', 'Fuel Rate (INR/km)', 'Fuel Due (INR)',
        'Outstation Entries', 'Outstation Days', 'Outstation Rate (INR/day)', 'Outstation Due (INR)',
        'Total Travel Payable (INR)'
      ];
      const csvRows = reportRows.map((r, i) => {
        const np = splitFullName(r.full_name);
        return [
          i + 1, r.emp_code || '', np.first, np.middle, np.surname, r.department || '',
          r.trips, r.total_km.toFixed(2), activeRate.toFixed(2), r.fuel_amount.toFixed(2),
          r.out_entries, r.out_days, activeOutRate.toFixed(2), r.out_amount.toFixed(2),
          r.total_amount.toFixed(2)
        ];
      });
      csvRows.push([
        '', 'TOTAL', `${reportRows.length} Employee(s)`, '', '', '',
        reportTotTrips, reportTotKm.toFixed(2), activeRate.toFixed(2), reportTotFuelAmt.toFixed(2),
        reportTotOutEntries, reportTotOutDays, activeOutRate.toFixed(2), reportTotOutAmt.toFixed(2),
        (reportTotFuelAmt + reportTotOutAmt).toFixed(2)
      ]);
      downloadCsv(`ornate-travel-payroll-${selectedMonth}.csv`, headers, csvRows);
      toast(`Exported combined travel payroll summary for ${reportRows.length} employee(s).`, 'success', 'Payroll CSV Downloaded');
    });

    // Clicking an employee row on Monthly Report opens their full Unified Combined Table
    container.querySelectorAll('[data-rep-uid]').forEach((row) => {
      row.addEventListener('click', () => {
        filterUserId = row.dataset.repUid;
        typeFilter = 'all';
        reportView = 'register';
        loadAndRender();
      });
    });

    container.querySelector('#btn-back-to-monthly')?.addEventListener('click', () => {
      filterUserId = '';
      reportView = 'monthly';
      loadAndRender();
    });
    container.querySelector('#btn-clear-emp-filter')?.addEventListener('click', () => {
      filterUserId = '';
      loadAndRender();
    });

    // Month navigation
    container.querySelector('#btn-tr-prev')?.addEventListener('click', () => {
      selectedMonth = shiftMonth(selectedMonth, -1);
      loadAndRender();
    });
    container.querySelector('#btn-tr-next')?.addEventListener('click', () => {
      selectedMonth = shiftMonth(selectedMonth, 1);
      loadAndRender();
    });
    container.querySelector('#btn-tr-today')?.addEventListener('click', () => {
      selectedMonth = curYm;
      loadAndRender();
    });

    // Filters
    container.querySelector('#tr-filter-user')?.addEventListener('change', (e) => {
      filterUserId = e.target.value;
      loadAndRender();
    });
    container.querySelector('#tr-filter-dept')?.addEventListener('change', (e) => {
      filterDept = e.target.value;
      loadAndRender();
    });
    container.querySelector('#tr-search')?.addEventListener('input', (e) => {
      searchQuery = e.target.value;
      loadAndRender();
    });
    container.querySelector('#btn-tr-reset')?.addEventListener('click', () => {
      searchQuery = '';
      filterUserId = '';
      filterDept = '';
      typeFilter = 'all';
      registerSort = 'date_desc';
      loadAndRender();
    });

    // Export Unified Travel CSV
    container.querySelector('#btn-export-travel-csv')?.addEventListener('click', () => {
      const headers = [
        'Sr. No.', 'Type', 'Employee', 'Emp Code', 'Department', 'Date(s)',
        'Route / Location', 'KMs / Days', 'Rate (INR)', 'Amount (INR)',
        'Purpose / Project', 'Remarks', 'Logged On', 'Last Edit Reason'
      ];
      const csvRows = unifiedEntries.map((u, i) => [
        i + 1,
        u.kind === 'fuel' ? '2-Wheeler Fuel' : 'Outstation Work',
        u.full_name,
        u.emp_code,
        u.department,
        u.kind === 'fuel' ? u.raw.travel_date : (u.raw.start_date === u.raw.end_date ? u.raw.start_date : `${u.raw.start_date} to ${u.raw.end_date}`),
        u.kind === 'fuel' ? `${u.raw.from_location} -> ${u.raw.to_location}` : u.raw.location,
        u.kind === 'fuel' ? `${u.distance_km.toFixed(2)} km` : `${u.days_count} day(s)`,
        u.kind === 'fuel' ? `${Number(u.raw.rate_per_km).toFixed(2)}/km` : `${Number(u.raw.daily_rate).toFixed(2)}/day`,
        u.amount_inr.toFixed(2),
        u.purpose,
        u.remarks,
        u.logged_at || '',
        u.last_edit_reason || ''
      ]);
      csvRows.push([
        '', 'TOTAL', '', '', '', `${unifiedEntries.length} entry(s)`,
        '', `${filteredFuelKm.toFixed(2)} km / ${filteredOutDays} day(s)`, '', filteredTotalAmt.toFixed(2),
        '', '', '', ''
      ]);
      const scopeTag = activeTab === 'register' ? 'company' : (me.emp_code || 'my');
      downloadCsv(`ornate-travel-log-${scopeTag}-${selectedMonth}.csv`, headers, csvRows);
      toast(`Exported ${unifiedEntries.length} travel entries to CSV.`, 'success', 'CSV Downloaded');
    });

    const openFuelEntry = (existing = null) => {
      openTravelEntryModal({
        existing,
        me,
        activeRate,
        curYm,
        defaultDate: selectedMonth === curYm ? todayYmd : `${selectedMonth}-01`,
        savedRoutes: mineData?.saved_routes || [],
        members,
        defaultUserId: filterUserId,
        onDone: loadAndRender
      });
    };
    const openFuelDel = (entry) => openTravelDeleteModal({ entry, me, onDone: loadAndRender });

    const openOutEntry = (existing = null) => {
      openOutstationEntryModal({
        existing,
        me,
        dailyRate: activeOutRate,
        curYm,
        defaultDate: selectedMonth === curYm ? todayYmd : `${selectedMonth}-01`,
        members,
        defaultUserId: filterUserId,
        onDone: loadAndRender
      });
    };
    const openOutDel = (entry) => openOutstationDeleteModal({ entry, me, onDone: loadAndRender });

    container.querySelector('#btn-new-travel')?.addEventListener('click', () => openFuelEntry(null));
    container.querySelector('#btn-empty-log-travel')?.addEventListener('click', () => openFuelEntry(null));
    container.querySelector('#btn-new-outstation')?.addEventListener('click', () => openOutEntry(null));
    container.querySelector('#btn-empty-log-outstation')?.addEventListener('click', () => openOutEntry(null));

    // Row click → Detail modal
    container.querySelectorAll('[data-uni-kind]').forEach((row) => {
      row.addEventListener('click', (ev) => {
        if (ev.target.closest('[data-uni-edit], [data-uni-del]')) return;
        const kind = row.dataset.uniKind;
        const id = row.dataset.uniId;
        const item = unifiedEntries.find((x) => x.kind === kind && String(x.id) === id);
        if (!item) return;
        if (kind === 'fuel') {
          openTravelDetailModal({ entry: item.raw, me, curYm, onEdit: openFuelEntry, onDelete: openFuelDel });
        } else {
          openOutstationDetailModal({ entry: item.raw, me, curYm, onEdit: openOutEntry, onDelete: openOutDel });
        }
      });
    });

    // Inline Edit / Delete
    container.querySelectorAll('[data-uni-edit]').forEach((btn) => {
      btn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        const item = unifiedEntries.find((x) => x.uid === btn.dataset.uniEdit);
        if (!item) return;
        if (item.kind === 'fuel') openFuelEntry(item.raw);
        else openOutEntry(item.raw);
      });
    });
    container.querySelectorAll('[data-uni-del]').forEach((btn) => {
      btn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        const item = unifiedEntries.find((x) => x.uid === btn.dataset.uniDel);
        if (!item) return;
        if (item.kind === 'fuel') openFuelDel(item.raw);
        else openOutDel(item.raw);
      });
    });
  }

  await loadAndRender();
}
