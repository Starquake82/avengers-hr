/**
 * AvengersAssemble — Unified API Client
 * - Automatically connects live to PHP 8 + MySQL API (/api/*) when reachable.
 * - Falls back cleanly to a full-featured Local Interactive Preview Engine (localStorage)
 *   mirroring every RBAC rule, EW -> CO/Monetary settlement, self-registration approval,
 *   Batch A/B calendar calculation, carry-forward, and notification.
 */

import {
  calculateLeaveDays,
  validateExtraWorkDate,
  todayIstYmd,
  setSaturdayPauseFromSettings
} from './calendar-engine.js';
import {
  canUserPublishNotices,
  noticeAudienceLabel,
  renderLetterheadPaperHtml,
  renderPersonalEmailHtml
} from './email-templates.js';

const DEMO_STORE_KEY = 'ornate_leave_demo_db_v8';
const DEMO_SESSION_KEY = 'ornate_leave_demo_uid_v8';

let apiMode = null; // 'live' | 'demo'

export async function detectApiMode() {
  if (apiMode) return apiMode;
  if (window.location.protocol === 'file:') {
    apiMode = 'demo';
    return apiMode;
  }
  try {
    const res = await fetch('./api/health', { method: 'GET', credentials: 'include' });
    if (res.ok) {
      const json = await res.json();
      if (json && json.ok) {
        apiMode = 'live';
        return apiMode;
      }
    }
  } catch (_) {}
  apiMode = 'demo';
  return apiMode;
}

export function isDemoMode() {
  return apiMode === 'demo';
}

export function resetDemoDatabase() {
  localStorage.removeItem(DEMO_STORE_KEY);
  localStorage.removeItem(DEMO_SESSION_KEY);
}

async function liveRequest(method, path, body = null) {
  const opts = {
    method,
    credentials: 'include',
    headers: {
      Accept: 'application/json',
      'X-Requested-With': 'StarkPWA'
    }
  };
  if (body !== null) {
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(body);
  }
  const res = await fetch(`./api/${path}`, opts);
  const data = await res.json().catch(() => ({ ok: false, error: 'Unexpected server response.' }));
  if (!res.ok || data.ok === false) {
    const err = new Error(data.error || `Request failed (${res.status})`);
    err.status = res.status;
    throw err;
  }
  return data;
}

export const api = {
  async get(path) {
    await detectApiMode();
    return apiMode === 'live' ? liveRequest('GET', path) : demoRouter('GET', path, null);
  },
  async post(path, body = {}) {
    await detectApiMode();
    return apiMode === 'live' ? liveRequest('POST', path, body) : demoRouter('POST', path, body);
  },
  async put(path, body = {}) {
    await detectApiMode();
    return apiMode === 'live' ? liveRequest('PUT', path, body) : demoRouter('PUT', path, body);
  },
  async del(path, body = null) {
    await detectApiMode();
    return apiMode === 'live' ? liveRequest('DELETE', path, body) : demoRouter('DELETE', path, body);
  },
  exportPayrollUrl(year, month = '') {
    const q = new URLSearchParams({ year: String(year) });
    if (month) q.set('month', String(month));
    return `./api/admin/export/payroll?${q.toString()}`;
  },
  exportEmployeesUrl() {
    return './api/admin/export/employees';
  }
};

/* ============================================================================
   LOCAL INTERACTIVE PREVIEW ENGINE (Mirrors api/controllers/*.php 1:1)
   ============================================================================ */

function createSeedDemoDb() {
  const now = new Date().toISOString().replace('T', ' ').slice(0, 19);
  return {
    seq: { user: 18, leave: 10, extra: 10, ledger: 50, settlement: 10, notif: 30, holiday: 20, audit: 20, ann: 5, email: 20, travel: 10, route: 10 },
    settings: {
      id: 1,
      company_name: 'Stark Industries Pvt. Ltd.',
      default_annual_pl: 15,
      fifth_saturday_working: true,
      prorata_new_joiners: true,
      allow_half_day: true,
      sandwich_rule: false,
      carry_forward_cap: null,
      current_active_year: 2026,
      email_push_enabled: true,
      smtp_host: 'mail.starkindustries.demo',
      smtp_port: 465,
      smtp_encryption: 'ssl',
      smtp_username: 'hr@starkindustries.demo',
      smtp_from_email: 'hr@starkindustries.demo',
      smtp_from_name: 'Stark Industries Pvt. Ltd.',
      saturday_pause_active: false,
      saturday_pause_start: null,
      saturday_pause_end: null,
      fuel_rate_per_km: 4.0,
      outstation_daily_rate: 400.0
    },
    users: [
      { id: 1, emp_code: 'STARK-001', mobile: '9822000001', alt_phone: '9822011001', pin: '1234', full_name: 'Tony Stark', email: 'tony@starkindustries.demo', department: 'Leadership', designation: 'Managing Director', role: 'DIRECTOR', saturday_batch: 'BATCH_A', employment_type: 'FULL_TIME', reporting_manager: 'Board', joining_date: '2018-01-01', exit_date: null, date_of_birth: '1981-04-12', anniversary_date: '2009-11-24', blood_group: 'O+', qualification: 'M.S. — Electrical Engg. & Physics (MIT)', current_address: '10880 Malibu Point, Malibu, CA 90265', emergency_name: 'Pepper Potts', emergency_relation: 'Spouse', emergency_phone: '9822100001', pan_number: 'ABCPD1234F', aadhaar_number: '4521-8890-1201', driving_license: 'MH12-20040089123', passport_number: 'Z4829104', insurance_details: 'Stark Shield Corporate Group · #SH-STARK-001', bank_name: 'HDFC Bank', bank_account_no: '501002348901', bank_ifsc: 'HDFC0000148', uan_number: '100982340001', esic_number: '', docs_drive_url: 'https://drive.google.com', hr_notes: 'Founding Director', registration_status: 'APPROVED', must_change_pin: false, is_active: true, email_opt_in: true, push_opt_in: true, created_at: '2018-01-01 09:00:00' },
      { id: 2, emp_code: 'STARK-002', mobile: '9822000002', alt_phone: '9822011002', pin: '1234', full_name: 'Steve Rogers', email: 'steve@starkindustries.demo', department: 'Leadership', designation: 'Creative Director', role: 'DIRECTOR', saturday_batch: 'BATCH_B', employment_type: 'FULL_TIME', reporting_manager: 'Board', joining_date: '2018-01-01', exit_date: null, date_of_birth: '1984-09-22', anniversary_date: '2012-02-18', blood_group: 'B+', qualification: 'B.F.A. — Illustration & Strategic Command', current_address: '569 Leaman Place, Brooklyn, NY 11201', emergency_name: 'Sam Wilson', emergency_relation: 'Spouse', emergency_phone: '9822100002', pan_number: 'ABCPK5678G', aadhaar_number: '6712-3345-8812', driving_license: 'MH12-20070045210', passport_number: 'V7734120', insurance_details: 'Stark Shield Corporate Group · #SH-STARK-002', bank_name: 'ICICI Bank', bank_account_no: '003901552310', bank_ifsc: 'ICIC0000039', uan_number: '100982340002', esic_number: '', docs_drive_url: '', hr_notes: '', registration_status: 'APPROVED', must_change_pin: false, is_active: true, email_opt_in: true, push_opt_in: true, created_at: '2018-01-01 09:00:00' },
      { id: 3, emp_code: 'SYS-ADM', mobile: '9822000000', alt_phone: '', pin: '1234', full_name: 'J.A.R.V.I.S. HR Admin', email: 'jarvis@starkindustries.demo', department: 'Administration', designation: 'System Admin Account', role: 'ADMIN', saturday_batch: 'ALL_WORK', employment_type: 'FULL_TIME', reporting_manager: '', joining_date: '2018-01-01', exit_date: null, date_of_birth: null, anniversary_date: null, blood_group: '', qualification: '', current_address: '', emergency_name: '', emergency_relation: '', emergency_phone: '', pan_number: '', aadhaar_number: '', driving_license: '', passport_number: '', insurance_details: '', bank_name: '', bank_account_no: '', bank_ifsc: '', uan_number: '', esic_number: '', docs_drive_url: '', hr_notes: 'Dedicated system HR Admin account', registration_status: 'APPROVED', must_change_pin: false, is_active: true, email_opt_in: true, push_opt_in: true, created_at: '2018-01-01 09:00:00' },
      { id: 9, emp_code: 'STARK-003', mobile: '9822000015', alt_phone: '9765400015', pin: '1234', full_name: 'Pepper Potts', email: 'pepper@starkindustries.demo', department: 'HR & Operations', designation: 'HR & Operations Manager', role: 'EMPLOYEE', saturday_batch: 'BATCH_A', employment_type: 'FULL_TIME', reporting_manager: 'Tony Stark', joining_date: '2020-04-01', exit_date: null, date_of_birth: '1991-12-08', anniversary_date: '2018-12-02', blood_group: 'A+', qualification: 'MBA — Operations & Executive Management', current_address: '200 Park Avenue, Midtown, NY 10166', emergency_name: 'Happy Hogan', emergency_relation: 'Father', emergency_phone: '9822100003', pan_number: 'BDEPJ4412K', aadhaar_number: '7890-1122-3344', driving_license: 'MH12-20130091234', passport_number: 'P8812093', insurance_details: 'Stark Shield Corporate Group · #SH-STARK-003', bank_name: 'Axis Bank', bank_account_no: '918010045672', bank_ifsc: 'UTIB0000103', uan_number: '100982340003', esic_number: '', docs_drive_url: 'https://drive.google.com', hr_notes: 'Personal employee record (separate from System HR Admin login)', registration_status: 'APPROVED', must_change_pin: false, is_active: true, email_opt_in: true, push_opt_in: true, created_at: '2020-04-01 09:00:00' },
      { id: 4, emp_code: 'STARK-011', mobile: '9822000011', alt_phone: '8888400011', pin: '1234', full_name: 'Bruce Banner', email: 'bruce@starkindustries.demo', department: 'R&D Labs', designation: 'Principal R&D Architect', role: 'EMPLOYEE', saturday_batch: 'BATCH_A', employment_type: 'FULL_TIME', reporting_manager: 'Tony Stark', joining_date: '2023-06-15', exit_date: null, date_of_birth: '1997-07-19', anniversary_date: null, blood_group: 'O+', qualification: 'Ph.D. — Nuclear Physics & Biochemistry', current_address: 'Culver Labs Annex, Upstate NY 12508', emergency_name: 'Betty Ross', emergency_relation: 'Father', emergency_phone: '9822100011', pan_number: 'DFGPP8821M', aadhaar_number: '5512-9043-7721', driving_license: 'MH12-20160077412', passport_number: 'W1904421', insurance_details: 'Stark Shield Corporate Group · #SH-STARK-011', bank_name: 'HDFC Bank', bank_account_no: '501004569912', bank_ifsc: 'HDFC0000148', uan_number: '100982340011', esic_number: '', docs_drive_url: 'https://drive.google.com', hr_notes: 'Leads trade show 3D visualizations', registration_status: 'APPROVED', must_change_pin: false, is_active: true, email_opt_in: true, push_opt_in: true, created_at: '2023-06-15 09:00:00' },
      { id: 5, emp_code: 'STARK-012', mobile: '9822000012', alt_phone: '9850200012', pin: '1234', full_name: 'Natasha Romanoff', email: 'natasha@starkindustries.demo', department: 'Brand Strategy', designation: 'Senior Brand Strategist', role: 'EMPLOYEE', saturday_batch: 'BATCH_B', employment_type: 'FULL_TIME', reporting_manager: 'Steve Rogers', joining_date: '2022-03-01', exit_date: null, date_of_birth: '1995-11-30', anniversary_date: '2023-05-07', blood_group: 'AB+', qualification: 'M.A. — Strategic Communications & Ops', current_address: '742 Upper East Side, Manhattan, NY 10021', emergency_name: 'Clint Barton', emergency_relation: 'Mother', emergency_phone: '9822100012', pan_number: 'CEKPG3190Q', aadhaar_number: '3219-4480-6109', driving_license: 'MH12-20150034890', passport_number: 'T5520198', insurance_details: 'Stark Shield Corporate Group · #SH-STARK-012', bank_name: 'SBI', bank_account_no: '30981234561', bank_ifsc: 'SBIN0004120', uan_number: '100982340012', esic_number: '', docs_drive_url: '', hr_notes: '', registration_status: 'APPROVED', must_change_pin: false, is_active: true, email_opt_in: true, push_opt_in: true, created_at: '2022-03-01 09:00:00' },
      { id: 6, emp_code: 'STARK-013', mobile: '9822000013', alt_phone: '9922800013', pin: '1234', full_name: 'Thor Odinson', email: 'thor@starkindustries.demo', department: 'R&D Labs', designation: 'Field Production Lead', role: 'EMPLOYEE', saturday_batch: 'BATCH_A', employment_type: 'FULL_TIME', reporting_manager: 'Tony Stark', joining_date: '2024-01-10', exit_date: null, date_of_birth: '1994-02-14', anniversary_date: '2021-04-25', blood_group: 'B+', qualification: 'Diploma in Mechanical & Fabrication Engg.', current_address: '12 Harbor View, New Asgard Coast', emergency_name: 'Jane Foster', emergency_relation: 'Spouse', emergency_phone: '9822100013', pan_number: 'FHJPS7712R', aadhaar_number: '8120-5591-2389', driving_license: 'MH12-20140062901', passport_number: '', insurance_details: 'Stark Shield Corporate Group · #SH-STARK-013', bank_name: 'Kotak Mahindra', bank_account_no: '741299004512', bank_ifsc: 'KKBK0000721', uan_number: '100982340013', esic_number: '3310984512', docs_drive_url: '', hr_notes: 'Frequent outstation expo site supervision', registration_status: 'APPROVED', must_change_pin: false, is_active: true, email_opt_in: true, push_opt_in: true, created_at: '2024-01-10 09:00:00' },
      { id: 7, emp_code: 'STARK-014', mobile: '9822000014', alt_phone: '', pin: '1234', full_name: 'Wanda Maximoff', email: 'wanda@starkindustries.demo', department: 'Events & Films', designation: 'Account Manager', role: 'EMPLOYEE', saturday_batch: 'BATCH_B', employment_type: 'PROBATION', reporting_manager: 'Steve Rogers', joining_date: '2026-07-01', exit_date: null, date_of_birth: '1998-05-03', anniversary_date: null, blood_group: 'A-', qualification: 'M.A. — Media & Communication', current_address: '410 Westview Drive, NJ 07090', emergency_name: 'Vision Synthezoid', emergency_relation: 'Father', emergency_phone: '9822100014', pan_number: 'GHKPN2245T', aadhaar_number: '9912-6670-4418', driving_license: 'KL07-20190011245', passport_number: 'U3309182', insurance_details: 'Stark Shield Corporate Group · #SH-STARK-014', bank_name: 'HDFC Bank', bank_account_no: '501007782341', bank_ifsc: 'HDFC0000148', uan_number: '', esic_number: '', docs_drive_url: '', hr_notes: 'Probation ends Dec 31, 2026', registration_status: 'APPROVED', must_change_pin: false, is_active: true, email_opt_in: true, push_opt_in: true, created_at: '2026-07-01 09:00:00' },
      { id: 10, emp_code: null, mobile: '9822000016', alt_phone: '', pin: '1234', full_name: 'Peter Parker', email: 'webteam@starkindustries.demo', department: 'Digital & Web', designation: 'UI/UX Design Intern', role: 'EMPLOYEE', saturday_batch: 'BATCH_A', employment_type: 'INTERN', reporting_manager: 'Steve Rogers', joining_date: '2026-09-01', exit_date: null, date_of_birth: '2003-08-14', anniversary_date: null, blood_group: 'O+', qualification: 'B.S. (Final Year) — Midtown Science & Tech', current_address: '20 Ingram Street, Queens, NY 11375', emergency_name: 'May Parker', emergency_relation: 'Father', emergency_phone: '9822100016', pan_number: 'KLMPT9012D', aadhaar_number: '6410-2298-5501', driving_license: '', passport_number: '', insurance_details: 'College Student Cover', bank_name: 'SBI', bank_account_no: '41098823410', bank_ifsc: 'SBIN0004120', uan_number: '', esic_number: '', docs_drive_url: '', hr_notes: 'Digital & Web team (shares webteam@starkindustries.demo)', registration_status: 'APPROVED', must_change_pin: false, is_active: true, email_opt_in: true, push_opt_in: true, can_post_notices: false, created_at: '2026-09-01 09:00:00' },
      { id: 11, emp_code: 'STARK-015', mobile: '9822000017', alt_phone: '9765112233', pin: '1234', full_name: 'Shuri Udaku', email: 'webteam@starkindustries.demo', department: 'Digital & Web', designation: 'Web & Interactive Lead', role: 'EMPLOYEE', saturday_batch: 'BATCH_B', employment_type: 'FULL_TIME', reporting_manager: 'Steve Rogers', joining_date: '2023-02-01', exit_date: null, date_of_birth: '1996-03-11', anniversary_date: null, blood_group: 'B+', qualification: 'M.S. — Vibranium Systems & Web Engg.', current_address: 'Golden City Tech Hub, Birnin Zana', emergency_name: 'Ramonda Udaku', emergency_relation: 'Father', emergency_phone: '9822100017', pan_number: 'LMNPJ6621R', aadhaar_number: '5190-3321-8840', driving_license: 'MH12-20150099120', passport_number: 'R4410921', insurance_details: 'Stark Shield Corporate Group · #SH-STARK-015', bank_name: 'HDFC Bank', bank_account_no: '501008812390', bank_ifsc: 'HDFC0000148', uan_number: '100982340015', esic_number: '', docs_drive_url: '', hr_notes: 'Digital & Web team (shares webteam@starkindustries.demo with Peter)', registration_status: 'APPROVED', must_change_pin: false, is_active: true, email_opt_in: true, push_opt_in: true, can_post_notices: false, created_at: '2023-02-01 09:00:00' },
      { id: 8, emp_code: null, mobile: '9822000099', alt_phone: '', pin: '1234', full_name: 'Wade Wilson', email: 'wade@starkindustries.demo', department: 'Brand Strategy', designation: 'Graphic Designer', role: 'EMPLOYEE', saturday_batch: 'BATCH_A', employment_type: 'PROBATION', reporting_manager: '', joining_date: '2026-11-26', exit_date: null, date_of_birth: null, anniversary_date: null, blood_group: '', qualification: '', current_address: '', emergency_name: '', emergency_relation: '', emergency_phone: '', pan_number: '', aadhaar_number: '', driving_license: '', passport_number: '', insurance_details: '', bank_name: '', bank_account_no: '', bank_ifsc: '', uan_number: '', esic_number: '', docs_drive_url: '', hr_notes: '', registration_status: 'PENDING', must_change_pin: false, is_active: false, email_opt_in: true, push_opt_in: true, can_post_notices: false, created_at: now }
    ],
    holidays: [
      { id: 1, calendar_year: 2026, holiday_date: '2026-01-01', name: "New Year's Day", is_active: 1 },
      { id: 2, calendar_year: 2026, holiday_date: '2026-01-26', name: 'Republic Day', is_active: 1 },
      { id: 3, calendar_year: 2026, holiday_date: '2026-03-04', name: 'Holi (Dhulivandan)', is_active: 1 },
      { id: 4, calendar_year: 2026, holiday_date: '2026-03-19', name: 'Gudi Padwa', is_active: 1 },
      { id: 5, calendar_year: 2026, holiday_date: '2026-05-01', name: 'Founders Day', is_active: 1 },
      { id: 6, calendar_year: 2026, holiday_date: '2026-08-15', name: 'Independence Day', is_active: 1 },
      { id: 7, calendar_year: 2026, holiday_date: '2026-09-14', name: 'Ganesh Chaturthi', is_active: 1 },
      { id: 8, calendar_year: 2026, holiday_date: '2026-10-02', name: 'Gandhi Jayanti', is_active: 1 },
      { id: 9, calendar_year: 2026, holiday_date: '2026-10-20', name: 'Dussehra (Vijayadashami)', is_active: 1 },
      { id: 10, calendar_year: 2026, holiday_date: '2026-11-08', name: 'Diwali — Laxmi Pujan', is_active: 1 },
      { id: 11, calendar_year: 2026, holiday_date: '2026-11-10', name: 'Diwali — Balipratipada', is_active: 1 },
      { id: 12, calendar_year: 2026, holiday_date: '2026-12-25', name: 'Christmas Day', is_active: 1 }
    ],
    leave_ledger: [
      { id: 3, user_id: 9, calendar_year: 2026, bucket: 'PL', tx_type: 'ANNUAL_GRANT', delta: 15, reference_type: 'ANNUAL_GRANT', reason: '2026 Annual Paid Leave Grant (15 days)', created_by: 3, created_at: '2026-01-01 00:05:00' },
      { id: 4, user_id: 4, calendar_year: 2026, bucket: 'PL', tx_type: 'CARRY_FORWARD', delta: 3.5, reference_type: 'CARRY_FORWARD', reason: 'Auto Carry-Forward from Calendar Year 2025', created_by: 3, created_at: '2026-01-01 00:05:00' },
      { id: 5, user_id: 4, calendar_year: 2026, bucket: 'PL', tx_type: 'ANNUAL_GRANT', delta: 15, reference_type: 'ANNUAL_GRANT', reason: '2026 Annual Paid Leave Grant (15 days)', created_by: 3, created_at: '2026-01-01 00:05:00' },
      { id: 6, user_id: 4, calendar_year: 2026, bucket: 'CO', tx_type: 'EXTRA_WORK_CREDIT', delta: 2, reference_type: 'EXTRA_WORK', reason: 'Comp-Off earned — Stark Expo Main Stage Setup', created_by: 1, created_at: '2026-02-10 11:20:00' },
      { id: 9, user_id: 4, calendar_year: 2026, bucket: 'PL', tx_type: 'LEAVE_DEBIT', delta: -2, reference_type: 'LEAVE_REQUEST', reference_id: 1, reason: 'Approved PL leave (2026-12-03 to 2026-12-04) by Tony Stark', created_by: 1, created_at: '2026-11-20 10:00:00' },
      { id: 10, user_id: 5, calendar_year: 2026, bucket: 'PL', tx_type: 'CARRY_FORWARD', delta: 5, reference_type: 'CARRY_FORWARD', reason: 'Auto Carry-Forward from Calendar Year 2025', created_by: 3, created_at: '2026-01-01 00:05:00' },
      { id: 11, user_id: 5, calendar_year: 2026, bucket: 'PL', tx_type: 'ANNUAL_GRANT', delta: 15, reference_type: 'ANNUAL_GRANT', reason: '2026 Annual Paid Leave Grant (15 days)', created_by: 3, created_at: '2026-01-01 00:05:00' },
      { id: 13, user_id: 6, calendar_year: 2026, bucket: 'PL', tx_type: 'CARRY_FORWARD', delta: 2, reference_type: 'CARRY_FORWARD', reason: 'Auto Carry-Forward from Calendar Year 2025', created_by: 3, created_at: '2026-01-01 00:05:00' },
      { id: 14, user_id: 6, calendar_year: 2026, bucket: 'PL', tx_type: 'ANNUAL_GRANT', delta: 15, reference_type: 'ANNUAL_GRANT', reason: '2026 Annual Paid Leave Grant (15 days)', created_by: 3, created_at: '2026-01-01 00:05:00' },
      { id: 15, user_id: 6, calendar_year: 2026, bucket: 'CO', tx_type: 'EXTRA_WORK_CREDIT', delta: 1.5, reference_type: 'EXTRA_WORK', reason: 'Comp-Off earned — New Asgard Clean Energy Grid', created_by: 2, created_at: '2026-08-18 14:10:00' },
      { id: 16, user_id: 7, calendar_year: 2026, bucket: 'PL', tx_type: 'ANNUAL_GRANT', delta: 15, reference_type: 'ANNUAL_GRANT', reason: '2026 Annual Paid Leave Grant (15 days)', created_by: 3, created_at: '2026-01-01 00:05:00' },
      { id: 17, user_id: 11, calendar_year: 2026, bucket: 'PL', tx_type: 'ANNUAL_GRANT', delta: 15, reference_type: 'ANNUAL_GRANT', reason: '2026 Annual Paid Leave Grant (15 days)', created_by: 3, created_at: '2026-01-01 00:05:00' },
      { id: 18, user_id: 11, calendar_year: 2026, bucket: 'CO', tx_type: 'EXTRA_WORK_CREDIT', delta: 1, reference_type: 'EXTRA_WORK', reason: 'Comp-Off earned — Website Microsite Launch', created_by: 2, created_at: '2026-10-12 11:00:00' }
    ],
    leave_requests: [
      {
        id: 1, user_id: 4, leave_type: 'PL', start_date: '2026-12-03', end_date: '2026-12-04',
        start_session: 'FULL', end_session: 'FULL', total_days: 2,
        day_breakdown: [
          { date: '2026-12-03', day: 'Thu', category: 'WORKING', label: 'Working Day', is_working: true, session: 'FULL', days: 1 },
          { date: '2026-12-04', day: 'Fri', category: 'WORKING', label: 'Working Day', is_working: true, session: 'FULL', days: 1 }
        ],
        reason: 'Road trip to Upstate Lake House', status: 'APPROVED', decided_by: 1, decision_remark: 'Approved. Hand over Mark-85 prototype schematics to Thor before leaving.', decided_at: '2026-11-20 10:00:00', created_at: '2026-11-19 15:20:00'
      },
      {
        id: 2, user_id: 6, leave_type: 'PL', start_date: '2026-12-04', end_date: '2026-12-07',
        start_session: 'SECOND_HALF', end_session: 'FULL', total_days: 1.5,
        day_breakdown: [
          { date: '2026-12-04', day: 'Fri', category: 'WORKING', label: 'Working Day', is_working: true, session: 'SECOND_HALF', days: 0.5 },
          { date: '2026-12-05', day: 'Sat', category: 'BATCH_OFF_SATURDAY', label: '1st Sat Off (BATCH A)', is_working: false, session: 'OFF', days: 0 },
          { date: '2026-12-06', day: 'Sun', category: 'SUNDAY', label: 'Sunday Off', is_working: false, session: 'OFF', days: 0 },
          { date: '2026-12-07', day: 'Mon', category: 'WORKING', label: 'Working Day', is_working: true, session: 'FULL', days: 1 }
        ],
        reason: 'Outstation personal work — Sat is Batch A off so only 1.5 days needed', status: 'PENDING', decided_by: null, decision_remark: null, decided_at: null, created_at: now
      },
      {
        id: 3, user_id: 5, leave_type: 'PL', start_date: '2026-11-25', end_date: '2026-11-26',
        start_session: 'FULL', end_session: 'FULL', total_days: 2,
        day_breakdown: [
          { date: '2026-11-25', day: 'Wed', category: 'WORKING', label: 'Working Day', is_working: true, session: 'FULL', days: 1 },
          { date: '2026-11-26', day: 'Thu', category: 'WORKING', label: 'Working Day', is_working: true, session: 'FULL', days: 1 }
        ],
        reason: 'Personal break after Diwali campaign delivery', status: 'APPROVED', decided_by: 2, decision_remark: 'Enjoy your break!', decided_at: '2026-11-18 11:00:00', created_at: '2026-11-17 14:00:00'
      }
    ],
    extra_work_requests: [
      {
        id: 1, user_id: 4, work_date: '2026-11-22', day_category: 'SUNDAY', credit_days: 1,
        project_or_event: 'Helicarrier Telemetry Interface', reason: 'On-site graphics installation supervision & lighting calibration',
        status: 'PENDING', decided_by: null, decision_remark: null, decided_at: null, created_at: now
      },
      {
        id: 2, user_id: 5, work_date: '2026-11-14', day_category: 'BATCH_OFF_SATURDAY', credit_days: 0.5,
        project_or_event: 'Arc Reactor Investor Pitch Deck', reason: 'Half-day sprint for client pitch deck revisions',
        status: 'PENDING', decided_by: null, decision_remark: null, decided_at: null, created_at: now
      }
    ],
    settlements: [],
    announcements: [
      {
        id: 1,
        ref_no: 'SI/CIR/2026/001',
        category: 'CIRCULAR',
        title: 'Year-End Exhibition Schedule & Automatic 2027 Leave Rollover',
        body: "Please note our year-end operational schedule as we enter peak exhibition season.\n\n1. All unused Paid Leave (PL) and Comp-Off (CO) balances as of 31 December 2026 will carry forward 100% automatically at midnight on 01 January 2027, along with your +15 PL annual grant.\n2. Team members travelling for December exhibition installations should log any Sunday or Batch Off-Saturday work under Comp-Off within 7 days of project completion.\n3. Please ensure handover notes are shared with your Reporting Manager prior to planned December leaves.",
        audience_type: 'ALL',
        audience_value: null,
        signatory_name: 'Tony Stark',
        signatory_title: 'Managing Director',
        author_name: 'Tony Stark',
        created_by: 1,
        created_at: '2026-11-25 10:30:00'
      },
      {
        id: 2,
        ref_no: 'SI/NOT/2026/002',
        category: 'NOTICE',
        title: 'Group Health Insurance & Emergency Contact Verification',
        body: "HR & Operations is completing the annual corporate Star Health group policy renewal.\n\nAll Stark Industries team members are requested to review their Profile section by 05 December 2026 and verify that Spouse / Parents Name, Phone 3 (Emergency Contact), Blood Group, and Insurance policy details are up to date.",
        audience_type: 'ALL',
        audience_value: null,
        signatory_name: 'Pepper Potts',
        signatory_title: 'HR & Operations Manager',
        author_name: 'Pepper Potts',
        created_by: 9,
        created_at: '2026-11-28 11:15:00'
      }
    ],
    org_departments: [
      { id: 1, name: 'Leadership' },
      { id: 2, name: 'HR & Operations' },
      { id: 3, name: 'R&D Labs' },
      { id: 4, name: 'Brand Strategy' },
      { id: 5, name: 'Events & Films' },
      { id: 6, name: 'Digital & Web' }
    ],
    org_designations: [
      { id: 1, name: 'Managing Director' },
      { id: 2, name: 'Creative Director' },
      { id: 3, name: 'HR & Operations Manager' },
      { id: 4, name: 'Principal R&D Architect' },
      { id: 5, name: 'Senior Brand Strategist' },
      { id: 6, name: 'Field Production Lead' },
      { id: 7, name: 'Account Manager' },
      { id: 8, name: 'Web & Interactive Lead' },
      { id: 9, name: 'UI/UX Design Intern' },
      { id: 10, name: 'Graphic Designer' }
    ],
    email_logs: [
      {
        id: 1,
        template_kind: 'PERSONAL',
        to_email: 'webteam@starkindustries.demo',
        to_name: 'Shuri Udaku',
        recipient_label: 'Individual · Shuri Udaku (Digital & Web · STARK-015)',
        subject: '[AvengersAssemble] Comp-Off APPROVED: +1 CO — Attn: Shuri Udaku',
        rendered_html: renderPersonalEmailHtml({
          personName: 'Shuri Udaku',
          personMeta: 'Digital & Web · STARK-015',
          headline: 'Comp-Off APPROVED: +1 CO',
          bodyText: '+1 Comp-Off (CO) credited directly to your leave balance by Steve Rogers for Website Microsite Launch.',
          ctaUrl: '#/extra-work'
        }),
        status: 'QUEUED_PREVIEW',
        event_type: 'EXTRA_WORK_APPROVED',
        created_at: '2026-10-12 11:00:05'
      },
      {
        id: 2,
        template_kind: 'LETTERHEAD',
        to_email: 'webteam@starkindustries.demo',
        to_name: 'All Team Members — Stark Industries Pvt. Ltd.',
        recipient_label: 'Broadcast (Deduplicated Shared Inbox) · All Team',
        subject: '[Stark Official CIRCULAR] Year-End Exhibition Schedule & Automatic 2027 Leave Rollover (SI/CIR/2026/001)',
        rendered_html: renderLetterheadPaperHtml({
          ref_no: 'SI/CIR/2026/001',
          category: 'CIRCULAR',
          title: 'Year-End Exhibition Schedule & Automatic 2027 Leave Rollover',
          body: "Please note our year-end operational schedule as we enter peak exhibition season.\n\n1. All unused Paid Leave (PL) and Comp-Off (CO) balances as of 31 December 2026 will carry forward 100% automatically at midnight on 01 January 2027, along with your +15 PL annual grant.\n2. Team members travelling for December exhibition installations should log any Sunday or Batch Off-Saturday work under Comp-Off within 7 days of project completion.\n3. Please ensure handover notes are shared with your Reporting Manager prior to planned December leaves.",
          audience_type: 'ALL',
          audience_value: null,
          signatory_name: 'Tony Stark',
          signatory_title: 'Managing Director',
          created_at: '2026-11-25 10:30:00'
        }, { inEmail: true, actionUrl: '#/notices/1' }),
        status: 'QUEUED_PREVIEW',
        event_type: 'ANNOUNCEMENT_PUBLISHED',
        created_at: '2026-11-25 10:30:05'
      }
    ],
    notifications: [
      { id: 1, user_id: 1, event_type: 'LEAVE_APPLIED', title: 'Leave Approval Needed: Thor Odinson', body: 'Thor Odinson (R&D Labs) applied for 1.5 day(s) of Paid Leave (2026-12-04 to 2026-12-07).', action_url: '#/approvals', is_read: false, email_sent: true, push_sent: true, created_at: now },
      { id: 2, user_id: 1, event_type: 'REGISTRATION_PENDING', title: 'New User Registration: Wade Wilson', body: 'Wade Wilson (Brand Strategy, 9822000099) requested portal access.', action_url: '#/approvals', is_read: false, email_sent: true, push_sent: true, created_at: now },
      { id: 3, user_id: 3, event_type: 'REGISTRATION_PENDING', title: 'New User Registration: Wade Wilson', body: 'Wade Wilson (Brand Strategy, 9822000099) requested portal access.', action_url: '#/approvals', is_read: false, email_sent: true, push_sent: true, created_at: now },
      { id: 4, user_id: 4, event_type: 'LEAVE_APPROVED', title: 'Leave APPROVED: 2026-12-03 to 2026-12-04', body: 'Your 2 day(s) PL leave was APPROVED by Tony Stark.', action_url: '#/leaves', is_read: false, email_sent: true, push_sent: true, created_at: '2026-11-20 10:00:00' },
      { id: 5, user_id: 4, event_type: 'ANNOUNCEMENT_PUBLISHED', title: 'Official NOTICE: Group Health Insurance & Emergency Contact Verification', body: 'HR & Operations is completing the annual corporate Star Health group policy renewal. Please verify your emergency contact & insurance details.', action_url: '#/notices/2', is_read: false, email_sent: true, push_sent: true, created_at: '2026-11-28 11:15:00' },
      { id: 6, user_id: 9, event_type: 'ANNOUNCEMENT_PUBLISHED', title: 'Official CIRCULAR: Year-End Exhibition Schedule & Automatic 2027 Leave Rollover', body: 'Please note our year-end operational schedule and automatic Jan 1 leave rollover details.', action_url: '#/notices/1', is_read: false, email_sent: true, push_sent: true, created_at: '2026-11-25 10:30:00' }
    ],
    carry_forward_runs: [],
    audit_logs: [
      { id: 1, actor_id: 3, action: 'LEAVE_SETTLEMENT_RECORDED', entity_type: 'SETTLEMENT', entity_id: '1', reason: 'Q3 accumulated carry-forward leave encashment', created_at: '2026-09-30 16:00:00' }
    ]
  };
}

