-- ============================================================================
-- Migration v3.4: SCD Type 2 Versioning for Org Catalog, Employee History,
-- and Company Policy Settings
-- ============================================================================

SET NAMES utf8mb4;
SET time_zone = '+05:30';

ALTER TABLE users
    ADD COLUMN IF NOT EXISTS manager_id INT UNSIGNED NULL AFTER employment_type,
    ADD COLUMN IF NOT EXISTS office_phone VARCHAR(20) NULL AFTER alt_phone;

ALTER TABLE announcements
    ADD COLUMN IF NOT EXISTS updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP AFTER created_at;

ALTER TABLE org_departments
    ADD COLUMN IF NOT EXISTS entity_key VARCHAR(40) NOT NULL DEFAULT '' AFTER id,
    ADD COLUMN IF NOT EXISTS effective_from DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP AFTER name,
    ADD COLUMN IF NOT EXISTS effective_to DATETIME NULL DEFAULT NULL AFTER effective_from,
    ADD COLUMN IF NOT EXISTS is_current TINYINT(1) NOT NULL DEFAULT 1 AFTER effective_to,
    ADD COLUMN IF NOT EXISTS is_retired TINYINT(1) NOT NULL DEFAULT 0 AFTER is_current,
    ADD COLUMN IF NOT EXISTS changed_by INT UNSIGNED NULL AFTER is_retired,
    ADD COLUMN IF NOT EXISTS change_note VARCHAR(255) NULL AFTER changed_by;

UPDATE org_departments SET entity_key = CONCAT('DEPT-', LPAD(id, 3, '0')) WHERE entity_key = '';

ALTER TABLE org_designations
    ADD COLUMN IF NOT EXISTS entity_key VARCHAR(40) NOT NULL DEFAULT '' AFTER id,
    ADD COLUMN IF NOT EXISTS effective_from DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP AFTER name,
    ADD COLUMN IF NOT EXISTS effective_to DATETIME NULL DEFAULT NULL AFTER effective_from,
    ADD COLUMN IF NOT EXISTS is_current TINYINT(1) NOT NULL DEFAULT 1 AFTER effective_to,
    ADD COLUMN IF NOT EXISTS is_retired TINYINT(1) NOT NULL DEFAULT 0 AFTER is_current,
    ADD COLUMN IF NOT EXISTS changed_by INT UNSIGNED NULL AFTER is_retired,
    ADD COLUMN IF NOT EXISTS change_note VARCHAR(255) NULL AFTER changed_by;

UPDATE org_designations SET entity_key = CONCAT('DESIG-', LPAD(id, 3, '0')) WHERE entity_key = '';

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
    effective_from         DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    effective_to           DATETIME NULL DEFAULT NULL,
    is_current             TINYINT(1) NOT NULL DEFAULT 1,
    changed_by             INT UNSIGNED NULL,
    change_note            VARCHAR(255) NULL,
    INDEX idx_settings_scd_cur (is_current, effective_from),
    CONSTRAINT fk_settings_scd_actor FOREIGN KEY (changed_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
