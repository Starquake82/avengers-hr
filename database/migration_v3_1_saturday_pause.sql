-- ============================================================================
-- Migration v3.1 — Saturday Off Pause (run once on existing databases)
-- MariaDB 10.0+ supports IF NOT EXISTS; on MySQL 8 remove the "IF NOT EXISTS" keywords.
-- ============================================================================
ALTER TABLE company_settings
    ADD COLUMN IF NOT EXISTS saturday_pause_active TINYINT(1) NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS saturday_pause_start  DATE NULL DEFAULT NULL,
    ADD COLUMN IF NOT EXISTS saturday_pause_end    DATE NULL DEFAULT NULL;
