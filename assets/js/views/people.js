/**
 * AvengersAssemble — People Directory (#/people) & Redesigned Architectural Employee Dossier (#/people/:id)
 * - Interns: Never assigned an Employee Code (Emp No. = —); tagged with distinct "Intern" badge.
 * - Full 20-column HR Master support (Work, Personal/Family/Contact, Separated Identity/KYC/Insurance & Banking).
 */

import { api, isDemoMode } from '../api.js';
import { batchLabel, todayIstYmd } from '../calendar-engine.js';
import { esc, avatarHtml, compressAvatarFile, icons, fmtDate, openModal, toast, downloadCsv, splitFullName, combineFullName } from '../ui.js';

function maskSecret(val, keep = 4) {
  const s = String(val || '').trim();
  if (!s) return '';
  if (keep <= 0) return '••••••••';
  if (s.length <= keep) return '••••';
  return '•'.repeat(Math.min(8, s.length - keep)) + s.slice(-keep);
}

function collapsibleHeaderHtml(secKey, title, iconSvg, collapsedSet, rightActionHtml = '') {
  const isCol = collapsedSet.has(secKey);
  return `
    <div class="cat-header">
      <button type="button" class="cat-collapse-btn" data-collapse-sec="${esc(secKey)}" aria-expanded="${!isCol}">
        ${iconSvg ? `<span class="cat-title-icon">${iconSvg}</span>` : ''}
        <span class="cat-title">${esc(title)}</span>
        <span class="cat-chevron" aria-hidden="true">${icons.chevronDown}</span>
      </button>
      ${rightActionHtml}
    </div>
  `;
}

function isNoBatchRole(u) {
  return ['DIRECTOR', 'ADMIN'].includes(String(u?.role || '').toUpperCase());
}

function compactBatchTag(batch, user = null) {
  if (user && isNoBatchRole(user)) return 'NA';
  return {
    BATCH_A: 'Batch A',
    BATCH_B: 'Batch B',
    ALL_OFF: 'All Off',
    ALL_WORK: 'All Work'
  }[batch] || batch;
}

function batchBadgeClass(batch, user = null) {
  if (user && isNoBatchRole(user)) return 'badge-neutral';
  if (batch === 'BATCH_A') return 'badge-batch-a';
  if (batch === 'BATCH_B') return 'badge-batch-b';
  return 'badge-neutral';
}

const EMP_TYPES = {
  FULL_TIME: 'Full-Time',
  PROBATION: 'On Probation',
  CONTRACT: 'Contract',
  INTERN: 'Intern'
};

function shortBatch(batch, user = null) {
  if (user && isNoBatchRole(user)) return 'NA (Director / Admin)';
  return {
    BATCH_A: 'Batch A · 1st & 3rd Sat Off',
    BATCH_B: 'Batch B · 2nd & 4th Sat Off',
    ALL_OFF: 'All Saturdays Off',
    ALL_WORK: 'All Saturdays Working'
  }[batch] || batchLabel(batch);
}

function specCell(label, value, { full = false, mono = false } = {}) {
  const clean = String(value ?? '').trim();
  const hasVal = clean !== '' && clean !== '—';
  const valCls = `spec-val${mono && hasVal ? ' mono' : ''}${hasVal ? '' : ' is-empty'}`;
  return `
    <div class="spec-cell${full ? ' full' : ''}">
      <span class="spec-label">${esc(label)}</span>
      <span class="${valCls}">${hasVal ? esc(clean) : 'Not added'}</span>
    </div>
  `;
}

