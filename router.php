<?php
/**
 * ---------------------------------------------------------------------------
 * روتر سرور داخلی PHP  (Built-in server router)
 * ---------------------------------------------------------------------------
 * این فایل فقط زمانی استفاده می‌شود که سیستم را بدون Apache/XAMPP و به‌صورت مستقیم
 * روی یک پورت اجرا کنید (برای اشتراک‌گذاری با ngrok یا استفاده در شبکهٔ داخلی):
 *
 *     php -S 0.0.0.0:8080 router.php          (یا اجرای start.bat / start.sh)
 *
 * وظایف این روتر:
 *   ۱) مسدود کردن مسیرهای حساس (config، database، uploads، .git، فایل‌های sql و ...)
 *      چون سرور داخلی PHP فایل‌های .htaccess را نمی‌خواند.
 *   ۲) ارسال فایل‌های ثابت (css/js/فونت/تصویر) با Content-Type درست.
 *   ۳) سپردن بقیهٔ درخواست‌ها به خود PHP (اجرای فایل‌های .php).
 */

$root = __DIR__;
$uri  = (string)parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH);
$uri  = rawurldecode($uri);

/** پاسخ خطا با متن ساده */
$fail = static function (int $code, string $message): bool {
    http_response_code($code);
    header('Content-Type: text/html; charset=utf-8');
    echo '<!DOCTYPE html><html lang="fa" dir="rtl"><meta charset="utf-8">'
       . '<body style="font-family:Tahoma,sans-serif;text-align:center;padding:40px">'
       . '<h3>' . $code . '</h3><p>' . htmlspecialchars($message, ENT_QUOTES, 'UTF-8') . '</p></body></html>';
    return true;
};

// --- ۱) مسیرهای غیرمجاز ---------------------------------------------------
if (strpos($uri, "\0") !== false || strpos($uri, '..') !== false) {
    return $fail(400, 'درخواست نامعتبر است.');
}

$blocked = [
    '#^/config(/|$)#i',            // تنظیمات و رمز دیتابیس
    '#^/database(/|$)#i',          // اسکریپت‌های نصب/مهاجرت
    '#^/uploads(/|$)#i',           // فایل‌های ضمیمه فقط از طریق files/download.php
    '#^/includes(/|$)#i',          // فایل‌های داخلی برنامه (فقط include می‌شوند)
    '#^/lang(/|$)#i',              // فایل‌های ترجمه
    '#^/\.#',                      // فایل‌های مخفی مثل .git و .env
    '#^/Claude outputs(/|$)#i',
    '#^/router\.php$#i',
    '#\.(sql|xlsx|xls|lnk|log|bak|ini|sh|bat|md|json|lock)$#i',
    '#/\.ht#i',
];
foreach ($blocked as $pattern) {
    if (preg_match($pattern, $uri)) {
        return $fail(403, 'دسترسی به این مسیر مجاز نیست.');
    }
}

// --- ۲) صفحهٔ اصلی --------------------------------------------------------
if ($uri === '' || $uri === '/') {
    $_SERVER['SCRIPT_NAME']     = '/index.php';
    $_SERVER['SCRIPT_FILENAME'] = $root . '/index.php';
    $_SERVER['PHP_SELF']        = '/index.php';
    require $root . '/index.php';
    return true;
}

// --- ۳) درخواست یک پوشه: نمایش فهرست فایل‌ها مجاز نیست ---------------------
$dir = realpath($root . rtrim($uri, '/'));
if ($dir !== false && is_dir($dir) && strpos($dir, $root) === 0) {
    if (is_file($dir . '/index.php')) {
        $rel = str_replace('\\', '/', substr($dir, strlen($root))) . '/index.php';
        $_SERVER['SCRIPT_NAME']     = $rel;
        $_SERVER['SCRIPT_FILENAME'] = $dir . '/index.php';
        $_SERVER['PHP_SELF']        = $rel;
        require $dir . '/index.php';
        return true;
    }
    return $fail(403, 'دسترسی به این مسیر مجاز نیست.');
}

// --- ۴) فایل‌های ثابت (css/js/تصویر/فونت) ---------------------------------
$path = realpath($root . $uri);
if ($path !== false && is_file($path) && strpos($path, $root) === 0) {
    $ext = strtolower(pathinfo($path, PATHINFO_EXTENSION));
    if ($ext !== 'php') {
        $mimes = [
            'css'   => 'text/css; charset=utf-8',
            'js'    => 'application/javascript; charset=utf-8',
            'mjs'   => 'application/javascript; charset=utf-8',
            'json'  => 'application/json; charset=utf-8',
            'svg'   => 'image/svg+xml',
            'png'   => 'image/png',
            'jpg'   => 'image/jpeg',
            'jpeg'  => 'image/jpeg',
            'gif'   => 'image/gif',
            'webp'  => 'image/webp',
            'ico'   => 'image/x-icon',
            'woff'  => 'font/woff',
            'woff2' => 'font/woff2',
            'ttf'   => 'font/ttf',
            'otf'   => 'font/otf',
            'eot'   => 'application/vnd.ms-fontobject',
            'txt'   => 'text/plain; charset=utf-8',
            'pdf'   => 'application/pdf',
        ];
        header('Content-Type: ' . ($mimes[$ext] ?? 'application/octet-stream'));
        header('Content-Length: ' . filesize($path));
        header('X-Content-Type-Options: nosniff');
        // فایل‌های ثابت برنامه یک ساعت در مرورگر کش شوند (سرعت بیشتر در شبکه/ngrok)
        header('Cache-Control: public, max-age=3600');
        readfile($path);
        return true;
    }
}

// --- ۵) بقیهٔ درخواست‌ها را خود PHP پردازش کند (اجرای فایل .php) ----------
return false;
