-- ---------------------------------------------------------------------------
-- نسخه ۲.۳ — حساب صرافی، صورت‌حساب‌های (انوایس) دولت و کهاتهٔ ماشین‌آلات
-- ---------------------------------------------------------------------------
-- این اسکریپت هیچ داده‌ای را پاک نمی‌کند و اجرای دوبارهٔ آن بی‌خطر است.
-- برنامه این فایل را در صورت نیاز خودش اجرا می‌کند؛ اجرای دستی لازم نیست.
-- اجرای دستی (در صورت نیاز): phpMyAdmin > دیتابیس > Import > انتخاب این فایل
-- ---------------------------------------------------------------------------

-- ۱) اتصال هر ماشین به کهاتهٔ خودش (نوع M) تا مصارف و کرایهٔ آن در یک حساب جمع شود
ALTER TABLE machinery ADD COLUMN IF NOT EXISTS kahta_account_id INT DEFAULT NULL;

-- ۲) صورت‌حساب‌های (انوایس) پروژه به دولت/کارفرما که پول آن به صرافی واریز می‌شود
CREATE TABLE IF NOT EXISTS project_invoices (
    id INT AUTO_INCREMENT PRIMARY KEY,
    project_id INT NOT NULL,
    invoice_no VARCHAR(60) DEFAULT NULL,             -- نمبر صورت‌حساب / صورت وضعیت
    invoice_date DATE NOT NULL,
    invoice_date_shamsi VARCHAR(20) DEFAULT NULL,
    title VARCHAR(200) DEFAULT NULL,                 -- شرح کار (مثلاً: صورت وضعیت شماره ۳)
    payer VARCHAR(150) DEFAULT NULL,                 -- پرداخت‌کننده: اداره/وزارت/کارفرما
    amount DECIMAL(18,2) NOT NULL DEFAULT 0,         -- مبلغ کل صورت‌حساب
    currency_id INT NOT NULL DEFAULT 1,
    collected_amount DECIMAL(18,2) NOT NULL DEFAULT 0, -- چقدر از آن وصول و به صرافی واریز شده
    collected_date DATE DEFAULT NULL,
    sarafi_company_id INT DEFAULT NULL,              -- پول به کدام صرافی واریز شده
    status ENUM('pending','partial','collected') NOT NULL DEFAULT 'pending',
    notes TEXT DEFAULT NULL,
    created_by INT DEFAULT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    INDEX idx_invoice_project (project_id),
    INDEX idx_invoice_date (invoice_date),
    FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
    FOREIGN KEY (currency_id) REFERENCES currencies(id),
    FOREIGN KEY (sarafi_company_id) REFERENCES sarafi_companies(id) ON DELETE SET NULL,
    FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ۳) ثبت اینکه هر «تسلیمی» به کدام صرافی داده شده (تا با تعویض صرافیِ پروژه، تاریخچه قاطی نشود)
ALTER TABLE revenue_to_sarafi ADD COLUMN IF NOT EXISTS sarafi_company_id INT DEFAULT NULL;
ALTER TABLE money_receipts    ADD COLUMN IF NOT EXISTS sarafi_company_id INT DEFAULT NULL;