export async function renderPeople(container, state, refreshApp, navigate, empId = null) {
  const isAdmin = ['ADMIN', 'DIRECTOR'].includes(state.user.role);
  let searchQ = '';
  let deptFilter = '';
  let batchFilter = '';
  let typeFilter = '';
  let statusFilter = 'ACTIVE';

  async function openUserModal(existing, onSaved) {
    const isEdit = Boolean(existing);
    let pendingAvatar = existing?.avatar_url || '';
    const initType = existing?.employment_type || 'FULL_TIME';
    const isInitIntern = initType === 'INTERN';

    const catRes = await api.get('admin/org-catalog').catch(() => ({ departments: [], designations: [] }));
    const deptList = (catRes.departments || []).map((d) => d.name);
    if (existing?.department && !deptList.some((d) => d.toLowerCase() === existing.department.toLowerCase())) {
      deptList.push(existing.department);
    }
    const desigList = (catRes.designations || []).map((r) => r.name);
    if (existing?.designation && !desigList.some((r) => r.toLowerCase() === existing.designation.toLowerCase())) {
      desigList.push(existing.designation);
    }
    const initDept = existing?.department || '';
    const initDesig = existing?.designation || '';
    const nameParts = splitFullName(existing?.full_name || '');

    openModal({
      title: isEdit ? `Edit Employee — ${existing.full_name}` : 'Add New Team Member',
      bodyHtml: `
        <form id="u-modal-form" class="form-grid">
          <div class="photo-picker">
            <div id="um-avatar-preview">${avatarHtml(existing?.full_name || 'New Employee', pendingAvatar, 'modal-photo')}</div>
            <div style="flex:1;min-width:0;">
              <div class="text-strong" style="font-size:14.5px;">Employee Profile Photo</div>
              <div class="text-muted" style="font-size:12px;margin-top:2px;">JPG, PNG, or WebP &middot; Auto-cropped square</div>
              <div class="photo-picker-actions">
                <button type="button" class="btn btn-outline btn-sm" id="um-photo-pick">Upload Photo</button>
                <button type="button" class="btn btn-ghost btn-sm" id="um-photo-clear" style="${pendingAvatar ? '' : 'display:none;'}">Remove</button>
                <input type="file" id="um-photo-file" accept="image/*" style="display:none;" />
              </div>
            </div>
          </div>

          <div class="field-hint" style="font-weight:700;color:var(--accent-text);">1. Work &amp; Schedule</div>
          <div class="form-grid" style="grid-template-columns:repeat(auto-fit, minmax(140px, 1fr));gap:10px;">
            <div class="field"><label for="um-first-name">First Name</label><input id="um-first-name" class="input" value="${esc(nameParts.first)}" placeholder="First name" required /></div>
            <div class="field"><label for="um-middle-name">Middle Name</label><input id="um-middle-name" class="input" value="${esc(nameParts.middle)}" placeholder="Optional" /></div>
            <div class="field"><label for="um-surname">Surname</label><input id="um-surname" class="input" value="${esc(nameParts.surname)}" placeholder="Surname" required /></div>
          </div>
          <div class="form-grid cols-2">
            <div class="field">
              <label>Employment Type</label>
              <select id="um-emptype" class="input">
                <option value="FULL_TIME" ${initType === 'FULL_TIME' ? 'selected' : ''}>Full-Time</option>
                <option value="PROBATION" ${initType === 'PROBATION' ? 'selected' : ''}>Probation</option>
                <option value="CONTRACT" ${initType === 'CONTRACT' ? 'selected' : ''}>Contract</option>
                <option value="INTERN" ${initType === 'INTERN' ? 'selected' : ''}>Intern (No Emp No.)</option>
              </select>
            </div>
            <div class="field">
              <label>Employee No.</label>
              <input id="um-code" class="input mono" value="${isInitIntern ? '' : esc(existing?.emp_code || '')}" placeholder="${isInitIntern ? 'Not assigned for Interns' : 'STARK-015'}" ${isInitIntern ? 'disabled' : ''} />
            </div>
          </div>
          <div class="form-grid cols-2">
            <div class="field"><label>Work Email (Alerts &amp; Notices)</label><input id="um-work-email" type="email" class="input" value="${esc(existing?.work_email || '')}" placeholder="team@starkindustries.demo" /></div>
            <div class="field"><label>Personal Email</label><input id="um-email" type="email" class="input" value="${esc(existing?.email || '')}" placeholder="personal@gmail.com" /></div>
          </div>
          <div class="form-grid cols-2">
            <div class="field">
              <label>Department</label>
              <select id="um-dept-sel" class="input" required>
                <option value="">Select Department</option>
                ${deptList.map((d) => `<option value="${esc(d)}" ${initDept === d ? 'selected' : ''}>${esc(d)}</option>`).join('')}
                <option value="__NEW__">+ Create New Department...</option>
              </select>
              <input id="um-dept-new" class="input" placeholder="Enter new department name" style="display:none;margin-top:8px;" />
            </div>
            <div class="field">
              <label>Designation</label>
              <select id="um-desig-sel" class="input">
                <option value="">Select Designation</option>
                ${desigList.map((r) => `<option value="${esc(r)}" ${initDesig === r ? 'selected' : ''}>${esc(r)}</option>`).join('')}
                <option value="__NEW__">+ Create New Designation...</option>
              </select>
              <input id="um-desig-new" class="input" placeholder="Enter new designation title" style="display:none;margin-top:8px;" />
            </div>
          </div>
          <div class="form-grid cols-2">
            <div class="field">
              <label>Saturday Batch</label>
              <select id="um-batch" class="input" ${isNoBatchRole(existing) ? 'disabled' : ''}>
                <option value="BATCH_A" ${existing?.saturday_batch === 'BATCH_A' ? 'selected' : ''}>Batch A (1st &amp; 3rd Sat Off)</option>
                <option value="BATCH_B" ${existing?.saturday_batch === 'BATCH_B' ? 'selected' : ''}>Batch B (2nd &amp; 4th Sat Off)</option>
                <option value="ALL_OFF" ${existing?.saturday_batch === 'ALL_OFF' ? 'selected' : ''}>All Saturdays Off</option>
                <option value="ALL_WORK" ${existing?.saturday_batch === 'ALL_WORK' ? 'selected' : ''}>All Saturdays Working</option>
              </select>
              <div id="um-batch-na-hint" class="field-hint" style="margin-top:4px;${isNoBatchRole(existing) ? '' : 'display:none;'}">Saturday Batch is <strong>NA</strong> for Directors &amp; Admin.</div>
            </div>
            <div class="field"><label>Reporting Manager</label><input id="um-mgr" class="input" value="${esc(existing?.reporting_manager || '')}" placeholder="e.g., Tony Stark" /></div>
          </div>
          <div class="form-grid cols-2">
            <div class="field">
              <label>Portal Role</label>
              <select id="um-role" class="input" ${isEdit && !isAdmin ? 'disabled' : ''}>
                <option value="EMPLOYEE" ${existing?.role === 'EMPLOYEE' ? 'selected' : ''}>Employee</option>
                <option value="DIRECTOR" ${existing?.role === 'DIRECTOR' ? 'selected' : ''}>Director (Approves Leaves)</option>
                <option value="ADMIN" ${existing?.role === 'ADMIN' ? 'selected' : ''}>Admin (HR &amp; Policy)</option>
              </select>
            </div>
            <div class="field"><label>Joining Date</label><input id="um-join" type="date" class="input" value="${esc(existing?.joining_date || todayIstYmd())}" /></div>
          </div>
          <div class="form-grid cols-2">
            ${isEdit ? `
              <div class="field"><label>Exit / Last Working Day</label><input id="um-exit" type="date" class="input" value="${esc(existing?.exit_date || '')}" /></div>
              <div class="field">
                <label>Account Status</label>
                <select id="um-active" class="input" ${!isAdmin ? 'disabled' : ''}>
                  <option value="1" ${existing.is_active ? 'selected' : ''}>Active</option>
                  <option value="0" ${!existing.is_active ? 'selected' : ''}>Exited / Deactivated</option>
                </select>
              </div>
            ` : `
              <div class="field"><label>Initial PIN</label><input id="um-pin" class="input" value="1234" required /></div>
              <div class="field"><label>Opening Paid Leave</label><input id="um-pl" type="number" step="0.5" class="input num" placeholder="Auto (0 for Intern)" /></div>
            `}
          </div>

          <div class="field-hint mt-12" style="font-weight:700;color:var(--accent-text);">2. Personal, Family &amp; Contact</div>
          <div class="form-grid cols-2">
            <div class="field"><label>Phone 1 (Primary / Login ID)</label><input id="um-mobile" type="tel" class="input num" value="${esc(existing?.mobile || '')}" placeholder="10-digit mobile" required /></div>
            <div class="field"><label>Phone 2 (Alternate)</label><input id="um-alt-phone" type="tel" class="input num" value="${esc(existing?.alt_phone || '')}" placeholder="Optional secondary phone" /></div>
          </div>
          <div class="form-grid cols-2">
            <div class="field"><label>Spouse / Parents Name</label><input id="um-em-name" class="input" value="${esc(existing?.emergency_name || '')}" placeholder="e.g., Pepper Potts" /></div>
            <div class="field"><label>Relation</label><input id="um-em-rel" class="input" value="${esc(existing?.emergency_relation || '')}" placeholder="Spouse / Father / Mother" /></div>
          </div>
          <div class="form-grid cols-2">
            <div class="field"><label>Phone 3 (Spouse / Parents)</label><input id="um-em-phone" type="tel" class="input num" value="${esc(existing?.emergency_phone || '')}" placeholder="Family / emergency contact no." /></div>
            <div class="field"><label>Qualification</label><input id="um-qual" class="input" value="${esc(existing?.qualification || '')}" placeholder="e.g., B.Des / MBA" /></div>
          </div>
          <div class="form-grid cols-2">
            <div class="field"><label>Birth Date</label><input id="um-dob" type="date" class="input" value="${esc(existing?.date_of_birth || '')}" /></div>
            <div class="field"><label>Anniversary Date</label><input id="um-anniv" type="date" class="input" value="${esc(existing?.anniversary_date || '')}" /></div>
          </div>
          <div class="form-grid cols-2">
            <div class="field">
              <label>Blood Group</label>
              <select id="um-blood" class="input">
                <option value="">Select</option>
                ${['A+', 'A-', 'B+', 'B-', 'O+', 'O-', 'AB+', 'AB-'].map((bg) => `<option value="${bg}" ${existing?.blood_group === bg ? 'selected' : ''}>${bg}</option>`).join('')}
              </select>
            </div>
            <div class="field"><label>Documents Link (Google Drive)</label><input id="um-drive" type="url" class="input" value="${esc(existing?.docs_drive_url || '')}" placeholder="https://drive.google.com/..." /></div>
          </div>
          <div class="field"><label>Address</label><input id="um-addr" class="input" value="${esc(existing?.current_address || '')}" placeholder="Residential address" /></div>

          <div class="field-hint mt-12" style="font-weight:700;color:var(--accent-text);">3. Identity, KYC &amp; Insurance</div>
          <div class="form-grid cols-2">
            <div class="field"><label>PAN No.</label><input id="um-pan" class="input num" value="${esc(existing?.pan_number || '')}" placeholder="ABCDE1234F" /></div>
            <div class="field"><label>Aadhaar No.</label><input id="um-aadhaar" class="input num" value="${esc(existing?.aadhaar_number || '')}" placeholder="XXXX-XXXX-XXXX" /></div>
          </div>
          <div class="form-grid cols-2">
            <div class="field"><label>Driving License</label><input id="um-license" class="input num" value="${esc(existing?.driving_license || '')}" placeholder="e.g., MH12-20160077412" /></div>
            <div class="field"><label>Passport No.</label><input id="um-passport" class="input num" value="${esc(existing?.passport_number || '')}" placeholder="Optional passport no." /></div>
          </div>
          <div class="field"><label>Insurance</label><input id="um-insurance" class="input" value="${esc(existing?.insurance_details || '')}" placeholder="Policy provider / card number" /></div>

          <div class="field-hint mt-12" style="font-weight:700;color:var(--accent-text);">4. Banking &amp; Statutory</div>
          <div class="form-grid cols-2">
            <div class="field"><label>Bank Name</label><input id="um-bank" class="input" value="${esc(existing?.bank_name || '')}" /></div>
            <div class="field"><label>IFSC Code</label><input id="um-ifsc" class="input num" value="${esc(existing?.bank_ifsc || '')}" /></div>
          </div>
          <div class="form-grid cols-2">
            <div class="field"><label>Bank Account Number</label><input id="um-acct" class="input num" value="${esc(existing?.bank_account_no || '')}" /></div>
            <div class="field"><label>UAN / PF No.</label><input id="um-uan" class="input num" value="${esc(existing?.uan_number || '')}" /></div>
          </div>
          <div class="form-grid cols-2">
            <div class="field"><label>ESIC No. (Optional)</label><input id="um-esic" class="input num" value="${esc(existing?.esic_number || '')}" /></div>
            <div class="field"><label>Internal HR Notes</label><input id="um-notes" class="input" value="${esc(existing?.hr_notes || '')}" /></div>
          </div>

          <div class="card-inset" style="padding:10px 14px;">
            <label style="display:flex;align-items:center;gap:8px;font-size:13px;font-weight:600;cursor:pointer;">
              <input type="checkbox" id="um-can-notices" ${(existing?.can_post_notices || /\bhr\b/i.test(String(existing?.department || ''))) ? 'checked' : ''} />
              <span>Authorize to Publish Official Notices &amp; Circulars (Automatic for Directors, Admin &amp; HR Dept)</span>
            </label>
          </div>

          <div class="card-inset" style="padding:12px 14px;margin-top:8px;">
            <div style="font-weight:700;font-size:13px;color:var(--accent-text);margin-bottom:8px;">StarkQuote Access (Corporate Gifting App)</div>
            <div class="form-grid cols-2" style="align-items:center;">
              <div class="field" style="margin:0;">
                <label for="um-qs-role">StarkQuote Role</label>
                <select id="um-qs-role" class="input" ${!isAdmin ? 'disabled' : ''}>
                  <option value="NONE" ${(existing?.qs_role || 'NONE') === 'NONE' ? 'selected' : ''}>No Access</option>
                  <option value="VIEWER" ${existing?.qs_role === 'VIEWER' ? 'selected' : ''}>Viewer (Read-Only Catalog)</option>
                  <option value="GIFTING_TEAM" ${existing?.qs_role === 'GIFTING_TEAM' ? 'selected' : ''}>Gifting Team (Catalog &amp; Quotes)</option>
                  <option value="DIRECTOR" ${existing?.qs_role === 'DIRECTOR' ? 'selected' : ''}>Admin (Full Access + Costs)</option>
                </select>
              </div>
              <label style="display:flex;align-items:center;gap:8px;font-size:13px;font-weight:600;cursor:pointer;margin-top:16px;">
                <input type="checkbox" id="um-qs-costs" ${existing?.qs_can_view_costs || existing?.qs_role === 'DIRECTOR' ? 'checked' : ''} ${(!isAdmin || existing?.qs_role === 'DIRECTOR' || (existing?.qs_role || 'NONE') === 'NONE' || existing?.qs_role === 'VIEWER') ? 'disabled' : ''} />
                <span>Can View Private Dealer Costs</span>
              </label>
            </div>
          </div>

          <div class="flex-row mt-12" style="justify-content:flex-end;gap:10px;">
            <button type="button" class="btn btn-outline" id="um-cancel-btn">Cancel</button>
            <button type="submit" class="btn btn-gold">${isEdit ? 'Save Changes' : 'Create Member'}</button>
          </div>
        </form>
      `,
      onMount(box, close) {
        const previewEl = box.querySelector('#um-avatar-preview');
        const fileIn = box.querySelector('#um-photo-file');
        const clearBtn = box.querySelector('#um-photo-clear');
        const firstIn = box.querySelector('#um-first-name');
        const midIn = box.querySelector('#um-middle-name');
        const surIn = box.querySelector('#um-surname');
        const empTypeSel = box.querySelector('#um-emptype');
        const codeIn = box.querySelector('#um-code');

        box.querySelector('#um-cancel-btn').addEventListener('click', close);

        const syncInternRule = () => {
          const intern = empTypeSel.value === 'INTERN';
          if (intern) {
            codeIn.value = '';
            codeIn.disabled = true;
            codeIn.placeholder = 'Not assigned for Interns';
          } else {
            codeIn.disabled = false;
            codeIn.placeholder = 'STARK-015';
          }
        };
        empTypeSel.addEventListener('change', syncInternRule);

        const roleSel = box.querySelector('#um-role');
        const batchSel = box.querySelector('#um-batch');
        const batchNaHint = box.querySelector('#um-batch-na-hint');
        const syncRoleBatchRule = () => {
          const isNa = ['DIRECTOR', 'ADMIN'].includes(roleSel.value);
          batchSel.disabled = isNa;
          if (batchNaHint) batchNaHint.style.display = isNa ? '' : 'none';
        };
        roleSel.addEventListener('change', syncRoleBatchRule);
        syncRoleBatchRule();

        const qsRoleSel = box.querySelector('#um-qs-role');
        const qsCostChk = box.querySelector('#um-qs-costs');
        if (qsRoleSel && qsCostChk) {
          qsRoleSel.addEventListener('change', () => {
            const r = qsRoleSel.value;
            if (r === 'DIRECTOR') {
              qsCostChk.checked = true;
              qsCostChk.disabled = true;
            } else if (r === 'GIFTING_TEAM') {
              qsCostChk.disabled = !isAdmin;
            } else {
              qsCostChk.checked = false;
              qsCostChk.disabled = true;
            }
          });
        }

        const deptSel = box.querySelector('#um-dept-sel');
        const deptNew = box.querySelector('#um-dept-new');
        const desigSel = box.querySelector('#um-desig-sel');
        const desigNew = box.querySelector('#um-desig-new');

        deptSel.addEventListener('change', () => {
          const isNew = deptSel.value === '__NEW__';
          deptNew.style.display = isNew ? '' : 'none';
          deptNew.required = isNew;
          if (isNew) deptNew.focus();
        });
        desigSel.addEventListener('change', () => {
          const isNew = desigSel.value === '__NEW__';
          desigNew.style.display = isNew ? '' : 'none';
          if (isNew) desigNew.focus();
        });

        const refreshPreview = () => {
          const nm = combineFullName(firstIn?.value, midIn?.value, surIn?.value) || existing?.full_name || 'New';
          previewEl.innerHTML = avatarHtml(nm, pendingAvatar, 'modal-photo');
          clearBtn.style.display = pendingAvatar ? '' : 'none';
        };

        box.querySelector('#um-photo-pick').addEventListener('click', () => fileIn.click());
        fileIn.addEventListener('change', async () => {
          const f = fileIn.files?.[0];
          if (!f) return;
          try {
            pendingAvatar = await compressAvatarFile(f, 256);
            refreshPreview();
            toast('Photo ready — click Save Changes to apply.', 'info');
          } catch (err) { toast(err.message, 'error'); }
          fileIn.value = '';
        });
        clearBtn.addEventListener('click', () => {
          pendingAvatar = '';
          refreshPreview();
        });

        box.querySelector('#u-modal-form').addEventListener('submit', async (ev) => {
          ev.preventDefault();
          const chosenType = empTypeSel.value;
          const deptVal = deptSel.value === '__NEW__' ? deptNew.value.trim() : deptSel.value;
          const desigVal = desigSel.value === '__NEW__' ? desigNew.value.trim() : desigSel.value;
          if (!deptVal) { toast('Please select or create a Department.', 'error'); return; }
          if (deptSel.value === '__NEW__') {
            await api.post('admin/org-catalog/departments', { name: deptVal }).catch(() => {});
          }
          if (desigSel.value === '__NEW__' && desigVal) {
            await api.post('admin/org-catalog/designations', { name: desigVal }).catch(() => {});
          }
          const combinedName = combineFullName(
            box.querySelector('#um-first-name').value,
            box.querySelector('#um-middle-name').value,
            box.querySelector('#um-surname').value
          );
          if (!combinedName) { toast('Please enter First Name and Surname.', 'error'); return; }
          const payload = {
            full_name: combinedName,
            avatar_url: pendingAvatar,
            mobile: box.querySelector('#um-mobile').value,
            alt_phone: box.querySelector('#um-alt-phone').value,
            email: box.querySelector('#um-email').value,
            work_email: box.querySelector('#um-work-email').value,
            emp_code: chosenType === 'INTERN' ? '' : codeIn.value,
            department: deptVal,
            designation: desigVal,
            employment_type: chosenType,
            reporting_manager: box.querySelector('#um-mgr').value,
            role: box.querySelector('#um-role').value,
            saturday_batch: box.querySelector('#um-batch').value,
            joining_date: box.querySelector('#um-join').value,
            date_of_birth: box.querySelector('#um-dob').value,
            anniversary_date: box.querySelector('#um-anniv').value,
            blood_group: box.querySelector('#um-blood').value,
            qualification: box.querySelector('#um-qual').value,
            emergency_name: box.querySelector('#um-em-name').value,
            emergency_relation: box.querySelector('#um-em-rel').value,
            emergency_phone: box.querySelector('#um-em-phone').value,
            docs_drive_url: box.querySelector('#um-drive').value,
            current_address: box.querySelector('#um-addr').value,
            pan_number: box.querySelector('#um-pan').value,
            aadhaar_number: box.querySelector('#um-aadhaar').value,
            driving_license: box.querySelector('#um-license').value,
            passport_number: box.querySelector('#um-passport').value,
            insurance_details: box.querySelector('#um-insurance').value,
            bank_name: box.querySelector('#um-bank').value,
            bank_ifsc: box.querySelector('#um-ifsc').value,
            bank_account_no: box.querySelector('#um-acct').value,
            uan_number: box.querySelector('#um-uan').value,
            esic_number: box.querySelector('#um-esic').value,
            hr_notes: box.querySelector('#um-notes').value,
            can_post_notices: Boolean(box.querySelector('#um-can-notices')?.checked),
            qs_role: box.querySelector('#um-qs-role')?.value || 'NONE',
            qs_can_view_costs: Boolean(box.querySelector('#um-qs-costs')?.checked)
          };
          try {
            if (isEdit) {
              payload.exit_date = box.querySelector('#um-exit').value;
              if (isAdmin) payload.is_active = box.querySelector('#um-active').value === '1';

              if (existing.is_active && payload.is_active === false) {
                const imp = await api.get(`admin/users/${existing.id}/impact`).catch(() => ({ pending_leaves: 0, pending_extra_work: 0, direct_reports: [] }));
                const allRes = await api.get(`admin/users?year=${state.settings.current_active_year}`).catch(() => ({ users: [] }));
                const managers = (allRes.users || []).filter((x) => x.is_active && x.id !== existing.id).map((x) => x.full_name).sort();
                const hasImpact = imp.pending_leaves > 0 || imp.pending_extra_work > 0 || (imp.direct_reports?.length || 0) > 0;
                const proceed = await new Promise((resolve) => {
                  openModal({
                    title: `Deactivate ${existing.full_name}?`,
                    bodyHtml: `
                      <form id="emp-exit-impact-form" class="form-grid">
                        <div class="alert-box ${hasImpact ? 'alert-danger' : 'alert-warn'}" style="margin-top:0;">
                          ${hasImpact ? `
                            <strong>Impact Warning:</strong><br/>
                            ${imp.pending_leaves ? `&bull; <strong>${imp.pending_leaves}</strong> pending leave request(s)<br/>` : ''}
                            ${imp.pending_extra_work ? `&bull; <strong>${imp.pending_extra_work}</strong> pending comp-off claim(s)<br/>` : ''}
                            ${imp.direct_reports?.length ? `&bull; Reporting Manager for <strong>${imp.direct_reports.length}</strong> active employee(s): ${esc(imp.direct_reports.map((d) => d.full_name).join(', '))}` : ''}
                          ` : `This will mark <strong>${esc(existing.full_name)}</strong> as Exited / Deactivated and archive their current SCD record.`}
                        </div>
                        ${imp.direct_reports?.length ? `
                          <div class="field">
                            <label>Reassign Reporting Manager for Direct Reports</label>
                            <select id="exit-reassign-mgr" class="input">
                              <option value="">Leave Unassigned</option>
                              ${managers.map((mName) => `<option value="${esc(mName)}">Reassign to: ${esc(mName)}</option>`).join('')}
                            </select>
                          </div>
                        ` : ''}
                        <div class="field">
                          <label>Exit / Change Note (Logged in SCD &amp; Audit)</label>
                          <input id="exit-note" class="input" placeholder="e.g., Resigned / Contract ended" />
                        </div>
                        <div class="flex-row" style="justify-content:flex-end;gap:10px;">
                          <button type="button" class="btn btn-outline" id="exit-cancel">Cancel</button>
                          <button type="submit" class="btn btn-danger">Confirm Deactivation</button>
                        </div>
                      </form>
                    `,
                    onMount(eBox, eClose) {
                      eBox.querySelector('#exit-cancel').addEventListener('click', () => { eClose(); resolve(null); });
                      eBox.querySelector('#emp-exit-impact-form').addEventListener('submit', (eEv) => {
                        eEv.preventDefault();
                        const mgrSel = eBox.querySelector('#exit-reassign-mgr');
                        const note = eBox.querySelector('#exit-note').value.trim();
                        eClose();
                        resolve({ reassign_manager_to: mgrSel ? mgrSel.value : undefined, change_note: note });
                      });
                    }
                  });
                });
                if (!proceed) return;
                if (proceed.reassign_manager_to !== undefined) payload.reassign_manager_to = proceed.reassign_manager_to;
                if (proceed.change_note) payload.change_note = proceed.change_note;
              }

              const r = await api.put(`admin/users/${existing.id}`, payload);
              toast(r.message, 'success', 'Profile Updated');
              close();
              if (existing.id === state.user.id && refreshApp) await refreshApp();
              else if (onSaved) await onSaved(existing.id);
            } else {
              payload.pin = box.querySelector('#um-pin').value;
              payload.opening_pl = box.querySelector('#um-pl').value;
              const r = await api.post('admin/users', payload);
              toast(r.message, 'success', 'Team Member Added');
              close();
              if (onSaved) await onSaved(r.id);
            }
          } catch (err) { toast(err.message, 'error'); }
        });
      }
    });
  }

  /* ==========================================================================
     REDESIGNED INDIVIDUAL EMPLOYEE DETAILS PAGE (#/people/:id)
     ========================================================================== */
  async function drawEmployeePage(targetId) {
    const year = state.settings.current_active_year;
    const usersRes = await api.get(`admin/users?year=${year}`);
    const u = (usersRes.users || []).find((x) => x.id === Number(targetId));

    if (!u) {
      container.innerHTML = `
        <div class="card">
          <div class="empty-state">Employee record not found.</div>
          <div style="text-align:center;"><a href="#/people" class="btn btn-outline btn-sm">&larr; Back to People Directory</a></div>
        </div>
      `;
      return;
    }

    const collapsedSections = new Set();
    const revealed = {
      personal: true,   // Personal/Family visible by default; HR can click "Hide Sensitive Details"
      identity: false,  // KYC IDs masked by default; click "Reveal Sensitive Details" -> "Hide Sensitive Details"
      banking: false    // Banking/PF masked by default; click "Reveal Sensitive Details" -> "Hide Sensitive Details"
    };

    async function updatePhotoDirectly(nextAvatarUrl) {
      await api.put(`admin/users/${u.id}`, { avatar_url: nextAvatarUrl });
      u.avatar_url = nextAvatarUrl || null;
      toast(nextAvatarUrl ? `Photo updated for ${u.full_name}.` : `Photo removed for ${u.full_name}.`, 'success', 'Profile Photo Saved');
      if (u.id === state.user.id && refreshApp) await refreshApp();
      paintPage();
    }

    function sensitiveBtnHtml(key) {
      const isShown = revealed[key];
      return `<button type="button" class="btn btn-outline btn-sm btn-toggle-sens" data-sens-key="${esc(key)}">${isShown ? 'Hide Sensitive Details' : 'Reveal Sensitive Details'}</button>`;
    }

    function paintPage() {
      const b = u.balances || { pl_balance: 0, pl_available: 0, co_balance: 0, co_available: 0 };
      const isIntern = u.employment_type === 'INTERN';
      const isProbation = u.employment_type === 'PROBATION';

      let statusIndicatorHtml = '';
      if (!u.is_active) {
        statusIndicatorHtml = `<span class="badge badge-cancelled">Exited${u.exit_date ? ' · ' + fmtDate(u.exit_date) : ''}</span>`;
      } else if (isIntern) {
        statusIndicatorHtml = '<span class="badge badge-intern">Intern</span>';
      } else if (isProbation) {
        statusIndicatorHtml = '<span class="badge badge-gold-soft">On Probation</span>';
      } else {
        statusIndicatorHtml = '<span class="status-live-dot"><span class="dot"></span>Active</span>';
      }

      const familyDisplay = u.emergency_name
        ? `${u.emergency_name}${u.emergency_relation ? ` (${u.emergency_relation})` : ''}`
        : '';

      const pShown = revealed.personal;
      const iShown = revealed.identity;
      const bShown = revealed.banking;

      container.innerHTML = `
        <div class="flex-between" style="margin-bottom:16px;">
          <a href="#/people" class="btn btn-ghost btn-sm" style="color:var(--text-primary);">&larr; Back to People</a>
          <div class="flex-row" style="gap:8px;">
            ${u.docs_drive_url ? `<a href="${esc(u.docs_drive_url)}" target="_blank" rel="noopener" class="btn btn-outline btn-sm">Drive Docs &nearr;</a>` : ''}
            <button type="button" class="btn btn-outline btn-sm" id="ep-history-btn">History</button>
            ${isAdmin ? `<button type="button" class="btn btn-outline btn-sm" id="ep-reset-pin">Reset PIN</button>` : ''}
            <button type="button" class="btn btn-gold btn-sm" id="ep-edit-btn">Edit Record</button>
          </div>
        </div>

        <div class="card dossier-hero-card">
          <div class="emp-hero">
            <div class="avatar-edit-wrap">
              <button type="button" class="avatar-edit-btn" id="ep-avatar-btn" title="${u.avatar_url ? 'Change profile photo' : 'Add profile photo'}">
                ${avatarHtml(u.full_name, u.avatar_url, 'hero')}
                <span class="avatar-edit-overlay">
                  ${icons.camera}
                  <span>${u.avatar_url ? 'Change' : 'Add Photo'}</span>
                </span>
                <span class="avatar-cam-pill" aria-hidden="true">${icons.camera}</span>
              </button>
              ${u.avatar_url ? '<button type="button" class="avatar-remove-link" id="ep-avatar-remove">Remove photo</button>' : ''}
              <input type="file" id="ep-photo-file" accept="image/*" style="display:none;" />
            </div>

            <div class="emp-hero-heading">
              <div class="emp-hero-title-row">
                <h1 class="emp-hero-name">${esc(u.full_name)}</h1>
                ${statusIndicatorHtml}
              </div>
              <div class="emp-hero-role">
                ${esc(u.designation || u.role)} &middot; <span class="text-muted">${esc(u.department)}</span>
              </div>
            </div>

            <div class="hero-fact-strip">
              ${(!isIntern && u.emp_code) ? `<span class="hero-fact num">Emp No. <strong>${esc(u.emp_code)}</strong></span>` : ''}
              <span class="hero-fact">${esc(shortBatch(u.saturday_batch, u))}</span>
              <span class="hero-fact num">Joined <strong>${fmtDate(u.joining_date)}</strong></span>
              ${u.role === 'DIRECTOR' ? '<span class="hero-fact">Portal Role <strong>Director</strong></span>' : ''}
            </div>

            <div class="hero-quick-contact">
              <a href="tel:${esc(u.mobile)}" class="hero-contact-link num">${esc(u.mobile)}</a>
              ${u.work_email ? `<a href="mailto:${esc(u.work_email)}" class="hero-contact-link">${esc(u.work_email)}</a>` : (u.email ? `<a href="mailto:${esc(u.email)}" class="hero-contact-link">${esc(u.email)}</a>` : '')}
            </div>
          </div>
        </div>

        ${u.role !== 'DIRECTOR' ? `
          <div class="cat-section mt-20 ${collapsedSections.has('balances') ? 'is-collapsed' : ''}">
            ${collapsibleHeaderHtml('balances', `Leave Balances (${year})`, icons.kpiCalendar, collapsedSections)}
            <div class="cat-body">
              <div class="grid-3">
                <div class="kpi-card highlight">
                  <div class="kpi-head">
                    <span class="kpi-label">Paid Leave (PL)</span>
                    <span class="kpi-icon">${icons.kpiCalendar}</span>
                  </div>
                  <span class="kpi-value num">${b.pl_balance}</span>
                  <span class="kpi-meta num">Available: ${b.pl_available ?? b.pl_balance}</span>
                </div>
                <div class="kpi-card">
                  <div class="kpi-head">
                    <span class="kpi-label">Holiday Work (HW)</span>
                    <span class="kpi-icon">${icons.kpiCompOff}</span>
                  </div>
                  <span class="kpi-value num">${b.co_balance}</span>
                  <span class="kpi-meta num">Available: ${b.co_available ?? b.co_balance}</span>
                </div>
                <div class="kpi-card">
                  <div class="kpi-head">
                    <span class="kpi-label">Total Balance</span>
                    <span class="kpi-icon">${icons.kpiClock}</span>
                  </div>
                  <span class="kpi-value num">${Math.round(((b.pl_balance || 0) + (b.co_balance || 0)) * 100) / 100}</span>
                  <span class="kpi-meta">Combined PL + HW days</span>
                </div>
              </div>
            </div>
          </div>
        ` : ''}

        <div class="dossier-grid mt-20">
          <div class="cat-section ${collapsedSections.has('work') ? 'is-collapsed' : ''}">
            ${collapsibleHeaderHtml('work', 'Work & Schedule', icons.secWork, collapsedSections)}
            <div class="cat-body">
              <div class="card dossier-card">
                <div class="spec-grid">
                  ${(() => {
                    const np = splitFullName(u.full_name);
                    return `
                      ${specCell('First Name', np.first)}
                      ${specCell('Middle Name', np.middle)}
                      ${specCell('Surname', np.surname)}
                    `;
                  })()}
                  ${specCell('Employee No.', isIntern ? 'Not Assigned (Intern)' : (u.emp_code || ''), { mono: !isIntern })}
                  ${specCell('Employment Type', EMP_TYPES[u.employment_type] || 'Full-Time')}
                  ${specCell('Department', u.department)}
                  ${specCell('Designation', u.designation || u.role)}
                  ${specCell('Saturday Schedule', shortBatch(u.saturday_batch, u))}
                  ${specCell('Reporting Manager', u.reporting_manager)}
                  ${specCell('Joining Date', u.joining_date ? fmtDate(u.joining_date) : '')}
                  ${specCell('Work Status', u.exit_date ? `Exited · ${fmtDate(u.exit_date)}` : 'Currently Active')}
                  ${specCell('Work Email (Alerts)', u.work_email)}
                  ${specCell('Personal Email', u.email)}
                  ${u.hr_notes ? specCell('Internal HR Note', u.hr_notes, { full: true }) : ''}
                </div>
              </div>
            </div>
          </div>

          <div class="cat-section ${collapsedSections.has('personal') ? 'is-collapsed' : ''}">
            ${collapsibleHeaderHtml('personal', 'Personal, Family & Contact', icons.secPersonal, collapsedSections, sensitiveBtnHtml('personal'))}
            <div class="cat-body">
              <div class="card dossier-card">
                <div class="spec-grid">
                  ${specCell('Phone 1 (Primary)', pShown ? u.mobile : maskSecret(u.mobile, 4))}
                  ${specCell('Phone 2 (Alternate)', pShown ? u.alt_phone : maskSecret(u.alt_phone, 4))}
                  ${specCell('Spouse / Parents Name', pShown ? familyDisplay : maskSecret(familyDisplay, 0))}
                  ${specCell('Phone 3 (Spouse / Parents)', pShown ? u.emergency_phone : maskSecret(u.emergency_phone, 4))}
                  ${specCell('Birth Date', u.date_of_birth ? (pShown ? fmtDate(u.date_of_birth) : '•• ••• ••••') : '')}
                  ${specCell('Anniversary', u.anniversary_date ? (pShown ? fmtDate(u.anniversary_date) : '•• ••• ••••') : '')}
                  ${specCell('Blood Group', u.blood_group)}
                  ${specCell('Qualification', u.qualification)}
                  ${specCell('Address', pShown ? u.current_address : maskSecret(u.current_address, 0), { full: true })}
                </div>
              </div>
            </div>
          </div>

          <div class="cat-section ${collapsedSections.has('identity') ? 'is-collapsed' : ''}">
            ${collapsibleHeaderHtml('identity', 'Identity, KYC & Insurance', icons.secIdentity, collapsedSections, sensitiveBtnHtml('identity'))}
            <div class="cat-body">
              <div class="card dossier-card">
                <div class="spec-grid">
                  ${specCell('PAN No.', iShown ? u.pan_number : maskSecret(u.pan_number, 4), { mono: true })}
                  ${specCell('Aadhaar No.', iShown ? u.aadhaar_number : maskSecret(u.aadhaar_number, 4), { mono: true })}
                  ${specCell('Driving License', iShown ? u.driving_license : maskSecret(u.driving_license, 4), { mono: true })}
                  ${specCell('Passport No.', iShown ? u.passport_number : maskSecret(u.passport_number, 4), { mono: true })}
                  ${specCell('Insurance', iShown ? u.insurance_details : maskSecret(u.insurance_details, 4), { full: true })}
                </div>
              </div>
            </div>
          </div>

          <div class="cat-section ${collapsedSections.has('banking') ? 'is-collapsed' : ''}">
            ${collapsibleHeaderHtml('banking', 'Banking & Statutory', icons.secBank, collapsedSections, sensitiveBtnHtml('banking'))}
            <div class="cat-body">
              <div class="card dossier-card">
                <div class="spec-grid">
                  ${specCell('Bank Name', u.bank_name)}
                  ${specCell('IFSC Code', bShown ? u.bank_ifsc : maskSecret(u.bank_ifsc, 4), { mono: true })}
                  ${specCell('Bank Account No.', bShown ? u.bank_account_no : maskSecret(u.bank_account_no, 4), { mono: true })}
                  ${specCell('UAN (PF)', bShown ? u.uan_number : maskSecret(u.uan_number, 4), { mono: true })}
                  ${specCell('ESIC No.', bShown ? u.esic_number : maskSecret(u.esic_number, 4), { mono: true, full: true })}
                </div>
              </div>
            </div>
          </div>
        </div>
      `;

      const photoInput = container.querySelector('#ep-photo-file');
      container.querySelector('#ep-avatar-btn').addEventListener('click', () => photoInput.click());
      photoInput.addEventListener('change', async () => {
        const f = photoInput.files?.[0];
        if (!f) return;
        try {
          const compressed = await compressAvatarFile(f, 256);
          await updatePhotoDirectly(compressed);
        } catch (err) { toast(err.message, 'error'); }
        photoInput.value = '';
      });

      const removePhotoBtn = container.querySelector('#ep-avatar-remove');
      if (removePhotoBtn) {
        removePhotoBtn.addEventListener('click', async () => {
          try { await updatePhotoDirectly(''); } catch (err) { toast(err.message, 'error'); }
        });
      }

      container.querySelectorAll('[data-collapse-sec]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const k = btn.dataset.collapseSec;
          if (collapsedSections.has(k)) collapsedSections.delete(k);
          else collapsedSections.add(k);
          paintPage();
        });
      });

      container.querySelectorAll('.btn-toggle-sens').forEach((btn) => {
        btn.addEventListener('click', () => {
          const k = btn.dataset.sensKey;
          revealed[k] = !revealed[k];
          paintPage();
        });
      });

      container.querySelector('#ep-edit-btn').addEventListener('click', () => {
        openUserModal(u, async () => drawEmployeePage(u.id));
      });

      const histBtn = container.querySelector('#ep-history-btn');
      if (histBtn) {
        histBtn.addEventListener('click', async () => {
          try {
            const hRes = await api.get(`admin/users/${u.id}/history`);
            const rows = hRes.history || [];
            openModal({
              title: `${u.full_name} — Org & Role History (SCD)`,
              bodyHtml: rows.length ? `
                <div class="scd-timeline">
                  ${rows.map((r) => `
                    <div class="scd-row ${r.is_current ? 'is-current' : ''}">
                      <div class="flex-between">
                        <span class="text-strong">${esc(r.designation || 'No Designation')} &middot; ${esc(r.department || 'Unassigned')}</span>
                        <span class="badge ${r.is_current ? 'badge-gold-soft' : 'badge-neutral'}">${r.is_current ? 'Current' : 'Historical'}</span>
                      </div>
                      <div class="text-muted num" style="font-size:12px;">
                        Effective: ${esc(r.effective_from)} &rarr; ${r.effective_to ? esc(r.effective_to) : 'Present'} &middot; By ${esc(r.changed_by_name)}
                      </div>
                      <div style="font-size:12px;">
                        Manager: <strong>${esc(r.reporting_manager || 'Unassigned')}</strong> &middot;
                        Batch: <strong>${esc(r.saturday_batch)}</strong> &middot;
                        Status: <strong>${r.is_active ? 'Active' : 'Exited'}</strong>
                      </div>
                      ${r.change_note ? `<div class="text-muted" style="font-size:12px;">Note: ${esc(r.change_note)}</div>` : ''}
                    </div>
                  `).join('')}
                </div>
              ` : '<div class="empty-state">No SCD history recorded yet.</div>'
            });
          } catch (err) { toast(err.message, 'error'); }
        });
      }

      const pinBtn = container.querySelector('#ep-reset-pin');
      if (pinBtn) {
        pinBtn.addEventListener('click', () => {
          openModal({
            title: `Reset PIN — ${u.full_name}`,
            bodyHtml: `
              <form id="ep-pin-modal-form" class="form-grid">
                <div class="field">
                  <label for="ep-temp-pin">New Temporary PIN (min 4 chars)</label>
                  <input id="ep-temp-pin" type="text" class="input num" value="1234" minlength="4" required />
                </div>
                <div class="flex-row" style="justify-content:flex-end;gap:8px;">
                  <button type="button" class="btn btn-outline" id="ep-pin-cancel">Cancel</button>
                  <button type="submit" class="btn btn-gold">Reset PIN</button>
                </div>
              </form>
            `,
            onMount(box, close) {
              box.querySelector('#ep-pin-cancel').addEventListener('click', close);
              box.querySelector('#ep-pin-modal-form').addEventListener('submit', async (ev) => {
                ev.preventDefault();
                try {
                  const r = await api.post(`admin/users/${u.id}/reset-pin`, { new_pin: box.querySelector('#ep-temp-pin').value });
                  close();
                  toast(r.message, 'success', 'PIN Reset');
                } catch (e) { toast(e.message, 'error'); }
              });
            }
          });
        });
      }
    }

    paintPage();
  }

  /* ==========================================================================
     PEOPLE DIRECTORY (#/people)
     ========================================================================== */
  async function drawDirectory() {
    const year = state.settings.current_active_year;
    const [usersRes, regRes] = await Promise.all([
      api.get(`admin/users?year=${year}`),
      api.get('admin/registrations')
    ]);

    const users = usersRes.users || [];
    const regs = regRes.registrations || [];
    const departments = [...new Set(users.map((u) => u.department).filter(Boolean))].sort();

    const activeUsers = users.filter((u) => u.is_active);
    const activeCount = activeUsers.length;
    const probCount = activeUsers.filter((u) => u.employment_type === 'PROBATION').length;
    const internCount = activeUsers.filter((u) => u.employment_type === 'INTERN').length;
    const batchEligible = activeUsers.filter((u) => !isNoBatchRole(u));
    const batchACount = batchEligible.filter((u) => u.saturday_batch === 'BATCH_A').length;
    const batchBCount = batchEligible.filter((u) => u.saturday_batch === 'BATCH_B').length;
    const selectedIds = new Set();

    container.innerHTML = `
      <div class="page-header">
        <div>
          <h1 class="page-title">People Directory</h1>
        </div>
        <div class="flex-row">
          <button class="btn btn-outline btn-sm" id="ppl-assign-codes" title="Auto-assign STARK-001, STARK-002... chronologically by Joining Date">Assign Emp No. (DoJ)</button>
          <button class="btn btn-outline btn-sm" id="ppl-import-btn">Import Excel / CSV</button>
          <button class="btn btn-outline btn-sm" id="ppl-export-csv">Export CSV</button>
          <button class="btn btn-gold btn-sm" id="ppl-add-btn">+ Add Employee</button>
        </div>
      </div>

      ${regs.length ? `
        <div class="callout callout-gold" style="margin-bottom:18px;">
          <div class="flex-between" style="gap:12px;flex-wrap:wrap;">
            <div>
              <span class="callout-eyebrow">Onboarding Queue &middot; ${regs.length} Pending</span>
              <div class="callout-body"><strong>${regs.length} Pending Registration(s):</strong> New Ornatian(s) waiting for onboarding approval.</div>
            </div>
            <a href="#/approvals" class="btn btn-gold btn-sm">Review Registrations</a>
          </div>
        </div>` : ''}

      <div class="grid-4" style="margin-bottom:18px;">
        <div class="kpi-card highlight is-clickable" data-kpi-filter="ALL" role="button" tabindex="0" title="Show all active team members">
          <div class="kpi-head">
            <span class="kpi-label">Active Team</span>
            <span class="kpi-icon">${icons.kpiUsers}</span>
          </div>
          <span class="kpi-value num">${activeCount}</span>
          <span class="kpi-meta">${departments.length} departments</span>
        </div>

        <div class="kpi-card is-clickable" data-kpi-filter="BATCH_A" role="button" tabindex="0" title="Filter Batch A (1st & 3rd Sat Off)">
          <div class="kpi-head">
            <span class="kpi-label">1st &amp; 3rd Sat Off</span>
            <span class="kpi-icon">${icons.kpiBatchA}</span>
          </div>
          <div class="kpi-batch-main">
            <span class="kpi-batch-tag">Batch A</span>
            <span class="kpi-value num">${batchACount}</span>
          </div>
          <span class="kpi-meta">Active team members</span>
        </div>

        <div class="kpi-card is-clickable" data-kpi-filter="BATCH_B" role="button" tabindex="0" title="Filter Batch B (2nd & 4th Sat Off)">
          <div class="kpi-head">
            <span class="kpi-label">2nd &amp; 4th Sat Off</span>
            <span class="kpi-icon">${icons.kpiBatchB}</span>
          </div>
          <div class="kpi-batch-main">
            <span class="kpi-batch-tag">Batch B</span>
            <span class="kpi-value num">${batchBCount}</span>
          </div>
          <span class="kpi-meta">Active team members</span>
        </div>

        <div class="kpi-card is-clickable" data-kpi-filter="PROB_INTERN" role="button" tabindex="0" title="Filter Probation & Interns">
          <div class="kpi-head">
            <span class="kpi-label">Probation &amp; Interns</span>
            <span class="kpi-icon">${icons.kpiProbation}</span>
          </div>
          <span class="kpi-value num">${probCount + internCount}</span>
          <span class="kpi-meta">${probCount} probation &middot; ${internCount} intern</span>
        </div>
      </div>

      <div class="card">
        <div class="flex-row" style="margin-bottom:14px;">
          <input id="emp-search" type="search" class="input" style="flex:1;min-width:200px;" value="${esc(searchQ)}" placeholder="Search name, mobile, emp no., designation, intern..." />
          <select id="emp-dept" class="input" style="width:auto;min-width:155px;" data-icon='${icons.building}'>
            <option value="">All Departments</option>
            ${departments.map((d) => `<option value="${esc(d)}" ${deptFilter === d ? 'selected' : ''}>${esc(d)}</option>`).join('')}
          </select>
          <select id="emp-batch" class="input" style="width:auto;min-width:140px;" data-icon='${icons.calendar}'>
            <option value="">All Batches</option>
            <option value="BATCH_A" ${batchFilter === 'BATCH_A' ? 'selected' : ''}>Batch A</option>
            <option value="BATCH_B" ${batchFilter === 'BATCH_B' ? 'selected' : ''}>Batch B</option>
          </select>
          <select id="emp-status" class="input" style="width:auto;min-width:125px;" data-icon='${icons.user}'>
            <option value="ACTIVE" ${statusFilter === 'ACTIVE' ? 'selected' : ''}>Active</option>
            <option value="EXITED" ${statusFilter === 'EXITED' ? 'selected' : ''}>Exited</option>
            <option value="ALL" ${statusFilter === 'ALL' ? 'selected' : ''}>All</option>
          </select>
          <button type="button" class="btn btn-outline btn-sm" id="emp-reset-filters" title="Reset all filters">
            <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" style="margin-right:4px;"><polyline points="1 4 1 10 7 10"/><path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10"/></svg>
            Reset
          </button>
        </div>
        <div id="ppl-bulk-bar" style="display:none;margin-bottom:14px;padding:10px 14px;border-radius:12px;border:1px solid var(--accent-soft-border, rgba(251,186,0,0.35));background:var(--accent-soft, rgba(251,186,0,0.08));">
          <div class="flex-between" style="gap:10px;flex-wrap:wrap;">
            <div class="flex-row" style="gap:10px;flex-wrap:wrap;">
              <strong id="ppl-bulk-count" class="mono" style="font-size:13px;">0 selected</strong>
              <span class="text-muted" style="font-size:12px;">Assign Saturday Batch (Directors &amp; Admin are NA):</span>
            </div>
            <div class="flex-row" style="gap:8px;flex-wrap:wrap;">
              <select id="ppl-bulk-batch" class="input" style="width:auto;min-width:190px;padding:6px 10px;font-size:12.5px;">
                <option value="BATCH_A">Batch A (1st &amp; 3rd Sat Off)</option>
                <option value="BATCH_B">Batch B (2nd &amp; 4th Sat Off)</option>
                <option value="ALL_OFF">All Saturdays Off</option>
                <option value="ALL_WORK">All Saturdays Working</option>
              </select>
              <button type="button" class="btn btn-gold btn-sm" id="ppl-bulk-apply">Apply Batch</button>
              <button type="button" class="btn btn-outline btn-sm" id="ppl-bulk-clear">Clear</button>
            </div>
          </div>
        </div>
        <div id="ppl-table-wrap"></div>
      </div>

      ${(() => {
        const deptCounts = new Map();
        const desigCounts = new Map();
        activeUsers.forEach((u) => {
          const d = (u.department || '').trim();
          const r = (u.designation || '').trim();
          if (d) deptCounts.set(d, (deptCounts.get(d) || 0) + 1);
          if (r) desigCounts.set(r, (desigCounts.get(r) || 0) + 1);
        });
        const deptEntries = [...deptCounts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
        const desigEntries = [...desigCounts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
        return `
          <div class="org-summary-grid">
            <div class="card">
              <div class="card-header">
                <h2 class="card-title">Teams &amp; Departments</h2>
                <a href="#/admin/departments" class="btn btn-outline btn-sm">Manage &rarr;</a>
              </div>
              <div class="text-muted" style="font-size:12.5px;">${deptEntries.length} active department${deptEntries.length === 1 ? '' : 's'} across ${activeUsers.length} team members</div>
              <div class="org-mini-grid">
                ${deptEntries.map(([name, cnt]) => `
                  <button type="button" class="org-mini-card ppl-dept-card" data-dept="${esc(name)}">
                    <span class="org-mini-title">${esc(name)}</span>
                    <span class="org-mini-meta"><span class="org-mini-count num">${cnt}</span><span>member${cnt === 1 ? '' : 's'}</span></span>
                  </button>
                `).join('') || '<span class="text-muted">No departments assigned yet.</span>'}
              </div>
            </div>
            <div class="card">
              <div class="card-header">
                <h2 class="card-title">Designations &amp; Roles</h2>
                <a href="#/admin/departments" class="btn btn-outline btn-sm">Manage &rarr;</a>
              </div>
              <div class="text-muted" style="font-size:12.5px;">${desigEntries.length} distinct designation${desigEntries.length === 1 ? '' : 's'}</div>
              <div class="org-mini-grid">
                ${desigEntries.map(([name, cnt]) => `
                  <button type="button" class="org-mini-card ppl-desig-card" data-desig="${esc(name)}">
                    <span class="org-mini-title">${esc(name)}</span>
                    <span class="org-mini-meta"><span class="org-mini-count num">${cnt}</span><span>member${cnt === 1 ? '' : 's'}</span></span>
                  </button>
                `).join('') || '<span class="text-muted">No designations assigned yet.</span>'}
              </div>
            </div>
          </div>
        `;
      })()}
    `;

    function normalizeImportDate(raw) {
      const s = String(raw || '').trim();
      if (!s) return '';
      if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
      // Excel serial date (e.g. 45210)
      if (/^\d{5}$/.test(s)) {
        const dt = new Date(Math.round((Number(s) - 25569) * 86400 * 1000));
        if (!Number.isNaN(dt.getTime())) return dt.toISOString().slice(0, 10);
      }
      // DD/MM/YYYY or DD-MM-YYYY or DD.MM.YYYY
      const dmy = s.match(/^(\d{1,2})[\/\-\.](\d{1,2})[\/\-\.](\d{2,4})$/);
      if (dmy) {
        const dd = dmy[1].padStart(2, '0');
        const mm = dmy[2].padStart(2, '0');
        const yy = dmy[3].length === 2 ? `20${dmy[3]}` : dmy[3];
        return `${yy}-${mm}-${dd}`;
      }
      // DD-MMM-YYYY or DD MMM YYYY (e.g. 15-Aug-2024)
      const mons = { jan: '01', feb: '02', mar: '03', apr: '04', may: '05', jun: '06', jul: '07', aug: '08', sep: '09', oct: '10', nov: '11', dec: '12' };
      const dMonY = s.match(/^(\d{1,2})[\s\-\/]+([a-zA-Z]{3,9})[\s\-\/,]+(\d{2,4})$/);
      if (dMonY) {
        const mKey = dMonY[2].slice(0, 3).toLowerCase();
        if (mons[mKey]) {
          const yy = dMonY[3].length === 2 ? `20${dMonY[3]}` : dMonY[3];
          return `${yy}-${mons[mKey]}-${dMonY[1].padStart(2, '0')}`;
        }
      }
      return '';
    }

    function parseDelimitedRows(text) {
      const clean = String(text || '').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
      if (!clean) return [];
      const firstLine = clean.split('\n')[0] || '';
      const delim = (firstLine.match(/\t/g) || []).length >= 2 ? '\t' : ',';
      const rows = [];
      let row = [], cell = '', inQuotes = false;
      for (let i = 0; i < clean.length; i++) {
        const ch = clean[i];
        if (inQuotes) {
          if (ch === '"' && clean[i + 1] === '"') { cell += '"'; i++; }
          else if (ch === '"') inQuotes = false;
          else cell += ch;
        } else {
          if (ch === '"') inQuotes = true;
          else if (ch === delim) { row.push(cell.trim()); cell = ''; }
          else if (ch === '\n') { row.push(cell.trim()); rows.push(row); row = []; cell = ''; }
          else cell += ch;
        }
      }
      if (cell.length || row.length) { row.push(cell.trim()); rows.push(row); }
      return rows.filter((r) => r.some((c) => c !== ''));
    }

    function mapExcelHeader(h, seenEmergency = { count: 0 }) {
      const k = String(h || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
      if (k === 'nameofemployee' || k === 'employeename' || k === 'fullname' || k === 'name') return 'full_name';
      if (k === 'empno' || k === 'empcode' || k === 'employeeno' || k === 'employeeid') return 'emp_code';
      if (k === 'emergencycontactname' || k.includes('spouseparents') || k.includes('emergencyname') || k === 'spousename') return 'emergency_name';
      if (k === 'emergencycontactphone' || k.includes('phonespouse') || k.includes('spousephone') || k.includes('emergencyphone') || k === 'phone3') return 'emergency_phone';
      if (k === 'emergencycontact') {
        seenEmergency.count += 1;
        return seenEmergency.count === 1 ? 'emergency_name' : 'emergency_phone';
      }
      if (k.includes('joiningdate') || k === 'doj') return 'joining_date';
      if (k.includes('birthdate') || k === 'dob' || k === 'dateofbirth') return 'date_of_birth';
      if (k.includes('anniversary')) return 'anniversary_date';
      if (k.includes('department') || k === 'dept') return 'department';
      if (k.includes('designation') || k === 'role' || k === 'title') return 'designation';
      if (k.includes('bloodgroup') || k === 'blood') return 'blood_group';
      if (k.includes('address')) return 'current_address';
      if (k.includes('qualification')) return 'qualification';
      if (k.includes('workemail') || k.includes('officialemail') || k.includes('officeemail')) return 'work_email';
      if (k.includes('personalemail') || k.includes('email')) return 'email';
      if (k === 'personalphone1' || k === 'phone1' || k === 'mobile' || k === 'primaryphone') return 'mobile';
      if (k === 'phone2' || k === 'altphone' || k === 'alternatephone') return 'alt_phone';
      if (k.includes('officeissuedphone') || k.includes('officephone')) return 'office_phone';
      if (k.includes('insurance')) return 'insurance_details';
      if (k.includes('aadhar') || k.includes('aadhaar')) return 'aadhaar_number';
      if (k.includes('driving') || k.includes('licencse') || k.includes('license')) return 'driving_license';
      if (k === 'panno' || k === 'pan' || k === 'pannumber') return 'pan_number';
      if (k.includes('passport')) return 'passport_number';
      return null;
    }

    function openImportModal() {
      let parsedRecords = [];
      const existingMobiles = new Set(users.map((u) => String(u.mobile || '').replace(/\D+/g, '').slice(-10)));

      openModal({
        title: 'Import Employees (Excel / CSV — 100% Private Local)',
        bodyHtml: `
          <form id="emp-import-form" class="form-grid">
            <div class="callout callout-gold">
              <span class="callout-eyebrow">Private Local Import</span>
              <div class="callout-body">Your Excel/CSV is parsed directly inside your browser and saved only to your database. Select rows in Excel (including header) and press <strong class="mono">Ctrl+C → Ctrl+V</strong> below, or upload a <code class="mono">.csv</code> file.</div>
            </div>

            <div class="flex-row" style="gap:10px;">
              <button type="button" class="btn btn-outline btn-sm" id="imp-pick-file">Upload CSV / TSV File</button>
              <input type="file" id="imp-file-in" accept=".csv,.tsv,.txt" style="display:none;" />
              <span class="text-muted" id="imp-file-name" style="font-size:12px;">Or paste directly from Excel below</span>
            </div>

            <div class="field">
              <label for="imp-paste">Paste Excel Rows (with Header Row)</label>
              <textarea id="imp-paste" class="input" rows="5" placeholder="Sr. No.&#9;Name of Employee&#9;Spouse/Parents Name&#9;Joining Date&#9;Birth Date&#9;..."></textarea>
            </div>

            <div class="form-grid cols-2">
              <div class="field">
                <label>Default Saturday Batch</label>
                <select id="imp-batch" class="input">
                  <option value="BATCH_A">Batch A (1st &amp; 3rd Sat Off)</option>
                  <option value="BATCH_B">Batch B (2nd &amp; 4th Sat Off)</option>
                </select>
              </div>
              <div class="field">
                <label>If Mobile Already Exists</label>
                <select id="imp-dup" class="input">
                  <option value="SKIP">Skip Duplicate</option>
                  <option value="UPDATE">Update Existing Profile</option>
                </select>
              </div>
            </div>

            <div class="form-grid cols-2">
              <div class="field">
                <label>Default Initial PIN</label>
                <input id="imp-pin" class="input num" value="1234" required />
              </div>
              <div class="field">
                <label>Opening Paid Leave (PL)</label>
                <input id="imp-pl" type="number" step="0.5" class="input num" value="${state.settings.default_annual_pl}" />
              </div>
            </div>

            <div id="imp-preview-box"></div>

            <div class="flex-row" style="justify-content:flex-end;gap:10px;margin-top:4px;">
              <button type="button" class="btn btn-outline" id="imp-cancel">Cancel</button>
              <button type="submit" class="btn btn-gold" id="imp-submit" disabled>Import Employees</button>
            </div>
          </form>
        `,
        onMount(box, close) {
          const pasteEl = box.querySelector('#imp-paste');
          const fileIn = box.querySelector('#imp-file-in');
          const fileNameEl = box.querySelector('#imp-file-name');
          const previewBox = box.querySelector('#imp-preview-box');
          const submitBtn = box.querySelector('#imp-submit');

          const runParse = () => {
            const rawRows = parseDelimitedRows(pasteEl.value);
            if (rawRows.length < 2) {
              parsedRecords = [];
              previewBox.innerHTML = '';
              submitBtn.disabled = true;
              submitBtn.textContent = 'Import Employees';
              return;
            }
            const seenEmergency = { count: 0 };
            const headers = rawRows[0].map((h) => mapExcelHeader(h, seenEmergency));
            const recs = [];
            for (let i = 1; i < rawRows.length; i++) {
              const cells = rawRows[i];
              const obj = {};
              headers.forEach((field, idx) => {
                if (!field) return;
                const val = cells[idx] || '';
                if (['joining_date', 'date_of_birth', 'anniversary_date'].includes(field)) {
                  obj[field] = normalizeImportDate(val);
                } else {
                  obj[field] = val;
                }
              });
              const mob = String(obj.mobile || obj.office_phone || '').replace(/\D+/g, '').slice(-10);
              obj._mobile = mob;
              obj._valid = Boolean(obj.full_name && /^[6-9]\d{9}$/.test(mob));
              obj._dup = obj._valid && existingMobiles.has(mob);
              if (obj.full_name || mob) recs.push(obj);
            }
            parsedRecords = recs;
            const validCount = recs.filter((r) => r._valid).length;
            const dupCount = recs.filter((r) => r._dup).length;
            const invalidCount = recs.length - validCount;
            submitBtn.disabled = validCount === 0;
            submitBtn.textContent = `Import ${validCount} Employee${validCount === 1 ? '' : 's'}`;

            previewBox.innerHTML = `
              <div class="alert-box ${invalidCount ? 'alert-warn' : 'alert-success'}" style="margin-top:0;font-size:12.5px;">
                <strong>${recs.length} row(s) detected:</strong> ${validCount} valid &middot; ${dupCount} existing mobile(s) &middot; ${invalidCount} invalid/missing phone
              </div>
              <div class="table-wrap" style="max-height:190px;overflow:auto;margin-top:8px;">
                <table class="data-table" style="font-size:12px;">
                  <thead><tr><th>Name</th><th>Department</th><th>Designation</th><th>Mobile</th><th>Status</th></tr></thead>
                  <tbody>
                    ${recs.slice(0, 8).map((r) => `
                      <tr>
                        <td class="text-strong">${esc(r.full_name || '—')}</td>
                        <td>${esc(r.department || 'General')}</td>
                        <td>${esc(r.designation || '—')}</td>
                        <td class="num">${esc(r._mobile || 'Missing')}</td>
                        <td>${!r._valid ? '<span class="badge badge-rejected">Invalid Phone</span>' : (r._dup ? '<span class="badge badge-pending">Existing</span>' : '<span class="badge badge-approved">Ready</span>')}</td>
                      </tr>
                    `).join('')}
                  </tbody>
                </table>
              </div>
            `;
          };

          box.querySelector('#imp-pick-file').addEventListener('click', () => fileIn.click());
          fileIn.addEventListener('change', () => {
            const f = fileIn.files?.[0];
            if (!f) return;
            fileNameEl.textContent = f.name;
            const reader = new FileReader();
            reader.onload = () => { pasteEl.value = String(reader.result || ''); runParse(); };
            reader.readAsText(f);
            fileIn.value = '';
          });
          pasteEl.addEventListener('input', runParse);
          box.querySelector('#imp-cancel').addEventListener('click', close);

          box.querySelector('#emp-import-form').addEventListener('submit', async (ev) => {
            ev.preventDefault();
            const toSend = parsedRecords.filter((r) => r._valid);
            if (!toSend.length) return;
            submitBtn.disabled = true;
            try {
              const res = await api.post('admin/users/bulk-import', {
                rows: toSend,
                default_batch: box.querySelector('#imp-batch').value,
                duplicate_mode: box.querySelector('#imp-dup').value,
                default_pin: box.querySelector('#imp-pin').value,
                default_opening_pl: box.querySelector('#imp-pl').value
              });
              close();
              toast(res.message, 'success', 'Employees Imported');
              await drawDirectory();
            } catch (err) {
              toast(err.message, 'error');
              submitBtn.disabled = false;
            }
          });
        }
      });
    }

    container.querySelector('#ppl-assign-codes').addEventListener('click', () => {
      const eligible = users
        .filter((u) => u.employment_type !== 'INTERN')
        .sort((a, b) => String(a.joining_date || '').localeCompare(String(b.joining_date || '')) || a.id - b.id);
      openModal({
        title: 'Assign Employee Numbers by Date of Joining',
        bodyHtml: `
          <div class="callout callout-gold" style="margin-bottom:14px;">
            <span class="callout-eyebrow">Chronological DoJ Numbering</span>
            <div class="callout-body">This will assign <strong>STARK-001</strong> through <strong>STARK-${String(eligible.length).padStart(3, '0')}</strong> to all ${eligible.length} non-intern team member(s), sorted chronologically by their Joining Date. Interns remain unassigned.</div>
          </div>
          <div class="table-wrap" style="max-height:220px;overflow:auto;margin-bottom:14px;">
            <table class="data-table" style="font-size:12px;">
              <thead><tr><th>New Emp No.</th><th>Name</th><th>Joining Date</th><th>Current</th></tr></thead>
              <tbody>
                ${eligible.map((u, idx) => `
                  <tr>
                    <td class="mono text-strong">STARK-${String(idx + 1).padStart(3, '0')}</td>
                    <td>${esc(u.full_name)}</td>
                    <td class="num">${fmtDate(u.joining_date)}</td>
                    <td class="mono text-muted">${esc(u.emp_code || '—')}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
          <div class="flex-row" style="justify-content:flex-end;gap:10px;">
            <button type="button" class="btn btn-outline" id="ac-cancel">Cancel</button>
            <button type="button" class="btn btn-gold" id="ac-confirm">Assign STARK-001 to STARK-${String(eligible.length).padStart(3, '0')}</button>
          </div>
        `,
        onMount(box, close) {
          box.querySelector('#ac-cancel').addEventListener('click', close);
          const btn = box.querySelector('#ac-confirm');
          btn.addEventListener('click', async () => {
            btn.disabled = true;
            try {
              const res = await api.post('admin/users/assign-emp-codes', { prefix: 'OCPL' });
              close();
              toast(res.message, 'success', 'Employee Numbers Updated');
              await drawDirectory();
            } catch (err) {
              toast(err.message, 'error');
              btn.disabled = false;
            }
          });
        }
      });
    });

    container.querySelector('#ppl-import-btn').addEventListener('click', openImportModal);

    container.querySelector('#ppl-export-csv').addEventListener('click', () => {
      if (!isDemoMode()) {
        window.location.href = api.exportEmployeesUrl();
        return;
      }
      const rows = users.map((u, i) => [
        i + 1,
        u.employment_type === 'INTERN' ? '' : (u.emp_code || ''),
        u.full_name,
        u.employment_type || 'FULL_TIME',
        u.emergency_name || '',
        u.emergency_relation || '',
        u.joining_date || '',
        u.exit_date || '',
        u.date_of_birth || '',
        u.anniversary_date || '',
        u.department,
        u.designation || '',
        isNoBatchRole(u) ? 'NA' : u.saturday_batch,
        u.blood_group || '',
        u.current_address || '',
        u.qualification || '',
        u.email || '',
        u.work_email || '',
        u.mobile,
        u.alt_phone || '',
        u.emergency_phone || '',
        u.insurance_details || '',
        u.aadhaar_number || '',
        u.driving_license || '',
        u.pan_number || '',
        u.passport_number || '',
        u.bank_name || '',
        u.bank_account_no || '',
        u.bank_ifsc || '',
        u.uan_number || '',
        u.esic_number || '',
        u.is_active ? 'Active' : 'Exited',
        u.docs_drive_url || '',
        u.hr_notes || ''
      ]);
      downloadCsv(`avengers-hr-employee-master-${todayIstYmd()}.csv`, [
        'Sr. No.', 'Emp No.', 'Name of Employee', 'Employment Type', 'Spouse/Parents Name', 'Relation',
        'Joining Date', 'Exit Date', 'Birth Date', 'Anniversary', 'Department', 'Designation', 'Saturday Batch',
        'Blood Group', 'Address', 'Qualification', 'Personal Email', 'Work Email', 'Phone 1', 'Phone 2', 'Phone 3 Spouse',
        'Insurance', 'Aadhaar', 'Driving License', 'PAN No', 'Passport',
        'Bank Name', 'Account No', 'IFSC', 'UAN', 'ESIC', 'Status', 'Docs Drive URL', 'HR Notes'
      ], rows);
      toast('Employee Master CSV downloaded.', 'success');
    });

    container.querySelector('#ppl-add-btn').addEventListener('click', () => {
      openUserModal(null, async (newId) => {
        if (newId && navigate) navigate(`#/people/${newId}`);
        else await drawDirectory();
      });
    });

    const tableMount = container.querySelector('#ppl-table-wrap');
    const bulkBar = container.querySelector('#ppl-bulk-bar');
    const bulkCountEl = container.querySelector('#ppl-bulk-count');

    function syncBulkBar() {
      const cnt = selectedIds.size;
      if (bulkBar) bulkBar.style.display = cnt > 0 ? '' : 'none';
      if (bulkCountEl) bulkCountEl.textContent = `${cnt} employee${cnt === 1 ? '' : 's'} selected`;
    }

    container.querySelector('#ppl-bulk-clear').addEventListener('click', () => {
      selectedIds.clear();
      renderTable();
    });
    container.querySelector('#ppl-bulk-apply').addEventListener('click', async () => {
      const ids = [...selectedIds];
      if (!ids.length) return;
      const batchVal = container.querySelector('#ppl-bulk-batch').value;
      const btn = container.querySelector('#ppl-bulk-apply');
      btn.disabled = true;
      try {
        const res = await api.post('admin/users/bulk-batch', { user_ids: ids, saturday_batch: batchVal });
        selectedIds.clear();
        toast(res.message, 'success', 'Saturday Batch Updated');
        await drawDirectory();
      } catch (err) {
        toast(err.message, 'error');
        btn.disabled = false;
      }
    });

    function renderTable() {
      const q = searchQ.trim().toLowerCase();
      const filtered = users.filter((u) => {
        if (statusFilter === 'ACTIVE' && !u.is_active) return false;
        if (statusFilter === 'EXITED' && u.is_active) return false;
        if (deptFilter && u.department !== deptFilter) return false;
        if (batchFilter && (isNoBatchRole(u) || u.saturday_batch !== batchFilter)) return false;
        if (typeFilter === 'PROB_INTERN' && !['PROBATION', 'INTERN'].includes(u.employment_type)) return false;
        if (q) {
          const hay = `${u.full_name} ${u.mobile} ${u.emp_code || ''} ${u.designation || ''} ${u.department} ${u.email || ''} ${u.work_email || ''} ${u.employment_type || ''}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });

      const selectableVisible = filtered.filter((u) => !isNoBatchRole(u));
      const allVisibleSelected = selectableVisible.length > 0 && selectableVisible.every((u) => selectedIds.has(u.id));
      syncBulkBar();

      container.querySelectorAll('.kpi-card[data-kpi-filter]').forEach((card) => {
        const mode = card.dataset.kpiFilter;
        const active =
          (mode === 'ALL' && !deptFilter && !batchFilter && !typeFilter && statusFilter === 'ACTIVE' && !searchQ) ||
          (mode === 'BATCH_A' && batchFilter === 'BATCH_A') ||
          (mode === 'BATCH_B' && batchFilter === 'BATCH_B') ||
          (mode === 'PROB_INTERN' && typeFilter === 'PROB_INTERN');
        card.classList.toggle('is-filter-active', active);
      });
      container.querySelectorAll('.ppl-dept-card').forEach((card) => {
        card.classList.toggle('is-active', deptFilter === card.dataset.dept);
      });
      container.querySelectorAll('.ppl-desig-card').forEach((card) => {
        card.classList.toggle('is-active', searchQ.trim().toLowerCase() === card.dataset.desig.trim().toLowerCase());
      });

      if (!filtered.length) {
        tableMount.innerHTML = '<div class="empty-state">No employees match your current filter.</div>';
        return;
      }

      tableMount.innerHTML = `
        <div class="desktop-table">
          <div class="table-wrap">
            <table class="data-table people-table">
              <thead>
                <tr>
                  <th style="width:36px;text-align:center;">
                    <input type="checkbox" id="ppl-select-all" title="Select all eligible employees for bulk batch assignment" ${allVisibleSelected ? 'checked' : ''} ${selectableVisible.length ? '' : 'disabled'} />
                  </th>
                  <th style="width:48px;">Sr. No.</th>
                  <th>Emp No.</th>
                  <th style="width:52px;">Photo</th>
                  <th>Name</th>
                  <th>Dept</th>
                  <th>Designation</th>
                  <th>Mobile</th>
                  <th>Batch</th>
                  <th>Leaves</th>
                </tr>
              </thead>
              <tbody>
                ${filtered.map((u, idx) => {
                  const isIntern = u.employment_type === 'INTERN';
                  const noBatch = isNoBatchRole(u);
                  const displayCode = (!isIntern && u.emp_code) ? esc(u.emp_code) : '<span class="text-muted">—</span>';
                  return `
                    <tr class="emp-row" data-id="${u.id}" style="cursor:pointer;" title="Click to open ${esc(u.full_name)}'s profile">
                      <td style="text-align:center;" class="ppl-chk-cell">
                        ${noBatch
                          ? '<span class="text-muted" style="font-size:11px;" title="Directors & Admin have NA batch">—</span>'
                          : `<input type="checkbox" class="ppl-row-chk" data-uid="${u.id}" ${selectedIds.has(u.id) ? 'checked' : ''} aria-label="Select ${esc(u.full_name)}" />`}
                      </td>
                      <td class="mono-index">${String(idx + 1).padStart(2, '0')}</td>
                      <td class="mono text-strong" style="white-space:nowrap;font-size:12.5px;">${displayCode}</td>
                      <td>${avatarHtml(u.full_name, u.avatar_url, 'sm')}</td>
                      <td>
                        <div class="flex-row" style="gap:6px;flex-wrap:nowrap;">
                          <span class="text-strong" style="white-space:nowrap;">${esc(u.full_name)}</span>
                          ${u.employment_type === 'PROBATION' ? '<span class="badge badge-gold-soft" style="padding:1px 7px;font-size:10px;">Probation</span>' : ''}
                          ${isIntern ? '<span class="badge badge-intern" style="padding:1px 7px;font-size:10px;">Intern</span>' : ''}
                          ${!u.is_active ? '<span class="badge badge-cancelled" style="padding:1px 7px;font-size:10px;">Exited</span>' : ''}
                        </div>
                      </td>
                      <td>${esc(u.department)}</td>
                      <td class="text-muted" style="color:var(--text-body);">${esc(u.designation || u.role)}</td>
                      <td class="mono" style="white-space:nowrap;font-size:12.5px;">${esc(u.mobile)}</td>
                      <td style="white-space:nowrap;" title="${esc(shortBatch(u.saturday_batch, u))}">
                        <span class="badge ${batchBadgeClass(u.saturday_batch, u)} mono">${esc(compactBatchTag(u.saturday_batch, u))}</span>
                      </td>
                      <td class="mono" style="white-space:nowrap;font-size:12.5px;">
                        ${u.role === 'DIRECTOR'
                          ? '<span class="badge badge-gold-soft">Director</span>'
                          : `<strong class="text-gold">${u.balances.pl_balance}</strong> PL &middot; <strong class="text-strong">${u.balances.co_balance}</strong> HW`}
                      </td>
                    </tr>
                  `;
                }).join('')}
              </tbody>
            </table>
          </div>
        </div>
        <div class="mobile-cards">
          ${selectableVisible.length ? `
            <div class="flex-between" style="margin-bottom:8px;padding:0 2px;">
              <label style="display:inline-flex;align-items:center;gap:8px;font-size:12.5px;font-weight:600;cursor:pointer;">
                <input type="checkbox" id="ppl-select-all-mob" ${allVisibleSelected ? 'checked' : ''} />
                <span>Select all (${selectableVisible.length}) for Batch</span>
              </label>
            </div>
          ` : ''}
          ${filtered.map((u) => {
            const isIntern = u.employment_type === 'INTERN';
            const noBatch = isNoBatchRole(u);
            return `
              <div class="list-card emp-row" data-id="${u.id}" style="cursor:pointer;">
                <div class="flex-between" style="flex-wrap:nowrap;">
                  <div class="flex-row" style="gap:10px;flex-wrap:nowrap;min-width:0;">
                    ${!noBatch ? `<input type="checkbox" class="ppl-row-chk" data-uid="${u.id}" ${selectedIds.has(u.id) ? 'checked' : ''} aria-label="Select ${esc(u.full_name)}" />` : ''}
                    ${avatarHtml(u.full_name, u.avatar_url, 'sm')}
                    <div style="min-width:0;">
                      <div class="flex-row" style="gap:6px;">
                        <span class="text-strong" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(u.full_name)}</span>
                        ${u.employment_type === 'PROBATION' ? '<span class="badge badge-gold-soft" style="padding:1px 7px;font-size:10px;">Probation</span>' : ''}
                        ${isIntern ? '<span class="badge badge-intern" style="padding:1px 7px;font-size:10px;">Intern</span>' : ''}
                      </div>
                      <div class="text-muted" style="font-size:12px;">${(!isIntern && u.emp_code) ? `<span class="mono-id">${esc(u.emp_code)}</span> &middot; ` : ''}${esc(u.department)}</div>
                    </div>
                  </div>
                  <span class="dir-chevron" aria-hidden="true">&rarr;</span>
                </div>
                <div class="text-muted mono" style="font-size:12px;">
                  ${u.role === 'DIRECTOR'
                    ? '<span class="badge badge-gold-soft" style="padding:1px 7px;font-size:10px;">Director</span> &middot; <span class="badge badge-neutral mono" style="padding:1px 7px;font-size:10px;">NA</span>'
                    : `<strong class="text-gold">${u.balances.pl_balance}</strong> PL &middot; <strong class="text-strong">${u.balances.co_balance}</strong> HW &middot; <span class="badge ${batchBadgeClass(u.saturday_batch, u)} mono" style="padding:1px 7px;font-size:10px;">${esc(compactBatchTag(u.saturday_batch, u))}</span>`}
                </div>
              </div>
            `;
          }).join('')}
        </div>
      `;

      const bindSelectAll = (el) => {
        if (!el) return;
        el.addEventListener('change', (ev) => {
          ev.stopPropagation();
          if (el.checked) selectableVisible.forEach((u) => selectedIds.add(u.id));
          else selectableVisible.forEach((u) => selectedIds.delete(u.id));
          renderTable();
        });
      };
      bindSelectAll(tableMount.querySelector('#ppl-select-all'));
      bindSelectAll(tableMount.querySelector('#ppl-select-all-mob'));

      tableMount.querySelectorAll('.ppl-chk-cell').forEach((cell) => {
        cell.addEventListener('click', (ev) => ev.stopPropagation());
      });
      tableMount.querySelectorAll('.ppl-row-chk').forEach((chk) => {
        chk.addEventListener('click', (ev) => ev.stopPropagation());
        chk.addEventListener('change', () => {
          const id = Number(chk.dataset.uid);
          if (chk.checked) selectedIds.add(id);
          else selectedIds.delete(id);
          renderTable();
        });
      });

      tableMount.querySelectorAll('.emp-row').forEach((el) => {
        el.addEventListener('click', () => {
          if (navigate) navigate(`#/people/${el.dataset.id}`);
          else window.location.hash = `#/people/${el.dataset.id}`;
        });
      });
    }

    const syncSelectEl = (id, val) => {
      const sel = container.querySelector(id);
      if (sel) {
        sel.value = val;
        sel.dispatchEvent(new Event('change', { bubbles: true }));
      }
    };
    const resetAllFilters = () => {
      searchQ = '';
      deptFilter = '';
      batchFilter = '';
      typeFilter = '';
      statusFilter = 'ACTIVE';
      const inp = container.querySelector('#emp-search');
      if (inp) inp.value = '';
      syncSelectEl('#emp-dept', '');
      syncSelectEl('#emp-batch', '');
      syncSelectEl('#emp-status', 'ACTIVE');
      renderTable();
    };

    container.querySelector('#emp-search').addEventListener('input', (e) => { searchQ = e.target.value; renderTable(); });
    container.querySelector('#emp-dept').addEventListener('change', (e) => { deptFilter = e.target.value; renderTable(); });
    container.querySelector('#emp-batch').addEventListener('change', (e) => { batchFilter = e.target.value; renderTable(); });
    container.querySelector('#emp-status').addEventListener('change', (e) => { statusFilter = e.target.value; renderTable(); });
    container.querySelector('#emp-reset-filters').addEventListener('click', resetAllFilters);

    container.querySelectorAll('.kpi-card[data-kpi-filter]').forEach((card) => {
      const applyKpiFilter = () => {
        const mode = card.dataset.kpiFilter;
        if (mode === 'ALL') {
          resetAllFilters();
          return;
        }
        statusFilter = 'ACTIVE';
        syncSelectEl('#emp-status', 'ACTIVE');
        if (mode === 'BATCH_A' || mode === 'BATCH_B') {
          typeFilter = '';
          batchFilter = batchFilter === mode ? '' : mode;
          syncSelectEl('#emp-batch', batchFilter);
        } else if (mode === 'PROB_INTERN') {
          batchFilter = '';
          syncSelectEl('#emp-batch', '');
          typeFilter = typeFilter === 'PROB_INTERN' ? '' : 'PROB_INTERN';
        }
        renderTable();
      };
      card.addEventListener('click', applyKpiFilter);
      card.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          applyKpiFilter();
        }
      });
    });

    container.querySelectorAll('.ppl-dept-card').forEach((card) => {
      card.addEventListener('click', () => {
        deptFilter = deptFilter === card.dataset.dept ? '' : card.dataset.dept;
        syncSelectEl('#emp-dept', deptFilter);
        window.scrollTo({ top: 0, behavior: 'smooth' });
      });
    });
    container.querySelectorAll('.ppl-desig-card').forEach((card) => {
      card.addEventListener('click', () => {
        const val = card.dataset.desig;
        searchQ = searchQ.trim().toLowerCase() === val.trim().toLowerCase() ? '' : val;
        const inp = container.querySelector('#emp-search');
        if (inp) inp.value = searchQ;
        renderTable();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      });
    });

    renderTable();
  }

  if (empId) {
    await drawEmployeePage(empId);
  } else {
    await drawDirectory();
  }
}
