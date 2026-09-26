-- =====================================================================
-- Migration: نوعیت کرایه (روزانه/ماهانه) ماشین‌آلات + محاسبهٔ خودکار مبلغ کرایه در قراردادها
-- =====================================================================
-- این اسکریپت را فقط یک‌بار روی دیتابیس فعلی (تولیدی) خود اجرا نمائید.
-- ** قبل از اجرا حتماً از دیتابیس خود یک نسخه پشتیبان (Backup/Export) بگیرید. **
--
-- این اسکریپت چه کاری انجام می‌دهد:
--   ۱) به جدول machinery ستون‌های rental_type (روزانه/ماهانه پیش‌فرض «روزانه») و
--      monthly_rate را اضافه می‌کند.
--   ۲) به جدول اتصال contract_machinery ستون‌های لازم برای ثبت تاریخ شروع/ختم
--      استفاده از هر ماشین در یک قرارداد و محاسبهٔ خودکار مبلغ کرایه را اضافه می‌کند.
--
-- اجرای دوبارهٔ این اسکریپت بی‌خطر است (Idempotent).
-- =====================================================================

SET NAMES utf8mb4;

ALTER TABLE machinery ADD COLUMN IF NOT EXISTS rental_type ENUM('daily','monthly') NOT NULL DEFAULT 'daily' AFTER owner_name;
ALTER TABLE machinery ADD COLUMN IF NOT EXISTS monthly_rate DECIMAL(18,2) DEFAULT NULL AFTER daily_rate;

ALTER TABLE contract_machinery ADD COLUMN IF NOT EXISTS rental_type ENUM('daily','monthly') DEFAULT NULL;
ALTER TABLE contract_machinery ADD COLUMN IF NOT EXISTS rate_used DECIMAL(18,2) DEFAULT NULL;
ALTER TABLE contract_machinery ADD COLUMN IF NOT EXISTS start_date DATE DEFAULT NULL;
ALTER TABLE contract_machinery ADD COLUMN IF NOT EXISTS end_date DATE DEFAULT NULL;
ALTER TABLE contract_machinery ADD COLUMN IF NOT EXISTS duration_units INT DEFAULT NULL;
ALTER TABLE contract_machinery ADD COLUMN IF NOT EXISTS computed_total DECIMAL(18,2) DEFAULT NULL;
ALTER TABLE contract_machinery ADD COLUMN IF NOT EXISTS currency_id INT DEFAULT NULL;

-- افزودن کلید خارجی currency_id در صورت نبود
SET @fk_exists = (
    SELECT COUNT(*) FROM information_schema.KEY_COLUMN_USAGE
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'contract_machinery'
      AND COLUMN_NAME = 'currency_id' AND REFERENCED_TABLE_NAME = 'currencies'
);
SET @sql_fk = IF(@fk_exists = 0,
    'ALTER TABLE contract_machinery ADD CONSTRAINT fk_cm_currency FOREIGN KEY (currency_id) REFERENCES currencies(id)',
    'SELECT 1'
);
PREPARE stmt_fk FROM @sql_fk;
EXECUTE stmt_fk;
DEALLOCATE PREPARE stmt_fk;

SELECT 'ستون‌های نوعیت کرایه و محاسبهٔ خودکار با موفقیت اضافه شدند.' AS result;
