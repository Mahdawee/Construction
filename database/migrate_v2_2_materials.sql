-- ---------------------------------------------------------------------------
-- نسخه ۲.۲ — مواد ساختمانی (کاتالوگ مواد + خرید مواد و بیلانس تامین‌کننده)
-- ---------------------------------------------------------------------------
-- این اسکریپت هیچ جدول موجودی را تغییر نمی‌دهد و اجرای دوبارهٔ آن بی‌خطر است.
-- اجرا: phpMyAdmin > دیتابیس construction_company_system > Import > انتخاب این فایل
-- ---------------------------------------------------------------------------

-- ۱) کاتالوگ مواد ساختمانی (سیخ گول، سمنت، کرش، ریگ و ...)
CREATE TABLE IF NOT EXISTS materials (
    id INT AUTO_INCREMENT PRIMARY KEY,
    project_id INT NOT NULL,
    name VARCHAR(150) NOT NULL,                  -- نام ماده: سمنت، سیخ گول، کرش ...
    unit VARCHAR(30) DEFAULT NULL,               -- واحد: بوجی، سیخ، موټر، متر مکعب، کیلو ...
    category VARCHAR(100) DEFAULT NULL,          -- دسته‌بندی دلخواه: آهن‌آلات، مصالح خام ...
    default_price DECIMAL(18,2) DEFAULT NULL,    -- نرخ پیش‌فرض هر واحد (فقط پیشنهاد در فرم خرید)
    currency_id INT DEFAULT NULL,
    notes TEXT DEFAULT NULL,
    is_active TINYINT(1) NOT NULL DEFAULT 1,
    created_by INT DEFAULT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY uniq_material_name (project_id, name),
    INDEX idx_material_project (project_id),
    FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
    FOREIGN KEY (currency_id) REFERENCES currencies(id),
    FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ۲) خرید مواد (هر سطر = یک بل خرید: مقدار، نرخ، مبلغ کل، پرداخت‌شده و باقی)
CREATE TABLE IF NOT EXISTS material_purchases (
    id INT AUTO_INCREMENT PRIMARY KEY,
    project_id INT NOT NULL,
    material_id INT NOT NULL,
    purchase_date DATE NOT NULL,
    purchase_date_shamsi VARCHAR(20) DEFAULT NULL,
    quantity DECIMAL(18,3) NOT NULL DEFAULT 0,       -- مقدار خریداری‌شده
    unit VARCHAR(30) DEFAULT NULL,                   -- واحد همان لحظهٔ خرید
    unit_price DECIMAL(18,2) NOT NULL DEFAULT 0,     -- نرخ فی واحد
    total_amount DECIMAL(18,2) NOT NULL DEFAULT 0,   -- مبلغ کل (چقدر اضافه شد)
    paid_amount DECIMAL(18,2) NOT NULL DEFAULT 0,    -- چقدر پول داده شده
    currency_id INT NOT NULL DEFAULT 1,
    supplier_kahta_id INT DEFAULT NULL,              -- فروشنده از روی کهاته‌ها (نوع V)
    supplier_name VARCHAR(150) DEFAULT NULL,         -- یا نام آزاد فروشنده
    bill_no VARCHAR(60) DEFAULT NULL,
    expense_id INT DEFAULT NULL,                     -- اگر این خرید به‌عنوان مصرف هم ثبت شده باشد
    notes TEXT DEFAULT NULL,
    created_by INT DEFAULT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    INDEX idx_purchase_project_material (project_id, material_id),
    INDEX idx_purchase_date (purchase_date),
    INDEX idx_purchase_supplier (supplier_kahta_id),
    FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
    FOREIGN KEY (material_id) REFERENCES materials(id) ON DELETE CASCADE,
    FOREIGN KEY (supplier_kahta_id) REFERENCES kahta_accounts(id) ON DELETE SET NULL,
    FOREIGN KEY (currency_id) REFERENCES currencies(id),
    FOREIGN KEY (expense_id) REFERENCES expenses(id) ON DELETE SET NULL,
    FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ۳) لیست آمادهٔ مواد پرکاربرد برای هر پروژهٔ موجود (فقط اگر قبلاً ثبت نشده باشد)
--    این فهرست صرفاً نقطهٔ شروع است؛ از صفحهٔ «مواد ساختمانی» می‌توانید آن را
--    کم/زیاد و ویرایش کنید.
INSERT INTO materials (project_id, name, unit, category)
SELECT p.id, d.name, d.unit, d.category
FROM projects p
JOIN (
    SELECT 'سمنت'            AS name, 'بوجی'      AS unit, 'مصالح ساختمانی' AS category
    UNION ALL SELECT 'سیخ گول',        'کیلو',      'آهن‌آلات'
    UNION ALL SELECT 'سیخ چهارکنج',    'کیلو',      'آهن‌آلات'
    UNION ALL SELECT 'سیم تار (بایندنگ)', 'کیلو',   'آهن‌آلات'
    UNION ALL SELECT 'کرش',            'موټر',      'مصالح ساختمانی'
    UNION ALL SELECT 'ریگ',            'موټر',      'مصالح ساختمانی'
    UNION ALL SELECT 'جغل',            'موټر',      'مصالح ساختمانی'
    UNION ALL SELECT 'خاک',            'موټر',      'مصالح ساختمانی'
    UNION ALL SELECT 'خشت پخته',       'دانه',      'مصالح ساختمانی'
    UNION ALL SELECT 'بلاک سمنتی',     'دانه',      'مصالح ساختمانی'
    UNION ALL SELECT 'سنگ',            'موټر',      'مصالح ساختمانی'
    UNION ALL SELECT 'چوب',            'متر مکعب',  'مصالح ساختمانی'
    UNION ALL SELECT 'میخ',            'کیلو',      'متفرقه'
    UNION ALL SELECT 'رنگ',            'لیتر',      'متفرقه'
    UNION ALL SELECT 'لوله پی‌وی‌سی',   'دانه',      'متفرقه'
    UNION ALL SELECT 'تیل دیزل',       'لیتر',      'سوخت'
) AS d
WHERE NOT EXISTS (
    SELECT 1 FROM materials m WHERE m.project_id = p.id AND m.name = d.name
);
