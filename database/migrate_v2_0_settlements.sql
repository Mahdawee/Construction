-- =====================================================================
-- مهاجرت نسخه ۲.۰ (بخش اول): دفتر حساب جاری / تسویه‌حساب قراردادی‌ها
-- (بر اساس شیت‌های «تایم شیت / فورم تادیه» در فایل «اسناد کاری شرکت های ساختمانی»:
--  همه آن‌ها یک الگوی واحد دارند: کارکرد − تادیه = باقی، با امضای چهار طرف)
--
-- نکته: این اسکریپت به داده‌های موجود دست نمی‌زند و اجرای چندباره آن بی‌خطر است.
-- بعد از اجرا، فایل‌های پوشه settlements/ فعال می‌شوند.
-- =====================================================================
SET NAMES utf8mb4;
SET FOREIGN_KEY_CHECKS = 0;

-- ---------------------------------------------------------------------
-- دفتر حساب جاری قراردادی‌ها: هر ردیف یا «کارکرد» (طلب قراردادی از پروژه)
-- است یا «تادیه» (پرداخت پروژه به قراردادی). باقیمانده هر قرارداد/واحد پولی
-- به‌صورت خودکار محاسبه می‌شود: SUM(کارکرد) − SUM(تادیه)
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS contractor_settlements (
    id INT AUTO_INCREMENT PRIMARY KEY,
    project_id INT NOT NULL,
    contract_id INT NOT NULL,
    entry_date DATE NOT NULL,
    entry_type ENUM('work','payment') NOT NULL DEFAULT 'work',
    description VARCHAR(255) DEFAULT NULL,   -- شرح کار / میاشت (مثل: 2026-Jan)
    work_qty DECIMAL(18,2) DEFAULT NULL,     -- مقدار کار (ساعت، روز، متر، تانکر، ...)
    work_unit VARCHAR(30) DEFAULT NULL,      -- واحد مقدار (ساعت/روز/مترمکعب/...)
    unit_price DECIMAL(18,2) DEFAULT NULL,   -- نرخ فی واحد
    amount DECIMAL(18,2) NOT NULL DEFAULT 0, -- مبلغ (همیشه مثبت؛ علامت از نوع رکورد)
    currency_id INT DEFAULT NULL,
    notes TEXT DEFAULT NULL,
    created_by INT DEFAULT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    INDEX idx_settlement_project_contract (project_id, contract_id),
    INDEX idx_settlement_date (entry_date),
    FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
    FOREIGN KEY (contract_id) REFERENCES contracts(id) ON DELETE CASCADE,
    FOREIGN KEY (currency_id) REFERENCES currencies(id),
    FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

SET FOREIGN_KEY_CHECKS = 1;
