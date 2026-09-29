-- ---------------------------------------------------------------------------
-- دیتای نمونه برای آزمایش سیستم (نسخه ۲.۲)
-- ---------------------------------------------------------------------------
-- این فایل یک «پروژهٔ ساختگی کامل» می‌سازد تا بتوانید همهٔ بخش‌ها را با داده‌های
-- واقع‌نما امتحان کنید: کهاته، رسیدات، مصارف، عواید، مشتریان، قراردادها، تسویه،
-- ماشین‌آلات، لاگ‌بوک، کارمندان، حاضری، معاشات، رخصتی، مواد ساختمانی و خرید مواد.
--
-- روش اجرا: phpMyAdmin > دیتابیس construction_company_system > Import > این فایل > Go
--
-- • همهٔ رکوردهای نمونه شناسهٔ ۹۰۰۰ به بالا دارند تا به‌راحتی شناخته شوند.
-- • اجرای دوباره بی‌خطر است (INSERT IGNORE) و داده‌های واقعی شما دست‌نخورده می‌ماند.
-- • برای پاک‌کردن کامل دیتای نمونه فایل database/sample_data_remove.sql را اجرا کنید.
-- ---------------------------------------------------------------------------

SET NAMES utf8mb4;

-- شرکت، کاربر ادمین و کتگوری‌ها را از دیتابیس خودتان پیدا می‌کند
SET @admin     = (SELECT MIN(id) FROM users);
SET @cid       = (SELECT MIN(id) FROM companies);
SET @sid       = (SELECT MIN(id) FROM sarafi_companies);

-- ۰) پروژهٔ نمونه: همهٔ داده‌های آزمایشی داخل همین پروژهٔ جداگانه ثبت می‌شوند،
--     پس با پروژه‌های واقعی شما قاطی نمی‌شوند.
INSERT IGNORE INTO projects (id, company_id, sarafi_company_id, name, code, location, start_date, status, description) VALUES
  (9000, @cid, @sid, 'پروژهٔ نمونه (آزمایشی)', 'DEMO-9000', 'کابل', '2026-06-25', 'active', 'پروژهٔ ساختگی برای آزمایش سیستم — همهٔ رکوردهای آن شناسهٔ ۹۰۰۰ به بالا دارند و با یک کلیک پاک می‌شوند.');

SET @pid       = 9000;
SET @cat_mat   = (SELECT id FROM expense_categories WHERE name_fa = 'مواد ساختمانی' LIMIT 1);
SET @cat_labor = (SELECT id FROM expense_categories WHERE name_fa = 'اجرت کارگر' LIMIT 1);
SET @cat_trans = (SELECT id FROM expense_categories WHERE name_fa = 'حمل و نقل' LIMIT 1);
SET @cat_fuel  = (SELECT id FROM expense_categories WHERE name_fa = 'سوخت و روغنیات' LIMIT 1);
SET @cat_admin = (SELECT id FROM expense_categories WHERE name_fa = 'مصارف اداری' LIMIT 1);
SET @cat_rent  = (SELECT id FROM expense_categories WHERE name_fa = 'کرایه ماشین‌آلات' LIMIT 1);
SET @cat_sal   = (SELECT id FROM expense_categories WHERE name_fa = 'معاشات پرسونل' LIMIT 1);

-- ۱) کاربران نمونه (رمز همهٔ آن‌ها: Demo@1234)
INSERT IGNORE INTO users (id, username, password_hash, full_name, email, phone, role_id, company_id, is_active) VALUES
  (9001, 'manager', '$2y$10$6h6MW.Uj87f82rqt.0FC6e2wuhdFSgI0LglIRzoCYMk2O5cYP6Pqq', 'انجنیر نجیب‌الله رحیمی', 'manager@example.com', '0700100200', 3, @cid, 1),
  (9002, 'accountant', '$2y$10$6h6MW.Uj87f82rqt.0FC6e2wuhdFSgI0LglIRzoCYMk2O5cYP6Pqq', 'محاسب سمیع‌الله', 'acc@example.com', '0700100201', 4, @cid, 1),
  (9003, 'viewer', '$2y$10$6h6MW.Uj87f82rqt.0FC6e2wuhdFSgI0LglIRzoCYMk2O5cYP6Pqq', 'ناظر عبدالله', NULL, '0700100202', 5, @cid, 1);

INSERT IGNORE INTO user_projects (id, user_id, project_id) VALUES
  (9001, 9001, @pid), (9002, 9002, @pid), (9003, 9003, @pid);

-- ۲) کهاته‌ها (حساب‌های طرف‌حساب: پرسونل، ماشینری، بخش داخلی، قراردادی، فروشنده، مشتری)
INSERT IGNORE INTO kahta_accounts (id, project_id, kahta_type_id, code, name, phone, notes, is_active) VALUES
  (9001, @pid, 1, 'S1', 'انجنیر نجیب‌الله رحیمی', '0700100200', 'انجنیر ساحه', 1),
  (9002, @pid, 1, 'S2', 'استاد رحمت‌الله (سرکارگر)', '0700100210', 'سرکارگر بخش اعمار', 1),
  (9003, @pid, 2, 'M1', 'میکسر ۱۲ متری', '0700100220', 'حساب مصارف میکسر', 1),
  (9004, @pid, 2, 'M2', 'جنراتور ۲۵۰ کیلوواتی', NULL, 'تیل و ترمیم جنراتور', 1),
  (9005, @pid, 3, 'P1', 'تدارکات سایت', '0700100230', 'بخش داخلی خریداری', 1),
  (9006, @pid, 4, 'C1', 'شرکت ساختمانی البرز', '0700100240', 'قراردادی اسکلیت', 1),
  (9007, @pid, 4, 'C2', 'تیم اعمار گل‌محمد', '0700100250', 'قراردادی سنگ‌کاری', 1),
  (9008, @pid, 5, 'V1', 'تجارتی نور (سمنت و مواد)', '0700100260', 'فروشندهٔ سمنت و کرش', 1),
  (9009, @pid, 5, 'V2', 'آهن‌فروشی هرات', '0700100270', 'فروشندهٔ سیخ و آهن‌آلات', 1),
  (9010, @pid, 6, 'U1', 'حاجی صفرمحمد (مشتری)', '0700100280', 'خریدار آپارتمان بلاک A', 1);

