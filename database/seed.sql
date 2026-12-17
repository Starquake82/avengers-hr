-- ============================================================================
-- AvengersAssemble — Initial Seed Data (Stark Industries Pvt. Ltd.)
-- Default Demo PIN for all seeded accounts: 1234
-- (bcrypt hash of "1234": $2y$10$92IXUNpkjO0rOQ5byMi.Ye4oKoEa3Ro9llC/.og/at2.uheWG/igi -> replaced below with exact hash of 1234)
-- NOTE: Change default PINs immediately after deploying to production!
-- ============================================================================

SET NAMES utf8mb4;
SET time_zone = '+05:30';

INSERT INTO company_settings (
    id, company_name, default_annual_pl, fifth_saturday_working,
    prorata_new_joiners, allow_half_day, sandwich_rule, carry_forward_cap, current_active_year
) VALUES (
    1, 'Stark Industries Pvt. Ltd.', 15.00, 1, 1, 1, 0, NULL, 2026
) ON DUPLICATE KEY UPDATE
    default_annual_pl = VALUES(default_annual_pl),
    fifth_saturday_working = VALUES(fifth_saturday_working);

-- Seed Users (Dedicated System HR Admin separated from Pepper Potts's personal Employee account)
INSERT INTO users (id, emp_code, mobile, pin_hash, full_name, email, department, designation, role, saturday_batch, joining_date, must_change_pin, is_active) VALUES
(1, 'STARK-001', '9822000001', '$2y$10$Rb4RhL9sIGVS9kRlWvOJIu47.l5dx9AOfzbqB1B16GPnEG26w9GYm', 'Tony Stark', 'tony@starkindustries.demo', 'Leadership', 'Managing Director', 'DIRECTOR', 'BATCH_A', '2018-01-01', 0, 1),
(2, 'STARK-002', '9822000002', '$2y$10$Rb4RhL9sIGVS9kRlWvOJIu47.l5dx9AOfzbqB1B16GPnEG26w9GYm', 'Steve Rogers', 'steve@starkindustries.demo', 'Leadership', 'Creative Director', 'DIRECTOR', 'BATCH_B', '2018-01-01', 0, 1),
(3, 'SYS-ADM', '9822000000', '$2y$10$Rb4RhL9sIGVS9kRlWvOJIu47.l5dx9AOfzbqB1B16GPnEG26w9GYm', 'J.A.R.V.I.S. HR Admin', 'jarvis@starkindustries.demo', 'Administration', 'System Admin Account', 'ADMIN', 'ALL_WORK', '2018-01-01', 0, 1),
(4, 'STARK-011', '9822000011', '$2y$10$Rb4RhL9sIGVS9kRlWvOJIu47.l5dx9AOfzbqB1B16GPnEG26w9GYm', 'Bruce Banner', 'bruce@starkindustries.demo', 'R&D Labs', 'Principal R&D Architect', 'EMPLOYEE', 'BATCH_A', '2023-06-15', 0, 1),
(5, 'STARK-012', '9822000012', '$2y$10$Rb4RhL9sIGVS9kRlWvOJIu47.l5dx9AOfzbqB1B16GPnEG26w9GYm', 'Natasha Romanoff', 'natasha@starkindustries.demo', 'Brand Strategy', 'Senior Brand Strategist', 'EMPLOYEE', 'BATCH_B', '2022-03-01', 0, 1),
(6, 'STARK-013', '9822000013', '$2y$10$Rb4RhL9sIGVS9kRlWvOJIu47.l5dx9AOfzbqB1B16GPnEG26w9GYm', 'Thor Odinson', 'thor@starkindustries.demo', 'R&D Labs', 'Field Production Lead', 'EMPLOYEE', 'BATCH_A', '2024-01-10', 0, 1),
(7, 'STARK-014', '9822000014', '$2y$10$Rb4RhL9sIGVS9kRlWvOJIu47.l5dx9AOfzbqB1B16GPnEG26w9GYm', 'Wanda Maximoff', 'wanda@starkindustries.demo', 'Events & Films', 'Account Manager', 'EMPLOYEE', 'BATCH_B', '2025-07-01', 0, 1),
(8, 'STARK-003', '9822000015', '$2y$10$Rb4RhL9sIGVS9kRlWvOJIu47.l5dx9AOfzbqB1B16GPnEG26w9GYm', 'Pepper Potts', 'pepper@starkindustries.demo', 'HR & Operations', 'HR & Operations Manager', 'EMPLOYEE', 'BATCH_A', '2020-04-01', 0, 1)
ON DUPLICATE KEY UPDATE full_name = VALUES(full_name);

-- 2026 Stark Industries Company Holidays
INSERT INTO holidays (calendar_year, holiday_date, name, is_active) VALUES
(2026, '2026-01-01', 'New Year''s Day', 1),
(2026, '2026-01-26', 'Republic Day', 1),
(2026, '2026-03-04', 'Holi (Dhulivandan)', 1),
(2026, '2026-03-19', 'Gudi Padwa', 1),
(2026, '2026-05-01', 'Founders Day', 1),
(2026, '2026-08-15', 'Independence Day', 1),
(2026, '2026-09-14', 'Ganesh Chaturthi', 1),
(2026, '2026-10-02', 'Gandhi Jayanti', 1),
(2026, '2026-10-20', 'Dussehra (Vijayadashami)', 1),
(2026, '2026-11-08', 'Diwali — Laxmi Pujan', 1),
(2026, '2026-11-10', 'Diwali — Balipratipada', 1),
(2026, '2026-12-25', 'Christmas Day', 1)
ON DUPLICATE KEY UPDATE name = VALUES(name);

-- Initial 2026 Ledger Credits (15 Annual PL + Sample Carry-Forward from 2025)
INSERT INTO leave_ledger (user_id, calendar_year, bucket, tx_type, delta, reference_type, idempotency_key, reason, created_by) VALUES
(1, 2026, 'PL', 'ANNUAL_GRANT', 15.00, 'ANNUAL_GRANT', 'annual_2026_u1', '2026 Annual Paid Leave Grant (15 days)', 3),
(2, 2026, 'PL', 'ANNUAL_GRANT', 15.00, 'ANNUAL_GRANT', 'annual_2026_u2', '2026 Annual Paid Leave Grant (15 days)', 3),
(8, 2026, 'PL', 'ANNUAL_GRANT', 15.00, 'ANNUAL_GRANT', 'annual_2026_u8', '2026 Annual Paid Leave Grant (15 days)', 3),
(4, 2026, 'PL', 'CARRY_FORWARD', 3.50, 'CARRY_FORWARD', 'cf_2025_2026_pl_u4', 'Auto Carry-Forward from Calendar Year 2025', 3),
(4, 2026, 'PL', 'ANNUAL_GRANT', 15.00, 'ANNUAL_GRANT', 'annual_2026_u4', '2026 Annual Paid Leave Grant (15 days)', 3),
(4, 2026, 'EW', 'EXTRA_WORK_CREDIT', 2.00, 'ADMIN', 'seed_ew_u4', 'Approved Sunday/Holiday Extra Work — Stark Expo Main Stage Setup', 1),
(5, 2026, 'PL', 'CARRY_FORWARD', 5.00, 'CARRY_FORWARD', 'cf_2025_2026_pl_u5', 'Auto Carry-Forward from Calendar Year 2025', 3),
(5, 2026, 'PL', 'ANNUAL_GRANT', 15.00, 'ANNUAL_GRANT', 'annual_2026_u5', '2026 Annual Paid Leave Grant (15 days)', 3),
(6, 2026, 'PL', 'CARRY_FORWARD', 2.00, 'CARRY_FORWARD', 'cf_2025_2026_pl_u6', 'Auto Carry-Forward from Calendar Year 2025', 3),
(6, 2026, 'PL', 'ANNUAL_GRANT', 15.00, 'ANNUAL_GRANT', 'annual_2026_u6', '2026 Annual Paid Leave Grant (15 days)', 3),
(6, 2026, 'EW', 'EXTRA_WORK_CREDIT', 1.50, 'ADMIN', 'seed_ew_u6', 'Approved Sunday & Off-Saturday Extra Work — New Asgard Energy Grid', 2),
(7, 2026, 'PL', 'ANNUAL_GRANT', 15.00, 'ANNUAL_GRANT', 'annual_2026_u7', '2026 Annual Paid Leave Grant (15 days)', 3)
ON DUPLICATE KEY UPDATE reason = VALUES(reason);