function ensureTravelDemoSeed(db) {
  let changed = false;
  if (db.settings.fuel_rate_per_km === undefined || db.settings.fuel_rate_per_km === null) {
    db.settings.fuel_rate_per_km = 4.0;
    changed = true;
  }
  if (db.settings.outstation_daily_rate === undefined || db.settings.outstation_daily_rate === null) {
    db.settings.outstation_daily_rate = 400.0;
    changed = true;
  }
  db.seq = db.seq || {};
  if (!db.seq.travel) { db.seq.travel = 10; changed = true; }
  if (!db.seq.route) { db.seq.route = 10; changed = true; }
  if (!db.seq.outstation) { db.seq.outstation = 10; changed = true; }
  if (!Array.isArray(db.outstation_logs)) {
    const curYm = todayIstYmd().slice(0, 7);
    db.outstation_logs = [
      {
        id: 1, user_id: 6, start_date: `${curYm}-04`, end_date: `${curYm}-06`,
        days_count: 3, daily_rate: 400.0, amount_inr: 1200.0,
        project_reason: 'Malibu R&D Lab Prototype Setup', location: 'Los Angeles (Malibu Lab)',
        remarks: 'Site fabrication & lighting handover',
        logged_at: `${curYm}-06 19:20:00`, created_by: 6, updated_by: null, updated_at: null, deleted_at: null
      },
      {
        id: 2, user_id: 4, start_date: `${curYm}-10`, end_date: `${curYm}-11`,
        days_count: 2, daily_rate: 400.0, amount_inr: 800.0,
        project_reason: 'Client Booth Pre-Inspection', location: 'Boston (MIT Robotics Lab)',
        remarks: 'Approved layout measurements on site',
        logged_at: `${curYm}-11 18:05:00`, created_by: 4, updated_by: null, updated_at: null, deleted_at: null
      }
    ];
    changed = true;
  }
  if (!Array.isArray(db.travel_logs)) {
    const curYm = todayIstYmd().slice(0, 7);
    const [cy, cm] = curYm.split('-').map(Number);
    const prevDate = new Date(Date.UTC(cy, cm - 2, 18));
    const prevYm = `${prevDate.getUTCFullYear()}-${String(prevDate.getUTCMonth() + 1).padStart(2, '0')}`;
    db.travel_logs = [
      {
        id: 1, user_id: 4, travel_date: `${curYm}-01`, from_location: 'Stark Tower', to_location: 'Queens R&D Fabrication Lab',
        is_round_trip: true, one_way_km: 14.5, distance_km: 29.0, rate_per_km: 4.0, amount_inr: 116.0,
        reason: 'Stall Mockup Inspection', remarks: 'Verified vinyl print & lighting',
        logged_at: `${curYm}-01 18:10:00`, created_by: 4, updated_by: null, updated_at: null, deleted_at: null
      },
      {
        id: 2, user_id: 4, travel_date: `${curYm}-02`, from_location: 'Stark Tower', to_location: 'Brooklyn Aero Hangar',
        is_round_trip: true, one_way_km: 16.0, distance_km: 32.0, rate_per_km: 4.0, amount_inr: 128.0,
        reason: 'Client Presentation', remarks: 'Approved final 3D layout',
        logged_at: `${curYm}-02 17:45:00`, created_by: 4, updated_by: null, updated_at: null, deleted_at: null
      },
      {
        id: 3, user_id: 6, travel_date: `${curYm}-02`, from_location: 'Stark Tower', to_location: 'Upstate Compound Hangar',
        is_round_trip: true, one_way_km: 22.0, distance_km: 44.0, rate_per_km: 4.0, amount_inr: 176.0,
        reason: 'Material Dispatch Supervision', remarks: 'Loaded expo panels',
        logged_at: `${curYm}-02 19:05:00`, created_by: 6, updated_by: null, updated_at: null, deleted_at: null
      },
      {
        id: 4, user_id: 9, travel_date: `${curYm}-03`, from_location: 'Stark Tower', to_location: 'Midtown Stark Credit Union',
        is_round_trip: true, one_way_km: 3.5, distance_km: 7.0, rate_per_km: 4.0, amount_inr: 28.0,
        reason: 'Bank Cheque & Payroll Work', remarks: '',
        logged_at: `${curYm}-03 12:20:00`, created_by: 9, updated_by: null, updated_at: null, deleted_at: null
      },
      {
        id: 5, user_id: 4, travel_date: `${prevYm}-18`, from_location: 'Stark Tower', to_location: 'Stark Expo Main Pavilion',
        is_round_trip: true, one_way_km: 12.0, distance_km: 24.0, rate_per_km: 4.0, amount_inr: 96.0,
        reason: 'Venue Measurement & Site Recce', remarks: 'Locked previous month sample',
        logged_at: `${prevYm}-18 16:40:00`, created_by: 4, updated_by: null, updated_at: null, deleted_at: null
      }
    ];
    changed = true;
  }
  if (!Array.isArray(db.travel_saved_routes)) {
    db.travel_saved_routes = [
      { id: 1, user_id: 4, label: 'Stark Tower → Queens R&D Lab', from_location: 'Stark Tower', to_location: 'Queens R&D Fabrication Lab', default_km: 14.5, default_reason: 'Workshop Inspection', is_round_trip: true, created_at: '2026-11-01 10:00:00' },
      { id: 2, user_id: 4, label: 'Stark Tower → Brooklyn Hangar', from_location: 'Stark Tower', to_location: 'Brooklyn Aero Hangar', default_km: 16.0, default_reason: 'Client Meeting', is_round_trip: true, created_at: '2026-11-01 10:05:00' },
      { id: 3, user_id: 9, label: 'Office → Midtown Stark Credit Union', from_location: 'Stark Tower', to_location: 'Midtown Stark Credit Union', default_km: 3.5, default_reason: 'Bank Work', is_round_trip: true, created_at: '2026-11-01 10:10:00' }
    ];
    changed = true;
  }
  return changed;
}

function loadDemoDb() {
  try {
    const raw = localStorage.getItem(DEMO_STORE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      let migrated = false;
      (parsed.users || []).forEach((u) => {
        if (u.email === 'ornatebeyond@gmail.com') { u.email = 'webteam@starkindustries.demo'; migrated = true; }
        if (u.hr_notes && u.hr_notes.includes('ornatebeyond@gmail.com')) { u.hr_notes = u.hr_notes.replaceAll('ornatebeyond@gmail.com', 'webteam@starkindustries.demo'); migrated = true; }
      });
      (parsed.email_logs || []).forEach((l) => {
        if (l.to_email === 'ornatebeyond@gmail.com') { l.to_email = 'webteam@starkindustries.demo'; migrated = true; }
      });
      if (ensureTravelDemoSeed(parsed)) migrated = true;
      if (migrated) localStorage.setItem(DEMO_STORE_KEY, JSON.stringify(parsed));
      return parsed;
    }
  } catch (_) {}
  const seeded = createSeedDemoDb();
  ensureTravelDemoSeed(seeded);
  localStorage.setItem(DEMO_STORE_KEY, JSON.stringify(seeded));
  return seeded;
}