-- ۳) مشتریان
INSERT IGNORE INTO customers (id, project_id, customer_type, name, contact_person, phone, address, id_number, notes, is_active, kahta_account_id, created_by) VALUES
  (9001, @pid, 'individual', 'حاجی صفرمحمد', NULL, '0700100280', 'کابل، ناحیه ۵، کوته سنگی', '1401-1234567', 'خریدار آپارتمان بلاک A', 1, 9010, @admin),
  (9002, @pid, 'company', 'شرکت خدمات لوژستیکی آریانا', 'آقای فیصل', '0700100290', 'کابل، شهرنو', '0102-998877', 'قرارداد کرایهٔ دفتر', 1, NULL, @admin),
  (9003, @pid, 'individual', 'محترمه زرغونه احمدی', NULL, '0700100300', 'هرات، جادهٔ والایت', '1301-7654321', 'خریدار دو دکان', 1, NULL, @admin);

-- ۴) رسیدات پولی (پولی که از مرکز/دفتر به پروژه رسیده است)
INSERT IGNORE INTO money_receipts (id, project_id, receipt_no, receipt_date, receipt_date_shamsi, details, sender, receiver, transfer_no, source_province, purpose, amount_project, currency_id, amount_sarafi_total, currency2_id, exchange_rate, created_by) VALUES
  (9001, @pid, 'R-1001', '2026-07-10', '۱۴۰۵/۰۴/۱۹', 'حواله از دفتر مرکزی کابل', 'دفتر مرکزی', 'انجنیر نجیب‌الله', 'TR-55012', 'کابل', 'مصارف ساحه', 2500000, 1, 2500000, NULL, NULL, @admin),
  (9002, @pid, 'R-1002', '2026-07-28', '۱۴۰۵/۰۵/۰۶', 'حواله دالری برای خرید آهن‌آلات', 'دفتر مرکزی', 'انجنیر نجیب‌الله', 'TR-55130', 'کابل', 'خرید سیخ', 12000, 2, 840000, 1, 70.0, @admin),
  (9003, @pid, 'R-1003', '2026-08-14', '۱۴۰۵/۰۵/۲۳', 'پول نقد تسلیمی از مدیر پروژه', 'مدیر پروژه', 'محاسب سمیع‌الله', NULL, 'کابل', 'معاشات', 900000, 1, 900000, NULL, NULL, @admin),
  (9004, @pid, 'R-1004', '2026-08-31', '۱۴۰۵/۰۶/۰۹', 'حواله دوم ماه سنبله', 'دفتر مرکزی', 'انجنیر نجیب‌الله', 'TR-55980', 'کابل', 'مصارف عمومی', 1800000, 1, 1800000, NULL, NULL, @admin),
  (9005, @pid, 'R-1005', '2026-09-18', '۱۴۰۵/۰۶/۲۷', 'پیش‌پرداخت مشتری بلاک A', 'حاجی صفرمحمد', 'محاسب سمیع‌الله', NULL, 'کابل', 'پیش‌پرداخت فروش', 1200000, 1, 1200000, NULL, NULL, @admin);

-- ۵) پیش‌پرداخت‌ها به کهاته‌ها (پولی که به دست هر شخص/بخش داده شده)
INSERT IGNORE INTO kahta_advances (id, kahta_account_id, project_id, source, currency_id, amount, advance_date, notes, created_by) VALUES
  (9001, 9001, @pid, 'internal', 1, 300000, '2026-07-15', 'پیش‌پرداخت مصارف ساحه', @admin),
  (9002, 9002, @pid, 'site', 1, 150000, '2026-07-20', 'اجرت کارگران هفتهٔ اول', @admin),
  (9003, 9003, @pid, 'site', 1, 80000, '2026-07-24', 'تیل و ترمیم میکسر', @admin),
  (9004, 9004, @pid, 'site', 1, 45000, '2026-07-30', 'تیل جنراتور', @admin),
  (9005, 9005, @pid, 'internal', 1, 500000, '2026-08-04', 'خریداری مواد از بازار', @admin),
  (9006, 9008, @pid, 'center', 1, 400000, '2026-08-09', 'پیش‌پرداخت به فروشندهٔ سمنت', @admin),
  (9007, 9009, @pid, 'center', 2, 3000, '2026-08-11', 'پیش‌پرداخت دالری به آهن‌فروشی', @admin),
  (9008, 9001, @pid, 'internal', 1, 200000, '2026-08-24', 'پیش‌پرداخت دور دوم', @admin),
  (9009, 9002, @pid, 'site', 1, 180000, '2026-08-29', 'اجرت کارگران هفتهٔ چهارم', @admin),
  (9010, 9005, @pid, 'internal', 1, 350000, '2026-09-08', 'خریداری مواد - دور دوم', @admin),
  (9011, 9003, @pid, 'site', 1, 60000, '2026-09-14', 'ترمیم پمپ میکسر', @admin),
  (9012, 9006, @pid, 'center', 1, 1500000, '2026-08-19', 'پیش‌پرداخت قرارداد اسکلیت', @admin);

