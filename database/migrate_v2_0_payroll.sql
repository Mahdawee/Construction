-- =====================================================================
-- مهاجرت نسخه ۲.۰ (بخش دوم): معاشات ماهانه کارمندان (Payroll)
-- (بر اساس فایل «SMA & ZFZ-payarool»: معاش ماهانه، روزهای حاضر/غایب/مرخصی،
--  کسر/اضافه، پیش‌پرداخت، مالیه و معاش خالص قابل پرداخت)
--
-- نکته: این اسکریپت به داده‌های موجود دست نمی‌زند و اجرای چندباره آن بی‌خطر است.
-- روزهای حاضر به‌صورت خودکار از حاضری روزانه خوانده می‌شود؛ پیش‌پرداخت ماه
-- از کهاتهٔ متصل به کارمند جمع می‌شود. همه مقادیر در فورم قابل ویرایش‌اند.
-- =====================================================================
SET NAMES utf8mb4;
SET FOREIGN_KEY_CHECKS = 0;

-- ---------------------------------------------------------------------
-- معاشات: یک رکورد برای هر کارمند در هر ماه (YYYY-MM)
-- فرمول پیش‌فرض تولید خودکار:
--   gross_payable = monthly_salary × paid_days / days_in_month
--   net_salary = gross_payable − deductions − tax − advances + additions + topup
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS payrolls (
    id INT AUTO_INCREMENT PRIMARY KEY,
    project_id INT NOT NULL,
    employee_id INT NOT NULL,
    pay_month CHAR(7) NOT NULL,              -- قالب YYYY-MM (مثل: 2026-09)
    present_days INT NOT NULL DEFAULT 0,    -- روزهای حاضر (از حاضری روزانه)
    paid_days INT NOT NULL DEFAULT 0,       -- روزهای قابل پرداخت (قابل ویرایش)
    monthly_salary DECIMAL(18,2) NOT NULL DEFAULT 0,
    gross_payable DECIMAL(18,2) NOT NULL DEFAULT 0,
    deductions DECIMAL(18,2) NOT NULL DEFAULT 0,
    additions DECIMAL(18,2) NOT NULL DEFAULT 0,
    topup_allowance DECIMAL(18,2) NOT NULL DEFAULT 0,  -- کریدت کارت/امتیاز (Topup)
    tax_amount DECIMAL(18,2) NOT NULL DEFAULT 0,
    advance_amount DECIMAL(18,2) NOT NULL DEFAULT 0,   -- پیش‌پرداخت همان ماه
    net_salary DECIMAL(18,2) NOT NULL DEFAULT 0,
    currency_id INT DEFAULT NULL,
    notes TEXT DEFAULT NULL,
    created_by INT DEFAULT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY uniq_payroll_employee_month (employee_id, pay_month),
    INDEX idx_payroll_project_month (project_id, pay_month),
    FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
    FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE CASCADE,
    FOREIGN KEY (currency_id) REFERENCES currencies(id),
    FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

SET FOREIGN_KEY_CHECKS = 1;
