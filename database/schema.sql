-- ============================================================================
-- AvengersAssemble — MySQL 8 / MariaDB 10.4+ Database Schema
-- Organization: Stark Industries Pvt. Ltd. (www.starkindustries.demo)
-- Leave Cycle: Calendar Year (Jan 1 - Dec 31, IST)
-- ============================================================================

SET NAMES utf8mb4;
SET time_zone = '+05:30';

CREATE TABLE IF NOT EXISTS users (
    id              INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    emp_code        VARCHAR(24) NULL UNIQUE,
    mobile          VARCHAR(15) NOT NULL UNIQUE COMMENT 'Normalized 10-digit Indian mobile number',
    pin_hash        VARCHAR(255) NOT NULL,
    full_name       VARCHAR(120) NOT NULL,
    avatar_url      MEDIUMTEXT NULL COMMENT 'Optional 256x256 JPEG/WebP data URI or https:// profile photo URL',
    email           VARCHAR(160) NULL COMMENT 'Personal email address (profile record only)',
    work_email      VARCHAR(160) NULL COMMENT 'Work email address used for alerts & official notices (shared inboxes allowed)',
    department      VARCHAR(80) NOT NULL DEFAULT 'General',
    designation     VARCHAR(80) NULL,
    role            ENUM('EMPLOYEE', 'DIRECTOR', 'ADMIN') NOT NULL DEFAULT 'EMPLOYEE',
    saturday_batch      ENUM('BATCH_A', 'BATCH_B', 'ALL_OFF', 'ALL_WORK') NOT NULL DEFAULT 'BATCH_A'
                        COMMENT 'BATCH_A = 1st & 3rd Sat off; BATCH_B = 2nd & 4th Sat off',
    employment_type     ENUM('FULL_TIME', 'PROBATION', 'CONTRACT', 'INTERN') NOT NULL DEFAULT 'FULL_TIME',
    manager_id          INT UNSIGNED NULL COMMENT 'Optional FK to reporting manager users.id',
    reporting_manager   VARCHAR(120) NULL,
    joining_date        DATE NOT NULL,
    exit_date           DATE NULL,
    date_of_birth       DATE NULL,
    anniversary_date    DATE NULL,
    blood_group         VARCHAR(10) NULL,
    qualification       VARCHAR(160) NULL,
    alt_phone           VARCHAR(20) NULL COMMENT 'Secondary / Phone 2',
    office_phone        VARCHAR(20) NULL COMMENT 'Office Issued Phone',
    current_address     TEXT NULL,
    emergency_name      VARCHAR(120) NULL COMMENT 'Spouse / Parents Name',
    emergency_relation  VARCHAR(60) NULL,
    emergency_phone     VARCHAR(20) NULL COMMENT 'Phone 3 (Spouse / Parents)',
    pan_number          VARCHAR(20) NULL,
    aadhaar_number      VARCHAR(20) NULL,
    driving_license     VARCHAR(40) NULL,
    passport_number     VARCHAR(40) NULL,
    insurance_details   VARCHAR(160) NULL,
    bank_name           VARCHAR(100) NULL,
    bank_account_no     VARCHAR(40) NULL,
    bank_ifsc           VARCHAR(20) NULL,
    uan_number          VARCHAR(30) NULL,
    esic_number         VARCHAR(30) NULL,
    docs_drive_url      VARCHAR(500) NULL COMMENT 'Optional Google Drive folder link for Offer/KYC docs',
    hr_notes            TEXT NULL,
    registration_status ENUM('PENDING', 'APPROVED', 'REJECTED') NOT NULL DEFAULT 'APPROVED',
    must_change_pin     TINYINT(1) NOT NULL DEFAULT 1,
    is_active           TINYINT(1) NOT NULL DEFAULT 1,
    failed_attempts TINYINT UNSIGNED NOT NULL DEFAULT 0,
    locked_until    DATETIME NULL,
    email_opt_in    TINYINT(1) NOT NULL DEFAULT 1,
    push_opt_in     TINYINT(1) NOT NULL DEFAULT 1,
    can_post_notices TINYINT(1) NOT NULL DEFAULT 0 COMMENT 'Grants HR/designated staff permission to publish Official Notices',
    qs_role          ENUM('NONE', 'VIEWER', 'GIFTING_TEAM', 'DIRECTOR') NOT NULL DEFAULT 'NONE',
    qs_can_view_costs TINYINT(1) NOT NULL DEFAULT 0,
    created_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    INDEX idx_users_role_active (role, is_active),
    INDEX idx_users_dept (department),
    INDEX idx_users_batch (saturday_batch)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS user_sessions (
    id              CHAR(64) PRIMARY KEY COMMENT 'SHA-256 hash of session token',
    user_id         INT UNSIGNED NOT NULL,
    user_agent      VARCHAR(255) NULL,
    ip_address      VARCHAR(64) NULL,
    expires_at      DATETIME NOT NULL,
    created_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_sessions_user (user_id),
    INDEX idx_sessions_exp (expires_at),
    CONSTRAINT fk_sessions_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS company_settings (
    id                      TINYINT UNSIGNED PRIMARY KEY DEFAULT 1,
    company_name            VARCHAR(150) NOT NULL DEFAULT 'Stark Industries Pvt. Ltd.',
    default_annual_pl       DECIMAL(5,2) NOT NULL DEFAULT 15.00,
    fifth_saturday_working  TINYINT(1) NOT NULL DEFAULT 1,
    prorata_new_joiners     TINYINT(1) NOT NULL DEFAULT 1,
    allow_half_day          TINYINT(1) NOT NULL DEFAULT 1,
    sandwich_rule           TINYINT(1) NOT NULL DEFAULT 0,
    carry_forward_cap       DECIMAL(5,2) NULL DEFAULT NULL COMMENT 'NULL = Unlimited carry-forward',
    current_active_year     SMALLINT UNSIGNED NOT NULL DEFAULT 2026,
    email_push_enabled      TINYINT(1) NOT NULL DEFAULT 1,
    smtp_host               VARCHAR(160) NULL,
    smtp_port               SMALLINT UNSIGNED NOT NULL DEFAULT 465,
    smtp_encryption         VARCHAR(10) NOT NULL DEFAULT 'ssl',
    smtp_username           VARCHAR(160) NULL,
    smtp_password           VARCHAR(255) NULL,
    smtp_from_email         VARCHAR(160) NULL,
    smtp_from_name          VARCHAR(120) NOT NULL DEFAULT 'Stark Industries Pvt. Ltd.',
    saturday_pause_active   TINYINT(1) NOT NULL DEFAULT 0 COMMENT '1 = Saturday Off is paused (Saturdays are working days for everyone)',
    saturday_pause_start    DATE NULL DEFAULT NULL,
    saturday_pause_end      DATE NULL DEFAULT NULL COMMENT 'NULL while active = paused indefinitely until resumed',
    fuel_rate_per_km        DECIMAL(6,2) NOT NULL DEFAULT 4.00 COMMENT '2-wheeler petrol/fuel allowance rate in INR per km',
    outstation_daily_rate   DECIMAL(8,2) NOT NULL DEFAULT 400.00 COMMENT 'Fixed daily allowance in INR for outstation work travel',
    updated_by              INT UNSIGNED NULL,
    updated_at              DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    CONSTRAINT fk_settings_user FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS holidays (
    id              INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    calendar_year   SMALLINT UNSIGNED NOT NULL,
    holiday_date    DATE NOT NULL UNIQUE,
    name            VARCHAR(120) NOT NULL,
    is_active       TINYINT(1) NOT NULL DEFAULT 1,
    created_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_holidays_year (calendar_year, is_active)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS leave_requests (
    id              INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    user_id         INT UNSIGNED NOT NULL,
    leave_type      ENUM('PL', 'CO', 'LOP') NOT NULL DEFAULT 'PL',
    start_date      DATE NOT NULL,
    end_date        DATE NOT NULL,
    start_session   ENUM('FULL', 'FIRST_HALF', 'SECOND_HALF') NOT NULL DEFAULT 'FULL',
    end_session     ENUM('FULL', 'FIRST_HALF', 'SECOND_HALF') NOT NULL DEFAULT 'FULL',
    total_days      DECIMAL(5,2) NOT NULL,
    day_breakdown   JSON NOT NULL COMMENT 'Day-by-day calculated schedule excluding off-Sats, Sundays, Holidays',
    reason          TEXT NOT NULL,
    status          ENUM('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED') NOT NULL DEFAULT 'PENDING',
    decided_by      INT UNSIGNED NULL COMMENT 'MUST be a DIRECTOR user_id',
    decision_remark TEXT NULL,
    decided_at      DATETIME NULL,
    cancelled_at    DATETIME NULL,
    created_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    INDEX idx_leave_user_status (user_id, status),
    INDEX idx_leave_dates (start_date, end_date, status),
    INDEX idx_leave_status (status, created_at),
    CONSTRAINT fk_leave_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    CONSTRAINT fk_leave_decider FOREIGN KEY (decided_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS extra_work_requests (
    id               INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    user_id          INT UNSIGNED NOT NULL,
    work_date        DATE NOT NULL,
    day_category     ENUM('SUNDAY', 'HOLIDAY', 'BATCH_OFF_SATURDAY', 'ADMIN_OVERRIDE') NOT NULL,
    credit_days      DECIMAL(4,2) NOT NULL DEFAULT 1.00 COMMENT '1.00 = Full Day, 0.50 = Half Day',
    project_or_event VARCHAR(150) NOT NULL,
    reason           TEXT NOT NULL,
    status           ENUM('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED') NOT NULL DEFAULT 'PENDING',
    decided_by       INT UNSIGNED NULL COMMENT 'DIRECTOR or ADMIN user_id',
    decision_remark  TEXT NULL,
    decided_at       DATETIME NULL,
    created_at       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    INDEX idx_extra_user_date (user_id, work_date),
    INDEX idx_extra_status (status, created_at),
    CONSTRAINT fk_extra_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    CONSTRAINT fk_extra_decider FOREIGN KEY (decided_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS settlements (
    id                INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    user_id           INT UNSIGNED NOT NULL,
    calendar_year     SMALLINT UNSIGNED NOT NULL,
    settlement_type   ENUM('MONETARY', 'COMP_OFF') NOT NULL,
    source_bucket     ENUM('EW', 'PL', 'CO') NOT NULL DEFAULT 'EW',
    days_settled      DECIMAL(5,2) NOT NULL,
    per_day_rate_inr  DECIMAL(10,2) NULL,
    amount_inr        DECIMAL(12,2) NULL,
    payroll_period    VARCHAR(60) NULL COMMENT 'e.g., Dec 2026 Payroll / F&F Settlement',
    payment_reference VARCHAR(120) NULL COMMENT 'UTR / Cheque / Voucher / Comp-Off Note',
    notes             TEXT NOT NULL,
    initiated_by      INT UNSIGNED NOT NULL,
    settled_at        DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_settlement_user_year (user_id, calendar_year),
    INDEX idx_settlement_type (settlement_type, settled_at),
    CONSTRAINT fk_settlement_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    CONSTRAINT fk_settlement_actor FOREIGN KEY (initiated_by) REFERENCES users(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS leave_ledger (
    id              BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    user_id         INT UNSIGNED NOT NULL,
    calendar_year   SMALLINT UNSIGNED NOT NULL,
    bucket          ENUM('PL', 'EW', 'CO', 'LOP') NOT NULL,
    tx_type         ENUM(
                        'OPENING_BALANCE',
                        'ANNUAL_GRANT',
                        'CARRY_FORWARD',
                        'LEAVE_DEBIT',
                        'LEAVE_REFUND',
                        'EXTRA_WORK_CREDIT',
                        'SETTLEMENT_MONETARY',
                        'SETTLEMENT_COMPOFF_OUT',
                        'SETTLEMENT_COMPOFF_IN',
                        'ADMIN_ADJUSTMENT'
                    ) NOT NULL,
    delta           DECIMAL(6,2) NOT NULL COMMENT 'Signed days change (+ credit, - debit)',
    reference_type  VARCHAR(40) NULL COMMENT 'LEAVE_REQUEST | EXTRA_WORK | SETTLEMENT | CARRY_FORWARD | ADMIN',
    reference_id    INT UNSIGNED NULL,
    idempotency_key VARCHAR(120) NULL UNIQUE COMMENT 'Prevents duplicate Jan 1 carry-forward or double grant',
    reason          TEXT NOT NULL,
    created_by      INT UNSIGNED NULL,
    created_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_ledger_user_bucket (user_id, bucket),
    INDEX idx_ledger_user_year (user_id, calendar_year),
    INDEX idx_ledger_ref (reference_type, reference_id),
    CONSTRAINT fk_ledger_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    CONSTRAINT fk_ledger_actor FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS notifications (
    id              BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    user_id         INT UNSIGNED NOT NULL,
    event_type      VARCHAR(60) NOT NULL,
    title           VARCHAR(160) NOT NULL,
    body            TEXT NOT NULL,
    action_url      VARCHAR(200) NULL DEFAULT '#/dashboard',
    is_read         TINYINT(1) NOT NULL DEFAULT 0,
    email_sent      TINYINT(1) NOT NULL DEFAULT 0,
    push_sent       TINYINT(1) NOT NULL DEFAULT 0,
    created_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_notif_user_read (user_id, is_read, created_at),
    CONSTRAINT fk_notif_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS push_subscriptions (
    id              INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    user_id         INT UNSIGNED NOT NULL,
    endpoint        VARCHAR(512) NOT NULL,
    endpoint_hash   CHAR(64) NOT NULL UNIQUE,
    p256dh          VARCHAR(255) NOT NULL,
    auth            VARCHAR(255) NOT NULL,
    user_agent      VARCHAR(255) NULL,
    created_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_push_user (user_id),
    CONSTRAINT fk_push_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS audit_logs (
    id              BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    actor_id        INT UNSIGNED NULL,
    action          VARCHAR(80) NOT NULL,
    entity_type     VARCHAR(50) NOT NULL,
    entity_id       VARCHAR(64) NULL,
    before_state    JSON NULL,
    after_state     JSON NULL,
    reason          TEXT NULL,
    ip_address      VARCHAR(64) NULL,
    created_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_audit_created (created_at),
    INDEX idx_audit_entity (entity_type, entity_id),
    CONSTRAINT fk_audit_actor FOREIGN KEY (actor_id) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS carry_forward_runs (
    id               INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    from_year        SMALLINT UNSIGNED NOT NULL,
    to_year          SMALLINT UNSIGNED NOT NULL UNIQUE,
    users_processed  INT UNSIGNED NOT NULL DEFAULT 0,
    total_pl_carried DECIMAL(8,2) NOT NULL DEFAULT 0.00,
    total_co_carried DECIMAL(8,2) NOT NULL DEFAULT 0.00,
    annual_pl_granted DECIMAL(8,2) NOT NULL DEFAULT 0.00,
    triggered_by     ENUM('CRON', 'ADMIN') NOT NULL DEFAULT 'CRON',
    actor_id         INT UNSIGNED NULL,
    executed_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_cf_actor FOREIGN KEY (actor_id) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS announcements (
    id              INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    ref_no          VARCHAR(40) NOT NULL UNIQUE COMMENT 'e.g., SI/CIR/2026/001',
    category        ENUM('NOTICE', 'CIRCULAR', 'POLICY', 'HOLIDAY', 'EVENT') NOT NULL DEFAULT 'NOTICE',
    title           VARCHAR(200) NOT NULL,
    body            TEXT NOT NULL,
    audience_type   ENUM('ALL', 'DEPARTMENT', 'PERSON', 'BATCH') NOT NULL DEFAULT 'ALL',
    audience_value  VARCHAR(100) NULL COMMENT 'NULL for ALL, dept name for DEPARTMENT, user_id for PERSON, BATCH_A/BATCH_B for BATCH',
    signatory_name  VARCHAR(120) NOT NULL,
    signatory_title VARCHAR(120) NOT NULL,
    created_by      INT UNSIGNED NULL,
    created_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    INDEX idx_ann_created (created_at),
    CONSTRAINT fk_ann_creator FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS email_logs (
    id              BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    template_kind   ENUM('PERSONAL', 'LETTERHEAD') NOT NULL DEFAULT 'PERSONAL',
    to_email        VARCHAR(160) NOT NULL,
    to_name         VARCHAR(160) NULL,
    recipient_label VARCHAR(180) NULL COMMENT 'Attn individual name (for shared team emails) or Common Team label',
    subject         VARCHAR(240) NOT NULL,
    rendered_html   MEDIUMTEXT NOT NULL,
    status          ENUM('SENT', 'QUEUED_PREVIEW', 'FAILED') NOT NULL DEFAULT 'SENT',
    event_type      VARCHAR(60) NULL,
    created_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_email_created (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS org_departments (
    id             INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    entity_key     VARCHAR(40) NOT NULL COMMENT 'Stable logical key across SCD Type 2 versions (e.g. DEPT-001)',
    name           VARCHAR(80) NOT NULL,
    effective_from DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    effective_to   DATETIME NULL DEFAULT NULL,
    is_current     TINYINT(1) NOT NULL DEFAULT 1,
    is_retired     TINYINT(1) NOT NULL DEFAULT 0,
    changed_by     INT UNSIGNED NULL,
    change_note    VARCHAR(255) NULL,
    created_at     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_dept_current (is_current, is_retired, name),
    INDEX idx_dept_key (entity_key, effective_from),
    CONSTRAINT fk_dept_actor FOREIGN KEY (changed_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS org_designations (
    id             INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    entity_key     VARCHAR(40) NOT NULL COMMENT 'Stable logical key across SCD Type 2 versions (e.g. DESIG-001)',
    name           VARCHAR(80) NOT NULL,
    effective_from DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    effective_to   DATETIME NULL DEFAULT NULL,
    is_current     TINYINT(1) NOT NULL DEFAULT 1,
    is_retired     TINYINT(1) NOT NULL DEFAULT 0,
    changed_by     INT UNSIGNED NULL,
    change_note    VARCHAR(255) NULL,
    created_at     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_desig_current (is_current, is_retired, name),
    INDEX idx_desig_key (entity_key, effective_from),
    CONSTRAINT fk_desig_actor FOREIGN KEY (changed_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS employee_scd_history (
    id                BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    user_id           INT UNSIGNED NOT NULL,
    department        VARCHAR(80) NOT NULL DEFAULT '',
    designation       VARCHAR(80) NULL,
    reporting_manager VARCHAR(120) NULL,
    saturday_batch    ENUM('BATCH_A', 'BATCH_B', 'ALL_OFF', 'ALL_WORK') NOT NULL DEFAULT 'BATCH_A',
    employment_type   ENUM('FULL_TIME', 'PROBATION', 'CONTRACT', 'INTERN') NOT NULL DEFAULT 'FULL_TIME',
    is_active         TINYINT(1) NOT NULL DEFAULT 1,
    effective_from    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    effective_to      DATETIME NULL DEFAULT NULL,
    is_current        TINYINT(1) NOT NULL DEFAULT 1,
    changed_by        INT UNSIGNED NULL,
    change_note       VARCHAR(255) NULL,
    INDEX idx_emp_scd_user (user_id, is_current, effective_from),
    CONSTRAINT fk_emp_scd_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    CONSTRAINT fk_emp_scd_actor FOREIGN KEY (changed_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS company_settings_history (
    id                     BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    default_annual_pl      DECIMAL(5,2) NOT NULL,
    fifth_saturday_working TINYINT(1) NOT NULL,
    prorata_new_joiners    TINYINT(1) NOT NULL,
    carry_forward_cap      DECIMAL(5,2) NULL,
    saturday_pause_active  TINYINT(1) NOT NULL DEFAULT 0,
    saturday_pause_start   DATE NULL,
    saturday_pause_end     DATE NULL,
    fuel_rate_per_km       DECIMAL(6,2) NOT NULL DEFAULT 4.00,
    outstation_daily_rate  DECIMAL(8,2) NOT NULL DEFAULT 400.00,
    effective_from         DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    effective_to           DATETIME NULL DEFAULT NULL,
    is_current             TINYINT(1) NOT NULL DEFAULT 1,
    changed_by             INT UNSIGNED NULL,
    change_note            VARCHAR(255) NULL,
    INDEX idx_settings_scd_cur (is_current, effective_from),
    CONSTRAINT fk_settings_scd_actor FOREIGN KEY (changed_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS travel_logs (
    id              INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    user_id         INT UNSIGNED NOT NULL,
    travel_date     DATE NOT NULL,
    from_location   VARCHAR(160) NOT NULL,
    to_location     VARCHAR(160) NOT NULL,
    is_round_trip   TINYINT(1) NOT NULL DEFAULT 0,
    one_way_km      DECIMAL(7,2) NOT NULL COMMENT 'Distance entered before round-trip multiplier',
    distance_km     DECIMAL(7,2) NOT NULL COMMENT 'Effective total km (one_way_km * 2 if round trip)',
    rate_per_km     DECIMAL(6,2) NOT NULL DEFAULT 4.00 COMMENT 'Snapshot of active policy fuel_rate_per_km at log time',
    amount_inr      DECIMAL(10,2) NOT NULL COMMENT 'Calculated amount = distance_km * rate_per_km',
    reason          VARCHAR(240) NOT NULL,
    remarks         TEXT NULL,
    logged_at       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT 'Auto-stamped server log timestamp (IST)',
    created_by      INT UNSIGNED NULL,
    updated_by      INT UNSIGNED NULL,
    updated_at      DATETIME NULL DEFAULT NULL,
    deleted_at      DATETIME NULL DEFAULT NULL,
    deleted_by      INT UNSIGNED NULL,
    INDEX idx_travel_user_date (user_id, travel_date, deleted_at),
    INDEX idx_travel_date (travel_date, deleted_at),
    CONSTRAINT fk_travel_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    CONSTRAINT fk_travel_creator FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL,
    CONSTRAINT fk_travel_updater FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE SET NULL,
    CONSTRAINT fk_travel_deleter FOREIGN KEY (deleted_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS travel_saved_routes (
    id              INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    user_id         INT UNSIGNED NOT NULL,
    label           VARCHAR(120) NOT NULL,
    from_location   VARCHAR(160) NOT NULL,
    to_location     VARCHAR(160) NOT NULL,
    default_km      DECIMAL(7,2) NOT NULL,
    default_reason  VARCHAR(240) NULL,
    is_round_trip   TINYINT(1) NOT NULL DEFAULT 0,
    created_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_travel_routes_user (user_id, created_at),
    CONSTRAINT fk_travel_routes_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS outstation_logs (
    id              INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    user_id         INT UNSIGNED NOT NULL,
    start_date      DATE NOT NULL,
    end_date        DATE NOT NULL,
    days_count      SMALLINT UNSIGNED NOT NULL DEFAULT 1,
    daily_rate      DECIMAL(8,2) NOT NULL DEFAULT 400.00 COMMENT 'Snapshot of active policy outstation_daily_rate at log time',
    amount_inr      DECIMAL(10,2) NOT NULL COMMENT 'Calculated amount = days_count * daily_rate',
    project_reason  VARCHAR(240) NOT NULL,
    location        VARCHAR(160) NOT NULL,
    remarks         TEXT NULL,
    logged_at       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT 'Auto-stamped server log timestamp (IST)',
    created_by      INT UNSIGNED NULL,
    updated_by      INT UNSIGNED NULL,
    updated_at      DATETIME NULL DEFAULT NULL,
    deleted_at      DATETIME NULL DEFAULT NULL,
    deleted_by      INT UNSIGNED NULL,
    INDEX idx_outstation_user_dates (user_id, start_date, end_date, deleted_at),
    INDEX idx_outstation_dates (start_date, end_date, deleted_at),
    CONSTRAINT fk_outstation_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    CONSTRAINT fk_outstation_creator FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL,
    CONSTRAINT fk_outstation_updater FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE SET NULL,
    CONSTRAINT fk_outstation_deleter FOREIGN KEY (deleted_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Connected Stark Apps & Per-Employee Access Matrix (e.g., StarkQuote & future apps)
CREATE TABLE IF NOT EXISTS ornate_apps (
    id              INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    app_key         VARCHAR(48) NOT NULL UNIQUE COMMENT 'URL-safe slug e.g. quotestation',
    name            VARCHAR(100) NOT NULL,
    description     VARCHAR(255) NULL,
    app_url         VARCHAR(500) NULL COMMENT 'Relative (/quotes/) or full https:// URL',
    accent_color    VARCHAR(16) NOT NULL DEFAULT '#FBBA00',
    is_active       TINYINT(1) NOT NULL DEFAULT 1,
    created_by      INT UNSIGNED NULL,
    created_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    CONSTRAINT fk_apps_creator FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS user_app_access (
    id              INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    app_id          INT UNSIGNED NOT NULL,
    user_id         INT UNSIGNED NOT NULL,
    access_role     VARCHAR(40) NOT NULL DEFAULT 'USER' COMMENT 'USER | MANAGER | ADMIN',
    granted_by      INT UNSIGNED NULL,
    granted_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY uq_user_app (app_id, user_id),
    INDEX idx_app_access_user (user_id),
    CONSTRAINT fk_app_access_app FOREIGN KEY (app_id) REFERENCES ornate_apps(id) ON DELETE CASCADE,
    CONSTRAINT fk_app_access_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    CONSTRAINT fk_app_access_granter FOREIGN KEY (granted_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