-- ۶) مصارف (با وضعیت‌های مختلف تائید: تائیدشده، در انتظار، رد شده، بازبینی)
INSERT IGNORE INTO expenses (id, project_id, voucher_no, expense_date, expense_date_shamsi, shamsi_month, details, payer, kahta_account_id, bill_no, category_id, amount, currency_id, approval_status, approved_by, approved_at, created_by) VALUES
  (9001, @pid, 'V-2001', '2026-07-16', '۱۴۰۵/۰۴/۲۵', '۱۴۰۵/۰۴', 'خرید ۲۰۰ بوجی سمنت', 'انجنیر نجیب‌الله', 9001, 'B-7001', @cat_mat, 250000, 1, 'approved', @admin, '2026-07-16 10:00:00', @admin),
  (9002, @pid, 'V-2002', '2026-07-19', '۱۴۰۵/۰۴/۲۸', '۱۴۰۵/۰۴', 'اجرت کارگران روزمزد (۱۲ نفر)', 'استاد رحمت‌الله', 9002, NULL, @cat_labor, 96000, 1, 'approved', @admin, '2026-07-19 10:00:00', @admin),
  (9003, @pid, 'V-2003', '2026-07-22', '۱۴۰۵/۰۴/۳۱', '۱۴۰۵/۰۴', 'کرایه موټر انتقال کرش', 'انجنیر نجیب‌الله', 9001, 'B-7005', @cat_trans, 48000, 1, 'approved', @admin, '2026-07-22 10:00:00', @admin),
  (9004, @pid, 'V-2004', '2026-07-25', '۱۴۰۵/۰۵/۰۳', '۱۴۰۵/۰۵', 'تیل دیزل میکسر ۲۰۰ لیتر', 'دریور میکسر', 9003, 'B-7010', @cat_fuel, 62000, 1, 'approved', @admin, '2026-07-25 10:00:00', @admin),
  (9005, @pid, 'V-2005', '2026-07-30', '۱۴۰۵/۰۵/۰۸', '۱۴۰۵/۰۵', 'قرطاسیه و مصارف دفتر ساحه', 'محاسب سمیع‌الله', 9005, NULL, @cat_admin, 12500, 1, 'approved', @admin, '2026-07-30 10:00:00', @admin),
  (9006, @pid, 'V-2006', '2026-08-03', '۱۴۰۵/۰۵/۱۲', '۱۴۰۵/۰۵', 'کرایه لودر برای یک هفته', 'انجنیر نجیب‌الله', 9001, 'B-7020', @cat_rent, 175000, 1, 'approved', @admin, '2026-08-03 10:00:00', @admin),
  (9007, @pid, 'V-2007', '2026-08-07', '۱۴۰۵/۰۵/۱۶', '۱۴۰۵/۰۵', 'خرید سیخ گول ۱۵۰۰ کیلو', 'تدارکات سایت', 9005, 'B-7031', @cat_mat, 142500, 1, 'approved', @admin, '2026-08-07 10:00:00', @admin),
  (9008, @pid, 'V-2008', '2026-08-11', '۱۴۰۵/۰۵/۲۰', '۱۴۰۵/۰۵', 'ترمیم پمپ آب سایت', 'استاد رحمت‌الله', 9002, NULL, @cat_admin, 8500, 1, 'approved', @admin, '2026-08-11 10:00:00', @admin),
  (9009, @pid, 'V-2009', '2026-08-15', '۱۴۰۵/۰۵/۲۴', '۱۴۰۵/۰۵', 'معاش ماه اسد پرسونل دفتری', 'محاسب سمیع‌الله', NULL, NULL, @cat_sal, 320000, 1, 'approved', @admin, '2026-08-15 10:00:00', @admin),
  (9010, @pid, 'V-2010', '2026-08-19', '۱۴۰۵/۰۵/۲۸', '۱۴۰۵/۰۵', 'خرید ۸ موټر کرش', 'تدارکات سایت', 9005, 'B-7044', @cat_mat, 96000, 1, 'approved', @admin, '2026-08-19 10:00:00', @admin),
  (9011, @pid, 'V-2011', '2026-08-25', '۱۴۰۵/۰۶/۰۳', '۱۴۰۵/۰۶', 'تیل جنراتور ۱۵۰ لیتر', 'دریور جنراتور', 9004, 'B-7050', @cat_fuel, 46500, 1, 'approved', @admin, '2026-08-25 10:00:00', @admin),
  (9012, @pid, 'V-2012', '2026-08-29', '۱۴۰۵/۰۶/۰۷', '۱۴۰۵/۰۶', 'اجرت کارگران هفتهٔ چهارم', 'استاد رحمت‌الله', 9002, NULL, @cat_labor, 112000, 1, 'approved', @admin, '2026-08-29 10:00:00', @admin),
  (9013, @pid, 'V-2013', '2026-09-04', '۱۴۰۵/۰۶/۱۳', '۱۴۰۵/۰۶', 'خرید بلاک سمنتی ۳۰۰۰ دانه', 'تدارکات سایت', 9005, 'B-7061', @cat_mat, 210000, 1, 'pending', NULL, NULL, @admin),
  (9014, @pid, 'V-2014', '2026-09-08', '۱۴۰۵/۰۶/۱۷', '۱۴۰۵/۰۶', 'کرایه کمپرسی برای خاک‌برداری', 'انجنیر نجیب‌الله', 9001, 'B-7070', @cat_rent, 85000, 1, 'pending', NULL, NULL, @admin),
  (9015, @pid, 'V-2015', '2026-09-11', '۱۴۰۵/۰۶/۲۰', '۱۴۰۵/۰۶', 'مصرف مهمانداری ساحه', 'محاسب سمیع‌الله', 9005, NULL, @cat_admin, 6800, 1, 'rejected', NULL, NULL, @admin),
  (9016, @pid, 'V-2016', '2026-09-15', '۱۴۰۵/۰۶/۲۴', '۱۴۰۵/۰۶', 'خرید رنگ و مواد رنگمالی', 'تدارکات سایت', 9005, 'B-7085', @cat_mat, 54000, 1, 'recheck', NULL, NULL, @admin),
  (9017, @pid, 'V-2017', '2026-09-19', '۱۴۰۵/۰۶/۲۸', '۱۴۰۵/۰۶', 'ترمیم تایر میکسر', 'دریور میکسر', 9003, 'B-7090', @cat_rent, 27000, 1, 'approved', @admin, '2026-09-19 10:00:00', @admin),
  (9018, @pid, 'V-2018', '2026-09-22', '۱۴۰۵/۰۶/۳۱', '۱۴۰۵/۰۶', 'اجرت کارگران هفتهٔ جاری', 'استاد رحمت‌الله', 9002, NULL, @cat_labor, 104000, 1, 'approved', @admin, '2026-09-22 10:00:00', @admin),
  (9019, @pid, 'V-2019', '2026-09-24', '۱۴۰۵/۰۷/۰۲', '۱۴۰۵/۰۷', 'خرید تیل دیزل ۳۰۰ لیتر', 'تدارکات سایت', 9005, 'B-7099', @cat_fuel, 93000, 1, 'pending', NULL, NULL, @admin),
  (9020, @pid, 'V-2020', '2026-09-26', '۱۴۰۵/۰۷/۰۴', '۱۴۰۵/۰۷', 'مصارف انتقال مواد از بازار', 'انجنیر نجیب‌الله', 9001, NULL, @cat_trans, 15500, 1, 'approved', @admin, '2026-09-26 10:00:00', @admin);

