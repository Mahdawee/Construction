<?php
/**
 * تنظیمات عمومی برنامه
 * Application-wide configuration
 */

/**
 * --- تنظیمات محلی (اختیاری) ---
 * اگر فایل config/config.local.php وجود داشته باشد ابتدا خوانده می‌شود؛ هر ثابتی که در آن
 * تعریف شده باشد (مثلاً رمز دیتابیس این کامپیوتر یا APP_DEBUG) بر مقادیر پیش‌فرض زیر اولویت دارد.
 * این فایل در .gitignore قرار دارد و روی هر سیستم می‌تواند متفاوت باشد.
 */
if (is_file(__DIR__ . '/config.local.php')) {
    require_once __DIR__ . '/config.local.php';
}

// --- اطلاعات اتصال به دیتابیس (این مقادیر را مطابق سرور خود تغییر دهید) ---
if (!defined('DB_HOST'))    { define('DB_HOST', 'localhost'); }
if (!defined('DB_NAME'))    { define('DB_NAME', 'construction_company_system'); }
if (!defined('DB_USER'))    { define('DB_USER', 'root'); }
if (!defined('DB_PASS'))    { define('DB_PASS', ''); }
if (!defined('DB_CHARSET')) { define('DB_CHARSET', 'utf8mb4'); }

// --- مسیر پایه برنامه (در صورت قرار گرفتن در پوشه فرعی تغییر دهید، مثلا /Construction-Company-System) ---
$scriptDir = str_replace('\\', '/', dirname($_SERVER['SCRIPT_NAME'] ?? ''));
// حذف مسیرهای زیرپوشه‌ای ماژول‌ها (مثل /companies، /projects و ...) برای رسیدن به ریشه برنامه
$knownModules = ['companies','projects','users','kahta','receipts','expenses','revenue','advances','reports','audit','settings','export','customers','contracts','employees','attendance','leaves','files','machinery','settlements','payroll','materials','balances','database','sarafi'];
$parts = array_values(array_filter(explode('/', trim($scriptDir, '/')), static fn($p) => $p !== ''));
if (!empty($parts) && in_array(end($parts), $knownModules, true)) {
    array_pop($parts);
}
// اگر برنامه مستقیماً در ریشهٔ سرور اجرا شود (مثلاً با start.bat / start.sh یا اشتراک‌گذاری
// با ngrok)، مسیر پایه باید خالی باشد تا لینک‌ها به‌صورت /index.php ساخته شوند.
define('BASE_URL', $parts ? '/' . implode('/', $parts) : '');

define('APP_NAME', 'سیستم مدیریت مالی پروژه‌های ساختمانی');
define('APP_VERSION', '2.2.0');

// --- منطقه زمانی ---
date_default_timezone_set('Asia/Kabul');

/* --- بافر خروجی ---
   تمام خروجی صفحه در یک بافر جمع می‌شود و در پایان یک‌جا فرستاده می‌شود. با این کار اگر
   جایی یک اخطار PHP یا فاصلهٔ اضافی چاپ شود، دستورهای header (مثل هدایت بعد از ثبت
   موفق یا دانلود فایل) همچنان درست کار می‌کنند و پیام‌های موفقیت از بین نمی‌روند. */
if (!ob_get_level()) {
    ob_start();
}

// --- نشست (Session) ---
if (session_status() === PHP_SESSION_NONE) {
    session_start();
}

// --- نمایش خطاها (در محیط تولید false کنید) ---
if (!defined('APP_DEBUG')) {
    define('APP_DEBUG', true);
}
if (APP_DEBUG) {
    error_reporting(E_ALL);
    ini_set('display_errors', '1');
} else {
    error_reporting(0);
    ini_set('display_errors', '0');
}

// --- پشتیبانی چندزبانه (دری/پښتو/English) ---
require_once __DIR__ . '/../includes/i18n.php';
i18nBoot();
