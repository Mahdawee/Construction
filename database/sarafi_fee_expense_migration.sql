-- =====================================================================
-- Migration: اتصال خودکار «اجورهٔ انتقال (کمیشن صرافی)» رسیدهای پول به مصارف پروژه
-- =====================================================================
-- این اسکریپت را فقط یک‌بار روی دیتابیس فعلی (تولیدی) خود اجرا نمائید.
-- ** قبل از اجرا حتماً از دیتابیس خود یک نسخه پشتیبان (Backup/Export) بگیرید. **
--
-- این اسکریپت چه کاری انجام می‌دهد:
--   ۱) یک ستون جدید source_receipt_id به جدول expenses اضافه می‌کند تا هر مصرف بتواند به
--      رسید پولی که آن را ایجاد کرده متصل شود (حداکثر یک مصرف خودکار برای هر رسید).
--   ۲) کتگوری «مصارف صرافی و بانکی» را در صورت نبود می‌سازد.
--   ۳) برای تمام رسیدهای پول موجود که از قبل مبلغی در فیلد «اجورهٔ انتقال» (amount_sarafi_total)
--      داشته‌اند، یک رکورد مصرف متناظر می‌سازد (در صورتی که قبلاً ساخته نشده باشد).
--
-- پس از اجرای این اسکریپت، به‌روزرسانی فایل‌های برنامه (receipts/form.php و ...) لازم است
-- تا از این پس، ثبت/ویرایش اجورهٔ انتقال در هر رسید به‌صورت خودکار مصرف مرتبط را نیز
-- ایجاد/به‌روزرسانی/حذف کند.
--
-- اجرای دوبارهٔ این اسکریپت بی‌خطر است (Idempotent).
-- =====================================================================

SET NAMES utf8mb4;

-- ۱) افزودن ستون source_receipt_id به جدول expenses (در صورت نبود)
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS source_receipt_id INT DEFAULT NULL;
ALTER TABLE expenses ADD UNIQUE KEY IF NOT EXISTS uniq_source_receipt (source_receipt_id);

-- ۲) اطمینان از وجود کتگوری «مصارف صرافی و بانکی»
INSERT IGNORE INTO expense_categories (name_fa) VALUES ('مصارف صرافی و بانکی');
SET @sarafi_cat_id = (SELECT id FROM expense_categories WHERE name_fa = 'مصارف صرافی و بانکی' LIMIT 1);

-- ۳) ایجاد مصرف برای رسیدهایی که اجورهٔ انتقال دارند ولی هنوز مصرف مرتبط ندارند
INSERT INTO expenses (project_id, voucher_no, expense_date, expense_date_shamsi, details, category_id,
                       amount, currency_id, notes, created_by, source_receipt_id)
SELECT
    mr.project_id,
    mr.receipt_no,
    mr.receipt_date,
    mr.receipt_date_shamsi,
    CONCAT('اجورهٔ انتقال پول (کمیشن صرافی) - رسید شماره ', COALESCE(NULLIF(mr.receipt_no, ''), mr.id)),
    @sarafi_cat_id,
    mr.amount_sarafi_total,
    mr.currency2_id,
    CONCAT('این مصرف به صورت خودکار از رسید پول شماره ', COALESCE(NULLIF(mr.receipt_no, ''), mr.id), ' ایجاد شده است؛ ویرایش یا حذف آن فقط از طریق همان رسید ممکن است.'),
    mr.created_by,
    mr.id
FROM money_receipts mr
WHERE mr.amount_sarafi_total > 0
  AND mr.currency2_id IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM expenses ex WHERE ex.source_receipt_id = mr.id);

-- =====================================================================
-- بررسی نتیجه پس از اجرا (اختیاری):
-- =====================================================================
SELECT COUNT(*) AS total_linked_expenses FROM expenses WHERE source_receipt_id IS NOT NULL;
