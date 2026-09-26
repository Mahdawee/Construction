-- =====================================================================
-- مهاجرت نسخه ۲.۰ (بخش سوم): لاگ‌بوک روزانه ماشین‌آلات (تیل و سفر)
-- (بر اساس فایل «Main office Logbook»: لاگ‌بوک موتر/موتورسایکل/آمبولانس و
--  جنراتور با ساعت کار، تیل آغاز/ختم و امضا + «راپور ماهوار توزیع تیل»)
--
-- نکته: این اسکریپت به داده‌های موجود دست نمی‌زند و اجرای چندباره آن بی‌خطر است.
-- مصرف تیل هر ماشین از تفاضل تیل افزوده‌شده و تیل مصرف‌شده در راپور ماهانه
-- به‌صورت خودکار جمع‌بندی می‌شود.
-- =====================================================================
SET NAMES utf8mb4;
SET FOREIGN_KEY_CHECKS = 0;

-- ---------------------------------------------------------------------
-- لاگ‌بوک ماشین‌آلات: ثبت روزانه سفر/کارکرد و تیل هر ماشین
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS machinery_logs (
    id INT AUTO_INCREMENT PRIMARY KEY,
    project_id INT NOT NULL,
    machinery_id INT NOT NULL,
    log_date DATE NOT NULL,
    driver_name VARCHAR(150) DEFAULT NULL,
    destination VARCHAR(255) DEFAULT NULL,  -- مقصد و هدف سفر/کار
    time_out TIME DEFAULT NULL,
    time_in TIME DEFAULT NULL,
    km_out DECIMAL(12,2) DEFAULT NULL,       -- کیلومتر خروجی
    km_in DECIMAL(12,2) DEFAULT NULL,        -- کیلومتر ورودی
    work_hours DECIMAL(10,2) DEFAULT NULL,   -- ساعت کار (جنراتور/ماشینری)
    fuel_added DECIMAL(12,2) DEFAULT NULL,   -- تیل افزوده‌شده (لیتر)
    fuel_used DECIMAL(12,2) DEFAULT NULL,    -- تیل مصرف‌شده (لیتر)
    remarks TEXT DEFAULT NULL,
    created_by INT DEFAULT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    INDEX idx_mlog_project_machine (project_id, machinery_id),
    INDEX idx_mlog_date (log_date),
    FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
    FOREIGN KEY (machinery_id) REFERENCES machinery(id) ON DELETE CASCADE,
    FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

SET FOREIGN_KEY_CHECKS = 1;