-- ۷) عواید تسلیم‌شده به صرافی
INSERT IGNORE INTO revenue_to_sarafi (id, project_id, entry_no, entry_date, details, amount, currency_id, source_desc, submitter, receiver, location, created_by) VALUES
  (9001, @pid, 'RV-301', '2026-08-09', 'تسلیمی پول فروش ضایعات آهن', 120000, 1, 'فروش ضایعات', 'محاسب سمیع‌الله', 'صرافی نمونه', 'کابل', @admin),
  (9002, @pid, 'RV-302', '2026-09-02', 'تسلیمی پیش‌پرداخت مشتری', 800000, 1, 'پیش‌پرداخت بلاک A', 'انجنیر نجیب‌الله', 'صرافی نمونه', 'کابل', @admin),
  (9003, @pid, 'RV-303', '2026-09-20', 'تسلیمی باقیماندهٔ نقدی ساحه', 3500, 2, 'باقیماندهٔ دالری', 'محاسب سمیع‌الله', 'صرافی نمونه', 'کابل', @admin);

-- ۸) ماشین‌آلات
INSERT IGNORE INTO machinery (id, project_id, name, machine_type, plate_or_serial_no, model, ownership_type, owner_name, rental_type, daily_rate, monthly_rate, currency_id, status, created_by) VALUES
  (9001, @pid, 'میکسر ۱۲ متری', 'میکسر بتون', '2-45678', 'Howo 2019', 'owned', 'شرکت', 'daily', 8000, 220000, 1, 'active', @admin),
  (9002, @pid, 'لودر چرخ‌لاستیکی', 'لودر', '3-11223', 'XCMG LW300', 'rented', 'شرکت ماشین‌آلات پامیر', 'daily', 12000, 330000, 1, 'active', @admin),
  (9003, @pid, 'جنراتور ۲۵۰ کیلوواتی', 'جنراتور', 'GEN-250-07', 'Cummins', 'owned', 'شرکت', 'monthly', NULL, 95000, 1, 'active', @admin),
  (9004, @pid, 'کمپرسی ۱۰ تنه', 'کمپرسی', '4-88991', 'Kamaz', 'rented', 'حاجی نادر', 'daily', 9500, NULL, 1, 'maintenance', @admin);

-- ۹) لاگ‌بوک ماشین‌آلات
INSERT IGNORE INTO machinery_logs (id, project_id, machinery_id, log_date, driver_name, destination, time_out, time_in, km_out, km_in, work_hours, fuel_added, fuel_used, created_by) VALUES
  (9001, @pid, 9001, '2026-09-16', 'دریور احمد', 'سایت بلاک A', '07:30:00', '17:00:00', 12000, 12035, 8.5, 60, 25, @admin),
  (9002, @pid, 9001, '2026-09-20', 'دریور احمد', 'سایت بلاک A', '07:30:00', '17:00:00', 12040, 12080, 8.5, NULL, 26, @admin),
  (9003, @pid, 9001, '2026-09-24', 'دریور احمد', 'سایت بلاک A', '07:30:00', '17:00:00', 12080, 12125, 8.5, NULL, 27, @admin),
  (9004, @pid, 9002, '2026-09-17', 'دریور قاسم', 'سایت بلاک A', '07:30:00', '17:00:00', 12500, 12535, 8.5, 60, 25, @admin),
  (9005, @pid, 9002, '2026-09-21', 'دریور قاسم', 'سایت بلاک A', '07:30:00', '17:00:00', 12540, 12580, 8.5, NULL, 26, @admin),
  (9006, @pid, 9002, '2026-09-25', 'دریور قاسم', 'سایت بلاک A', '07:30:00', '17:00:00', 12580, 12625, 8.5, NULL, 27, @admin),
  (9007, @pid, 9004, '2026-09-18', 'دریور شیرخان', 'سایت بلاک A', '07:30:00', '17:00:00', 13000, 13035, 8.5, 60, 25, @admin),
  (9008, @pid, 9004, '2026-09-22', 'دریور شیرخان', 'سایت بلاک A', '07:30:00', '17:00:00', 13040, 13080, 8.5, NULL, 26, @admin),
  (9009, @pid, 9004, '2026-09-26', 'دریور شیرخان', 'سایت بلاک A', '07:30:00', '17:00:00', 13080, 13125, 8.5, NULL, 27, @admin);

