-- ---------------------------------------------------------------------------
-- حذف دیتای نمونه (نسخه ۲.۲)
-- ---------------------------------------------------------------------------
-- این فایل فقط رکوردهایی را پاک می‌کند که فایل database/sample_data.sql ساخته بود،
-- یعنی رکوردهایی با شناسهٔ ۹۰۰۰ به بالا. داده‌های واقعی شما (شناسه‌های کوچک‌تر از ۹۰۰۰)
-- هیچ آسیبی نمی‌بینند.
--
-- روش اجرا: phpMyAdmin > دیتابیس construction_company_system > Import > این فایل > Go
-- ---------------------------------------------------------------------------

SET NAMES utf8mb4;

-- ترتیب حذف از «فرزند» به «والد» است تا کلیدهای خارجی خطا ندهند.
DELETE FROM material_purchases     WHERE id >= 9000;
DELETE FROM materials              WHERE id >= 9000;

DELETE FROM payrolls               WHERE id >= 9000;
DELETE FROM employee_attendance    WHERE id >= 9000;
DELETE FROM employee_leaves        WHERE id >= 9000;
DELETE FROM employees              WHERE id >= 9000;

DELETE FROM machinery_logs         WHERE id >= 9000;
DELETE FROM contract_machinery     WHERE id >= 9000;
DELETE FROM machinery              WHERE id >= 9000;

DELETE FROM contractor_settlements WHERE id >= 9000;
DELETE FROM contracts              WHERE id >= 9000;
DELETE FROM customers              WHERE id >= 9000;

DELETE FROM project_invoices       WHERE id >= 9000;
DELETE FROM revenue_to_sarafi      WHERE id >= 9000;
DELETE FROM expenses               WHERE id >= 9000;
DELETE FROM kahta_advances         WHERE id >= 9000;
DELETE FROM money_receipts         WHERE id >= 9000;
DELETE FROM kahta_accounts         WHERE id >= 9000;

DELETE FROM user_projects          WHERE id >= 9000 OR project_id >= 9000;
DELETE FROM audit_log              WHERE user_id >= 9000;
DELETE FROM users                  WHERE id >= 9000;

-- و در پایان خود پروژهٔ نمونه
DELETE FROM projects               WHERE id >= 9000;

-- ---------------------------------------------------------------------------
-- تمام شد. دیتای نمونه پاک شد.
-- ---------------------------------------------------------------------------
