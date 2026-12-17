-- ============================================================================
-- AvengersAssemble — StarkQuote Master Access Control Columns (MySQL 5.7+ Idempotent)
-- Adds `qs_role` and `qs_can_view_costs` to TeamSync's `users` table.
-- ============================================================================

SET @col1 := (
    SELECT COUNT(*)
    FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE()
      AND TABLE_NAME = 'users'
      AND COLUMN_NAME = 'qs_role'
);
SET @sql1 := IF(
    @col1 = 0,
    "ALTER TABLE users ADD COLUMN qs_role ENUM('NONE', 'VIEWER', 'GIFTING_TEAM', 'DIRECTOR') NOT NULL DEFAULT 'NONE' AFTER can_post_notices",
    'SELECT 1'
);
PREPARE stmt1 FROM @sql1;
EXECUTE stmt1;
DEALLOCATE PREPARE stmt1;

SET @col2 := (
    SELECT COUNT(*)
    FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE()
      AND TABLE_NAME = 'users'
      AND COLUMN_NAME = 'qs_can_view_costs'
);
SET @sql2 := IF(
    @col2 = 0,
    'ALTER TABLE users ADD COLUMN qs_can_view_costs TINYINT(1) NOT NULL DEFAULT 0 AFTER qs_role',
    'SELECT 1'
);
PREPARE stmt2 FROM @sql2;
EXECUTE stmt2;
DEALLOCATE PREPARE stmt2;