-- ۱۰) قراردادها (با پیمانکار و با مشتری)
INSERT IGNORE INTO contracts (id, project_id, contract_no, title, party_type, customer_id, kahta_account_id, contract_date, start_date, end_date, amount, currency_id, status, scope_of_work, created_by) VALUES
  (9001, @pid, 'CT-501', 'اسکلیت بتونی بلاک A', 'kahta', NULL, 9006, '2026-06-30', '2026-07-05', '2026-10-28', 8500000, 1, 'active', 'قالب‌بندی، آهن‌بندی و بتن‌ریزی ۵ منزل', @admin),
  (9002, @pid, 'CT-502', 'سنگ‌کاری نمای بیرونی', 'kahta', NULL, 9007, '2026-07-30', '2026-08-04', '2026-11-27', 2400000, 1, 'active', 'سنگ‌کاری نما با سنگ هرات', @admin),
  (9003, @pid, 'CT-503', 'فروش آپارتمان بلاک A - منزل سوم', 'customer', 9001, NULL, '2026-09-08', '2026-09-08', NULL, 4200000, 1, 'active', 'فروش یک واحد آپارتمان سه اتاقه', @admin);

-- ۱۱) تسویه قراردادی‌ها (کارکرد و تادیه)
INSERT IGNORE INTO contractor_settlements (id, project_id, contract_id, entry_date, entry_type, description, work_qty, work_unit, unit_price, amount, currency_id, created_by) VALUES
  (9001, @pid, 9001, '2026-07-20', 'work', 'بتن‌ریزی فنداسیون', 320, 'متر مکعب', 6500, 2080000, 1, @admin),
  (9002, @pid, 9001, '2026-07-24', 'payment', 'تادیهٔ اول', NULL, NULL, NULL, 1500000, 1, @admin),
  (9003, @pid, 9001, '2026-08-09', 'work', 'اسکلیت منزل اول و دوم', 2, 'منزل', 1400000, 2800000, 1, @admin),
  (9004, @pid, 9001, '2026-08-15', 'payment', 'تادیهٔ دوم', NULL, NULL, NULL, 2000000, 1, @admin),
  (9005, @pid, 9001, '2026-09-03', 'work', 'اسکلیت منزل سوم', 1, 'منزل', 1400000, 1400000, 1, @admin),
  (9006, @pid, 9001, '2026-09-10', 'payment', 'تادیهٔ سوم', NULL, NULL, NULL, 1200000, 1, @admin),
  (9007, @pid, 9002, '2026-08-19', 'work', 'سنگ‌کاری نمای شرقی', 180, 'متر مربع', 3200, 576000, 1, @admin),
  (9008, @pid, 9002, '2026-08-26', 'payment', 'تادیهٔ اول سنگ‌کاری', NULL, NULL, NULL, 400000, 1, @admin),
  (9009, @pid, 9002, '2026-09-13', 'work', 'سنگ‌کاری نمای غربی', 160, 'متر مربع', 3200, 512000, 1, @admin),
  (9010, @pid, 9003, '2026-09-08', 'work', 'مبلغ قرارداد فروش آپارتمان', 1, 'واحد', 4200000, 4200000, 1, @admin),
  (9011, @pid, 9003, '2026-09-16', 'payment', 'پیش‌پرداخت مشتری', NULL, NULL, NULL, 1200000, 1, @admin),
  (9012, @pid, 9003, '2026-09-25', 'payment', 'قسط دوم مشتری', NULL, NULL, NULL, 800000, 1, @admin);

-- ۱۲) کارمندان
INSERT IGNORE INTO employees (id, project_id, full_name, father_name, tazkira_no, position, department, phone, hire_date, employment_type, salary_amount, salary_currency_id, status, kahta_account_id, created_by) VALUES
  (9001, @pid, 'انجنیر نجیب‌الله رحیمی', 'عبدالرحیم', '1401-0011223', 'انجنیر ساحه', 'تخنیکی', '0700100200', '2026-03-12', 'permanent', 45000, 1, 'active', 9001, @admin),
  (9002, @pid, 'استاد رحمت‌الله', 'گل‌احمد', '1401-0022334', 'سرکارگر', 'اعمار', '0700100210', '2026-04-01', 'contract', 32000, 1, 'active', 9002, @admin),
  (9003, @pid, 'محاسب سمیع‌الله', 'نظرمحمد', '1401-0033445', 'محاسب ساحه', 'مالی', '0700100201', '2026-04-21', 'permanent', 38000, 1, 'active', NULL, @admin),
  (9004, @pid, 'احمدشاه (دریور میکسر)', 'میرزامحمد', '1401-0044556', 'دریور', 'ترانسپورت', '0700100310', '2026-05-11', 'contract', 26000, 1, 'active', NULL, @admin),
  (9005, @pid, 'عبدالقاسم (دریور لودر)', 'شیرمحمد', '1401-0055667', 'دریور', 'ترانسپورت', '0700100320', '2026-05-31', 'contract', 27000, 1, 'active', NULL, @admin),
  (9006, @pid, 'نجیبه احمدی', 'فضل‌احمد', '1401-0066778', 'مدیر دفتر', 'اداری', '0700100330', '2026-06-20', 'permanent', 30000, 1, 'active', NULL, @admin);

