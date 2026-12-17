-- ============================================================================
-- AvengersAssemble — Clean Production Seed (NO Demo Employees)
-- Run AFTER database/schema.sql in cPanel / MySQL -> phpMyAdmin
-- ============================================================================
-- IMPORTANT:
-- 1. Replace the Director mobile number and name below before running, OR log in
--    with 9822000001 / PIN 1234 and immediately change your PIN & mobile number.
-- 2. Then use People Directory -> "Import Excel / CSV" to privately load your
--    real team directly inside your own browser/server.
-- ============================================================================

SET NAMES utf8mb4;
SET time_zone = '+05:30';

-- 1. Company Settings (Default Policy)
INSERT INTO company_settings (
    id, company_name, default_annual_pl, fifth_saturday_working,
    prorata_new_joiners, allow_half_day, sandwich_rule,
    carry_forward_cap, current_active_year, email_push_enabled,
    smtp_host, smtp_port, smtp_encryption, smtp_from_email, smtp_from_name
) VALUES (
    1, 'Stark Industries Pvt. Ltd.', 15.00, 1,
    1, 1, 0,
    NULL, 2026, 1,
    'mail.starkindustries.demo', 465, 'ssl', 'hr@starkindustries.demo', 'Stark Industries Pvt. Ltd.'
) ON DUPLICATE KEY UPDATE company_name = VALUES(company_name);

INSERT INTO company_settings_history (
    default_annual_pl, fifth_saturday_working, prorata_new_joiners,
    carry_forward_cap, saturday_pause_active, effective_from, is_current, change_note
) VALUES (
    15.00, 1, 1, NULL, 0, NOW(), 1, 'Initial production policy'
);

-- 2. Initial Bootstrap Director Account (Default PIN: 1234 — change immediately after first login!)
-- bcrypt hash below is for '1234'
INSERT INTO users (
    emp_code, mobile, pin_hash, full_name, email,
    department, designation, role, saturday_batch, employment_type,
    joining_date, registration_status, must_change_pin, is_active, can_post_notices
) VALUES (
    'STARK-001', '9822000001', '$2y$10$Rb4RhL9sIGVS9kRlWvOJIu47.l5dx9AOfzbqB1B16GPnEG26w9GYm',
    'Tony Stark', 'hr@starkindustries.demo',
    'Leadership', 'Managing Director', 'DIRECTOR', 'ALL_OFF', 'FULL_TIME',
    '2026-01-01', 'APPROVED', 1, 1, 1
) ON DUPLICATE KEY UPDATE role = 'DIRECTOR', is_active = 1;

-- 3. Default 2026 Indian Public Holidays (edit/remove anytime in HR & Policy -> Policy & Holidays)
INSERT IGNORE INTO holidays (calendar_year, holiday_date, name, is_active) VALUES
(2026, '2026-01-01', 'New Year''s Day', 1),
(2026, '2026-01-26', 'Republic Day', 1),
(2026, '2026-03-04', 'Holi', 1),
(2026, '2026-05-01', 'International Workers Day', 1),
(2026, '2026-08-15', 'Independence Day', 1),
(2026, '2026-10-02', 'Gandhi Jayanti', 1),
(2026, '2026-10-20', 'Dussehra', 1),
(2026, '2026-11-08', 'Diwali', 1),
(2026, '2026-12-25', 'Christmas Day', 1);
