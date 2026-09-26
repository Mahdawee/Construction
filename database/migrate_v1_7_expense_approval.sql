-- =====================================================================
-- Migration: گردش تائید/رد/چک مجدد مصارف (فقط در صلاحیت سوپر ادمین)
-- =====================================================================
-- این اسکریپت را فقط یک‌بار روی دیتابیس فعلی (تولیدی) خود اجرا نمائید،
-- بلافاصله پس از استقرار فایل‌های برنامه (نسخه ۱.۷).
-- ** قبل از اجرا حتماً از دیتابیس خود یک نسخه پشتیبان (Backup/Export) بگیرید. **
--
-- این اسکریپت چه کاری انجام می‌دهد:
--   ۱) ستون‌های approval_status ('pending'|'approved'|'rejected'|'recheck')،
--      approved_by، approved_at و approval_notes را به جدول expenses اضافه می‌کند.
--   ۲) در صورتی که این ستون‌ها برای اولین‌بار اضافه شوند، تمام مصارف موجود (قبل از
--      این ارتقا) را به صورت خودکار «تائیدشده» علامت می‌زند تا مجموع مصارف و
--      راپورهای قبلی دچار اختلال نشوند. از این پس، فقط مصارف جدید (که از طریق
--      نسخهٔ جدید برنامه ثبت می‌شوند) به‌صورت پیش‌فرض «در انتظار تائید» خواهند بود
--      و فقط سوپر ادمین می‌تواند آن‌ها را تائید/رد/درخواست چک مجدد نماید.
--
-- اجرای دوبارهٔ این اسکریپت بی‌خطر است (Idempotent) — در اجراهای بعدی، مرحلهٔ
-- تائید خودکار مصارف قبلی دوباره تکرار نمی‌شود تا مصارف واقعاً در انتظار تائید
-- (ثبت‌شده پس از اولین اجرا) به اشتباه تائید نشوند.
-- =====================================================================

SET NAMES utf8mb4;

-- بررسی این‌که آیا این ستون‌ها از قبل وجود دارند یا این اولین اجراست
SET @already_had_column = (
    SELECT COUNT(*) FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'expenses' AND COLUMN_NAME = 'approval_status'
);

ALTER TABLE expenses ADD COLUMN IF NOT EXISTS approval_status ENUM('pending','approved','rejected','recheck') NOT NULL DEFAULT 'pending';
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS approved_by INT DEFAULT NULL;
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS approved_at DATETIME DEFAULT NULL;
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS approval_notes TEXT DEFAULT NULL;

-- افزودن کلید خارجی approved_by (در صورت نبود)
SET @fk_exists = (
    SELECT COUNT(*) FROM information_schema.KEY_COLUMN_USAGE
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'expenses'
      AND COLUMN_NAME = 'approved_by' AND REFERENCED_TABLE_NAME = 'users'
);
SET @sql_fk = IF(@fk_exists = 0,
    'ALTER TABLE expenses ADD CONSTRAINT fk_expenses_approved_by FOREIGN KEY (approved_by) REFERENCES users(id) ON DELETE SET NULL',
    'SELECT 1'
);
PREPARE stmt_fk FROM @sql_fk;
EXECUTE stmt_fk;
DEALLOCATE PREPARE stmt_fk;

-- Backfill: فقط در اولین اجرا، تمام مصارف موجود را «تائیدشده» علامت بزن
SET @sql_backfill = IF(@already_had_column = 0,
    'UPDATE expenses SET approval_status = ''approved'', approved_at = COALESCE(approved_at, NOW()) WHERE approval_status = ''pending''',
    'SELECT ''این ستون‌ها از قبل وجود داشتند؛ برای جلوگیری از تائید نادرست مصارف واقعاً در انتظار، Backfill دوباره اجرا نشد.'' AS note'
);
PREPARE stmt_bf FROM @sql_backfill;
EXECUTE stmt_bf;
DEALLOCATE PREPARE stmt_bf;

-- =====================================================================
-- بررسی نتیجه پس از اجرا (اختیاری):
-- =====================================================================
SELECT approval_status, COUNT(*) AS count FROM expenses GROUP BY approval_status;
