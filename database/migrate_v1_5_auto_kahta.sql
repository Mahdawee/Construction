-- =====================================================================
-- Migration: پیوند خودکار کهاته برای مشتریان، کارمندان و قراردادی‌ها
-- =====================================================================
-- این اسکریپت را فقط یک‌بار روی دیتابیس فعلی (تولیدی) خود اجرا نمائید.
-- ** قبل از اجرا حتماً از دیتابیس خود یک نسخه پشتیبان (Backup/Export) بگیرید. **
--
-- این اسکریپت چه کاری انجام می‌دهد:
--   ۱) نوع کهاتهٔ جدید «مشتریان» (کد U) را اضافه می‌کند.
--   ۲) ستون kahta_account_id را به جدول customers اضافه می‌کند تا هر مشتری بتواند
--      به یک حساب کهاته (نوع مشتریان) متصل شود.
--
-- پس از اجرای این اسکریپت، فایل‌های برنامه (customers/form.php، employees/form.php،
-- contracts/form.php) به‌روزرسانی شده‌اند تا از این پس به‌صورت خودکار کهاته بسازند.
--
-- برای ساخت کهاته برای مشتریان/کارمندان موجود که هنوز کهاته ندارند (Backfill)،
-- پس از اجرای این اسکریپت باید فایل database/migrate_v1_5_backfill.php را
-- یک‌بار در مرورگر (با ورود به عنوان super_admin) باز نمائید.
--
-- اجرای دوبارهٔ این اسکریپت بی‌خطر است (Idempotent).
-- =====================================================================

SET NAMES utf8mb4;

-- ۱) افزودن نوع کهاتهٔ «مشتریان»
INSERT IGNORE INTO kahta_types (code, name_fa, description)
VALUES ('U', 'مشتریان', 'کود مشتریان: U1 - U100 (ایجاد خودکار به همراه هر مشتری)');

-- ۲) افزودن ستون kahta_account_id به جدول customers (در صورت نبود)
ALTER TABLE customers ADD COLUMN IF NOT EXISTS kahta_account_id INT DEFAULT NULL;

-- افزودن کلید خارجی (در صورتی که از قبل وجود نداشته باشد)
SET @fk_exists = (
    SELECT COUNT(*) FROM information_schema.KEY_COLUMN_USAGE
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'customers'
      AND COLUMN_NAME = 'kahta_account_id' AND REFERENCED_TABLE_NAME = 'kahta_accounts'
);
SET @sql_fk = IF(@fk_exists = 0,
    'ALTER TABLE customers ADD CONSTRAINT fk_customers_kahta FOREIGN KEY (kahta_account_id) REFERENCES kahta_accounts(id) ON DELETE SET NULL',
    'SELECT 1'
);
PREPARE stmt_fk FROM @sql_fk;
EXECUTE stmt_fk;
DEALLOCATE PREPARE stmt_fk;

-- =====================================================================
-- بررسی نتیجه پس از اجرا (اختیاری):
-- =====================================================================
SELECT code, name_fa FROM kahta_types ORDER BY id;