-- ۱۳) حاضری کارمندان (۱۴ روز اخیر)
INSERT IGNORE INTO employee_attendance (id, employee_id, project_id, attendance_date, status, created_by) VALUES
  (9001, 9001, @pid, '2026-09-14', 'present', @admin),
  (9002, 9002, @pid, '2026-09-14', 'present', @admin),
  (9003, 9003, @pid, '2026-09-14', 'present', @admin),
  (9004, 9004, @pid, '2026-09-14', 'present', @admin),
  (9005, 9005, @pid, '2026-09-14', 'present', @admin),
  (9006, 9006, @pid, '2026-09-14', 'present', @admin),
  (9007, 9001, @pid, '2026-09-15', 'present', @admin),
  (9008, 9002, @pid, '2026-09-15', 'present', @admin),
  (9009, 9003, @pid, '2026-09-15', 'present', @admin),
  (9010, 9004, @pid, '2026-09-15', 'present', @admin),
  (9011, 9005, @pid, '2026-09-15', 'present', @admin),
  (9012, 9006, @pid, '2026-09-15', 'present', @admin),
  (9013, 9001, @pid, '2026-09-16', 'present', @admin),
  (9014, 9002, @pid, '2026-09-16', 'present', @admin),
  (9015, 9003, @pid, '2026-09-16', 'present', @admin),
  (9016, 9004, @pid, '2026-09-16', 'present', @admin),
  (9017, 9005, @pid, '2026-09-16', 'present', @admin),
  (9018, 9006, @pid, '2026-09-16', 'present', @admin),
  (9019, 9001, @pid, '2026-09-17', 'present', @admin),
  (9020, 9002, @pid, '2026-09-17', 'present', @admin),
  (9021, 9003, @pid, '2026-09-17', 'present', @admin),
  (9022, 9004, @pid, '2026-09-17', 'present', @admin),
  (9023, 9005, @pid, '2026-09-17', 'present', @admin),
  (9024, 9006, @pid, '2026-09-17', 'present', @admin),
  (9025, 9001, @pid, '2026-09-18', 'holiday', @admin),
  (9026, 9002, @pid, '2026-09-18', 'holiday', @admin),
  (9027, 9003, @pid, '2026-09-18', 'holiday', @admin),
  (9028, 9004, @pid, '2026-09-18', 'holiday', @admin),
  (9029, 9005, @pid, '2026-09-18', 'holiday', @admin),
  (9030, 9006, @pid, '2026-09-18', 'holiday', @admin),
  (9031, 9001, @pid, '2026-09-19', 'present', @admin),
  (9032, 9002, @pid, '2026-09-19', 'present', @admin),
  (9033, 9003, @pid, '2026-09-19', 'present', @admin),
  (9034, 9004, @pid, '2026-09-19', 'present', @admin),
  (9035, 9005, @pid, '2026-09-19', 'present', @admin),
  (9036, 9006, @pid, '2026-09-19', 'present', @admin),
  (9037, 9001, @pid, '2026-09-20', 'present', @admin),
  (9038, 9002, @pid, '2026-09-20', 'present', @admin),
  (9039, 9003, @pid, '2026-09-20', 'present', @admin),
  (9040, 9004, @pid, '2026-09-20', 'present', @admin),
  (9041, 9005, @pid, '2026-09-20', 'present', @admin),
  (9042, 9006, @pid, '2026-09-20', 'leave', @admin),
  (9043, 9001, @pid, '2026-09-21', 'present', @admin),
  (9044, 9002, @pid, '2026-09-21', 'present', @admin),
  (9045, 9003, @pid, '2026-09-21', 'present', @admin),
  (9046, 9004, @pid, '2026-09-21', 'present', @admin),
  (9047, 9005, @pid, '2026-09-21', 'present', @admin),
  (9048, 9006, @pid, '2026-09-21', 'leave', @admin),
  (9049, 9001, @pid, '2026-09-22', 'present', @admin),
  (9050, 9002, @pid, '2026-09-22', 'present', @admin),
  (9051, 9003, @pid, '2026-09-22', 'present', @admin),
  (9052, 9004, @pid, '2026-09-22', 'present', @admin),
  (9053, 9005, @pid, '2026-09-22', 'present', @admin),
  (9054, 9006, @pid, '2026-09-22', 'present', @admin),
  (9055, 9001, @pid, '2026-09-23', 'present', @admin),
  (9056, 9002, @pid, '2026-09-23', 'present', @admin),
  (9057, 9003, @pid, '2026-09-23', 'present', @admin),
  (9058, 9004, @pid, '2026-09-23', 'absent', @admin),
  (9059, 9005, @pid, '2026-09-23', 'present', @admin),
  (9060, 9006, @pid, '2026-09-23', 'present', @admin),
  (9061, 9001, @pid, '2026-09-24', 'present', @admin),
  (9062, 9002, @pid, '2026-09-24', 'present', @admin),
  (9063, 9003, @pid, '2026-09-24', 'present', @admin),
  (9064, 9004, @pid, '2026-09-24', 'present', @admin),
  (9065, 9005, @pid, '2026-09-24', 'present', @admin),
  (9066, 9006, @pid, '2026-09-24', 'present', @admin),
  (9067, 9001, @pid, '2026-09-25', 'holiday', @admin),
  (9068, 9002, @pid, '2026-09-25', 'holiday', @admin),
  (9069, 9003, @pid, '2026-09-25', 'holiday', @admin),
  (9070, 9004, @pid, '2026-09-25', 'holiday', @admin),
  (9071, 9005, @pid, '2026-09-25', 'holiday', @admin),
  (9072, 9006, @pid, '2026-09-25', 'holiday', @admin),
  (9073, 9001, @pid, '2026-09-26', 'present', @admin),
  (9074, 9002, @pid, '2026-09-26', 'present', @admin),
  (9075, 9003, @pid, '2026-09-26', 'present', @admin),
  (9076, 9004, @pid, '2026-09-26', 'present', @admin),
  (9077, 9005, @pid, '2026-09-26', 'present', @admin),
  (9078, 9006, @pid, '2026-09-26', 'present', @admin),
  (9079, 9001, @pid, '2026-09-27', 'present', @admin),
  (9080, 9002, @pid, '2026-09-27', 'present', @admin),
  (9081, 9003, @pid, '2026-09-27', 'present', @admin),
  (9082, 9004, @pid, '2026-09-27', 'present', @admin),
  (9083, 9005, @pid, '2026-09-27', 'present', @admin),
  (9084, 9006, @pid, '2026-09-27', 'present', @admin);