async function tryLocalSmtpRelay(settings, entry) {
  try {
    const payload = {
      to_email: entry.to_email,
      to_name: entry.to_name || '',
      subject: entry.subject,
      html: entry.rendered_html
    };
    if (settings && settings.smtp_password) {
      Object.assign(payload, {
        host: settings.smtp_host,
        port: Number(settings.smtp_port || 465),
        encryption: settings.smtp_encryption || 'ssl',
        username: settings.smtp_username,
        password: settings.smtp_password,
        from_email: settings.smtp_from_email || settings.smtp_username,
        from_name: settings.smtp_from_name || 'Stark Industries Pvt. Ltd.'
      });
    }
    const res = await fetch('./__local-smtp-send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const json = await res.json().catch(() => null);
    if (json && json.ok) {
      entry.status = 'SENT_SMTP';
      entry.error_message = null;
      return { ok: true };
    }
    const msg = (json && json.error) || `Local SMTP relay unavailable (HTTP ${res.status}).`;
    entry.status = 'FAILED';
    entry.error_message = msg;
    return { ok: false, error: msg };
  } catch (err) {
    entry.status = 'FAILED';
    entry.error_message = err.message || 'SMTP connection failed.';
    return { ok: false, error: entry.error_message };
  }
}

function saveDemoDb(db) {
  localStorage.setItem(DEMO_STORE_KEY, JSON.stringify(db));
}

function demoHolidaysMap(db) {
  const m = {};
  for (const h of db.holidays) if (h.is_active) m[h.holiday_date] = h.name;
  return m;
}

function demoBalances(db, userId, year = 2026) {
  let pl = 0, ew = 0, co = 0;
  for (const e of db.leave_ledger) {
    if (e.user_id === userId && e.calendar_year <= year) {
      if (e.bucket === 'PL') pl += Number(e.delta);
      if (e.bucket === 'EW') ew += Number(e.delta);
      if (e.bucket === 'CO') co += Number(e.delta);
    }
  }
  let plPend = 0, coPend = 0, lopPend = 0, lopYear = 0;
  for (const lr of db.leave_requests) {
    if (lr.user_id !== userId) continue;
    if (lr.status === 'PENDING') {
      if (lr.leave_type === 'PL') plPend += Number(lr.total_days);
      if (lr.leave_type === 'CO') coPend += Number(lr.total_days);
      if (lr.leave_type === 'LOP') lopPend += Number(lr.total_days);
    }
    if (lr.status === 'APPROVED' && lr.leave_type === 'LOP' && Number(lr.start_date.slice(0, 4)) === year) {
      lopYear += Number(lr.total_days);
    }
  }
  const pendExtra = db.extra_work_requests
    .filter((e) => e.user_id === userId && e.status === 'PENDING')
    .reduce((acc, e) => acc + Number(e.credit_days), 0);

  return {
    year,
    pl_balance: Math.round(pl * 100) / 100,
    pl_pending: Math.round(plPend * 100) / 100,
    pl_available: Math.round((pl - plPend) * 100) / 100,
    ew_balance: Math.round(ew * 100) / 100,
    co_balance: Math.round(co * 100) / 100,
    co_pending: Math.round(coPend * 100) / 100,
    co_available: Math.round((co - coPend) * 100) / 100,
    lop_taken_year: Math.round(lopYear * 100) / 100,
    lop_pending: Math.round(lopPend * 100) / 100,
    pending_extra_work: Math.round(pendExtra * 100) / 100,
    total_paid_balance: Math.round((pl + co) * 100) / 100
  };
}

const NO_EMAIL_EVENTS = new Set([
  'BALANCE_ADJUSTED',
  'BALANCE_ADJUSTED_FYI',
  'CARRY_FORWARD_COMPLETED',
  'LEAVE_SETTLED'
]);

function demoNotify(db, userIds, event_type, title, body, action_url = '#/dashboard', { sendEmail = true } = {}) {
  const uniq = [...new Set(userIds.filter(Boolean))];
  const ts = new Date().toISOString().replace('T', ' ').slice(0, 19);
  db.email_logs = db.email_logs || [];
  db.seq.email = db.seq.email || 20;

  for (const uid of uniq) {
    const u = db.users.find((x) => x.id === uid);
    let emailDispatched = false;

    const workEmail = String(u?.work_email || '').trim();
    if (sendEmail && !NO_EMAIL_EVENTS.has(event_type) && db.settings.email_push_enabled !== false && u && u.email_opt_in && workEmail) {
      const personMeta = [u.department, u.emp_code || u.role].filter(Boolean).join(' · ');
      const entry = {
        id: ++db.seq.email,
        template_kind: 'PERSONAL',
        to_email: workEmail,
        to_name: u.full_name,
        recipient_label: `Individual · ${u.full_name}${personMeta ? ` (${personMeta})` : ''}`,
        subject: `[AvengersAssemble] ${title} — Attn: ${u.full_name}`,
        rendered_html: renderPersonalEmailHtml({
          personName: u.full_name,
          personMeta,
          headline: title,
          bodyText: body,
          ctaUrl: action_url
        }),
        status: db.settings.smtp_password ? 'SENDING_SMTP' : 'PREVIEW_NO_SMTP',
        event_type,
        created_at: ts
      };
      db.email_logs.unshift(entry);
      tryLocalSmtpRelay(db.settings, entry).then(() => saveDemoDb(db)).catch(() => {});
      emailDispatched = true;
    }

    db.notifications.unshift({
      id: ++db.seq.notif, user_id: uid, event_type, title, body, action_url,
      is_read: false, email_sent: emailDispatched, push_sent: true, created_at: ts
    });
  }
}

function demoAudit(db, actorId, action, entityType, entityId, reason = '', beforeState = null, afterState = null) {
  db.audit_logs.unshift({
    id: ++db.seq.audit, actor_id: actorId, action, entity_type: entityType,
    entity_id: String(entityId), reason,
    before_state: beforeState,
    after_state: afterState,
    created_at: new Date().toISOString().replace('T', ' ').slice(0, 19)
  });
}

function ensureScdInitialized(db) {
  const initTs = '2026-01-01 09:00:00';
  db.seq.dept = db.seq.dept || 20;
  db.seq.desig = db.seq.desig || 30;
  db.seq.empScd = db.seq.empScd || 100;
  db.seq.setScd = db.seq.setScd || 10;

  db.org_departments = (db.org_departments || []).map((d) => ({
    entity_key: d.entity_key || `DEPT-${String(d.id).padStart(3, '0')}`,
    effective_from: d.effective_from || initTs,
    effective_to: d.effective_to ?? null,
    is_current: d.is_current !== undefined ? d.is_current : true,
    is_retired: d.is_retired !== undefined ? d.is_retired : false,
    changed_by: d.changed_by ?? null,
    change_note: d.change_note || 'Initial catalog entry',
    ...d
  }));
  db.org_designations = (db.org_designations || []).map((r) => ({
    entity_key: r.entity_key || `DESIG-${String(r.id).padStart(3, '0')}`,
    effective_from: r.effective_from || initTs,
    effective_to: r.effective_to ?? null,
    is_current: r.is_current !== undefined ? r.is_current : true,
    is_retired: r.is_retired !== undefined ? r.is_retired : false,
    changed_by: r.changed_by ?? null,
    change_note: r.change_note || 'Initial catalog entry',
    ...r
  }));

  if (!db.employee_scd_history) {
    db.employee_scd_history = db.users.map((u) => ({
      id: ++db.seq.empScd,
      user_id: u.id,
      department: u.department || '',
      designation: u.designation || '',
      reporting_manager: u.reporting_manager || '',
      saturday_batch: u.saturday_batch || 'BATCH_A',
      employment_type: u.employment_type || 'FULL_TIME',
      is_active: Boolean(u.is_active),
      effective_from: u.joining_date ? `${u.joining_date} 09:00:00` : initTs,
      effective_to: null,
      is_current: true,
      changed_by: null,
      change_note: 'Initial onboarding record'
    }));
  }

  if (!db.company_settings_history) {
    const s = db.settings;
    db.company_settings_history = [{
      id: ++db.seq.setScd,
      default_annual_pl: s.default_annual_pl,
      fifth_saturday_working: Boolean(s.fifth_saturday_working),
      prorata_new_joiners: Boolean(s.prorata_new_joiners),
      carry_forward_cap: s.carry_forward_cap ?? null,
      saturday_pause_active: Boolean(s.saturday_pause_active),
      saturday_pause_start: s.saturday_pause_start || null,
      saturday_pause_end: s.saturday_pause_end || null,
      fuel_rate_per_km: Number(s.fuel_rate_per_km ?? 4.0),
      outstation_daily_rate: Number(s.outstation_daily_rate ?? 400.0),
      effective_from: initTs,
      effective_to: null,
      is_current: true,
      changed_by: null,
      change_note: 'Initial company policy'
    }];
  }
}

function recordEmployeeScd(db, u, actorId, note = 'Profile updated') {
  ensureScdInitialized(db);
  const nowStr = new Date().toISOString().replace('T', ' ').slice(0, 19);
  const cur = db.employee_scd_history.find((h) => h.user_id === u.id && h.is_current);
  const changed = !cur
    || (cur.department || '') !== (u.department || '')
    || (cur.designation || '') !== (u.designation || '')
    || (cur.reporting_manager || '') !== (u.reporting_manager || '')
    || cur.saturday_batch !== u.saturday_batch
    || cur.employment_type !== (u.employment_type || 'FULL_TIME')
    || Boolean(cur.is_active) !== Boolean(u.is_active);
  if (!changed) return;
  if (cur) {
    cur.effective_to = nowStr;
    cur.is_current = false;
  }
  db.employee_scd_history.unshift({
    id: ++db.seq.empScd,
    user_id: u.id,
    department: u.department || '',
    designation: u.designation || '',
    reporting_manager: u.reporting_manager || '',
    saturday_batch: u.saturday_batch || 'BATCH_A',
    employment_type: u.employment_type || 'FULL_TIME',
    is_active: Boolean(u.is_active),
    effective_from: nowStr,
    effective_to: null,
    is_current: true,
    changed_by: actorId,
    change_note: note
  });
}

function recordSettingsScd(db, actorId, note = 'Policy updated') {
  ensureScdInitialized(db);
  const nowStr = new Date().toISOString().replace('T', ' ').slice(0, 19);
  const cur = db.company_settings_history.find((h) => h.is_current);
  if (cur) {
    cur.effective_to = nowStr;
    cur.is_current = false;
  }
  const s = db.settings;
  db.company_settings_history.unshift({
    id: ++db.seq.setScd,
    default_annual_pl: s.default_annual_pl,
    fifth_saturday_working: Boolean(s.fifth_saturday_working),
    prorata_new_joiners: Boolean(s.prorata_new_joiners),
    carry_forward_cap: s.carry_forward_cap ?? null,
    saturday_pause_active: Boolean(s.saturday_pause_active),
    saturday_pause_start: s.saturday_pause_start || null,
    saturday_pause_end: s.saturday_pause_end || null,
    fuel_rate_per_km: Number(s.fuel_rate_per_km ?? 4.0),
    outstation_daily_rate: Number(s.outstation_daily_rate ?? 400.0),
    effective_from: nowStr,
    effective_to: null,
    is_current: true,
    changed_by: actorId,
    change_note: note
  });
}

function ensureAppsDemoSeed(db) {
  db.seq = db.seq || {};
  db.seq.app = Math.max(db.seq.app || 1, 2);
  if (!Array.isArray(db.ornate_apps)) {
    db.ornate_apps = [
      {
        id: 1,
        app_key: 'quotestation',
        name: 'StarkQuote',
        description: 'Quotation, costing & client proposal management',
        app_url: '/quotes/',
        accent_color: '#FBBA00',
        is_active: true,
        created_at: '2026-01-01 09:00:00'
      }
    ];
  }
  if (!db.ornate_apps.some((a) => a.app_key === 'protrack')) {
    const nextId = Math.max(2, ...db.ornate_apps.map((a) => Number(a.id || 0))) + 1;
    db.seq.app = Math.max(db.seq.app, nextId);
    db.ornate_apps.push({
      id: nextId,
      app_key: 'protrack',
      name: 'ShieldTrack',
      description: 'Project & task management app',
      app_url: null,
      accent_color: '#6366F1',
      is_active: true,
      created_at: '2026-12-16 09:00:00'
    });
  }
  if (!Array.isArray(db.user_app_access)) {
    db.user_app_access = [];
  }
}

function demoMyApps(db, userId) {
  ensureAppsDemoSeed(db);
  return db.user_app_access
    .filter((g) => Number(g.user_id) === Number(userId))
    .map((g) => {
      const a = db.ornate_apps.find((x) => x.id === g.app_id && x.is_active);
      return a ? { ...a, access_role: g.access_role || 'USER', granted_at: g.granted_at } : null;
    })
    .filter(Boolean)
    .sort((a, b) => a.name.localeCompare(b.name));
}

function demoUser(db) {
  const uid = Number(localStorage.getItem(DEMO_SESSION_KEY) || 0);
  if (!uid) return null;
  const u = db.users.find((x) => x.id === uid && x.is_active && x.registration_status === 'APPROVED');
  if (!u) return null;
  const { pin, ...safe } = u;
  return safe;
}

function fail(msg, status = 400) {
  const err = new Error(msg);
  err.status = status;
  throw err;
}

async function demoRouter(method, fullPath, body) {
  const [path, queryStr] = fullPath.split('?');
  const params = new URLSearchParams(queryStr || '');
  const db = loadDemoDb();
  const me = demoUser(db);
  const nowStr = new Date().toISOString().replace('T', ' ').slice(0, 19);
  const userMap = Object.fromEntries(db.users.map((u) => [u.id, u]));

  // PUBLIC AUTH
  if (path === 'auth/login' && method === 'POST') {
    const mobile = String(body.mobile || '').replace(/\D+/g, '').slice(-10);
    const pin = String(body.pin || '').trim();
    const normAlt = (v) => String(v || '').replace(/\D+/g, '').slice(-10);
    const u = db.users.find((x) => x.mobile === mobile) || db.users.find((x) => x.alt_phone && normAlt(x.alt_phone) === mobile);
    if (!u) fail('Invalid mobile number or PIN.', 401);
    if (u.registration_status === 'PENDING') fail('Your registration is awaiting Director or Admin approval.', 403);
    if (u.registration_status === 'REJECTED') fail('Your registration request was not approved.', 403);
    if (!u.is_active) fail('Your account is currently deactivated.', 403);
    if (u.pin !== pin) fail('Invalid mobile number or PIN.', 401);
    localStorage.setItem(DEMO_SESSION_KEY, String(u.id));
    const { pin: _, ...safe } = u;
    return { ok: true, user: safe, balances: demoBalances(db, u.id), settings: db.settings };
  }

  if (path === 'auth/register' && method === 'POST') {
    const mobile = String(body.mobile || '').replace(/\D+/g, '').slice(-10);
    if (!/^[6-9]\d{9}$/.test(mobile)) fail('Enter a valid 10-digit Indian mobile number.', 400);
    if (!body.full_name || body.full_name.trim().length < 2) fail('Please enter your full name.', 400);
    if (!body.pin || String(body.pin).trim().length < 4) fail('PIN/Password must be at least 4 characters.', 400);
    const normAlt = (v) => String(v || '').replace(/\D+/g, '').slice(-10);
    const existing = db.users.find((u) => u.mobile === mobile || (u.alt_phone && normAlt(u.alt_phone) === mobile));
    if (existing) {
      fail(existing.registration_status === 'PENDING'
        ? 'A registration with this mobile is already pending approval.'
        : 'An account with this mobile already exists. Please sign in.', 409);
    }
    const u = {
      id: ++db.seq.user, emp_code: null, mobile, pin: String(body.pin).trim(),
      full_name: body.full_name.trim(), email: '', work_email: String(body.email || '').trim(),
      department: String(body.department || 'General').trim(), designation: String(body.designation || '').trim(),
      role: 'EMPLOYEE', saturday_batch: 'BATCH_A', joining_date: todayIstYmd(),
      registration_status: 'PENDING', must_change_pin: false, is_active: false,
      email_opt_in: true, push_opt_in: true, created_at: nowStr
    };
    db.users.push(u);
    const approvers = db.users.filter((x) => ['DIRECTOR', 'ADMIN'].includes(x.role) && x.is_active).map((x) => x.id);
    demoNotify(db, approvers, 'REGISTRATION_PENDING', `New User Registration: ${u.full_name}`, `${u.full_name} (${u.department}, ${u.mobile}) requested access.`, '#/approvals');
    demoAudit(db, null, 'USER_SELF_REGISTERED', 'USER', u.id, `${u.full_name} (${u.mobile})`);
    saveDemoDb(db);
    return { ok: true, message: 'Registration submitted! A Director or Admin will approve your account shortly.' };
  }

  if (path === 'auth/logout' && method === 'POST') {
    localStorage.removeItem(DEMO_SESSION_KEY);
    return { ok: true };
  }

  if (!me) fail('Authentication required.', 401);

  if (path === 'auth/me' && method === 'GET') {
    // Automatic Jan 1 IST Calendar Year rollover check (zero manual intervention)
    const realYearIst = Number(todayIstYmd().slice(0, 4));
    while (db.settings.current_active_year < realYearIst) {
      const toY = db.settings.current_active_year + 1;
      const fromY = toY - 1;
      if (!db.carry_forward_runs.find((r) => r.to_year === toY)) {
        const annual = Number(db.settings.default_annual_pl);
        const active = db.users.filter((u) => u.is_active && u.registration_status === 'APPROVED' && u.role !== 'ADMIN');
        for (const u of active) {
          const b = demoBalances(db, u.id, fromY);
          db.leave_ledger.push({
            id: ++db.seq.ledger, user_id: u.id, calendar_year: toY, bucket: 'PL', tx_type: 'CARRY_FORWARD', delta: 0,
            reference_type: 'CARRY_FORWARD', reason: `Auto Carry-Forward from ${fromY}: ${Math.max(0, b.pl_balance)} PL, ${Math.max(0, b.ew_balance)} EW & ${Math.max(0, b.co_balance)} CO carried forward`, created_by: null, created_at: nowStr
          });
          db.leave_ledger.push({
            id: ++db.seq.ledger, user_id: u.id, calendar_year: toY, bucket: 'PL', tx_type: 'ANNUAL_GRANT', delta: annual,
            reference_type: 'CARRY_FORWARD', reason: `Calendar Year ${toY} Annual Paid Leave Grant (+${annual} days)`, created_by: null, created_at: nowStr
          });
        }
        db.carry_forward_runs.push({ to_year: toY, from_year: fromY, users_processed: active.length, executed_at: nowStr });
      }
      db.settings.current_active_year = toY;
      saveDemoDb(db);
    }

    const unread = db.notifications.filter((n) => n.user_id === me.id && !n.is_read).length;
    const unreadNotices = db.notifications.filter((n) => n.user_id === me.id && !n.is_read && n.event_type === 'ANNOUNCEMENT_PUBLISHED').length;
    me.can_publish_notices = canUserPublishNotices(me);
    setSaturdayPauseFromSettings(db.settings);
    const pendingLeaves = ['DIRECTOR', 'ADMIN'].includes(me.role) ? db.leave_requests.filter((l) => l.status === 'PENDING').length : 0;
    const pendingExtra = ['DIRECTOR', 'ADMIN'].includes(me.role) ? db.extra_work_requests.filter((e) => e.status === 'PENDING').length : 0;
    const pendingRegs = ['DIRECTOR', 'ADMIN'].includes(me.role) ? db.users.filter((u) => u.registration_status === 'PENDING').length : 0;
    return {
      ok: true, user: me, my_apps: demoMyApps(db, me.id),
      balances: demoBalances(db, me.id, Number(params.get('year') || db.settings.current_active_year)),
      settings: db.settings, unread_notifs: unread, unread_notices: unreadNotices,
      pending_counts: { leaves: pendingLeaves, extra_work: pendingExtra, registrations: pendingRegs },
      vapid_public: ''
    };
  }
  if (path === 'auth/change-pin' && method === 'POST') {
    const u = db.users.find((x) => x.id === me.id);
    if (u.pin !== String(body.current_pin || '')) fail('Current PIN is incorrect.', 400);
    if (String(body.new_pin || '').length < 4) fail('New PIN must be at least 4 characters.', 400);
    u.pin = String(body.new_pin);
    u.must_change_pin = false;
    saveDemoDb(db);
    return { ok: true, message: 'PIN updated successfully.' };
  }
  if (path === 'auth/preferences' && method === 'POST') {
    const u = db.users.find((x) => x.id === me.id);
    u.email_opt_in = Boolean(body.email_opt_in);
    u.push_opt_in = Boolean(body.push_opt_in);
    saveDemoDb(db);
    return { ok: true, email_opt_in: u.email_opt_in, push_opt_in: u.push_opt_in };
  }
  if (path === 'auth/profile' && method === 'POST') {
    if (!['DIRECTOR', 'ADMIN'].includes(me.role)) {
      fail('Profile details can be edited by Directors and Admin only. Please contact HR for changes.', 403);
    }
    const u = db.users.find((x) => x.id === me.id);
    const fullName = String(body.full_name || '').trim();
    if (fullName.length < 2) fail('Full name must be at least 2 characters.', 400);
    Object.assign(u, {
      full_name: fullName,
      avatar_url: body.avatar_url !== undefined ? (String(body.avatar_url).trim() || null) : (u.avatar_url || null),
      email: String(body.email ?? u.email ?? '').trim(),
      department: String(body.department || u.department).trim(),
      designation: String(body.designation ?? u.designation ?? '').trim(),
      date_of_birth: body.date_of_birth !== undefined ? (body.date_of_birth || null) : u.date_of_birth,
      anniversary_date: body.anniversary_date !== undefined ? (body.anniversary_date || null) : u.anniversary_date,
      blood_group: body.blood_group !== undefined ? String(body.blood_group).toUpperCase().trim() : u.blood_group,
      qualification: body.qualification !== undefined ? String(body.qualification).trim() : u.qualification,
      alt_phone: body.alt_phone !== undefined ? String(body.alt_phone).trim() : u.alt_phone,
      current_address: body.current_address !== undefined ? String(body.current_address).trim() : u.current_address,
      emergency_name: body.emergency_name !== undefined ? String(body.emergency_name).trim() : u.emergency_name,
      emergency_relation: body.emergency_relation !== undefined ? String(body.emergency_relation).trim() : u.emergency_relation,
      emergency_phone: body.emergency_phone !== undefined ? String(body.emergency_phone).trim() : u.emergency_phone,
      pan_number: body.pan_number !== undefined ? String(body.pan_number).toUpperCase().trim() : u.pan_number,
      aadhaar_number: body.aadhaar_number !== undefined ? String(body.aadhaar_number).trim() : u.aadhaar_number,
      driving_license: body.driving_license !== undefined ? String(body.driving_license).toUpperCase().trim() : u.driving_license,
      passport_number: body.passport_number !== undefined ? String(body.passport_number).toUpperCase().trim() : u.passport_number,
      insurance_details: body.insurance_details !== undefined ? String(body.insurance_details).trim() : u.insurance_details,
      bank_name: body.bank_name !== undefined ? String(body.bank_name).trim() : u.bank_name,
      bank_account_no: body.bank_account_no !== undefined ? String(body.bank_account_no).trim() : u.bank_account_no,
      bank_ifsc: body.bank_ifsc !== undefined ? String(body.bank_ifsc).toUpperCase().trim() : u.bank_ifsc
    });
    demoAudit(db, me.id, 'PROFILE_UPDATED', 'USER', u.id, 'User updated profile details');
    saveDemoDb(db);
    const { pin: _, ...safe } = u;
    return { ok: true, message: 'Profile updated successfully.', user: safe };
  }

  // LEAVES
  if (path === 'leaves/mine' && method === 'GET') {
    const leaves = db.leave_requests.filter((l) => l.user_id === me.id)
      .map((l) => ({ ...l, decider_name: l.decided_by ? userMap[l.decided_by]?.full_name : null }))
      .sort((a, b) => b.id - a.id);
    return { ok: true, leaves };
  }
  if (path === 'leaves/queue' && method === 'GET') {
    if (!['DIRECTOR', 'ADMIN'].includes(me.role)) fail('Forbidden.', 403);
    const status = (params.get('status') || 'PENDING').toUpperCase();
    const list = db.leave_requests.filter((l) => status === 'ALL' || l.status === status).map((l) => {
      const emp = userMap[l.user_id];
      const overlaps = l.status === 'PENDING'
        ? db.leave_requests.filter((o) => o.user_id !== l.user_id && ['APPROVED', 'PENDING'].includes(o.status) && o.start_date <= l.end_date && o.end_date >= l.start_date)
            .map((o) => ({ ...o, full_name: userMap[o.user_id]?.full_name, department: userMap[o.user_id]?.department }))
        : [];
      return {
        ...l, employee_name: emp?.full_name, employee_avatar: emp?.avatar_url || null, department: emp?.department, designation: emp?.designation,
        saturday_batch: emp?.saturday_batch, emp_code: emp?.emp_code,
        decider_name: l.decided_by ? userMap[l.decided_by]?.full_name : null,
        applicant_balances: demoBalances(db, l.user_id), team_overlaps: overlaps
      };
    }).sort((a, b) => (a.status === 'PENDING' ? -1 : 1) - (b.status === 'PENDING' ? -1 : 1) || b.id - a.id);
    return { ok: true, can_approve: ['DIRECTOR', 'ADMIN'].includes(me.role), leaves: list };
  }
  if (path === 'leaves' && method === 'POST') {
    if (['ADMIN', 'DIRECTOR'].includes(me.role)) fail('Directors and HR Admin do not need to apply for personal leaves.', 403);
    const calc = calculateLeaveDays(body.start_date, body.end_date, body.start_session || 'FULL', body.end_session || 'FULL', me.saturday_batch, demoHolidaysMap(db), db.settings.fifth_saturday_working);
    if (calc.error) fail(calc.error, 400);
    if (calc.total_days <= 0) fail('Selected dates have 0 working days for your schedule.', 400);
    if (!body.reason || body.reason.trim().length < 3) fail('Please enter a brief reason.', 400);
    const overlap = db.leave_requests.find((l) => l.user_id === me.id && ['PENDING', 'APPROVED'].includes(l.status) && l.start_date <= body.end_date && l.end_date >= body.start_date);
    if (overlap) fail(`Overlaps with your existing ${overlap.status} leave (${overlap.start_date} to ${overlap.end_date}).`, 409);
    if (!['PL', 'CO'].includes(body.leave_type)) fail('Choose Paid Leave (PL) or Comp-Off (CO).', 400);
    // Negative PL/CO balances are permitted (no balance cap enforced)
    const req = {
      id: ++db.seq.leave, user_id: me.id, leave_type: body.leave_type, start_date: body.start_date, end_date: body.end_date,
      start_session: body.start_session || 'FULL', end_session: body.end_session || 'FULL', total_days: calc.total_days,
      day_breakdown: calc.breakdown, reason: body.reason.trim(), status: 'PENDING', decided_by: null, decision_remark: null, decided_at: null, created_at: nowStr
    };
    db.leave_requests.push(req);
    const approvers = db.users.filter((u) => ['DIRECTOR', 'ADMIN'].includes(u.role) && u.is_active && u.id !== me.id).map((u) => u.id);
    demoNotify(db, approvers, 'LEAVE_APPLIED', `Leave Approval Needed: ${me.full_name}`, `${me.full_name} applied for ${calc.total_days} day(s) of ${body.leave_type} (${body.start_date} to ${body.end_date}).`, '#/approvals');
    saveDemoDb(db);
    return { ok: true, id: req.id, message: 'Your leave application has been submitted.', balances: demoBalances(db, me.id) };
  }

  let m;
  if ((m = path.match(/^leaves\/(\d+)\/cancel$/)) && method === 'POST') {
    const id = Number(m[1]);
    const req = db.leave_requests.find((l) => l.id === id);
    if (!req || req.user_id !== me.id || !['PENDING', 'APPROVED'].includes(req.status)) fail('Cannot cancel this leave.', 400);
    const wasApproved = req.status === 'APPROVED';
    if (wasApproved && todayIstYmd() >= req.start_date) fail('Approved leaves cannot be self-cancelled on or after start date.', 400);
    req.status = 'CANCELLED';
    req.cancelled_at = nowStr;
    if (wasApproved && ['PL', 'CO'].includes(req.leave_type)) {
      db.leave_ledger.push({
        id: ++db.seq.ledger, user_id: me.id, calendar_year: Number(req.start_date.slice(0, 4)),
        bucket: req.leave_type, tx_type: 'LEAVE_REFUND', delta: Number(req.total_days),
        reference_type: 'LEAVE_REQUEST', reference_id: id, reason: `Auto-refund: Cancelled approved ${req.leave_type} leave`, created_by: me.id, created_at: nowStr
      });
    }
    const leaders = db.users.filter((u) => ['DIRECTOR', 'ADMIN'].includes(u.role) && u.id !== me.id).map((u) => u.id);
    demoNotify(db, leaders, 'LEAVE_CANCELLED', `${wasApproved ? 'Approved' : 'Pending'} Leave Cancelled: ${me.full_name}`, `${me.full_name} cancelled ${req.total_days} day(s) ${req.leave_type}.`, '#/approvals');
    demoAudit(db, me.id, 'LEAVE_CANCELLED', 'LEAVE_REQUEST', id, wasApproved ? 'Auto-refunded' : 'Withdrawn');
    saveDemoDb(db);
    return { ok: true, message: wasApproved ? 'Approved leave cancelled & balance refunded.' : 'Pending leave cancelled.', balances: demoBalances(db, me.id) };
  }

  if ((m = path.match(/^leaves\/(\d+)\/decide$/)) && method === 'POST') {
    if (!['DIRECTOR', 'ADMIN'].includes(me.role)) fail('Forbidden: Only Directors or HR Admin can approve or reject leave applications.', 403);
    const id = Number(m[1]);
    const req = db.leave_requests.find((l) => l.id === id);
    if (!req || req.status !== 'PENDING') fail('Leave not pending.', 409);
    const dec = String(body.decision || '').toUpperCase();
    const remark = String(body.remark || '').trim();
    if (dec === 'REJECTED' && remark.length < 2) fail('Rejection remark is mandatory.', 400);
    if (dec === 'APPROVED' && ['PL', 'CO'].includes(req.leave_type)) {
      db.leave_ledger.push({
        id: ++db.seq.ledger, user_id: req.user_id, calendar_year: Number(req.start_date.slice(0, 4)),
        bucket: req.leave_type, tx_type: 'LEAVE_DEBIT', delta: -Number(req.total_days),
        reference_type: 'LEAVE_REQUEST', reference_id: id, reason: `Approved ${req.leave_type} leave by ${me.full_name}`, created_by: me.id, created_at: nowStr
      });
    }
    req.status = dec; req.decided_by = me.id; req.decision_remark = remark || null; req.decided_at = nowStr;
    demoNotify(db, [req.user_id], `LEAVE_${dec}`, `Leave ${dec}: ${req.start_date}`, `Your ${req.total_days} day(s) ${req.leave_type} leave was ${dec} by ${me.full_name}.`, '#/leaves');
    demoAudit(db, me.id, `LEAVE_${dec}`, 'LEAVE_REQUEST', id, remark);
    saveDemoDb(db);
    return { ok: true, message: `Leave application ${dec}.` };
  }

  // EXTRA WORK (Credits EW bucket!)
  if (path === 'extra-work/mine' && method === 'GET') {
    const requests = db.extra_work_requests.filter((e) => e.user_id === me.id)
      .map((e) => ({ ...e, decider_name: e.decided_by ? userMap[e.decided_by]?.full_name : null })).sort((a, b) => b.id - a.id);
    return { ok: true, requests };
  }
  if (path === 'extra-work/queue' && method === 'GET') {
    if (!['DIRECTOR', 'ADMIN'].includes(me.role)) fail('Forbidden.', 403);
    const status = (params.get('status') || 'PENDING').toUpperCase();
    const requests = db.extra_work_requests.filter((e) => status === 'ALL' || e.status === status).map((e) => ({
      ...e, employee_name: userMap[e.user_id]?.full_name, employee_avatar: userMap[e.user_id]?.avatar_url || null, department: userMap[e.user_id]?.department,
      saturday_batch: userMap[e.user_id]?.saturday_batch, decider_name: e.decided_by ? userMap[e.decided_by]?.full_name : null
    })).sort((a, b) => (a.status === 'PENDING' ? -1 : 1) - (b.status === 'PENDING' ? -1 : 1) || b.id - a.id);
    return { ok: true, requests };
  }
  if (path === 'extra-work' && method === 'POST') {
    if (['ADMIN', 'DIRECTOR'].includes(me.role)) fail('Directors and HR Admin do not need to log personal Holiday Work.', 403);
    const check = validateExtraWorkDate(body.work_date, me.saturday_batch, demoHolidaysMap(db), db.settings.fifth_saturday_working);
    if (!check || !check.eligible) fail(`${body.work_date} is a regular working day for your schedule.`, 400);
    if (body.work_date > todayIstYmd()) fail('Holiday Work can only be logged for today or past dates.', 400);
    if (!body.project_or_event || body.project_or_event.trim().length < 2) fail('Enter project / exhibition / event name.', 400);
    if (db.extra_work_requests.find((e) => e.user_id === me.id && e.work_date === body.work_date && ['PENDING', 'APPROVED'].includes(e.status))) {
      fail(`You already logged Holiday Work for ${body.work_date}.`, 409);
    }
    const req = {
      id: ++db.seq.extra, user_id: me.id, work_date: body.work_date, day_category: check.day_category,
      credit_days: Number(body.credit_days || 1), project_or_event: body.project_or_event.trim(),
      reason: String(body.reason || '').trim(), status: 'PENDING', decided_by: null, decision_remark: null, decided_at: null, created_at: nowStr
    };
    db.extra_work_requests.push(req);
    const approvers = db.users.filter((u) => ['DIRECTOR', 'ADMIN'].includes(u.role) && u.id !== me.id).map((u) => u.id);
    demoNotify(db, approvers, 'EXTRA_WORK_LOGGED', `Holiday Work Logged: ${me.full_name}`, `${me.full_name} logged +${req.credit_days} HW on ${req.work_date} (${check.label}) — ${req.project_or_event}.`, '#/approvals');
    saveDemoDb(db);
    return { ok: true, id: req.id, message: 'Your Holiday Work claim has been submitted.' };
  }
  if ((m = path.match(/^extra-work\/(\d+)\/withdraw$/)) && method === 'POST') {
    const req = db.extra_work_requests.find((e) => e.id === Number(m[1]));
    if (!req || req.user_id !== me.id || req.status !== 'PENDING') fail('Cannot cancel this claim.', 400);
    req.status = 'CANCELLED';
    saveDemoDb(db);
    return { ok: true, message: 'Holiday Work claim cancelled.' };
  }
  if ((m = path.match(/^extra-work\/(\d+)\/decide$/)) && method === 'POST') {
    if (!['DIRECTOR', 'ADMIN'].includes(me.role)) fail('Forbidden.', 403);
    const req = db.extra_work_requests.find((e) => e.id === Number(m[1]));
    if (!req || req.status !== 'PENDING') fail('Request not pending.', 409);
    if (req.user_id === me.id) fail('You cannot approve your own Holiday Work claim.', 403);
    const dec = String(body.decision || '').toUpperCase();
    const remark = String(body.remark || '').trim();
    if (dec === 'REJECTED' && remark.length < 2) fail('Please provide a rejection reason.', 400);
    req.status = dec; req.decided_by = me.id; req.decision_remark = remark || null; req.decided_at = nowStr;
    if (dec === 'APPROVED') {
      db.leave_ledger.push({
        id: ++db.seq.ledger, user_id: req.user_id, calendar_year: Number(req.work_date.slice(0, 4)),
        bucket: 'CO', tx_type: 'EXTRA_WORK_CREDIT', delta: Number(req.credit_days),
        reference_type: 'EXTRA_WORK', reference_id: req.id,
        reason: `Holiday Work earned on ${req.work_date} (${req.project_or_event}) — Approved by ${me.full_name}`,
        created_by: me.id, created_at: nowStr
      });
    }
    demoNotify(db, [req.user_id], `EXTRA_WORK_${dec}`, `Holiday Work ${dec}: ${req.work_date}`, dec === 'APPROVED' ? `+${req.credit_days} Holiday Work (HW) credited to your balance by ${me.full_name}.` : `Rejected by ${me.full_name}: ${remark}`, '#/extra-work');
    demoAudit(db, me.id, `EXTRA_WORK_${dec}`, 'EXTRA_WORK', req.id, remark);
    saveDemoDb(db);
    return { ok: true, message: `Holiday Work ${dec}${dec === 'APPROVED' ? ' (+' + req.credit_days + ' HW credited).' : '.'}` };
  }

  // SETTLEMENTS (EW -> CO or Monetary; PL -> Monetary or CO; CO -> Monetary)
  if (path === 'settlements/mine' && method === 'GET') {
    const list = db.settlements.filter((s) => s.user_id === me.id).map((s) => ({ ...s, initiated_by_name: userMap[s.initiated_by]?.full_name })).sort((a, b) => b.id - a.id);
    return { ok: true, settlements: list };
  }
  if (path === 'settlements' && method === 'GET') {
    if (!['DIRECTOR', 'ADMIN'].includes(me.role)) fail('Forbidden.', 403);
    const list = db.settlements.map((s) => ({
      ...s, employee_name: userMap[s.user_id]?.full_name, employee_avatar: userMap[s.user_id]?.avatar_url || null, emp_code: userMap[s.user_id]?.emp_code,
      department: userMap[s.user_id]?.department, initiated_by_name: userMap[s.initiated_by]?.full_name
    })).sort((a, b) => b.id - a.id);
    return { ok: true, settlements: list };
  }
  if (path === 'settlements' && method === 'POST') {
    if (!['DIRECTOR', 'ADMIN'].includes(me.role)) fail('Forbidden.', 403);
    const uid = Number(body.user_id);
    const days = Number(body.days_settled);
    const type = String(body.settlement_type || 'MONETARY').toUpperCase();
    const bucket = String(body.source_bucket || 'CO').toUpperCase();
    const srcLabel = bucket === 'CO' ? 'HW' : bucket;
    if (!uid || days <= 0) fail('Select an employee and valid days.', 400);
    const bal = demoBalances(db, uid);
    const avail = bucket === 'EW' ? bal.ew_balance : (bucket === 'PL' ? bal.pl_available : bal.co_available);
    if (days > avail) fail(`Available ${srcLabel} balance is only ${avail} day(s).`, 400);
    const rate = body.per_day_rate_inr ? Number(body.per_day_rate_inr) : null;
    const amt = body.amount_inr ? Number(body.amount_inr) : (rate ? Math.round(rate * days * 100) / 100 : null);
    const s = {
      id: ++db.seq.settlement, user_id: uid, calendar_year: Number(body.calendar_year || db.settings.current_active_year),
      settlement_type: type, source_bucket: bucket, days_settled: days, per_day_rate_inr: rate, amount_inr: amt,
      payroll_period: body.payroll_period || null, payment_reference: body.payment_reference || null,
      notes: String(body.notes || '').trim(), initiated_by: me.id, settled_at: nowStr
    };
    db.settlements.push(s);
    if (type === 'MONETARY') {
      db.leave_ledger.push({
        id: ++db.seq.ledger, user_id: uid, calendar_year: s.calendar_year, bucket, tx_type: 'SETTLEMENT_MONETARY',
        delta: -days, reference_type: 'SETTLEMENT', reference_id: s.id,
        reason: `Monetary Settlement: ${days} ${srcLabel} day(s)${amt ? ` (INR ${amt.toLocaleString('en-IN')})` : ''} — ${s.notes}`,
        created_by: me.id, created_at: nowStr
      });
    } else {
      const targetBucket = bucket === 'CO' ? 'PL' : 'CO';
      const targetLabel = targetBucket === 'PL' ? 'Paid Leave (PL)' : 'Holiday Work (HW)';
      db.leave_ledger.push({
        id: ++db.seq.ledger, user_id: uid, calendar_year: s.calendar_year, bucket, tx_type: 'SETTLEMENT_COMPOFF_OUT',
        delta: -days, reference_type: 'SETTLEMENT', reference_id: s.id,
        reason: `Settled ${days} ${srcLabel} day(s) as ${targetLabel} — ${s.notes}`, created_by: me.id, created_at: nowStr
      });
      db.leave_ledger.push({
        id: ++db.seq.ledger, user_id: uid, calendar_year: s.calendar_year, bucket: targetBucket, tx_type: 'SETTLEMENT_COMPOFF_IN',
        delta: days, reference_type: 'SETTLEMENT', reference_id: s.id,
        reason: `Added +${days} ${targetLabel} from ${srcLabel} settlement — ${s.notes}`, created_by: me.id, created_at: nowStr
      });
    }
    const targetDesc = type === 'MONETARY'
      ? `Monetary Compensation${amt ? ` (₹${amt.toLocaleString('en-IN')})` : ''}`
      : (bucket === 'CO' ? `Comp-Off (+${days} Paid Leave)` : `+${days} Holiday Work`);
    demoNotify(db, [uid], 'LEAVE_SETTLED', 'Holiday Work Settlement Recorded', `${days} ${srcLabel} day(s) settled via ${targetDesc} by ${me.full_name}.`, '#/passbook');
    demoAudit(db, me.id, 'LEAVE_SETTLEMENT_RECORDED', 'SETTLEMENT', s.id, `${srcLabel} -> ${type} (${days}d): ${s.notes}`);
    saveDemoDb(db);
    return { ok: true, id: s.id, message: type === 'MONETARY' ? `Monetary settlement recorded (${days} ${srcLabel}).` : `Settled ${days} ${srcLabel} → ${targetDesc}.` };
  }

  // PASSBOOK, CALENDAR, HOLIDAYS, NOTIFICATIONS
  if (path === 'ledger/passbook' && method === 'GET') {
    const uid = params.get('user_id') && ['ADMIN', 'DIRECTOR'].includes(me.role) ? Number(params.get('user_id')) : me.id;
    const year = params.get('year') ? Number(params.get('year')) : null;
    const bucket = params.get('bucket') ? params.get('bucket').toUpperCase() : null;
    const entries = db.leave_ledger.filter((e) => e.user_id === uid && (!year || e.calendar_year === year) && (!bucket || e.bucket === bucket))
      .map((e) => ({ ...e, actor_name: e.created_by ? userMap[e.created_by]?.full_name : 'System' })).sort((a, b) => b.id - a.id);
    return { ok: true, balances: demoBalances(db, uid, year || db.settings.current_active_year), entries };
  }
  if (path === 'calendar/team' && method === 'GET') {
    const year = Number(params.get('year') || 2026);
    const month = Number(params.get('month') || (new Date().getMonth() + 1));
    const first = `${year}-${String(month).padStart(2, '0')}-01`;
    const last = `${year}-${String(month).padStart(2, '0')}-${String(new Date(Date.UTC(year, month, 0)).getUTCDate()).padStart(2, '0')}`;
    const isLeader = ['DIRECTOR', 'ADMIN'].includes(me.role);
    const visibleLeaves = db.leave_requests
      .filter((l) => ['APPROVED', 'PENDING'].includes(l.status) && (isLeader || l.user_id === me.id) && l.start_date <= last && l.end_date >= first)
      .map((l) => ({ ...l, full_name: userMap[l.user_id]?.full_name, avatar_url: userMap[l.user_id]?.avatar_url || null, department: userMap[l.user_id]?.department, saturday_batch: userMap[l.user_id]?.saturday_batch }));
    const visibleCompOffs = db.extra_work_requests
      .filter((e) => ['APPROVED', 'PENDING'].includes(e.status) && (isLeader || e.user_id === me.id) && e.work_date >= first && e.work_date <= last)
      .map((e) => ({ ...e, full_name: userMap[e.user_id]?.full_name, avatar_url: userMap[e.user_id]?.avatar_url || null, department: userMap[e.user_id]?.department }));
    const birthdays = db.users
      .filter((u) => u.is_active && u.registration_status === 'APPROVED' && u.role !== 'ADMIN' && u.date_of_birth && Number(String(u.date_of_birth).slice(5, 7)) === month)
      .map((u) => ({
        user_id: u.id,
        full_name: u.full_name,
        department: u.department,
        date: `${year}-${String(month).padStart(2, '0')}-${String(u.date_of_birth).slice(8, 10)}`
      }))
      .sort((a, b) => a.date.localeCompare(b.date) || a.full_name.localeCompare(b.full_name));
    ensureTravelDemoSeed(db);
    const visibleTravel = (db.travel_logs || [])
      .filter((t) => !t.deleted_at && (isLeader || Number(t.user_id) === Number(me.id)) && t.travel_date >= first && t.travel_date <= last)
      .map((t) => {
        const u = userMap[t.user_id] || {};
        return {
          ...t,
          full_name: u.full_name || 'Employee',
          emp_code: u.emp_code || '',
          department: u.department || '',
          designation: u.designation || '',
          avatar_url: u.avatar_url || null,
          updated_by_name: t.updated_by ? (userMap[t.updated_by]?.full_name || '') : '',
          last_edit_reason: t.last_edit_reason || ''
        };
      })
      .sort((a, b) => String(a.travel_date).localeCompare(String(b.travel_date)) || a.full_name.localeCompare(b.full_name) || a.id - b.id);
    const visibleOutstation = (db.outstation_logs || [])
      .filter((o) => !o.deleted_at && (isLeader || Number(o.user_id) === Number(me.id)) && o.start_date <= last && o.end_date >= first)
      .map((o) => {
        const u = userMap[o.user_id] || {};
        return {
          ...o,
          full_name: u.full_name || 'Employee',
          emp_code: u.emp_code || '',
          department: u.department || '',
          designation: u.designation || '',
          avatar_url: u.avatar_url || null,
          updated_by_name: o.updated_by ? (userMap[o.updated_by]?.full_name || '') : '',
          last_edit_reason: o.last_edit_reason || ''
        };
      })
      .sort((a, b) => String(a.start_date).localeCompare(String(b.start_date)) || a.full_name.localeCompare(b.full_name) || a.id - b.id);
    return {
      ok: true, year, month, is_team_view: isLeader, approved_leaves: visibleLeaves, comp_offs: visibleCompOffs,
      travel_logs: visibleTravel,
      outstation_logs: visibleOutstation,
      month_holidays: db.holidays.filter((h) => h.is_active && h.holiday_date >= first && h.holiday_date <= last),
      year_holidays: db.holidays.filter((h) => h.is_active && h.calendar_year === year),
      birthdays,
      my_batch: me.saturday_batch, settings: db.settings
    };
  }
  if (path === 'holidays' && method === 'GET') {
    const year = Number(params.get('year') || 2026);
    return { ok: true, year, holidays: db.holidays.filter((h) => h.calendar_year === year).sort((a, b) => a.holiday_date.localeCompare(b.holiday_date)) };
  }
  if (path === 'notifications' && method === 'GET') {
    const list = db.notifications.filter((n) => n.user_id === me.id);
    return { ok: true, unread: list.filter((n) => !n.is_read).length, notifications: list };
  }
  if (path === 'notifications/read-all' && method === 'POST') {
    db.notifications.forEach((n) => { if (n.user_id === me.id) n.is_read = true; });
    saveDemoDb(db);
    return { ok: true };
  }
  if ((m = path.match(/^notifications\/(\d+)\/read$/)) && method === 'POST') {
    const n = db.notifications.find((x) => x.id === Number(m[1]) && x.user_id === me.id);
    if (n) n.is_read = true;
    saveDemoDb(db);
    return { ok: true };
  }
  if (path === 'push/subscribe' || path === 'push/unsubscribe') return { ok: true };
  if (path === 'push/status' && method === 'GET') {
    return { ok: true, vapid_enabled: true, push_opt_in: Boolean(me.push_opt_in), subscription_count: 1 };
  }
  if (path === 'push/test' && method === 'POST') {
    return { ok: true, message: 'Local preview test push dispatched.', report: { vapid_enabled: true, subscriptions: 1, sent: 1, failed: 0, results: [{ host: 'local-preview', status: 201, ok: true, error: '' }] } };
  }

  // CONNECTED APPS & ACCESS
  if (path === 'apps/my' && method === 'GET') {
    return { ok: true, apps: demoMyApps(db, me.id) };
  }
  if (path === 'apps' && method === 'GET') {
    if (!['ADMIN', 'DIRECTOR'].includes(me.role)) fail('Director or Admin access required.', 403);
    ensureAppsDemoSeed(db);
    const activeUsers = db.users
      .filter((u) => u.is_active && u.registration_status === 'APPROVED' && u.role !== 'ADMIN')
      .map(({ pin, ...u }) => u);
    const access = {};
    db.user_app_access.forEach((g) => {
      const aid = String(g.app_id);
      if (!access[aid]) access[aid] = {};
      access[aid][String(g.user_id)] = { access_role: g.access_role || 'USER', granted_at: g.granted_at };
    });
    const apps = db.ornate_apps.map((a) => ({
      ...a,
      user_count: Object.keys(access[String(a.id)] || {}).length
    }));
    return { ok: true, apps, users: activeUsers, access };
  }
  if (path === 'apps' && method === 'POST') {
    if (!['ADMIN', 'DIRECTOR'].includes(me.role)) fail('Director or Admin access required.', 403);
    ensureAppsDemoSeed(db);
    const name = String(body.name || '').trim();
    const rawKey = String(body.app_key || '').trim() || name;
    const appKey = rawKey.toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-|-$/g, '');
    if (name.length < 2 || !appKey) fail('Valid app name and key required.', 400);
    if (db.ornate_apps.some((a) => a.app_key === appKey)) fail(`App key '${appKey}' already exists.`, 409);
    const next = {
      id: ++db.seq.app,
      app_key: appKey,
      name,
      description: String(body.description || '').trim(),
      app_url: String(body.app_url || '').trim(),
      accent_color: String(body.accent_color || '#FBBA00').trim() || '#FBBA00',
      is_active: true,
      created_at: nowStr
    };
    db.ornate_apps.push(next);
    demoAudit(db, me.id, 'APP_CREATED', 'STARK_APP', next.id, name);
    saveDemoDb(db);
    return { ok: true, id: next.id, message: `${name} added to Apps & Access.` };
  }
  if ((m = path.match(/^apps\/(\d+)$/)) && method === 'PUT') {
    if (!['ADMIN', 'DIRECTOR'].includes(me.role)) fail('Director or Admin access required.', 403);
    ensureAppsDemoSeed(db);
    const a = db.ornate_apps.find((x) => x.id === Number(m[1]));
    if (!a) fail('App not found.', 404);
    Object.assign(a, {
      name: String(body.name ?? a.name).trim() || a.name,
      description: body.description !== undefined ? String(body.description).trim() : a.description,
      app_url: body.app_url !== undefined ? String(body.app_url).trim() : a.app_url,
      accent_color: body.accent_color || a.accent_color,
      is_active: body.is_active !== undefined ? Boolean(body.is_active) : a.is_active
    });
    demoAudit(db, me.id, 'APP_UPDATED', 'STARK_APP', a.id, a.name);
    saveDemoDb(db);
    return { ok: true, message: `${a.name} updated.` };
  }
  if ((m = path.match(/^apps\/(\d+)$/)) && method === 'DELETE') {
    if (!['ADMIN', 'DIRECTOR'].includes(me.role)) fail('Director or Admin access required.', 403);
    ensureAppsDemoSeed(db);
    const id = Number(m[1]);
    const a = db.ornate_apps.find((x) => x.id === id);
    if (!a) fail('App not found.', 404);
    db.ornate_apps = db.ornate_apps.filter((x) => x.id !== id);
    db.user_app_access = db.user_app_access.filter((g) => g.app_id !== id);
    demoAudit(db, me.id, 'APP_DELETED', 'STARK_APP', id, a.name);
    saveDemoDb(db);
    return { ok: true, message: `${a.name} removed.` };
  }
  if ((m = path.match(/^apps\/(\d+)\/access$/)) && method === 'POST') {
    if (!['ADMIN', 'DIRECTOR'].includes(me.role)) fail('Director or Admin access required.', 403);
    ensureAppsDemoSeed(db);
    const appId = Number(m[1]);
    const a = db.ornate_apps.find((x) => x.id === appId);
    if (!a) fail('App not found.', 404);
    const granted = Boolean(body.granted);
    const role = ['USER', 'MANAGER', 'ADMIN'].includes(String(body.access_role || 'USER').toUpperCase())
      ? String(body.access_role || 'USER').toUpperCase() : 'USER';
    const ids = (Array.isArray(body.user_ids) ? body.user_ids : [body.user_id]).map(Number).filter(Boolean);
    ids.forEach((uid) => {
      db.user_app_access = db.user_app_access.filter((g) => !(g.app_id === appId && g.user_id === uid));
      if (granted) {
        db.user_app_access.push({ app_id: appId, user_id: uid, access_role: role, granted_by: me.id, granted_at: nowStr });
      }
    });
    demoAudit(db, me.id, 'APP_ACCESS_UPDATED', 'STARK_APP', appId, `${granted ? 'Granted' : 'Revoked'} ${a.name} for ${ids.length} user(s)`);
    saveDemoDb(db);
    return { ok: true, message: `${granted ? 'Granted' : 'Revoked'} ${a.name} access.` };
  }

  // ADMIN & DIRECTOR USER + REGISTRATION MANAGEMENT
  if (path === 'admin/users' && method === 'GET') {
    if (!['ADMIN', 'DIRECTOR'].includes(me.role)) fail('Forbidden.', 403);
    const year = Number(params.get('year') || db.settings.current_active_year);
    const users = db.users
      .filter((u) => u.registration_status === 'APPROVED' && u.role !== 'ADMIN')
      .sort((a, b) => Number(Boolean(b.is_active)) - Number(Boolean(a.is_active))
        || Number(!a.emp_code) - Number(!b.emp_code)
        || String(a.emp_code || '').localeCompare(String(b.emp_code || ''))
        || String(a.joining_date || '').localeCompare(String(b.joining_date || ''))
        || a.full_name.localeCompare(b.full_name))
      .map(({ pin, ...u }) => ({ ...u, balances: demoBalances(db, u.id, year) }));
    return { ok: true, users };
  }
  if (path === 'admin/registrations' && method === 'GET') {
    if (!['ADMIN', 'DIRECTOR'].includes(me.role)) fail('Forbidden.', 403);
    const registrations = db.users.filter((u) => u.registration_status === 'PENDING').map(({ pin, ...u }) => u);
    return { ok: true, registrations };
  }
  if ((m = path.match(/^admin\/registrations\/(\d+)\/decide$/)) && method === 'POST') {
    if (!['ADMIN', 'DIRECTOR'].includes(me.role)) fail('Forbidden.', 403);
    const u = db.users.find((x) => x.id === Number(m[1]) && x.registration_status === 'PENDING');
    if (!u) fail('Pending registration not found.', 404);
    const dec = String(body.decision || 'APPROVED').toUpperCase();
    if (dec === 'REJECTED') {
      u.registration_status = 'REJECTED'; u.is_active = false;
      demoAudit(db, me.id, 'REGISTRATION_REJECTED', 'USER', u.id, body.remark || 'Rejected');
      saveDemoDb(db);
      return { ok: true, message: `Registration for ${u.full_name} rejected.` };
    }
    u.role = body.role || 'EMPLOYEE';
    u.saturday_batch = body.saturday_batch || 'BATCH_A';
    u.employment_type = body.employment_type || u.employment_type || 'PROBATION';
    u.emp_code = u.employment_type === 'INTERN' ? null : (String(body.emp_code || '').trim() || `STARK-${100 + u.id}`);
    u.joining_date = body.joining_date || todayIstYmd();
    u.registration_status = 'APPROVED';
    u.is_active = true;
    const pl = body.opening_pl !== undefined && body.opening_pl !== '' ? Number(body.opening_pl) : ((u.employment_type === 'INTERN' || u.role !== 'EMPLOYEE') ? 0 : db.settings.default_annual_pl);
    if (pl) {
      db.leave_ledger.push({
        id: ++db.seq.ledger, user_id: u.id, calendar_year: db.settings.current_active_year, bucket: 'PL',
        tx_type: 'OPENING_BALANCE', delta: pl, reference_type: 'ADMIN',
        reason: `Opening Paid Leave credited on registration approval by ${me.full_name}`, created_by: me.id, created_at: nowStr
      });
    }
    demoNotify(db, [u.id], 'REGISTRATION_APPROVED', 'Welcome to AvengersAssemble!', `Your registration was approved by ${me.full_name}.`, '#/dashboard');
    demoAudit(db, me.id, 'REGISTRATION_APPROVED', 'USER', u.id, `Approved ${u.full_name} (${u.role}, ${u.saturday_batch})`);
    saveDemoDb(db);
    return { ok: true, message: `${u.full_name} approved and activated!` };
  }
  if (path === 'admin/users' && method === 'POST') {
    if (!['ADMIN', 'DIRECTOR'].includes(me.role)) fail('Director or Admin access required.', 403);
    const mobile = String(body.mobile || '').replace(/\D+/g, '').slice(-10);
    if (!/^[6-9]\d{9}$/.test(mobile)) fail('Enter a valid 10-digit Indian mobile number.', 400);
    if (db.users.find((u) => u.mobile === mobile)) fail(`Mobile ${mobile} already exists.`, 409);
    const empType = body.employment_type || 'FULL_TIME';
    const nextId = ++db.seq.user;
    const empCode = empType === 'INTERN' ? null : (String(body.emp_code || '').trim() || `STARK-${String(nextId).padStart(3, '0')}`);
    const u = {
      id: nextId, emp_code: empCode, mobile, alt_phone: body.alt_phone || '', office_phone: body.office_phone || '', pin: body.pin || '1234',
      full_name: body.full_name.trim(), avatar_url: String(body.avatar_url || '').trim() || null, email: body.email || '', work_email: body.work_email || '', department: body.department || 'General',
      designation: body.designation || '', role: body.role || 'EMPLOYEE', saturday_batch: body.saturday_batch || 'BATCH_A',
      employment_type: empType, reporting_manager: body.reporting_manager || '',
      joining_date: body.joining_date || todayIstYmd(), exit_date: null,
      date_of_birth: body.date_of_birth || null, anniversary_date: body.anniversary_date || null,
      blood_group: (body.blood_group || '').toUpperCase(), qualification: body.qualification || '',
      current_address: body.current_address || '', emergency_name: body.emergency_name || '',
      emergency_relation: body.emergency_relation || '', emergency_phone: body.emergency_phone || '',
      pan_number: (body.pan_number || '').toUpperCase(), aadhaar_number: body.aadhaar_number || '',
      driving_license: (body.driving_license || '').toUpperCase(), passport_number: (body.passport_number || '').toUpperCase(),
      insurance_details: body.insurance_details || '',
      bank_name: body.bank_name || '', bank_account_no: body.bank_account_no || '',
      bank_ifsc: (body.bank_ifsc || '').toUpperCase(), uan_number: body.uan_number || '',
      esic_number: body.esic_number || '', docs_drive_url: body.docs_drive_url || '',
      hr_notes: body.hr_notes || '', can_post_notices: Boolean(body.can_post_notices),
      registration_status: 'APPROVED', must_change_pin: true, is_active: true,
      email_opt_in: true, push_opt_in: true, created_at: nowStr
    };
    db.users.push(u);
    const pl = body.opening_pl !== undefined && body.opening_pl !== '' ? Number(body.opening_pl) : ((empType === 'INTERN' || u.role !== 'EMPLOYEE') ? 0 : db.settings.default_annual_pl);
    if (pl) {
      db.leave_ledger.push({
        id: ++db.seq.ledger, user_id: u.id, calendar_year: db.settings.current_active_year, bucket: 'PL', tx_type: 'OPENING_BALANCE',
        delta: pl, reference_type: 'ADMIN', reason: `Initial Paid Leave credited by ${me.full_name}`, created_by: me.id, created_at: nowStr
      });
    }
    recordEmployeeScd(db, u, me.id, 'Initial onboarding record');
    demoAudit(db, me.id, 'USER_CREATED', 'USER', u.id, `Created ${u.full_name} (${u.role}, ${u.saturday_batch})`);
    saveDemoDb(db);
    return { ok: true, id: u.id, message: `User ${u.full_name} created.` };
  }
  if (path === 'admin/users/bulk-import' && method === 'POST') {
    if (!['ADMIN', 'DIRECTOR'].includes(me.role)) fail('Director or Admin access required.', 403);
    ensureScdInitialized(db);
    const rows = Array.isArray(body.rows) ? body.rows : [];
    if (!rows.length) fail('No employee rows provided for import.', 400);
    const dupMode = body.duplicate_mode === 'UPDATE' ? 'UPDATE' : 'SKIP';
    const defBatch = body.default_batch || 'BATCH_A';
    const defPin = String(body.default_pin || '1234').trim() || '1234';
    const defPl = body.default_opening_pl !== undefined && body.default_opening_pl !== '' ? Number(body.default_opening_pl) : db.settings.default_annual_pl;

    const ensureCat = (listKey, seqKey, prefix, val) => {
      const clean = String(val || '').trim();
      if (!clean) return;
      const exists = db[listKey].find((x) => x.is_current && !x.is_retired && x.name.trim().toLowerCase() === clean.toLowerCase());
      if (!exists) {
        const id = ++db.seq[seqKey];
        db[listKey].push({
          id, entity_key: `${prefix}-${String(id).padStart(3, '0')}`, name: clean,
          effective_from: nowStr, effective_to: null, is_current: true, is_retired: false,
          changed_by: me.id, change_note: 'Auto-created via bulk employee import'
        });
      }
    };

    let created = 0, updated = 0, skipped = 0;
    const errors = [];

    for (let i = 0; i < rows.length; i++) {
      const r = rows[i] || {};
      const fullName = String(r.full_name || '').trim();
      const mobile = String(r.mobile || r.office_phone || '').replace(/\D+/g, '').slice(-10);
      if (!fullName) { errors.push(`Row ${i + 1}: Missing employee name`); skipped++; continue; }
      if (!/^[6-9]\d{9}$/.test(mobile)) { errors.push(`Row ${i + 1} (${fullName}): Invalid 10-digit mobile`); skipped++; continue; }

      const dept = String(r.department || 'General').trim() || 'General';
      const desig = String(r.designation || '').trim();
      ensureCat('org_departments', 'dept', 'DEPT', dept);
      ensureCat('org_designations', 'desig', 'DESIG', desig);

      const existing = db.users.find((u) => u.mobile === mobile);
      const roleFromRow = desig.toLowerCase() === 'director' ? 'DIRECTOR' : 'EMPLOYEE';
      const empCodeIn = String(r.emp_code || '').trim();
      if (existing) {
        if (dupMode === 'SKIP') { skipped++; continue; }
        Object.assign(existing, {
          emp_code: empCodeIn || existing.emp_code || null,
          full_name: fullName,
          email: r.email || existing.email || '',
          work_email: r.work_email || existing.work_email || '',
          department: dept,
          designation: desig || existing.designation || '',
          joining_date: r.joining_date || existing.joining_date,
          date_of_birth: r.date_of_birth || existing.date_of_birth || null,
          anniversary_date: r.anniversary_date || existing.anniversary_date || null,
          blood_group: (r.blood_group || existing.blood_group || '').toUpperCase(),
          current_address: r.current_address || existing.current_address || '',
          qualification: r.qualification || existing.qualification || '',
          alt_phone: r.alt_phone || existing.alt_phone || '',
          office_phone: r.office_phone || existing.office_phone || '',
          emergency_name: r.emergency_name || existing.emergency_name || '',
          emergency_phone: r.emergency_phone || existing.emergency_phone || '',
          insurance_details: r.insurance_details || existing.insurance_details || '',
          aadhaar_number: r.aadhaar_number || existing.aadhaar_number || '',
          driving_license: (r.driving_license || existing.driving_license || '').toUpperCase(),
          pan_number: (r.pan_number || existing.pan_number || '').toUpperCase(),
          passport_number: (r.passport_number || existing.passport_number || '').toUpperCase()
        });
        recordEmployeeScd(db, existing, me.id, 'Updated via bulk employee import');
        updated++;
        continue;
      }

      const nextId = ++db.seq.user;
      const empCode = empCodeIn || `STARK-${String(nextId).padStart(3, '0')}`;
      const u = {
        id: nextId,
        emp_code: empCode,
        mobile,
        alt_phone: String(r.alt_phone || '').trim(),
        office_phone: String(r.office_phone || '').trim(),
        pin: defPin,
        full_name: fullName,
        avatar_url: null,
        email: String(r.email || '').trim(),
        work_email: String(r.work_email || '').trim(),
        department: dept,
        designation: desig,
        role: roleFromRow,
        saturday_batch: r.saturday_batch || defBatch,
        employment_type: r.employment_type || 'FULL_TIME',
        reporting_manager: String(r.reporting_manager || '').trim(),
        joining_date: r.joining_date || todayIstYmd(),
        exit_date: null,
        date_of_birth: r.date_of_birth || null,
        anniversary_date: r.anniversary_date || null,
        blood_group: String(r.blood_group || '').trim().toUpperCase(),
        qualification: String(r.qualification || '').trim(),
        current_address: String(r.current_address || '').trim(),
        emergency_name: String(r.emergency_name || '').trim(),
        emergency_relation: '',
        emergency_phone: String(r.emergency_phone || '').trim(),
        pan_number: String(r.pan_number || '').trim().toUpperCase(),
        aadhaar_number: String(r.aadhaar_number || '').trim(),
        driving_license: String(r.driving_license || '').trim().toUpperCase(),
        passport_number: String(r.passport_number || '').trim().toUpperCase(),
        insurance_details: String(r.insurance_details || '').trim(),
        bank_name: '', bank_account_no: '', bank_ifsc: '', uan_number: '', esic_number: '',
        docs_drive_url: '', hr_notes: '', can_post_notices: false,
        registration_status: 'APPROVED', must_change_pin: true, is_active: true,
        email_opt_in: true, push_opt_in: true, created_at: nowStr
      };
      db.users.push(u);
      if (roleFromRow !== 'DIRECTOR' && defPl > 0) {
        db.leave_ledger.push({
          id: ++db.seq.ledger, user_id: u.id, calendar_year: db.settings.current_active_year, bucket: 'PL', tx_type: 'OPENING_BALANCE',
          delta: defPl, reference_type: 'ADMIN', reason: `Opening PL credited on bulk import by ${me.full_name}`, created_by: me.id, created_at: nowStr
        });
      }
      recordEmployeeScd(db, u, me.id, 'Imported via Excel/CSV bulk import');
      created++;
    }

    demoAudit(db, me.id, 'USERS_BULK_IMPORTED', 'USER', 0, `Bulk import: ${created} added, ${updated} updated, ${skipped} skipped`);
    saveDemoDb(db);
    return {
      ok: true, created, updated, skipped, errors,
      message: `Import complete: ${created} added${updated ? `, ${updated} updated` : ''}${skipped ? `, ${skipped} skipped` : ''}.`
    };
  }
  if (path === 'admin/users/assign-emp-codes' && method === 'POST') {
    if (!['ADMIN', 'DIRECTOR'].includes(me.role)) fail('Director or Admin access required.', 403);
    const prefix = String(body.prefix || 'OCPL').replace(/[^A-Za-z0-9_-]/g, '').toUpperCase() || 'OCPL';
    const eligible = db.users
      .filter((u) => u.registration_status === 'APPROVED' && u.role !== 'ADMIN' && u.employment_type !== 'INTERN')
      .sort((a, b) => String(a.joining_date || '').localeCompare(String(b.joining_date || '')) || a.id - b.id);
    eligible.forEach((u, idx) => {
      u.emp_code = `${prefix}-${String(idx + 1).padStart(3, '0')}`;
    });
    demoAudit(db, me.id, 'EMP_CODES_ASSIGNED_BY_DOJ', 'USER', 0, `Assigned ${prefix}-001..${prefix}-${String(eligible.length).padStart(3, '0')} by DoJ`);
    saveDemoDb(db);
    return {
      ok: true,
      count: eligible.length,
      message: `Assigned ${prefix}-001 through ${prefix}-${String(eligible.length).padStart(3, '0')} chronologically by Date of Joining.`
    };
  }
  if (path === 'admin/users/bulk-batch' && method === 'POST') {
    if (!['ADMIN', 'DIRECTOR'].includes(me.role)) fail('Director or Admin access required.', 403);
    ensureScdInitialized(db);
    const batch = String(body.saturday_batch || '').toUpperCase();
    const ids = new Set((Array.isArray(body.user_ids) ? body.user_ids : []).map(Number).filter(Boolean));
    if (!['BATCH_A', 'BATCH_B', 'ALL_OFF', 'ALL_WORK'].includes(batch)) fail('Choose a valid Saturday Batch.', 400);
    if (!ids.size) fail('Select at least one employee.', 400);
    let updated = 0;
    db.users.forEach((u) => {
      if (ids.has(u.id) && !['ADMIN', 'DIRECTOR'].includes(u.role)) {
        u.saturday_batch = batch;
        recordEmployeeScd(db, u, me.id, `Bulk Saturday Batch updated to ${batch}`);
        updated++;
      }
    });
    demoAudit(db, me.id, 'USERS_BATCH_BULK_UPDATED', 'USER', 0, `Assigned ${batch} to ${updated} employee(s)`);
    saveDemoDb(db);
    return { ok: true, updated, message: `Assigned ${batch.replace('_', ' ')} to ${updated} employee(s).` };
  }
  if ((m = path.match(/^admin\/users\/(\d+)\/impact$/)) && method === 'GET') {
    if (!['ADMIN', 'DIRECTOR'].includes(me.role)) fail('Director or Admin access required.', 403);
    const uid = Number(m[1]);
    const u = db.users.find((x) => x.id === uid);
    if (!u) fail('User not found.', 404);
    const pendingLeaves = db.leave_requests.filter((l) => l.user_id === uid && l.status === 'PENDING').length;
    const pendingExtra = db.extra_work_requests.filter((e) => e.user_id === uid && e.status === 'PENDING').length;
    const directReports = db.users
      .filter((x) => x.is_active && x.id !== uid && String(x.reporting_manager || '').trim().toLowerCase() === String(u.full_name || '').trim().toLowerCase())
      .map((x) => ({ id: x.id, full_name: x.full_name, department: x.department, designation: x.designation || '' }));
    return { ok: true, pending_leaves: pendingLeaves, pending_extra_work: pendingExtra, direct_reports: directReports };
  }
  if ((m = path.match(/^admin\/users\/(\d+)\/history$/)) && method === 'GET') {
    if (!['ADMIN', 'DIRECTOR'].includes(me.role)) fail('Director or Admin access required.', 403);
    ensureScdInitialized(db);
    const uid = Number(m[1]);
    const rows = db.employee_scd_history
      .filter((h) => h.user_id === uid)
      .map((h) => ({ ...h, changed_by_name: userMap[h.changed_by]?.full_name || 'System' }));
    return { ok: true, history: rows };
  }
  if ((m = path.match(/^admin\/users\/(\d+)$/)) && method === 'PUT') {
    if (!['ADMIN', 'DIRECTOR'].includes(me.role)) fail('Director or Admin access required.', 403);
    ensureScdInitialized(db);
    const u = db.users.find((x) => x.id === Number(m[1]));
    if (!u) fail('User not found.', 404);
    const prevName = u.full_name;
    const prevSnapshot = { department: u.department, designation: u.designation, reporting_manager: u.reporting_manager, saturday_batch: u.saturday_batch, employment_type: u.employment_type, is_active: u.is_active };
    const isAdmin = ['ADMIN', 'DIRECTOR'].includes(me.role);
    const nextEmpType = body.employment_type ?? u.employment_type ?? 'FULL_TIME';
    const nextEmpCode = nextEmpType === 'INTERN' ? null : (body.emp_code !== undefined ? (String(body.emp_code).trim() || null) : u.emp_code);
    Object.assign(u, {
      emp_code: nextEmpCode,
      full_name: body.full_name ?? u.full_name,
      avatar_url: body.avatar_url !== undefined ? (String(body.avatar_url).trim() || null) : (u.avatar_url || null),
      mobile: body.mobile ? String(body.mobile).replace(/\D+/g, '').slice(-10) : u.mobile,
      alt_phone: body.alt_phone !== undefined ? String(body.alt_phone).trim() : (u.alt_phone || ''),
      office_phone: body.office_phone !== undefined ? String(body.office_phone).trim() : (u.office_phone || ''),
      email: body.email ?? u.email,
      work_email: body.work_email !== undefined ? String(body.work_email).trim() : (u.work_email || ''),
      department: body.department ?? u.department,
      designation: body.designation ?? u.designation,
      role: isAdmin ? (body.role ?? u.role) : u.role,
      saturday_batch: body.saturday_batch ?? u.saturday_batch,
      employment_type: nextEmpType,
      reporting_manager: body.reporting_manager !== undefined ? body.reporting_manager : u.reporting_manager,
      joining_date: body.joining_date || u.joining_date,
      exit_date: body.exit_date !== undefined ? (body.exit_date || null) : u.exit_date,
      date_of_birth: body.date_of_birth !== undefined ? (body.date_of_birth || null) : u.date_of_birth,
      anniversary_date: body.anniversary_date !== undefined ? (body.anniversary_date || null) : u.anniversary_date,
      blood_group: body.blood_group !== undefined ? String(body.blood_group).toUpperCase() : u.blood_group,
      qualification: body.qualification !== undefined ? body.qualification : (u.qualification || ''),
      current_address: body.current_address !== undefined ? body.current_address : u.current_address,
      emergency_name: body.emergency_name !== undefined ? body.emergency_name : u.emergency_name,
      emergency_relation: body.emergency_relation !== undefined ? body.emergency_relation : u.emergency_relation,
      emergency_phone: body.emergency_phone !== undefined ? body.emergency_phone : u.emergency_phone,
      pan_number: body.pan_number !== undefined ? String(body.pan_number).toUpperCase() : u.pan_number,
      aadhaar_number: body.aadhaar_number !== undefined ? body.aadhaar_number : u.aadhaar_number,
      driving_license: body.driving_license !== undefined ? String(body.driving_license).toUpperCase() : (u.driving_license || ''),
      passport_number: body.passport_number !== undefined ? String(body.passport_number).toUpperCase() : (u.passport_number || ''),
      insurance_details: body.insurance_details !== undefined ? body.insurance_details : (u.insurance_details || ''),
      bank_name: body.bank_name !== undefined ? body.bank_name : u.bank_name,
      bank_account_no: body.bank_account_no !== undefined ? body.bank_account_no : u.bank_account_no,
      bank_ifsc: body.bank_ifsc !== undefined ? String(body.bank_ifsc).toUpperCase() : u.bank_ifsc,
      uan_number: body.uan_number !== undefined ? body.uan_number : u.uan_number,
      esic_number: body.esic_number !== undefined ? body.esic_number : u.esic_number,
      docs_drive_url: body.docs_drive_url !== undefined ? body.docs_drive_url : u.docs_drive_url,
      hr_notes: body.hr_notes !== undefined ? body.hr_notes : u.hr_notes,
      can_post_notices: body.can_post_notices !== undefined ? Boolean(body.can_post_notices) : Boolean(u.can_post_notices),
      is_active: isAdmin && body.is_active !== undefined ? Boolean(body.is_active) : u.is_active
    });
    const note = String(body.change_note || '').trim() || (prevSnapshot.is_active && !u.is_active ? 'Employee exited / deactivated' : 'Profile updated');
    recordEmployeeScd(db, u, me.id, note);
    if (body.reassign_manager_to !== undefined && prevSnapshot.is_active && !u.is_active) {
      const newMgr = String(body.reassign_manager_to || '').trim();
      db.users.forEach((rep) => {
        if (rep.id !== u.id && String(rep.reporting_manager || '').trim().toLowerCase() === String(prevName || '').trim().toLowerCase()) {
          rep.reporting_manager = newMgr;
          recordEmployeeScd(db, rep, me.id, newMgr ? `Reporting manager reassigned from ${prevName} to ${newMgr}` : `Reporting manager cleared (${prevName} exited)`);
        }
      });
    }
    demoAudit(db, me.id, prevSnapshot.is_active && !u.is_active ? 'USER_DEACTIVATED' : 'USER_UPDATED', 'USER', u.id, note, prevSnapshot, { department: u.department, designation: u.designation, reporting_manager: u.reporting_manager, saturday_batch: u.saturday_batch, employment_type: u.employment_type, is_active: u.is_active });
    saveDemoDb(db);
    return { ok: true, message: 'Employee record updated.' };
  }
  if ((m = path.match(/^admin\/users\/(\d+)\/reset-pin$/)) && method === 'POST') {
    if (!['ADMIN', 'DIRECTOR'].includes(me.role)) fail('Director or Admin access required.', 403);
    const u = db.users.find((x) => x.id === Number(m[1]));
    if (!u) fail('User not found.', 404);
    u.pin = String(body.new_pin || '1234'); u.must_change_pin = true;
    demoAudit(db, me.id, 'PIN_RESET_BY_ADMIN', 'USER', u.id, 'Temporary PIN reset');
    saveDemoDb(db);
    return { ok: true, message: `PIN reset for ${u.full_name}.` };
  }
  if (path === 'admin/adjust-balance' && method === 'POST') {
    if (!['ADMIN', 'DIRECTOR'].includes(me.role)) fail('Director or Admin access required.', 403);
    const applyAll = Boolean(body.apply_all) || String(body.user_id || '').toUpperCase() === 'ALL';
    const delta = Number(body.delta), bucket = String(body.bucket || 'PL').toUpperCase();
    if (!['PL', 'CO'].includes(bucket)) fail('Choose Paid Leave (PL) or Holiday Work (HW).', 400);
    const reason = String(body.reason || '').trim();
    if (!delta || reason.length < 4) fail('Non-zero delta and reason required.', 400);
    let targets = [];
    if (applyAll) {
      targets = db.users.filter((u) => u.is_active && u.registration_status === 'APPROVED' && !['ADMIN', 'DIRECTOR'].includes(u.role));
    } else {
      const idList = Array.isArray(body.user_ids) && body.user_ids.length ? body.user_ids.map(Number) : [Number(body.user_id)];
      const idSet = new Set(idList.filter(Boolean));
      targets = db.users.filter((u) => idSet.has(u.id) && !['ADMIN', 'DIRECTOR'].includes(u.role));
    }
    if (!targets.length) fail('Select at least one eligible employee.', 400);
    const bLbl = bucket === 'CO' ? 'HW' : 'PL';
    const sign = delta > 0 ? `+${delta}` : `${delta}`;
    targets.forEach((t) => {
      db.leave_ledger.push({
        id: ++db.seq.ledger, user_id: t.id, calendar_year: Number(body.calendar_year || db.settings.current_active_year),
        bucket, tx_type: 'ADMIN_ADJUSTMENT', delta, reference_type: 'ADMIN',
        reason: `Balance Adjustment by ${me.full_name}: ${reason}`, created_by: me.id, created_at: nowStr
      });
      demoAudit(db, me.id, 'BALANCE_ADJUSTED', 'LEAVE_LEDGER', t.id, `${sign} ${bLbl}: ${reason}`);
    });
    demoNotify(db, targets.map((t) => t.id), 'BALANCE_ADJUSTED', `Balance Adjusted (${sign} ${bLbl})`, `${me.full_name} adjusted your ${bLbl} balance. Reason: ${reason}`, '#/passbook', { sendEmail: false });
    saveDemoDb(db);
    return {
      ok: true,
      count: targets.length,
      message: targets.length === 1
        ? `Adjusted ${targets[0].full_name}'s ${bLbl} balance by ${sign} day(s).`
        : `Adjusted ${bLbl} balance by ${sign} day(s) for ${targets.length} employee(s).`
    };
  }
  if (path === 'admin/settings/history' && method === 'GET') {
    if (!['ADMIN', 'DIRECTOR'].includes(me.role)) fail('Director or Admin access required.', 403);
    ensureScdInitialized(db);
    return {
      ok: true,
      history: db.company_settings_history.map((h) => ({ ...h, changed_by_name: userMap[h.changed_by]?.full_name || 'System' }))
    };
  }
  if (path === 'admin/settings' && method === 'POST') {
    if (!['ADMIN', 'DIRECTOR'].includes(me.role)) fail('Director or Admin access required.', 403);
    const before = { ...db.settings };
    if (body.default_annual_pl !== undefined) db.settings.default_annual_pl = Number(body.default_annual_pl);
    if (body.fifth_saturday_working !== undefined) db.settings.fifth_saturday_working = Boolean(body.fifth_saturday_working);
    if (body.prorata_new_joiners !== undefined) db.settings.prorata_new_joiners = Boolean(body.prorata_new_joiners);
    if (body.carry_forward_cap !== undefined) {
      db.settings.carry_forward_cap = body.carry_forward_cap === '' || body.carry_forward_cap === null ? null : Number(body.carry_forward_cap);
    }
    if (body.fuel_rate_per_km !== undefined) {
      const rate = Math.round(Number(body.fuel_rate_per_km) * 100) / 100;
      if (Number.isNaN(rate) || rate < 0 || rate > 200) fail('2-Wheeler Fuel Rate must be between ₹0 and ₹200 per km.', 400);
      db.settings.fuel_rate_per_km = rate;
    }
    if (body.outstation_daily_rate !== undefined) {
      const oRate = Math.round(Number(body.outstation_daily_rate) * 100) / 100;
      if (Number.isNaN(oRate) || oRate < 0 || oRate > 10000) fail('Outstation Daily Allowance must be between ₹0 and ₹10,000 per day.', 400);
      db.settings.outstation_daily_rate = oRate;
    }
    const fuelChanged = Math.abs(Number(db.settings.fuel_rate_per_km ?? 4) - Number(before.fuel_rate_per_km ?? 4)) > 0.001;
    const outChanged = Math.abs(Number(db.settings.outstation_daily_rate ?? 400) - Number(before.outstation_daily_rate ?? 400)) > 0.001;
    const autoParts = [];
    if (fuelChanged) autoParts.push(`2-Wheeler Fuel Rate: ₹${Number(before.fuel_rate_per_km ?? 4).toFixed(2)}/km → ₹${Number(db.settings.fuel_rate_per_km).toFixed(2)}/km`);
    if (outChanged) autoParts.push(`Outstation Allowance: ₹${Number(before.outstation_daily_rate ?? 400).toFixed(2)}/day → ₹${Number(db.settings.outstation_daily_rate).toFixed(2)}/day`);
    const note = String(body.change_note || '').trim() || (autoParts.length ? autoParts.join('; ') : 'Company policy updated');
    recordSettingsScd(db, me.id, note);
    demoAudit(db, me.id, 'SETTINGS_UPDATED', 'COMPANY_SETTINGS', 1, note, before, { ...db.settings });
    saveDemoDb(db);
    return { ok: true, settings: db.settings, message: 'Company policy saved.' };
  }
  if (path === 'admin/saturday-pause' && method === 'POST') {
    if (!['ADMIN', 'DIRECTOR'].includes(me.role)) fail('Director or Admin access required.', 403);
    const mode = String(body.mode || '').toUpperCase();
    const today = todayIstYmd();
    let title = '';
    let msgBody = '';
    let msg = '';
    if (mode === 'RESUME') {
      db.settings.saturday_pause_active = false;
      db.settings.saturday_pause_start = null;
      db.settings.saturday_pause_end = null;
      title = 'Saturday Off Resumed';
      msgBody = `Regular Saturday Off schedule (Batch A / Batch B) is back in effect. Announced by ${me.full_name}.`;
      msg = 'Saturday Off resumed for everyone.';
    } else if (mode === 'RANGE' || mode === 'INDEFINITE') {
      const start = mode === 'INDEFINITE' ? today : String(body.start_date || '').trim();
      const end = mode === 'INDEFINITE' ? '' : String(body.end_date || '').trim();
      if (mode === 'RANGE') {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || !/^\d{4}-\d{2}-\d{2}$/.test(end)) fail('Select both start and end dates for the pause.', 400);
        if (end < start) fail('End date cannot be before start date.', 400);
      }
      db.settings.saturday_pause_active = true;
      db.settings.saturday_pause_start = start;
      db.settings.saturday_pause_end = end || null;
      title = 'Saturday Off Paused';
      msgBody = mode === 'INDEFINITE'
        ? `Saturday Off is paused from ${start} until further notice — all Saturdays are working days. Announced by ${me.full_name}.`
        : `Saturday Off is paused from ${start} to ${end} — all Saturdays in this period are working days. Announced by ${me.full_name}.`;
      msg = mode === 'INDEFINITE' ? 'Saturday Off paused until further notice.' : 'Saturday Off paused for the selected dates.';
    } else {
      fail('Choose a valid pause option.', 400);
    }
    setSaturdayPauseFromSettings(db.settings);

    // Issue an Official Notice in Stark Official Letterhead format for Saturday Off changes
    db.announcements = db.announcements || [];
    db.seq.ann = db.seq.ann || 5;
    const noticeId = ++db.seq.ann;
    const refNo = `SI/CIR/${new Date().getFullYear()}/${String(noticeId).padStart(3, '0')}`;
    const noticeBody = mode === 'RESUME'
      ? `Please be advised that the regular Saturday Off schedule (Batch A: 1st & 3rd Saturday; Batch B: 2nd & 4th Saturday) is hereby resumed with immediate effect.\n\nAll team members are requested to follow their respective Saturday roster on AvengersAssemble.`
      : (mode === 'INDEFINITE'
        ? `Please be advised that the regular Saturday Off schedule is paused with effect from ${db.settings.saturday_pause_start} until further notice.\n\nDuring this period, all Saturdays shall be observed as regular working days across all departments.`
        : `Please be advised that the regular Saturday Off schedule is paused from ${db.settings.saturday_pause_start} to ${db.settings.saturday_pause_end}.\n\nAll Saturdays falling within this period shall be observed as regular working days across all departments.`);
    const notice = {
      id: noticeId,
      ref_no: refNo,
      category: 'CIRCULAR',
      title,
      body: noticeBody,
      audience_type: 'ALL',
      audience_value: '',
      recipient_name: '',
      recipient_dept: '',
      signatory_name: me.full_name,
      signatory_title: me.designation || me.role || 'Management',
      author_name: me.full_name,
      created_by: me.id,
      created_at: nowStr
    };
    db.announcements.unshift(notice);

    const activeUsers = db.users.filter((u) => u.is_active && u.registration_status === 'APPROVED');
    demoNotify(
      db,
      activeUsers.map((u) => u.id),
      'ANNOUNCEMENT_PUBLISHED',
      `Official CIRCULAR: ${title}`,
      noticeBody.replace(/\s+/g, ' ').slice(0, 180),
      `#/notices/${noticeId}`,
      { sendEmail: false }
    );

    db.email_logs = db.email_logs || [];
    db.seq.email = db.seq.email || 20;
    const inboxGroups = new Map();
    for (const u of activeUsers) {
      if (!u.email_opt_in || !u.email) continue;
      const key = String(u.email).trim().toLowerCase();
      if (key && !inboxGroups.has(key)) inboxGroups.set(key, u.email.trim());
    }
    for (const [, emailAddr] of inboxGroups.entries()) {
      db.email_logs.unshift({
        id: ++db.seq.email,
        template_kind: 'LETTERHEAD',
        to_email: emailAddr,
        to_name: 'All Team Members',
        recipient_label: 'Broadcast · All Team',
        subject: `[Stark Official CIRCULAR] ${title} (${refNo})`,
        rendered_html: renderLetterheadPaperHtml(notice, { inEmail: true, actionUrl: `#/notices/${noticeId}` }),
        status: 'QUEUED_PREVIEW',
        event_type: 'ANNOUNCEMENT_PUBLISHED',
        created_at: nowStr
      });
    }

    recordSettingsScd(db, me.id, `${msgBody} (Notice ${refNo})`);
    demoAudit(db, me.id, mode === 'RESUME' ? 'SATURDAY_OFF_RESUMED' : 'SATURDAY_OFF_PAUSED', 'COMPANY_SETTINGS', 1, `${msgBody} (Notice ${refNo})`);
    saveDemoDb(db);
    return { ok: true, settings: db.settings, notice_id: noticeId, ref_no: refNo, message: `${msg} Official notice ${refNo} published & everyone notified.` };
  }
  if (path === 'admin/org-catalog' && method === 'GET') {
    ensureScdInitialized(db);
    const activeUsers = db.users.filter((u) => u.is_active);
    const deptCounts = new Map();
    const desigCounts = new Map();
    for (const u of activeUsers) {
      const d = String(u.department || '').trim();
      const r = String(u.designation || '').trim();
      if (d) deptCounts.set(d.toLowerCase(), { name: d, count: (deptCounts.get(d.toLowerCase())?.count || 0) + 1 });
      if (r) desigCounts.set(r.toLowerCase(), { name: r, count: (desigCounts.get(r.toLowerCase())?.count || 0) + 1 });
    }
    const buildActiveList = (list, countMap, prefix, seqKey) => {
      const res = [];
      const seen = new Set();
      for (const item of list.filter((x) => x.is_current && !x.is_retired)) {
        const key = item.name.trim().toLowerCase();
        seen.add(key);
        res.push({
          id: item.id, entity_key: item.entity_key, name: item.name,
          effective_from: item.effective_from,
          count: countMap.get(key)?.count || 0
        });
      }
      for (const [key, info] of countMap.entries()) {
        if (!seen.has(key)) {
          const id = ++db.seq[seqKey];
          const autoItem = {
            id, entity_key: `${prefix}-${String(id).padStart(3, '0')}`, name: info.name,
            effective_from: '2026-01-01 09:00:00', effective_to: null, is_current: true, is_retired: false,
            changed_by: null, change_note: 'Auto-synced from employee profiles'
          };
          list.push(autoItem);
          res.push({ id, entity_key: autoItem.entity_key, name: info.name, effective_from: autoItem.effective_from, count: info.count });
        }
      }
      res.sort((a, b) => a.name.localeCompare(b.name));
      return res;
    };
    const depts = buildActiveList(db.org_departments, deptCounts, 'DEPT', 'dept');
    const desigs = buildActiveList(db.org_designations, desigCounts, 'DESIG', 'desig');
    const mapHist = (list) => [...list]
      .sort((a, b) => String(b.effective_from).localeCompare(String(a.effective_from)) || b.id - a.id)
      .map((x) => ({ ...x, changed_by_name: userMap[x.changed_by]?.full_name || 'System' }));
    return {
      ok: true,
      departments: depts,
      designations: desigs,
      history: {
        departments: mapHist(db.org_departments),
        designations: mapHist(db.org_designations)
      }
    };
  }
  if ((m = path.match(/^admin\/org-catalog\/(departments|designations)\/(\d+)\/impact$/)) && method === 'GET') {
    if (!['ADMIN', 'DIRECTOR'].includes(me.role)) fail('Director or Admin access required.', 403);
    ensureScdInitialized(db);
    const isDept = m[1] === 'departments';
    const id = Number(m[2]);
    const list = isDept ? db.org_departments : db.org_designations;
    const target = list.find((x) => x.id === id);
    if (!target) fail('Item not found.', 404);
    const key = target.name.trim().toLowerCase();
    const field = isDept ? 'department' : 'designation';
    const matching = db.users.filter((u) => String(u[field] || '').trim().toLowerCase() === key);
    const activeUsers = matching.filter((u) => u.is_active && u.registration_status === 'APPROVED').map((u) => ({ id: u.id, full_name: u.full_name, emp_code: u.emp_code || '' }));
    const exitedUsers = matching.filter((u) => !u.is_active && u.registration_status === 'APPROVED').map((u) => ({ id: u.id, full_name: u.full_name }));
    const pendingRegs = matching.filter((u) => u.registration_status === 'PENDING').map((u) => ({ id: u.id, full_name: u.full_name }));
    const noticesCount = isDept ? (db.announcements || []).filter((a) => a.audience_type === 'DEPARTMENT' && String(a.audience_value || '').trim().toLowerCase() === key).length : 0;
    return {
      ok: true,
      item: { id: target.id, entity_key: target.entity_key, name: target.name },
      active_users: activeUsers,
      exited_users: exitedUsers,
      pending_registrations: pendingRegs,
      notices_count: noticesCount
    };
  }
  if ((path === 'admin/org-catalog/departments' || path === 'admin/org-catalog/designations') && method === 'POST') {
    if (!['ADMIN', 'DIRECTOR'].includes(me.role)) fail('Director or Admin access required.', 403);
    ensureScdInitialized(db);
    const isDept = path.endsWith('/departments');
    const name = String(body.name || '').trim();
    if (!name) fail(`${isDept ? 'Department' : 'Designation'} name is required.`, 400);
    const listKey = isDept ? 'org_departments' : 'org_designations';
    const seqKey = isDept ? 'dept' : 'desig';
    const prefix = isDept ? 'DEPT' : 'DESIG';
    const exists = db[listKey].find((item) => item.is_current && !item.is_retired && item.name.trim().toLowerCase() === name.toLowerCase());
    if (exists) return { ok: true, id: exists.id, name: exists.name, message: `${exists.name} already exists.` };
    const id = ++db.seq[seqKey];
    const item = {
      id,
      entity_key: `${prefix}-${String(id).padStart(3, '0')}`,
      name,
      effective_from: nowStr,
      effective_to: null,
      is_current: true,
      is_retired: false,
      changed_by: me.id,
      change_note: String(body.change_note || '').trim() || 'Added to catalog'
    };
    db[listKey].push(item);
    demoAudit(db, me.id, isDept ? 'DEPARTMENT_CREATED' : 'DESIGNATION_CREATED', isDept ? 'DEPARTMENT' : 'DESIGNATION', item.id, name, null, item);
    saveDemoDb(db);
    return { ok: true, id: item.id, name: item.name, message: `${isDept ? 'Department' : 'Designation'} "${item.name}" added.` };
  }
  if ((m = path.match(/^admin\/org-catalog\/(departments|designations)\/(\d+)$/)) && method === 'PUT') {
    if (!['ADMIN', 'DIRECTOR'].includes(me.role)) fail('Director or Admin access required.', 403);
    ensureScdInitialized(db);
    const isDept = m[1] === 'departments';
    const id = Number(m[2]);
    const listKey = isDept ? 'org_departments' : 'org_designations';
    const seqKey = isDept ? 'dept' : 'desig';
    const field = isDept ? 'department' : 'designation';
    const label = isDept ? 'Department' : 'Designation';
    const target = db[listKey].find((x) => x.id === id && x.is_current && !x.is_retired);
    if (!target) fail(`${label} not found.`, 404);
    const newName = String(body.name || '').trim();
    if (!newName) fail(`New ${label.toLowerCase()} name is required.`, 400);
    const oldName = target.name;
    const note = String(body.change_note || '').trim() || `Renamed "${oldName}" to "${newName}"`;
    if (oldName.toLowerCase() === newName.toLowerCase() && oldName === newName) {
      return { ok: true, id: target.id, name: target.name, message: 'No changes made.' };
    }
    const existingOther = db[listKey].find((x) => x.is_current && !x.is_retired && x.id !== id && x.name.trim().toLowerCase() === newName.toLowerCase());
    if (existingOther && !body.confirm_merge) {
      return { ok: false, needs_merge: true, merge_target: { id: existingOther.id, name: existingOther.name }, error: `"${existingOther.name}" already exists. Merge "${oldName}" into "${existingOther.name}"?` };
    }
    // SCD Type 2: Close old version
    target.effective_to = nowStr;
    target.is_current = false;
    let finalName = newName;
    let newId = id;
    if (existingOther) {
      target.is_retired = true;
      target.change_note = `Merged into "${existingOther.name}"`;
      finalName = existingOther.name;
      newId = existingOther.id;
    } else {
      newId = ++db.seq[seqKey];
      db[listKey].push({
        id: newId,
        entity_key: target.entity_key,
        name: newName,
        effective_from: nowStr,
        effective_to: null,
        is_current: true,
        is_retired: false,
        changed_by: me.id,
        change_note: note
      });
    }
    // Cascade to matching users + SCD history
    let affected = 0;
    db.users.forEach((u) => {
      if (String(u[field] || '').trim().toLowerCase() === oldName.trim().toLowerCase()) {
        u[field] = finalName;
        recordEmployeeScd(db, u, me.id, existingOther ? `${label} merged: ${oldName} -> ${finalName}` : `${label} renamed: ${oldName} -> ${finalName}`);
        affected++;
      }
    });
    if (isDept) {
      (db.announcements || []).forEach((a) => {
        if (a.audience_type === 'DEPARTMENT' && String(a.audience_value || '').trim().toLowerCase() === oldName.trim().toLowerCase()) {
          a.audience_value = finalName;
        }
      });
    }
    demoAudit(
      db, me.id,
      existingOther ? (isDept ? 'DEPARTMENT_MERGED' : 'DESIGNATION_MERGED') : (isDept ? 'DEPARTMENT_RENAMED' : 'DESIGNATION_RENAMED'),
      isDept ? 'DEPARTMENT' : 'DESIGNATION',
      newId,
      `${oldName} -> ${finalName} (${affected} employee record(s) updated)${body.change_note ? ' · ' + body.change_note : ''}`,
      { name: oldName }, { name: finalName, affected_users: affected }
    );
    saveDemoDb(db);
    return { ok: true, id: newId, name: finalName, affected_users: affected, message: existingOther ? `Merged "${oldName}" into "${finalName}" (${affected} profiles updated).` : `Renamed "${oldName}" to "${finalName}" (${affected} profiles updated).` };
  }
  if ((m = path.match(/^admin\/org-catalog\/(departments|designations)\/(\d+)$/)) && method === 'DELETE') {
    if (!['ADMIN', 'DIRECTOR'].includes(me.role)) fail('Director or Admin access required.', 403);
    ensureScdInitialized(db);
    const isDept = m[1] === 'departments';
    const id = Number(m[2]);
    const listKey = isDept ? 'org_departments' : 'org_designations';
    const field = isDept ? 'department' : 'designation';
    const label = isDept ? 'Department' : 'Designation';
    const target = db[listKey].find((x) => x.id === id && x.is_current && !x.is_retired);
    if (!target) fail(`${label} not found.`, 404);
    const reassignTo = String(body?.reassign_to || '').trim();
    const note = String(body?.change_note || '').trim() || (reassignTo ? `Retired & reassigned to "${reassignTo}"` : 'Retired & unassigned');
    // SCD Type 2 soft-retire
    target.effective_to = nowStr;
    target.is_current = false;
    target.is_retired = true;
    target.changed_by = me.id;
    target.change_note = note;
    let affected = 0;
    db.users.forEach((u) => {
      if (String(u[field] || '').trim().toLowerCase() === target.name.trim().toLowerCase()) {
        u[field] = reassignTo || (isDept ? 'Unassigned' : '');
        recordEmployeeScd(db, u, me.id, reassignTo ? `${label} "${target.name}" retired — reassigned to "${reassignTo}"` : `${label} "${target.name}" retired — left unassigned`);
        affected++;
      }
    });
    demoAudit(
      db, me.id,
      isDept ? 'DEPARTMENT_DELETED' : 'DESIGNATION_DELETED',
      isDept ? 'DEPARTMENT' : 'DESIGNATION',
      id,
      `Retired "${target.name}" (${affected} affected -> ${reassignTo || 'Unassigned'})${body?.change_note ? ' · ' + body.change_note : ''}`,
      { name: target.name }, { retired: true, reassign_to: reassignTo || null, affected_users: affected }
    );
    saveDemoDb(db);
    return { ok: true, affected_users: affected, message: `${label} "${target.name}" retired${affected ? ` (${affected} profile(s) ${reassignTo ? `reassigned to ${reassignTo}` : 'marked unassigned'})` : ''}.` };
  }
  if ((m = path.match(/^admin\/holidays\/(\d+)\/impact$/)) && method === 'GET') {
    if (!['ADMIN', 'DIRECTOR'].includes(me.role)) fail('Director or Admin access required.', 403);
    const h = db.holidays.find((x) => x.id === Number(m[1]));
    if (!h) fail('Holiday not found.', 404);
    const overlapping = db.leave_requests
      .filter((l) => ['PENDING', 'APPROVED'].includes(l.status) && l.start_date <= h.holiday_date && l.end_date >= h.holiday_date)
      .map((l) => ({ id: l.id, full_name: userMap[l.user_id]?.full_name || 'Employee', status: l.status, start_date: l.start_date, end_date: l.end_date }));
    return { ok: true, holiday: h, overlapping_leaves: overlapping };
  }
  if (path === 'admin/holidays' && method === 'POST') {
    if (!['ADMIN', 'DIRECTOR'].includes(me.role)) fail('Director or Admin access required.', 403);
    const existing = db.holidays.find((h) => h.holiday_date === body.holiday_date);
    if (existing) {
      const prev = { ...existing };
      existing.name = body.name.trim();
      demoAudit(db, me.id, 'HOLIDAY_UPDATED', 'HOLIDAY', existing.id, `${existing.holiday_date}: ${existing.name}`, prev, { ...existing });
    } else {
      const h = { id: ++db.seq.holiday, calendar_year: Number(body.holiday_date.slice(0, 4)), holiday_date: body.holiday_date, name: body.name.trim(), is_active: 1 };
      db.holidays.push(h);
      demoAudit(db, me.id, 'HOLIDAY_CREATED', 'HOLIDAY', h.id, `${h.holiday_date}: ${h.name}`, null, h);
    }
    saveDemoDb(db);
    return { ok: true, message: 'Holiday saved.' };
  }
  if ((m = path.match(/^admin\/holidays\/(\d+)$/)) && method === 'PUT') {
    if (!['ADMIN', 'DIRECTOR'].includes(me.role)) fail('Director or Admin access required.', 403);
    const h = db.holidays.find((x) => x.id === Number(m[1]));
    if (!h) fail('Holiday not found.', 404);
    const prev = { ...h };
    if (body.name) h.name = String(body.name).trim();
    if (body.holiday_date) {
      h.holiday_date = String(body.holiday_date).trim();
      h.calendar_year = Number(h.holiday_date.slice(0, 4));
    }
    demoAudit(db, me.id, 'HOLIDAY_UPDATED', 'HOLIDAY', h.id, `${prev.holiday_date} (${prev.name}) -> ${h.holiday_date} (${h.name})`, prev, { ...h });
    saveDemoDb(db);
    return { ok: true, holiday: h, message: 'Holiday updated.' };
  }
  if ((m = path.match(/^admin\/holidays\/(\d+)$/)) && method === 'DELETE') {
    if (!['ADMIN', 'DIRECTOR'].includes(me.role)) fail('Director or Admin access required.', 403);
    const h = db.holidays.find((x) => x.id === Number(m[1]));
    if (!h) fail('Holiday not found.', 404);
    db.holidays = db.holidays.filter((x) => x.id !== Number(m[1]));
    demoAudit(db, me.id, 'HOLIDAY_DELETED', 'HOLIDAY', h.id, `${h.holiday_date}: ${h.name}`, h, null);
    saveDemoDb(db);
    return { ok: true, message: 'Holiday deleted.' };
  }
  if (path === 'admin/carry-forward/preview' && method === 'GET') {
    const toYear = Number(params.get('to_year') || (db.settings.current_active_year + 1));
    const fromYear = toYear - 1;
    const existingRun = db.carry_forward_runs.find((r) => r.to_year === toYear) || null;
    const employees = db.users.filter((u) => u.is_active && u.registration_status === 'APPROVED' && !['ADMIN', 'DIRECTOR'].includes(u.role)).map((u) => {
      const b = demoBalances(db, u.id, fromYear);
      const cfPl = Math.max(0, b.pl_balance), cfEw = Math.max(0, b.ew_balance), cfCo = Math.max(0, b.co_balance);
      const grant = u.employment_type === 'INTERN' ? 0 : db.settings.default_annual_pl;
      return {
        user_id: u.id, emp_code: u.emp_code, full_name: u.full_name, avatar_url: u.avatar_url || null,
        department: u.department, employment_type: u.employment_type || 'FULL_TIME',
        closing_pl: b.pl_balance, closing_ew: b.ew_balance, closing_co: b.co_balance,
        carry_forward_pl: cfPl, carry_forward_ew: cfEw, carry_forward_co: cfCo,
        new_year_pl_grant: grant, projected_new_pl: Math.round((cfPl + grant) * 100) / 100
      };
    });
    return {
      ok: true,
      preview: {
        from_year: fromYear, to_year: toYear, already_executed: Boolean(existingRun), existing_run: existingRun,
        annual_pl_quota: db.settings.default_annual_pl, carry_forward_cap: db.settings.carry_forward_cap,
        total_pl_carried: employees.reduce((a, r) => a + r.carry_forward_pl, 0),
        total_co_carried: employees.reduce((a, r) => a + r.carry_forward_co, 0),
        employees
      }
    };
  }
  if (path === 'admin/carry-forward/run' && method === 'POST') {
    if (!['ADMIN', 'DIRECTOR'].includes(me.role)) fail('Director or Admin access required.', 403);
    const toYear = Number(body.to_year || (db.settings.current_active_year + 1));
    if (db.carry_forward_runs.find((r) => r.to_year === toYear)) {
      return { ok: true, result: { skipped: true, message: `Carry-forward for ${toYear} already executed.` } };
    }
    const fromYear = toYear - 1;
    const annual = Number(db.settings.default_annual_pl);
    const active = db.users.filter((u) => u.is_active && u.registration_status === 'APPROVED' && !['ADMIN', 'DIRECTOR'].includes(u.role));
    for (const u of active) {
      const b = demoBalances(db, u.id, fromYear);
      db.leave_ledger.push({
        id: ++db.seq.ledger, user_id: u.id, calendar_year: toYear, bucket: 'PL', tx_type: 'CARRY_FORWARD', delta: 0,
        reference_type: 'CARRY_FORWARD', reason: `Auto Carry-Forward from ${fromYear}: ${Math.max(0, b.pl_balance)} PL & ${Math.max(0, b.co_balance)} CO carried forward`, created_by: me.id, created_at: nowStr
      });
      if (u.employment_type !== 'INTERN' && annual > 0) {
        db.leave_ledger.push({
          id: ++db.seq.ledger, user_id: u.id, calendar_year: toYear, bucket: 'PL', tx_type: 'ANNUAL_GRANT', delta: annual,
          reference_type: 'CARRY_FORWARD', reason: `Calendar Year ${toYear} Annual Paid Leave Grant (+${annual} days)`, created_by: me.id, created_at: nowStr
        });
      }
    }
    db.carry_forward_runs.push({ to_year: toYear, from_year: fromYear, users_processed: active.length, executed_at: nowStr });
    db.settings.current_active_year = toYear;
    saveDemoDb(db);
    return { ok: true, result: { skipped: false, to_year: toYear, users_processed: active.length } };
  }
  // OFFICIAL ANNOUNCEMENTS / NOTICES (STARK LETTERHEAD + AUTOMATIC EMAIL DISPATCH)
  if (path === 'announcements' && method === 'GET') {
    db.announcements = db.announcements || [];
    const canPub = canUserPublishNotices(me);
    const notices = db.announcements
      .filter((a) => {
        if (canPub) return true;
        const t = String(a.audience_type || 'ALL').toUpperCase();
        if (t === 'ALL') return true;
        if (t === 'PERSON') return Number(a.audience_value) === Number(me.id);
        if (t === 'DEPARTMENT') return String(a.audience_value || '').toLowerCase() === String(me.department || '').toLowerCase();
        if (t === 'BATCH') return a.audience_value === me.saturday_batch;
        return true;
      })
      .map((a) => {
        if (a.audience_type === 'PERSON' && !a.recipient_name) {
          const p = userMap[Number(a.audience_value)];
          return { ...a, recipient_name: p?.full_name || '', recipient_dept: p?.department || '' };
        }
        return a;
      })
      .sort((a, b) => b.id - a.id);

    const activePeople = canPub
      ? db.users
          .filter((u) => u.is_active && u.registration_status === 'APPROVED' && u.role !== 'ADMIN')
          .map((u) => ({ id: u.id, full_name: u.full_name, department: u.department, email: u.email }))
          .sort((a, b) => a.full_name.localeCompare(b.full_name))
      : [];
    const departments = [...new Set(activePeople.map((p) => p.department).filter(Boolean))].sort();

    return { ok: true, can_publish: canPub, audience_options: { departments, people: activePeople }, notices };
  }
  if (path === 'announcements' && method === 'POST') {
    if (!canUserPublishNotices(me)) fail('Only Directors, Admin, and HR can publish Official Notices.', 403);
    const title = String(body.title || '').trim();
    const msgBody = String(body.body || '').trim();
    if (title.length < 3) fail('Please enter a subject / headline.', 400);
    if (msgBody.length < 5) fail('Please enter the official announcement message.', 400);
    const rawCat = String(body.category || 'NOTICE').toUpperCase();
    const cat = ['NOTICE', 'CIRCULAR', 'POLICY', 'HOLIDAY', 'EVENT'].includes(rawCat) ? rawCat : 'NOTICE';
    const rawAud = String(body.audience_type || 'ALL').toUpperCase();
    const audType = ['ALL', 'DEPARTMENT', 'PERSON', 'BATCH'].includes(rawAud) ? rawAud : 'ALL';
    const audVal = audType === 'ALL' ? null : String(body.audience_value || '').trim();
    if (audType !== 'ALL' && !audVal) fail('Select the target Department or Person.', 400);

    const targetPerson = audType === 'PERSON' ? userMap[Number(audVal)] : null;
    if (audType === 'PERSON' && !targetPerson) fail('Selected person not found.', 404);

    db.announcements = db.announcements || [];
    db.seq.ann = db.seq.ann || 5;
    const id = ++db.seq.ann;
    const refNo = String(body.ref_no || '').trim() || `ORN/${cat.slice(0, 3)}/${new Date().getFullYear()}/${String(id).padStart(3, '0')}`;
    const sigName = String(body.signatory_name || me.full_name || 'Management').trim();
    const sigTitle = String(body.signatory_title || me.designation || me.role || 'Stark Industries Pvt. Ltd.').trim();

    const notice = {
      id,
      ref_no: refNo,
      category: cat,
      title,
      body: msgBody,
      audience_type: audType,
      audience_value: audVal,
      recipient_name: targetPerson?.full_name || '',
      recipient_dept: targetPerson?.department || '',
      signatory_name: sigName,
      signatory_title: sigTitle,
      author_name: me.full_name,
      created_by: me.id,
      created_at: nowStr
    };
    db.announcements.unshift(notice);

    const recipients = db.users.filter((u) => {
      if (!u.is_active || u.registration_status !== 'APPROVED') return false;
      if (audType === 'PERSON') return Number(u.id) === Number(audVal);
      if (audType === 'DEPARTMENT') return String(u.department || '').toLowerCase() === String(audVal || '').toLowerCase();
      if (audType === 'BATCH') return u.saturday_batch === audVal;
      return true;
    });

    const snippet = msgBody.replace(/\s+/g, ' ').slice(0, 180);
    demoNotify(
      db,
      recipients.map((u) => u.id),
      'ANNOUNCEMENT_PUBLISHED',
      `Official ${cat}: ${title}`,
      snippet,
      `#/notices/${id}`,
      { sendEmail: false }
    );

    let emailsSent = 0;
    db.email_logs = db.email_logs || [];
    db.seq.email = db.seq.email || 20;
    const inboxGroups = new Map();
    for (const u of recipients) {
      if (!u.email_opt_in || !u.email) continue;
      const key = String(u.email).trim().toLowerCase();
      if (!key) continue;
      if (!inboxGroups.has(key)) inboxGroups.set(key, { email: u.email.trim(), members: [] });
      inboxGroups.get(key).members.push(u.full_name);
    }

    const audLabel = noticeAudienceLabel(audType, audVal, notice.recipient_name, notice.recipient_dept);
    const attnSuffix = (audType === 'PERSON' && notice.recipient_name) ? ` — Attn: ${notice.recipient_name}` : '';
    const createdEntries = [];
    for (const [, grp] of inboxGroups.entries()) {
      const entry = {
        id: ++db.seq.email,
        template_kind: 'LETTERHEAD',
        to_email: grp.email,
        to_name: audLabel,
        recipient_label: audType === 'PERSON' ? `Individual · ${notice.recipient_name}` : `Broadcast · ${audType === 'ALL' ? 'All Team' : audVal}`,
        subject: `[Stark Official ${cat}] ${title} (${refNo})${attnSuffix}`,
        rendered_html: renderLetterheadPaperHtml(notice, { inEmail: true, actionUrl: `#/notices/${id}` }),
        status: 'QUEUED_PREVIEW',
        event_type: 'ANNOUNCEMENT_PUBLISHED',
        created_at: nowStr
      };
      db.email_logs.unshift(entry);
      createdEntries.push(entry);
      emailsSent++;
    }

    for (const entry of createdEntries) {
      tryLocalSmtpRelay(db.settings, entry).then(() => saveDemoDb(db)).catch(() => {});
    }

    const optedInIds = new Set(recipients.filter((u) => u.email_opt_in && u.email).map((u) => u.id));
    db.notifications.forEach((n) => {
      if (n.action_url === `#/notices/${id}` && optedInIds.has(n.user_id)) n.email_sent = true;
    });

    demoAudit(db, me.id, 'ANNOUNCEMENT_PUBLISHED', 'ANNOUNCEMENT', id, `${refNo}: ${title}`);
    saveDemoDb(db);
    return {
      ok: true,
      id,
      ref_no: refNo,
      recipients_notified: recipients.length,
      emails_dispatched: emailsSent,
      message: `Notice published & sent (${refNo}).`
    };
  }
  if ((m = path.match(/^announcements\/(\d+)$/)) && method === 'PUT') {
    db.announcements = db.announcements || [];
    const id = Number(m[1]);
    const target = db.announcements.find((a) => a.id === id);
    if (!target) fail('Notice not found.', 404);
    if (!['DIRECTOR', 'ADMIN'].includes(me.role) && target.created_by !== me.id) fail('Forbidden.', 403);
    const before = { title: target.title, body: target.body, signatory_name: target.signatory_name, signatory_title: target.signatory_title };
    const title = String(body.title || '').trim();
    const msgBody = String(body.body || '').trim();
    if (title.length < 3) fail('Subject must be at least 3 characters.', 400);
    if (msgBody.length < 5) fail('Notice message is required.', 400);
    target.title = title;
    target.body = msgBody;
    if (body.signatory_name) target.signatory_name = String(body.signatory_name).trim();
    if (body.signatory_title) target.signatory_title = String(body.signatory_title).trim();
    target.updated_at = nowStr;
    const note = String(body.change_note || '').trim() || `Edited ${target.ref_no}: ${title}`;
    demoAudit(db, me.id, 'ANNOUNCEMENT_UPDATED', 'ANNOUNCEMENT', id, note, before, { title: target.title, body: target.body, signatory_name: target.signatory_name, signatory_title: target.signatory_title });
    if (body.re_notify) {
      const recipients = db.users.filter((u) => {
        if (!u.is_active || u.registration_status !== 'APPROVED') return false;
        if (target.audience_type === 'PERSON') return Number(u.id) === Number(target.audience_value);
        if (target.audience_type === 'DEPARTMENT') return String(u.department || '').toLowerCase() === String(target.audience_value || '').toLowerCase();
        if (target.audience_type === 'BATCH') return u.saturday_batch === target.audience_value;
        return true;
      });
      demoNotify(db, recipients.map((u) => u.id), 'ANNOUNCEMENT_PUBLISHED', `Updated Notice: ${title}`, msgBody.replace(/\s+/g, ' ').slice(0, 180), `#/notices/${id}`, { sendEmail: false });
    }
    saveDemoDb(db);
    return { ok: true, notice: target, message: `Official notice ${target.ref_no} updated${body.re_notify ? ' & recipients notified' : ''}.` };
  }
  if ((m = path.match(/^announcements\/(\d+)$/)) && method === 'DELETE') {
    db.announcements = db.announcements || [];
    const id = Number(m[1]);
    const target = db.announcements.find((a) => a.id === id);
    if (!target) fail('Notice not found.', 404);
    if (!['DIRECTOR', 'ADMIN'].includes(me.role) && target.created_by !== me.id) fail('Forbidden.', 403);
    db.announcements = db.announcements.filter((a) => a.id !== id);
    demoAudit(db, me.id, 'ANNOUNCEMENT_DELETED', 'ANNOUNCEMENT', id, target.ref_no || target.title);
    saveDemoDb(db);
    return { ok: true, message: 'Official notice deleted.' };
  }

  // EMAIL PUSH SETTINGS & OUTBOX PREVIEW
  if (path === 'admin/email-outbox' && method === 'GET') {
    if (!['ADMIN', 'DIRECTOR'].includes(me.role)) fail('Forbidden.', 403);
    return {
      ok: true,
      mail_config: {
        email_push_enabled: db.settings.email_push_enabled !== false,
        host: db.settings.smtp_host || '',
        port: Number(db.settings.smtp_port || 465),
        encryption: db.settings.smtp_encryption || 'ssl',
        username: db.settings.smtp_username || '',
        has_password: Boolean(db.settings.smtp_password || db.settings.smtp_has_password),
        from_email: db.settings.smtp_from_email || 'hr@starkindustries.demo',
        from_name: db.settings.smtp_from_name || 'Stark Industries Pvt. Ltd.'
      },
      logs: db.email_logs || []
    };
  }
  if (path === 'admin/mail-settings' && method === 'POST') {
    if (!['ADMIN', 'DIRECTOR'].includes(me.role)) fail('Forbidden.', 403);
    db.settings.email_push_enabled = Boolean(body.email_push_enabled);
    db.settings.smtp_host = String(body.smtp_host || '').trim();
    db.settings.smtp_port = Number(body.smtp_port || 465);
    db.settings.smtp_encryption = ['ssl', 'tls', 'none'].includes(body.smtp_encryption) ? body.smtp_encryption : 'ssl';
    db.settings.smtp_username = String(body.smtp_username || '').trim();
    if (body.smtp_password && String(body.smtp_password).trim() !== '') {
      db.settings.smtp_password = String(body.smtp_password).trim();
      db.settings.smtp_has_password = true;
    }
    db.settings.smtp_from_email = String(body.smtp_from_email || db.settings.smtp_username || 'hr@starkindustries.demo').trim();
    db.settings.smtp_from_name = String(body.smtp_from_name || 'Stark Industries Pvt. Ltd.').trim();
    demoAudit(db, me.id, 'MAIL_SETTINGS_UPDATED', 'COMPANY_SETTINGS', 1, `Email push ${db.settings.email_push_enabled ? 'enabled' : 'paused'} (${db.settings.smtp_host})`);
    saveDemoDb(db);
    return { ok: true, message: db.settings.smtp_password ? 'Live SMTP settings saved & ready to deliver real emails!' : 'Mail settings saved (enter SMTP password to enable live email delivery).' };
  }
  if ((m = path.match(/^admin\/email-outbox\/(\d+)\/send$/)) && method === 'POST') {
    if (!['ADMIN', 'DIRECTOR'].includes(me.role)) fail('Forbidden.', 403);
    const id = Number(m[1]);
    const entry = (db.email_logs || []).find((x) => Number(x.id) === id);
    if (!entry) fail('Email log entry not found.', 404);
    if (!db.settings.smtp_password) {
      fail('Enter your SMTP Password (or 16-character Gmail App Password) above and click "Save Mail Settings" first.', 400);
    }
    const r = await tryLocalSmtpRelay(db.settings, entry);
    saveDemoDb(db);
    if (!r.ok) fail(`SMTP delivery failed: ${r.error}`, 400);
    return { ok: true, message: `Delivered live via SMTP to ${entry.to_email}!` };
  }
  if (path === 'admin/mail-test' && method === 'POST') {
    if (!['ADMIN', 'DIRECTOR'].includes(me.role)) fail('Forbidden.', 403);
    const to = String(body.to_email || 'webteam@starkindustries.demo').trim();
    const kind = String(body.template_kind || 'PERSONAL').toUpperCase();
    db.email_logs = db.email_logs || [];
    db.seq.email = db.seq.email || 20;
    let entry;
    if (kind === 'LETTERHEAD') {
      const sample = {
        ref_no: `ORN/TST/${new Date().getFullYear()}/000`,
        category: 'NOTICE',
        title: 'SMTP & Official Letterhead Template Verification',
        body: 'This is a live test broadcast generated from HR & Policy to verify Stark Industries Pvt. Ltd. Official Letterhead formatting and collective team greeting.',
        audience_type: 'ALL',
        audience_value: null,
        signatory_name: me.full_name,
        signatory_title: me.designation || me.role,
        created_at: nowStr
      };
      entry = {
        id: ++db.seq.email,
        template_kind: 'LETTERHEAD',
        to_email: to,
        to_name: 'All Team Members — Stark Industries Pvt. Ltd.',
        recipient_label: 'Test Broadcast · Official Letterhead',
        subject: `[Stark Official NOTICE] ${sample.title} (${sample.ref_no})`,
        rendered_html: renderLetterheadPaperHtml(sample, { inEmail: true, actionUrl: '#/notices' }),
        status: db.settings.smtp_password ? 'SENDING_SMTP' : 'PREVIEW_NO_SMTP',
        event_type: 'MAIL_TEST',
        created_at: nowStr
      };
    } else {
      const personMeta = [me.department, me.emp_code || me.role].filter(Boolean).join(' · ');
      entry = {
        id: ++db.seq.email,
        template_kind: 'PERSONAL',
        to_email: to,
        to_name: me.full_name,
        recipient_label: `Test Individual · ${me.full_name}`,
        subject: `[AvengersAssemble] Personal Email Push Test — Attn: ${me.full_name}`,
        rendered_html: renderPersonalEmailHtml({
          personName: me.full_name,
          personMeta,
          headline: 'Personal Email Push Test',
          bodyText: 'This test verifies that individual notifications include your personal name in the Subject, Attention bar, and salutation — safe for shared team email addresses.',
          ctaUrl: '#/admin'
        }),
        status: db.settings.smtp_password ? 'SENDING_SMTP' : 'PREVIEW_NO_SMTP',
        event_type: 'MAIL_TEST',
        created_at: nowStr
      };
    }
    db.email_logs.unshift(entry);
    let liveSent = false;
    if (db.settings.smtp_password) {
      const r = await tryLocalSmtpRelay(db.settings, entry);
      saveDemoDb(db);
      if (!r.ok) fail(`SMTP test failed: ${r.error}`, 400);
      liveSent = true;
    } else {
      saveDemoDb(db);
    }
    return {
      ok: true,
      live_sent: liveSent,
      message: liveSent
        ? `Delivered live ${kind === 'LETTERHEAD' ? 'Official Letterhead' : 'Personal'} test email via SMTP to ${to}!`
        : `Test email saved to Outbox (${to}) — enter your SMTP password above & click Save Mail Settings to send live.`
    };
  }

  // TRAVEL / FUEL EXPENSE LOG
  if (path === 'travel/mine' && method === 'GET') {
    ensureTravelDemoSeed(db);
    const curYm = todayIstYmd().slice(0, 7);
    const month = /^\d{4}-\d{2}$/.test(params.get('month') || '') ? params.get('month') : curYm;
    const year = month.slice(0, 4);
    const activeLogs = (db.travel_logs || []).filter((t) => !t.deleted_at && Number(t.user_id) === Number(me.id));
    const entries = activeLogs
      .filter((t) => String(t.travel_date || '').slice(0, 7) === month)
      .sort((a, b) => String(a.travel_date).localeCompare(String(b.travel_date)) || a.id - b.id)
      .map((t) => ({
        ...t,
        full_name: userMap[t.user_id]?.full_name || me.full_name,
        emp_code: userMap[t.user_id]?.emp_code || me.emp_code,
        department: userMap[t.user_id]?.department || me.department,
        designation: userMap[t.user_id]?.designation || me.designation,
        avatar_url: userMap[t.user_id]?.avatar_url || null,
        updated_by_name: t.updated_by ? (userMap[t.updated_by]?.full_name || '') : '',
        last_edit_reason: t.last_edit_reason || ''
      }));
    const monthKm = Math.round(entries.reduce((s, x) => s + Number(x.distance_km || 0), 0) * 100) / 100;
    const monthAmt = Math.round(entries.reduce((s, x) => s + Number(x.amount_inr || 0), 0) * 100) / 100;
    const ytdEntries = activeLogs.filter((t) => String(t.travel_date || '').slice(0, 4) === year);
    const ytdKm = Math.round(ytdEntries.reduce((s, x) => s + Number(x.distance_km || 0), 0) * 100) / 100;
    const ytdAmt = Math.round(ytdEntries.reduce((s, x) => s + Number(x.amount_inr || 0), 0) * 100) / 100;
    const directReports = db.users.filter((u) => u.is_active && u.id !== me.id && String(u.reporting_manager || '').trim().toLowerCase() === String(me.full_name || '').trim().toLowerCase());
    const savedRoutes = (db.travel_saved_routes || []).filter((r) => Number(r.user_id) === Number(me.id)).sort((a, b) => b.id - a.id);
    return {
      ok: true,
      month,
      current_month: curYm,
      rate_per_km: Number(db.settings.fuel_rate_per_km ?? 4.0),
      can_view_team: ['ADMIN', 'DIRECTOR'].includes(me.role) || directReports.length > 0,
      entries,
      saved_routes: savedRoutes,
      summary: {
        month_trips: entries.length,
        month_km: monthKm,
        month_amount: monthAmt,
        ytd_trips: ytdEntries.length,
        ytd_km: ytdKm,
        ytd_amount: ytdAmt
      }
    };
  }
  if (path === 'travel/register' && method === 'GET') {
    ensureTravelDemoSeed(db);
    const isMgr = ['ADMIN', 'DIRECTOR'].includes(me.role);
    const directIds = db.users
      .filter((u) => u.is_active && u.id !== me.id && String(u.reporting_manager || '').trim().toLowerCase() === String(me.full_name || '').trim().toLowerCase())
      .map((u) => u.id);
    if (!isMgr && directIds.length === 0) fail('Forbidden: Only HR Admin, Directors, or Reporting Managers can view the team register.', 403);
    const curYm = todayIstYmd().slice(0, 7);
    const month = /^\d{4}-\d{2}$/.test(params.get('month') || '') ? params.get('month') : curYm;
    const filterUid = params.get('user_id') ? Number(params.get('user_id')) : null;
    const filterDept = String(params.get('department') || '').trim().toLowerCase();

    const entries = (db.travel_logs || [])
      .filter((t) => {
        if (t.deleted_at) return false;
        if (String(t.travel_date || '').slice(0, 7) !== month) return false;
        if (!isMgr && !directIds.includes(Number(t.user_id))) return false;
        if (filterUid && Number(t.user_id) !== filterUid) return false;
        const u = userMap[t.user_id];
        if (filterDept && String(u?.department || '').trim().toLowerCase() !== filterDept) return false;
        return true;
      })
      .map((t) => {
        const u = userMap[t.user_id] || {};
        return {
          ...t,
          full_name: u.full_name || 'Employee',
          emp_code: u.emp_code || '',
          department: u.department || '',
          designation: u.designation || '',
          avatar_url: u.avatar_url || null,
          updated_by_name: t.updated_by ? (userMap[t.updated_by]?.full_name || '') : '',
          last_edit_reason: t.last_edit_reason || ''
        };
      })
      .sort((a, b) => String(a.travel_date).localeCompare(String(b.travel_date)) || a.full_name.localeCompare(b.full_name) || a.id - b.id);

    const empMap = new Map();
    let totalKm = 0;
    let totalAmt = 0;
    for (const e of entries) {
      totalKm += Number(e.distance_km || 0);
      totalAmt += Number(e.amount_inr || 0);
      if (!empMap.has(e.user_id)) {
        empMap.set(e.user_id, {
          user_id: e.user_id, full_name: e.full_name, emp_code: e.emp_code,
          department: e.department, designation: e.designation,
          trips: 0, total_km: 0, total_amount: 0
        });
      }
      const agg = empMap.get(e.user_id);
      agg.trips += 1;
      agg.total_km = Math.round((agg.total_km + Number(e.distance_km || 0)) * 100) / 100;
      agg.total_amount = Math.round((agg.total_amount + Number(e.amount_inr || 0)) * 100) / 100;
    }
    const employeeTotals = [...empMap.values()].sort((a, b) => b.total_amount - a.total_amount);
    const members = (isMgr
      ? db.users.filter((u) => u.registration_status === 'APPROVED' && u.role !== 'ADMIN')
      : db.users.filter((u) => directIds.includes(u.id))
    ).map((u) => ({ id: u.id, emp_code: u.emp_code, full_name: u.full_name, department: u.department, designation: u.designation, is_active: u.is_active }));

    return {
      ok: true,
      scope: isMgr ? 'COMPANY' : 'TEAM',
      month,
      current_month: curYm,
      rate_per_km: Number(db.settings.fuel_rate_per_km ?? 4.0),
      entries,
      employee_totals: employeeTotals,
      members,
      summary: {
        total_trips: entries.length,
        total_km: Math.round(totalKm * 100) / 100,
        total_amount: Math.round(totalAmt * 100) / 100,
        employees_count: employeeTotals.length
      }
    };
  }
  if (path === 'travel' && method === 'POST') {
    ensureTravelDemoSeed(db);
    if (me.role === 'DIRECTOR') fail('Directors do not log travel entries.', 403);
    const isAdm = me.role === 'ADMIN';
    if (isAdm && !body.user_id) fail('Select an employee for this travel entry.', 400);
    const targetUserId = isAdm && body.user_id ? Number(body.user_id) : me.id;
    const travelDate = String(body.travel_date || '').trim();
    const fromLoc = String(body.from_location || '').trim();
    const toLoc = String(body.to_location || '').trim();
    const isRoundTrip = Boolean(body.is_round_trip);
    const oneWayKm = Math.round(Number(body.one_way_km ?? body.distance_km ?? 0) * 100) / 100;
    const reason = String(body.reason || '').trim();
    const remarks = String(body.remarks || '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(travelDate)) fail('Select a valid Date of Travel.', 400);
    const curYm = todayIstYmd().slice(0, 7);
    if (!isAdm && travelDate.slice(0, 7) !== curYm) fail('Employees can only log travel entries within the current calendar month. Contact HR/Admin for past months.', 403);
    if (fromLoc.length < 2 || toLoc.length < 2) fail('Enter both From and To locations.', 400);
    if (Number.isNaN(oneWayKm) || oneWayKm <= 0 || oneWayKm > 1000) fail('Enter valid distance in KMs (0.1 to 1000).', 400);
    if (reason.length < 2) fail('Please enter the reason / purpose of travel.', 400);
    const ratePerKm = Math.round(Number(db.settings.fuel_rate_per_km ?? 4.0) * 100) / 100;
    const distanceKm = isRoundTrip ? Math.round(oneWayKm * 2 * 100) / 100 : oneWayKm;
    const amountInr = Math.round(distanceKm * ratePerKm * 100) / 100;
    const id = ++db.seq.travel;
    db.travel_logs.push({
      id, user_id: targetUserId, travel_date: travelDate,
      from_location: fromLoc, to_location: toLoc, is_round_trip: isRoundTrip,
      one_way_km: oneWayKm, distance_km: distanceKm, rate_per_km: ratePerKm, amount_inr: amountInr,
      reason, remarks, logged_at: nowStr, created_by: me.id, updated_by: null, updated_at: null, last_edit_reason: '', deleted_at: null
    });
    if (body.save_route) {
      const label = String(body.route_label || '').trim() || `${fromLoc} → ${toLoc}`;
      db.travel_saved_routes.push({
        id: ++db.seq.route, user_id: targetUserId, label: label.slice(0, 120),
        from_location: fromLoc, to_location: toLoc, default_km: oneWayKm,
        default_reason: reason, is_round_trip: isRoundTrip, created_at: nowStr
      });
    }
    demoAudit(db, me.id, 'TRAVEL_LOG_CREATED', 'TRAVEL_LOG', id, `${fromLoc} → ${toLoc} (${distanceKm} km · ₹${amountInr.toFixed(2)})`);
    saveDemoDb(db);
    return { ok: true, id, message: `Travel logged: ${distanceKm} km (₹${amountInr.toFixed(2)} @ ₹${ratePerKm.toFixed(2)}/km).` };
  }
  if ((m = path.match(/^travel\/(\d+)$/)) && method === 'PUT') {
    ensureTravelDemoSeed(db);
    const isAdm = ['ADMIN', 'DIRECTOR'].includes(me.role);
    const id = Number(m[1]);
    const entry = (db.travel_logs || []).find((t) => t.id === id && !t.deleted_at);
    if (!entry) fail('Travel log entry not found.', 404);
    if (!isAdm && Number(entry.user_id) !== Number(me.id)) fail('You can only edit your own travel entries.', 403);
    const curYm = todayIstYmd().slice(0, 7);
    if (!isAdm && String(entry.travel_date).slice(0, 7) !== curYm) fail('Past-month travel entries are locked. Contact HR Admin or Director to edit.', 403);
    const travelDate = String(body.travel_date ?? entry.travel_date).trim();
    const fromLoc = String(body.from_location ?? entry.from_location).trim();
    const toLoc = String(body.to_location ?? entry.to_location).trim();
    const isRoundTrip = body.is_round_trip !== undefined ? Boolean(body.is_round_trip) : Boolean(entry.is_round_trip);
    const oneWayKm = body.one_way_km !== undefined ? Math.round(Number(body.one_way_km) * 100) / 100 : Number(entry.one_way_km);
    const reason = String(body.reason ?? entry.reason).trim();
    const remarks = body.remarks !== undefined ? String(body.remarks).trim() : String(entry.remarks || '');
    const editReason = String(body.edit_reason || '').trim();
    const isOtherUser = Number(entry.user_id) !== Number(me.id);
    if (isAdm && isOtherUser && editReason.length < 3) fail("Please provide a reason for editing this employee's travel entry.", 400);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(travelDate)) fail('Select a valid Date of Travel.', 400);
    if (!isAdm && travelDate.slice(0, 7) !== curYm) fail('Employees cannot move a travel entry outside the current calendar month.', 403);
    if (fromLoc.length < 2 || toLoc.length < 2) fail('Enter both From and To locations.', 400);
    if (Number.isNaN(oneWayKm) || oneWayKm <= 0 || oneWayKm > 1000) fail('Enter valid distance in KMs.', 400);
    if (reason.length < 2) fail('Please enter the reason / purpose of travel.', 400);
    const before = { ...entry };
    const ratePerKm = (isAdm && body.rate_per_km !== undefined && body.rate_per_km !== '')
      ? Math.round(Number(body.rate_per_km) * 100) / 100
      : Number(entry.rate_per_km);
    const distanceKm = isRoundTrip ? Math.round(oneWayKm * 2 * 100) / 100 : oneWayKm;
    const amountInr = Math.round(distanceKm * ratePerKm * 100) / 100;
    Object.assign(entry, {
      travel_date: travelDate, from_location: fromLoc, to_location: toLoc,
      is_round_trip: isRoundTrip, one_way_km: oneWayKm, distance_km: distanceKm,
      rate_per_km: ratePerKm, amount_inr: amountInr, reason, remarks,
      updated_by: me.id, updated_at: nowStr,
      last_edit_reason: editReason || entry.last_edit_reason || ''
    });
    const auditNote = editReason
      ? `${editReason} (${fromLoc} → ${toLoc}, ${distanceKm} km · ₹${amountInr.toFixed(2)})`
      : `${fromLoc} → ${toLoc} (${distanceKm} km · ₹${amountInr.toFixed(2)})`;
    demoAudit(db, me.id, 'TRAVEL_LOG_UPDATED', 'TRAVEL_LOG', id, auditNote, before, { ...entry });
    if (isAdm && isOtherUser) {
      const empName = userMap[entry.user_id]?.full_name || 'Employee';
      const hrIds = db.users.filter((u) => u.is_active && u.role === 'ADMIN').map((u) => u.id);
      const recipients = [...new Set([Number(entry.user_id), ...hrIds])];
      demoNotify(
        db,
        recipients,
        'TRAVEL_LOG_UPDATED',
        `Travel Log Edited: ${empName} (${travelDate})`,
        `${me.full_name} edited ${empName}'s travel log (${fromLoc} → ${toLoc}, ${distanceKm.toFixed(1)} km · ₹${amountInr.toFixed(2)}). Reason: ${editReason}`,
        '#/travel'
      );
    }
    saveDemoDb(db);
    return { ok: true, message: 'Travel entry updated.' };
  }
  if ((m = path.match(/^travel\/(\d+)$/)) && method === 'DELETE') {
    ensureTravelDemoSeed(db);
    const isAdm = ['ADMIN', 'DIRECTOR'].includes(me.role);
    const id = Number(m[1]);
    const entry = (db.travel_logs || []).find((t) => t.id === id && !t.deleted_at);
    if (!entry) fail('Travel log entry not found.', 404);
    if (!isAdm && Number(entry.user_id) !== Number(me.id)) fail('You can only delete your own travel entries.', 403);
    const curYm = todayIstYmd().slice(0, 7);
    if (!isAdm && String(entry.travel_date).slice(0, 7) !== curYm) fail('Past-month travel entries are locked. Contact HR Admin or Director to delete.', 403);
    const deleteReason = String(body?.delete_reason || body?.reason || '').trim();
    const isOtherUser = Number(entry.user_id) !== Number(me.id);
    if (isAdm && isOtherUser && deleteReason.length < 3) fail("Please provide a reason for deleting this employee's travel entry.", 400);
    entry.deleted_at = nowStr;
    entry.deleted_by = me.id;
    entry.delete_reason = deleteReason;
    const auditNote = deleteReason
      ? `${deleteReason} (${entry.travel_date}: ${entry.from_location} → ${entry.to_location}, ${entry.distance_km} km)`
      : `Deleted ${entry.travel_date}: ${entry.from_location} → ${entry.to_location} (${entry.distance_km} km)`;
    demoAudit(db, me.id, 'TRAVEL_LOG_DELETED', 'TRAVEL_LOG', id, auditNote, { ...entry }, { deleted: true, delete_reason: deleteReason });
    if (isAdm && isOtherUser) {
      const empName = userMap[entry.user_id]?.full_name || 'Employee';
      const hrIds = db.users.filter((u) => u.is_active && u.role === 'ADMIN').map((u) => u.id);
      const recipients = [...new Set([Number(entry.user_id), ...hrIds])];
      demoNotify(
        db,
        recipients,
        'TRAVEL_LOG_DELETED',
        `Travel Log Deleted: ${empName} (${entry.travel_date})`,
        `${me.full_name} deleted ${empName}'s travel log (${entry.from_location} → ${entry.to_location}, ${Number(entry.distance_km).toFixed(1)} km · ₹${Number(entry.amount_inr).toFixed(2)}). Reason: ${deleteReason}`,
        '#/travel'
      );
    }
    saveDemoDb(db);
    return { ok: true, message: 'Travel entry deleted.' };
  }
  if ((m = path.match(/^travel\/routes\/(\d+)$/)) && method === 'DELETE') {
    ensureTravelDemoSeed(db);
    const id = Number(m[1]);
    db.travel_saved_routes = (db.travel_saved_routes || []).filter((r) => !(r.id === id && Number(r.user_id) === Number(me.id)));
    saveDemoDb(db);
    return { ok: true, message: 'Saved route removed.' };
  }

  // ---- Outstation Work Travel Fixed Daily Allowance ----
  const calcOutstationDays = (sDate, eDate) => {
    const [sy, sm, sd] = String(sDate).split('-').map(Number);
    const [ey, em, ed] = String(eDate).split('-').map(Number);
    const t1 = Date.UTC(sy, (sm || 1) - 1, sd || 1);
    const t2 = Date.UTC(ey, (em || 1) - 1, ed || 1);
    return Math.round((t2 - t1) / 86400000) + 1;
  };
  const fmtSpan = (s, e) => (s === e ? s : `${s} to ${e}`);

  if (path === 'outstation/mine' && method === 'GET') {
    ensureTravelDemoSeed(db);
    const curYm = todayIstYmd().slice(0, 7);
    const month = /^\d{4}-\d{2}$/.test(params.get('month') || '') ? params.get('month') : curYm;
    const yr = month.slice(0, 4);
    const entries = (db.outstation_logs || [])
      .filter((o) => !o.deleted_at && Number(o.user_id) === Number(me.id) && String(o.start_date).slice(0, 7) === month)
      .sort((a, b) => a.start_date.localeCompare(b.start_date) || a.id - b.id)
      .map((o) => ({
        ...o,
        full_name: userMap[o.user_id]?.full_name || '',
        emp_code: userMap[o.user_id]?.emp_code || '',
        department: userMap[o.user_id]?.department || '',
        designation: userMap[o.user_id]?.designation || '',
        avatar_url: userMap[o.user_id]?.avatar_url || null,
        updated_by_name: o.updated_by ? (userMap[o.updated_by]?.full_name || '') : ''
      }));
    const ytdRows = (db.outstation_logs || []).filter((o) => !o.deleted_at && Number(o.user_id) === Number(me.id) && String(o.start_date).slice(0, 4) === yr);
    const directIds = db.users
      .filter((u) => u.is_active && u.id !== me.id && (u.reporting_manager || '').trim().toLowerCase() === (me.full_name || '').trim().toLowerCase())
      .map((u) => u.id);
    const canViewTeam = ['ADMIN', 'DIRECTOR'].includes(me.role) || directIds.length > 0;
    return {
      ok: true,
      month,
      current_month: curYm,
      daily_rate: Number(db.settings.outstation_daily_rate ?? 400.0),
      can_view_team: canViewTeam,
      entries,
      summary: {
        month_entries: entries.length,
        month_days: entries.reduce((s, x) => s + Number(x.days_count || 0), 0),
        month_amount: Math.round(entries.reduce((s, x) => s + Number(x.amount_inr || 0), 0) * 100) / 100,
        ytd_entries: ytdRows.length,
        ytd_days: ytdRows.reduce((s, x) => s + Number(x.days_count || 0), 0),
        ytd_amount: Math.round(ytdRows.reduce((s, x) => s + Number(x.amount_inr || 0), 0) * 100) / 100
      }
    };
  }
  if (path === 'outstation/register' && method === 'GET') {
    ensureTravelDemoSeed(db);
    const isMgr = ['ADMIN', 'DIRECTOR'].includes(me.role);
    const directIds = isMgr ? [] : db.users
      .filter((u) => u.is_active && u.id !== me.id && (u.reporting_manager || '').trim().toLowerCase() === (me.full_name || '').trim().toLowerCase())
      .map((u) => u.id);
    if (!isMgr && directIds.length === 0) fail('Forbidden: Only HR Admin, Directors, or Reporting Managers can view the team outstation register.', 403);
    const curYm = todayIstYmd().slice(0, 7);
    const month = /^\d{4}-\d{2}$/.test(params.get('month') || '') ? params.get('month') : curYm;
    const filterUid = params.get('user_id') ? Number(params.get('user_id')) : null;
    const filterDept = (params.get('department') || '').trim();
    const allowedSet = isMgr ? null : new Set([me.id, ...directIds]);
    const members = db.users
      .filter((u) => u.is_active && u.registration_status === 'APPROVED' && (isMgr ? u.role === 'EMPLOYEE' : allowedSet.has(u.id)))
      .sort((a, b) => a.full_name.localeCompare(b.full_name));

    const entries = (db.outstation_logs || [])
      .filter((o) => {
        if (o.deleted_at || String(o.start_date).slice(0, 7) !== month) return false;
        if (!isMgr && !allowedSet.has(Number(o.user_id))) return false;
        if (filterUid && Number(o.user_id) !== filterUid) return false;
        const u = userMap[o.user_id];
        if (filterDept && (u?.department || '') !== filterDept) return false;
        return true;
      })
      .sort((a, b) => b.start_date.localeCompare(a.start_date) || b.id - a.id)
      .map((o) => {
        const u = userMap[o.user_id] || {};
        return {
          ...o,
          full_name: u.full_name || '',
          emp_code: u.emp_code || '',
          department: u.department || '',
          designation: u.designation || '',
          avatar_url: u.avatar_url || null,
          updated_by_name: o.updated_by ? (userMap[o.updated_by]?.full_name || '') : ''
        };
      });

    const byEmpMap = new Map();
    members.forEach((u) => {
      if (filterDept && (u.department || '') !== filterDept) return;
      if (filterUid && u.id !== filterUid) return;
      byEmpMap.set(u.id, {
        user_id: u.id, emp_code: u.emp_code || '', full_name: u.full_name,
        department: u.department || '', designation: u.designation || '', avatar_url: u.avatar_url || null,
        entries: 0, total_days: 0, total_amount: 0
      });
    });
    entries.forEach((e) => {
      if (!byEmpMap.has(e.user_id)) {
        byEmpMap.set(e.user_id, {
          user_id: e.user_id, emp_code: e.emp_code, full_name: e.full_name,
          department: e.department, designation: e.designation, avatar_url: e.avatar_url,
          entries: 0, total_days: 0, total_amount: 0
        });
      }
      const row = byEmpMap.get(e.user_id);
      row.entries += 1;
      row.total_days += Number(e.days_count || 0);
      row.total_amount = Math.round((row.total_amount + Number(e.amount_inr || 0)) * 100) / 100;
    });
    const byEmp = [...byEmpMap.values()].sort((a, b) => (b.total_amount - a.total_amount) || a.full_name.localeCompare(b.full_name));
    const depts = [...new Set(members.map((m) => m.department).filter(Boolean))].sort();
    return {
      ok: true,
      month,
      current_month: curYm,
      daily_rate: Number(db.settings.outstation_daily_rate ?? 400.0),
      is_admin: isMgr,
      entries,
      by_employee: byEmp,
      members: members.map((m) => ({ id: m.id, emp_code: m.emp_code, full_name: m.full_name, department: m.department, designation: m.designation, avatar_url: m.avatar_url, role: m.role })),
      departments: depts,
      totals: {
        entries: entries.length,
        total_days: entries.reduce((s, x) => s + Number(x.days_count || 0), 0),
        total_amount: Math.round(entries.reduce((s, x) => s + Number(x.amount_inr || 0), 0) * 100) / 100,
        employees_logged: byEmp.filter((x) => x.entries > 0).length
      }
    };
  }
  if (path === 'outstation' && method === 'POST') {
    ensureTravelDemoSeed(db);
    const isAdmin = me.role === 'ADMIN';
    if (me.role === 'DIRECTOR') fail('Directors cannot log outstation work entries. You can review, edit, or delete employee logs.', 403);
    const targetUserId = isAdmin && body.user_id ? Number(body.user_id) : me.id;
    if (isAdmin && !body.user_id) fail('Please select an employee to log outstation work for.', 400);
    const startDate = String(body.start_date || '').trim();
    const endDate = String(body.end_date || startDate).trim() || startDate;
    const projectReason = String(body.project_reason || '').trim();
    const location = String(body.location || '').trim();
    const remarks = String(body.remarks || '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate) || !/^\d{4}-\d{2}-\d{2}$/.test(endDate)) fail('Select valid Outstation Work date(s).', 400);
    if (endDate < startDate) fail('End Date cannot be earlier than Start Date.', 400);
    if (startDate.slice(0, 7) !== endDate.slice(0, 7)) fail('Outstation trips crossing a month boundary should be logged per calendar month so monthly payroll totals stay exact.', 400);
    const curYm = todayIstYmd().slice(0, 7);
    if (!isAdmin && startDate.slice(0, 7) !== curYm) fail('You can only log outstation work for the current calendar month. Contact HR Admin for past months.', 403);
    if (projectReason.length < 2) fail('Please enter the Project / Reason for outstation work.', 400);
    if (location.length < 2) fail('Please enter the Outstation Location.', 400);

    const overlap = (db.outstation_logs || []).find((o) => !o.deleted_at && Number(o.user_id) === targetUserId && o.start_date <= endDate && o.end_date >= startDate);
    if (overlap) fail(`Outstation work already logged for ${fmtSpan(overlap.start_date, overlap.end_date)} (${overlap.location}). Edit that entry or choose non-overlapping dates.`, 409);

    const leaveOverlap = (db.leave_requests || []).some((l) => Number(l.user_id) === targetUserId && l.status === 'APPROVED' && l.start_date <= endDate && l.end_date >= startDate);
    const daysCount = calcOutstationDays(startDate, endDate);
    const dailyRate = Math.round(Number(db.settings.outstation_daily_rate ?? 400.0) * 100) / 100;
    const amountInr = Math.round(daysCount * dailyRate * 100) / 100;
    const row = {
      id: ++db.seq.outstation,
      user_id: targetUserId,
      start_date: startDate,
      end_date: endDate,
      days_count: daysCount,
      daily_rate: dailyRate,
      amount_inr: amountInr,
      project_reason: projectReason,
      location,
      remarks,
      logged_at: nowStr,
      created_by: me.id,
      updated_by: null,
      updated_at: null,
      deleted_at: null
    };
    db.outstation_logs.push(row);
    demoAudit(db, me.id, 'OUTSTATION_LOG_CREATED', 'OUTSTATION_LOG', row.id, `${location} (${fmtSpan(startDate, endDate)}, ${daysCount}d · ₹${amountInr.toFixed(2)})`, null, row);
    saveDemoDb(db);
    let message = `Outstation work logged (${daysCount} ${daysCount === 1 ? 'day' : 'days'} · ₹${amountInr.toFixed(2)}).`;
    if (leaveOverlap) message += ' Note: An approved leave overlaps these dates.';
    return { ok: true, id: row.id, days_count: daysCount, daily_rate: dailyRate, amount_inr: amountInr, leave_warning: leaveOverlap, message };
  }
  if ((m = path.match(/^outstation\/(\d+)$/)) && method === 'PUT') {
    ensureTravelDemoSeed(db);
    const isAdm = ['ADMIN', 'DIRECTOR'].includes(me.role);
    const id = Number(m[1]);
    const entry = (db.outstation_logs || []).find((o) => o.id === id && !o.deleted_at);
    if (!entry) fail('Outstation work entry not found.', 404);
    if (!isAdm && Number(entry.user_id) !== Number(me.id)) fail('You can only edit your own outstation work entries.', 403);
    const curYm = todayIstYmd().slice(0, 7);
    if (!isAdm && String(entry.start_date).slice(0, 7) !== curYm) fail('Past-month outstation entries are locked. Contact HR Admin or Director to modify.', 403);
    const startDate = String(body.start_date || entry.start_date).trim();
    const endDate = String(body.end_date || startDate).trim() || startDate;
    const projectReason = String(body.project_reason ?? entry.project_reason).trim();
    const location = String(body.location ?? entry.location).trim();
    const remarks = body.remarks !== undefined ? String(body.remarks).trim() : (entry.remarks || '');
    const editReason = String(body.edit_reason || '').trim();
    const isOtherUser = Number(entry.user_id) !== Number(me.id);
    if (isAdm && isOtherUser && editReason.length < 3) fail("Please provide a reason for editing this employee's outstation entry.", 400);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate) || !/^\d{4}-\d{2}-\d{2}$/.test(endDate)) fail('Select valid Outstation Work date(s).', 400);
    if (endDate < startDate) fail('End Date cannot be earlier than Start Date.', 400);
    if (startDate.slice(0, 7) !== endDate.slice(0, 7)) fail('Outstation trips crossing a month boundary should be logged per calendar month.', 400);
    if (!isAdm && startDate.slice(0, 7) !== curYm) fail('Employees cannot move an outstation entry outside the current calendar month.', 403);
    if (projectReason.length < 2) fail('Please enter the Project / Reason.', 400);
    if (location.length < 2) fail('Please enter the Location.', 400);
    const overlap = (db.outstation_logs || []).find((o) => !o.deleted_at && o.id !== id && Number(o.user_id) === Number(entry.user_id) && o.start_date <= endDate && o.end_date >= startDate);
    if (overlap) fail(`Dates overlap with another outstation entry (${fmtSpan(overlap.start_date, overlap.end_date)} · ${overlap.location}).`, 409);

    const before = { ...entry };
    const daysCount = calcOutstationDays(startDate, endDate);
    const dailyRate = (isAdm && body.daily_rate !== undefined && body.daily_rate !== '')
      ? Math.round(Number(body.daily_rate) * 100) / 100
      : Number(entry.daily_rate);
    const amountInr = Math.round(daysCount * dailyRate * 100) / 100;
    Object.assign(entry, {
      start_date: startDate, end_date: endDate, days_count: daysCount,
      daily_rate: dailyRate, amount_inr: amountInr, project_reason: projectReason,
      location, remarks, updated_by: me.id, updated_at: nowStr,
      last_edit_reason: editReason || entry.last_edit_reason || ''
    });
    const auditNote = editReason
      ? `${editReason} (${location}, ${daysCount}d · ₹${amountInr.toFixed(2)})`
      : `${location} (${fmtSpan(startDate, endDate)}, ${daysCount}d · ₹${amountInr.toFixed(2)})`;
    demoAudit(db, me.id, 'OUTSTATION_LOG_UPDATED', 'OUTSTATION_LOG', id, auditNote, before, { ...entry });
    if (isAdm && isOtherUser) {
      const empName = userMap[entry.user_id]?.full_name || 'Employee';
      const hrIds = db.users.filter((u) => u.is_active && u.role === 'ADMIN').map((u) => u.id);
      const recipients = [...new Set([Number(entry.user_id), ...hrIds])];
      demoNotify(
        db,
        recipients,
        'OUTSTATION_LOG_UPDATED',
        `Outstation Log Edited: ${empName} (${fmtSpan(startDate, endDate)})`,
        `${me.full_name} edited ${empName}'s outstation log (${location} · ${daysCount} ${daysCount === 1 ? 'day' : 'days'} · ₹${amountInr.toFixed(2)}). Reason: ${editReason}`,
        '#/travel'
      );
    }
    saveDemoDb(db);
    return { ok: true, message: 'Outstation work entry updated.' };
  }
  if ((m = path.match(/^outstation\/(\d+)$/)) && method === 'DELETE') {
    ensureTravelDemoSeed(db);
    const isAdm = ['ADMIN', 'DIRECTOR'].includes(me.role);
    const id = Number(m[1]);
    const entry = (db.outstation_logs || []).find((o) => o.id === id && !o.deleted_at);
    if (!entry) fail('Outstation work entry not found.', 404);
    if (!isAdm && Number(entry.user_id) !== Number(me.id)) fail('You can only delete your own outstation work entries.', 403);
    const curYm = todayIstYmd().slice(0, 7);
    if (!isAdm && String(entry.start_date).slice(0, 7) !== curYm) fail('Past-month outstation entries are locked. Contact HR Admin or Director to delete.', 403);
    const deleteReason = String(body?.delete_reason || body?.reason || '').trim();
    const isOtherUser = Number(entry.user_id) !== Number(me.id);
    if (isAdm && isOtherUser && deleteReason.length < 3) fail("Please provide a reason for deleting this employee's outstation entry.", 400);
    entry.deleted_at = nowStr;
    entry.deleted_by = me.id;
    entry.delete_reason = deleteReason;
    const auditNote = deleteReason
      ? `${deleteReason} (${fmtSpan(entry.start_date, entry.end_date)}: ${entry.location}, ${entry.days_count}d)`
      : `Deleted ${fmtSpan(entry.start_date, entry.end_date)}: ${entry.location} (${entry.days_count}d)`;
    demoAudit(db, me.id, 'OUTSTATION_LOG_DELETED', 'OUTSTATION_LOG', id, auditNote, { ...entry }, { deleted: true, delete_reason: deleteReason });
    if (isAdm && isOtherUser) {
      const empName = userMap[entry.user_id]?.full_name || 'Employee';
      const hrIds = db.users.filter((u) => u.is_active && u.role === 'ADMIN').map((u) => u.id);
      const recipients = [...new Set([Number(entry.user_id), ...hrIds])];
      demoNotify(
        db,
        recipients,
        'OUTSTATION_LOG_DELETED',
        `Outstation Log Deleted: ${empName} (${fmtSpan(entry.start_date, entry.end_date)})`,
        `${me.full_name} deleted ${empName}'s outstation log (${entry.location} · ${entry.days_count} ${entry.days_count === 1 ? 'day' : 'days'} · ₹${Number(entry.amount_inr).toFixed(2)}). Reason: ${deleteReason}`,
        '#/travel'
      );
    }
    saveDemoDb(db);
    return { ok: true, message: 'Outstation work entry deleted.' };
  }

  if (path === 'admin/audit-logs' && method === 'GET') {
    if (!['ADMIN', 'DIRECTOR'].includes(me.role)) fail('Forbidden.', 403);
    return { ok: true, logs: db.audit_logs.map((l) => ({ ...l, actor_name: userMap[l.actor_id]?.full_name || 'System', actor_role: userMap[l.actor_id]?.role || '' })) };
  }

  fail(`Unknown route: ${method} ${path}`, 404);
}
