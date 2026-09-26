-- =====================================================================
-- Migration: بازگشت از «اتصال خودکار اجورهٔ انتقال به مصارف» + افزودن نرخ تبدیل ارز
-- =====================================================================
-- این اسکریپت را فقط یک‌بار روی دیتابیس فعلی (تولیدی) خود اجرا نمائید.
-- ** قبل از اجرا حتماً از دیتابیس خود یک نسخه پشتیبان (Backup/Export) بگیرید. **
--
-- زمینه: در یک بروزرسانی قبلی، فیلدهای «مبلغ جمع صرافی / واحد پولی ۲» در رسید پول
-- به اشتباه به عنوان «کمیشن صرافی» تفسیر شده بود و به‌صورت خودکار یک مصرف مرتبط
-- (از طریق ستون expenses.source_receipt_id) ایجاد می‌کرد. اکنون مشخص شده که این بخش
-- در واقع برای «تبدیل ارز» (مثلاً تبدیل مبلغ پروژه از یک واحد پولی به واحد پولی دیگر)
-- بوده است، نه یک هزینهٔ جداگانه.
--
-- این اسکریپت چه کاری انجام می‌دهد:
--   ۱) ستون exchange_rate را به جدول money_receipts اضافه می‌کند (نرخ تبدیل ارز).
--   ۲) کلید خارجی و ایندکس یکتای مربوط به source_receipt_id را از جدول expenses حذف می‌کند.
--   ۳) ستون source_receipt_id را از جدول expenses حذف می‌کند.
--      توجه: مصارفی که پیش از این به‌صورت خودکار از رسیدها ساخته شده بودند (در صورت
--      اجرای migrate قبلی) حذف نمی‌شوند و صرفاً پیوند خودکارشان با رسید قطع می‌شود؛
--      از این پس مانند یک مصرف عادی قابل ویرایش/حذف هستند.
--
-- اجرای دوبارهٔ این اسکریپت بی‌خطر است (Idempotent).
-- =====================================================================

SET NAMES utf8mb4;

-- ۱) افزودن ستون exchange_rate به جدول money_receipts (در صورت نبود)
ALTER TABLE money_receipts ADD COLUMN IF NOT EXISTS exchange_rate DECIMAL(18,4) DEFAULT NULL;

-- ۲.الف) حذف کلید خارجی source_receipt_id از جدول expenses (در صورت وجود)
SET @fk_name = (
    SELECT CONSTRAINT_NAME FROM information_schema.KEY_COLUMN_USAGE
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'expenses'
      AND COLUMN_NAME = 'source_receipt_id' AND REFERENCED_TABLE_NAME = 'money_receipts'
    LIMIT 1
);
SET @sql_drop_fk = IF(@fk_name IS NOT NULL,
    CONCAT('ALTER TABLE expenses DROP FOREIGN KEY ', @fk_name),
    'SELECT 1'
);
PREPARE stmt_drop_fk FROM @sql_drop_fk;
EXECUTE stmt_drop_fk;
DEALLOCATE PREPARE stmt_drop_fk;

-- ۲.ب) حذف ایندکس یکتای uniq_source_receipt (در صورت وجود)
SET @uk_exists = (
    SELECT COUNT(*) FROM information_schema.STATISTICS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'expenses' AND INDEX_NAME = 'uniq_source_receipt'
);
SET @sql_drop_uk = IF(@uk_exists > 0,
    'ALTER TABLE expenses DROP INDEX uniq_source_receipt',
    'SELECT 1'
);
PREPARE stmt_drop_uk FROM @sql_drop_uk;
EXECUTE stmt_drop_uk;
DEALLOCATE PREPARE stmt_drop_uk;

-- ۳) حذف ستون source_receipt_id از جدول expenses (در صورت وجود)
ALTER TABLE expenses DROP COLUMN IF EXISTS source_receipt_id;

-- =====================================================================
-- بررسی نتیجه پس از اجرا (اختیاری):
-- =====================================================================
SELECT COUNT(*) AS money_receipts_with_exchange_rate FROM money_receipts WHERE exchange_rate IS NOT NULL;
SELECT COUNT(*) AS total_expenses FROM expenses;