-- ۱۴) رخصتی‌ها
INSERT IGNORE INTO employee_leaves (id, employee_id, project_id, leave_type, start_date, end_date, days_count, reason, status, created_by) VALUES
  (9001, 9006, @pid, 'sick', '2026-09-20', '2026-09-21', 2, 'مریضی', 'approved', @admin),
  (9002, 9004, @pid, 'annual', '2026-10-03', '2026-09-29', 5, 'سفر فامیلی', 'pending', @admin),
  (9003, 9002, @pid, 'unpaid', '2026-08-29', '2026-08-30', 2, 'کار شخصی', 'approved', @admin);

-- ۱۵) معاشات (لیست حقوق ماه گذشته)
INSERT IGNORE INTO payrolls (id, project_id, employee_id, pay_month, present_days, paid_days, monthly_salary, gross_payable, deductions, additions, topup_allowance, tax_amount, advance_amount, net_salary, currency_id, created_by) VALUES
  (9001, @pid, 9001, '1405/06', 26, 26, 45000, 39000, 0, 0, 0, 0, 5000, 34000, 1, @admin),
  (9002, @pid, 9002, '1405/06', 26, 26, 32000, 27733, 500, 0, 0, 0, 0, 27233, 1, @admin),
  (9003, @pid, 9003, '1405/06', 26, 26, 38000, 32933, 0, 0, 0, 0, 5000, 27933, 1, @admin),
  (9004, @pid, 9004, '1405/06', 24, 24, 26000, 20800, 500, 0, 0, 0, 0, 20300, 1, @admin),
  (9005, @pid, 9005, '1405/06', 26, 26, 27000, 23400, 0, 0, 0, 0, 0, 23400, 1, @admin),
  (9006, @pid, 9006, '1405/06', 26, 26, 30000, 26000, 0, 0, 0, 0, 0, 26000, 1, @admin);

-- ۱۶) مواد ساختمانی
--     قید یکتای (project_id, name) در جدول materials باعث می‌شود اگر این مواد از قبل
--     موجود باشند، دوباره اضافه نشوند.
INSERT IGNORE INTO materials (id, project_id, name, unit, category, default_price, currency_id, notes, is_active, created_by) VALUES
  (9001, @pid, 'سمنت', 'بوجی', 'مصالح ساختمانی', 1250, 1, 'سمنت پورتلند', 1, @admin),
  (9002, @pid, 'سیخ گول', 'کیلو', 'آهن‌آلات', 95, 1, NULL, 1, @admin),
  (9003, @pid, 'سیخ چهارکنج', 'کیلو', 'آهن‌آلات', 105, 1, NULL, 1, @admin),
  (9004, @pid, 'سیم تار (بایندنگ)', 'کیلو', 'آهن‌آلات', 80, 1, NULL, 1, @admin),
  (9005, @pid, 'کرش', 'موټر', 'مصالح ساختمانی', 12000, 1, 'کرش درشت', 1, @admin),
  (9006, @pid, 'ریگ', 'موټر', 'مصالح ساختمانی', 9500, 1, 'ریگ شسته', 1, @admin),
  (9007, @pid, 'جغل', 'موټر', 'مصالح ساختمانی', 8000, 1, NULL, 1, @admin),
  (9008, @pid, 'خاک', 'موټر', 'مصالح ساختمانی', 3500, 1, NULL, 1, @admin),
  (9009, @pid, 'خشت پخته', 'دانه', 'مصالح ساختمانی', 18, 1, NULL, 1, @admin),
  (9010, @pid, 'بلاک سمنتی', 'دانه', 'مصالح ساختمانی', 70, 1, NULL, 1, @admin),
  (9011, @pid, 'سنگ', 'موټر', 'مصالح ساختمانی', 14000, 1, 'سنگ هرات', 1, @admin),
  (9012, @pid, 'چوب', 'متر مکعب', 'مصالح ساختمانی', 22000, 1, 'چوب قالب‌بندی', 1, @admin),
  (9013, @pid, 'میخ', 'کیلو', 'متفرقه', 130, 1, NULL, 1, @admin),
  (9014, @pid, 'رنگ', 'لیتر', 'متفرقه', 900, 1, NULL, 1, @admin),
  (9015, @pid, 'لوله پی‌وی‌سی', 'دانه', 'متفرقه', 260, 1, NULL, 1, @admin),
  (9016, @pid, 'تیل دیزل', 'لیتر', 'سوخت', 62, 1, NULL, 1, @admin),
  (9017, @pid, 'موزائیک ۴۰×۴۰', 'متر مربع', 'مصالح ساختمانی', 320, 1, 'کف‌پوش دهلیز', 1, @admin),
  (9018, @pid, 'شیشه ۶ ملی‌متری', 'متر مربع', 'مصالح ساختمانی', 780, 1, NULL, 1, @admin),
  (9019, @pid, 'سیم برق ۲.۵', 'متر', 'متفرقه', 45, 1, 'وایرکشی داخلی', 1, @admin),
  (9020, @pid, 'تیل پطرول', 'لیتر', 'سوخت', 78, 1, 'برای موترهای سبک', 1, @admin);

