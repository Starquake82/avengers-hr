-- ============================================================================
-- AvengersAssemble Migration — 2-Wheeler Travel & Fuel Expense Log
-- Target: v1.0.0-alpha.5 (Safe incremental migration for live MySQL DB)
-- ============================================================================

SET NAMES utf8mb4;
SET time_zone = '+05:30';

ALTER TABLE company_settings
    ADD COLUMN IF NOT EXISTS fuel_rate_per_km DECIMAL(6,2) NOT NULL DEFAULT 4.00
    COMMENT '2-wheeler petrol/fuel allowance rate in INR per km'
    AFTER saturday_pause_end;

ALTER TABLE company_settings_history
    ADD COLUMN IF NOT EXISTS fuel_rate_per_km DECIMAL(6,2) NOT NULL DEFAULT 4.00
    AFTER saturday_pause_end;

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
