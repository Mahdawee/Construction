-- =====================================================================
-- Migration: تبدیل ساختار دیتابیس به معماری «یک شرکت، چندین پروژه»
--            و حذف نقش دسترسی «مدیر شرکت» (۴ سطح دسترسی باقی می‌ماند:
--            سوپر ادمین، مدیر پروژه، محاسب، ناظر)
-- =====================================================================
-- این اسکریپت را فقط یک‌بار روی دیتابیس فعلی (تولیدی) خود اجرا نمائید.
-- ** قبل از اجرا حتماً از دیتابیس خود یک نسخه پشتیبان (Backup/Export) بگیرید. **
--
-- این اسکریپت چه کاری انجام می‌دهد:
--   ۱) یکی از شرکت‌های موجود را به عنوان «شرکت اصلی» انتخاب می‌کند
--      (به صورت پیش‌فرض: شرکتی با کوچک‌ترین id، یعنی اولین شرکتی که ساخته شده -
--      که معمولاً همان شرکت واقعی شماست، نه شرکت آزمایشیِ داده‌های نمونه).
--   ۲) تمام پروژه‌ها و شرکت‌های صرافیِ متعلق به شرکت‌های دیگر را
--      به شرکت اصلی منتقل می‌کند (هیچ پروژه یا داده‌ای حذف نمی‌شود).
--   ۳) شرکت‌های اضافی را (که اکنون خالی از پروژه هستند) حذف می‌کند.
--   ۴) کاربرانی را که نقش «مدیر شرکت» داشتند به نقش «سوپر ادمین» ارتقا می‌دهد.
--   ۵) نقش «مدیر شرکت» را از جدول نقش‌ها حذف می‌کند.
--
-- نکته درباره داده‌های نمونه آزمایشی: اگر پیش‌تر فایل sample_test_data.sql را
-- ایمپورت کرده باشید، این اسکریپت آن «شرکت آزمایشی» و پروژه آزمایشی‌اش را حذف
-- نمی‌کند بلکه پروژه آزمایشی را به شرکت اصلی شما منتقل می‌کند (قابل مشاهده و
-- قابل حذفِ دستی از طریق صفحه «پروژه‌ها» در صورت تمایل).
-- =====================================================================

SET NAMES utf8mb4;
START TRANSACTION;

-- ۱) انتخاب شرکت اصلی
--    برای انتخاب دستیِ شرکت دیگری به عنوان شرکت اصلی، خط زیر را با
--    شناسه (id) واقعی آن شرکت جایگزین کنید، مثال: SET @primary_company_id = 1;
SET @primary_company_id = (SELECT MIN(id) FROM companies);

-- ۲) انتقال پروژه‌های شرکت‌های دیگر به شرکت اصلی
UPDATE projects
SET company_id = @primary_company_id
WHERE @primary_company_id IS NOT NULL AND company_id <> @primary_company_id;

-- ۳) انتقال شرکت‌های صرافی شرکت‌های دیگر به شرکت اصلی
UPDATE sarafi_companies
SET company_id = @primary_company_id
WHERE @primary_company_id IS NOT NULL AND company_id <> @primary_company_id;

-- ۴) انتقال کاربرانی که به شرکت‌های دیگر وابسته بودند، به شرکت اصلی
UPDATE users
SET company_id = @primary_company_id
WHERE @primary_company_id IS NOT NULL AND company_id IS NOT NULL AND company_id <> @primary_company_id;

-- ۵) حذف شرکت‌های اضافی (اکنون هیچ پروژه/شرکت صرافی/کاربری به آن‌ها وابسته نیست)
DELETE FROM companies
WHERE @primary_company_id IS NOT NULL AND id <> @primary_company_id;

-- ۶) ارتقای کاربران دارای نقش «مدیر شرکت» (در صورت وجود) به «سوپر ادمین»
SET @company_manager_role_id = (SELECT id FROM roles WHERE role_key = 'company_manager' LIMIT 1);
SET @super_admin_role_id = (SELECT id FROM roles WHERE role_key = 'super_admin' LIMIT 1);

UPDATE users
SET role_id = @super_admin_role_id
WHERE @company_manager_role_id IS NOT NULL AND role_id = @company_manager_role_id;

-- ۷) حذف نقش «مدیر شرکت» از جدول نقش‌ها (در صورت وجود)
DELETE FROM roles WHERE role_key = 'company_manager';

COMMIT;

-- =====================================================================
-- بررسی نتیجه پس از اجرا (اختیاری - برای اطمینان از صحت انتقال):
-- =====================================================================
SELECT id, name, is_active FROM companies;
SELECT id, role_key, name_fa, level FROM roles ORDER BY level;
SELECT id, name, company_id FROM projects ORDER BY id;