-- ۱۷) خرید مواد (بعضی تسویه‌شده، بعضی باقی‌دار)
--     material_id با نام ماده پیدا می‌شود تا با شناسه‌های دیتابیس شما هماهنگ باشد
INSERT IGNORE INTO material_purchases (id, project_id, material_id, purchase_date, purchase_date_shamsi, quantity, unit, unit_price, total_amount, paid_amount, currency_id, supplier_kahta_id, supplier_name, bill_no, notes, created_by) VALUES
  (9001, @pid, (SELECT id FROM materials WHERE project_id = @pid AND name = 'سمنت' LIMIT 1), '2026-07-16', '۱۴۰۵/۰۴/۲۵', 200, 'بوجی', 1250, 250000, 250000, 1, 9008, NULL, 'B-7001', 'تحویل به سایت', @admin),
  (9002, @pid, (SELECT id FROM materials WHERE project_id = @pid AND name = 'کرش' LIMIT 1), '2026-07-20', '۱۴۰۵/۰۴/۲۹', 8, 'موټر', 12000, 96000, 60000, 1, 9008, NULL, 'B-7005', 'کرش درشت', @admin),
  (9003, @pid, (SELECT id FROM materials WHERE project_id = @pid AND name = 'سیخ گول' LIMIT 1), '2026-08-07', '۱۴۰۵/۰۵/۱۶', 1500, 'کیلو', 95, 142500, 142500, 1, 9009, NULL, 'B-7031', NULL, @admin),
  (9004, @pid, (SELECT id FROM materials WHERE project_id = @pid AND name = 'ریگ' LIMIT 1), '2026-08-13', '۱۴۰۵/۰۵/۲۲', 6, 'موټر', 9500, 57000, 30000, 1, NULL, 'ریگ‌فروشی سرخ‌رود', 'B-7040', 'ریگ شسته', @admin),
  (9005, @pid, (SELECT id FROM materials WHERE project_id = @pid AND name = 'بلاک سمنتی' LIMIT 1), '2026-09-04', '۱۴۰۵/۰۶/۱۳', 3000, 'دانه', 70, 210000, 100000, 1, 9008, NULL, 'B-7061', 'برای دیوارچینی', @admin),
  (9006, @pid, (SELECT id FROM materials WHERE project_id = @pid AND name = 'سیخ چهارکنج' LIMIT 1), '2026-09-08', '۱۴۰۵/۰۶/۱۷', 800, 'کیلو', 105, 84000, 0, 1, 9009, NULL, 'B-7066', 'قرضی - باقی‌دار', @admin),
  (9007, @pid, (SELECT id FROM materials WHERE project_id = @pid AND name = 'تیل دیزل' LIMIT 1), '2026-09-16', '۱۴۰۵/۰۶/۲۵', 300, 'لیتر', 62, 18600, 18600, 1, NULL, 'پمپ استیشن الفتح', 'B-7080', NULL, @admin),
  (9008, @pid, (SELECT id FROM materials WHERE project_id = @pid AND name = 'رنگ' LIMIT 1), '2026-09-15', '۱۴۰۵/۰۶/۲۴', 60, 'لیتر', 900, 54000, 20000, 1, NULL, 'رنگ‌فروشی کابل', 'B-7085', NULL, @admin),
  (9009, @pid, (SELECT id FROM materials WHERE project_id = @pid AND name = 'خشت پخته' LIMIT 1), '2026-09-22', '۱۴۰۵/۰۶/۳۱', 5000, 'دانه', 18, 90000, 90000, 1, 9008, NULL, 'B-7095', NULL, @admin),
  (9010, @pid, (SELECT id FROM materials WHERE project_id = @pid AND name = 'سمنت' LIMIT 1), '2026-09-26', '۱۴۰۵/۰۷/۰۴', 120, 'بوجی', 1280, 153600, 50000, 1, 9008, NULL, 'B-7101', 'خرید دوم سمنت', @admin);

-- ---------------------------------------------------------------------------
-- ۱۸) صورت‌حساب‌های (انوایس) دولت — پول آن‌ها به حساب صرافی می‌رود
INSERT IGNORE INTO project_invoices (id, project_id, invoice_no, invoice_date, invoice_date_shamsi, title, payer, amount, currency_id, collected_amount, collected_date, sarafi_company_id, status, notes, created_by) VALUES
  (9001, @pid, 'INV-001', '2026-07-10', '۱۴۰۵/۰۴/۱۹', 'صورت وضعیت شماره ۱ — تخریب و تسطیح ساحه', 'ریاست فواید عامه', 3500000, 1, 3500000, '2026-07-18', @sid, 'collected', 'کامل وصول و به صرافی واریز شد', @admin),
  (9002, @pid, 'INV-002', '2026-08-14', '۱۴۰۵/۰۵/۲۳', 'صورت وضعیت شماره ۲ — فنداسیون و اسکلیت منزل اول', 'ریاست فواید عامه', 5200000, 1, 3000000, '2026-08-30', @sid, 'partial', 'قسمی وصول شد؛ باقی در انتظار', @admin),
  (9003, @pid, 'INV-003', '2026-09-12', '۱۴۰۵/۰۶/۲۱', 'صورت وضعیت شماره ۳ — اسکلیت منزل دوم و سوم', 'ریاست فواید عامه', 4800000, 1, 0, NULL, @sid, 'pending', 'هنوز وصول نشده است', @admin);

-- پایان دیتای نمونه. وارد سیستم شوید، از بالای صفحه پروژهٔ «پروژهٔ نمونه (آزمایشی)» را
-- انتخاب کنید و بخش‌ها را امتحان کنید:
--   داشبورد ← کهاته‌ها ← رسیدات ← مصارف ← عواید ← مواد ساختمانی ← خرید مواد
--   ← بیلانس و صورت‌حساب‌ها ← قراردادها ← تسویه قراردادی‌ها ← ماشین‌آلات
--   ← لاگ‌بوک ← کارمندان ← حاضری ← معاشات ← رخصتی‌ها ← راپور پروژه
-- ---------------------------------------------------------------------------
