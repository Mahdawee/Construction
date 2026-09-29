<?php
/**
 * ---------------------------------------------------------------------------
 * لایهٔ چندزبانه (دری/فارسی - پښتو - English)
 * Lightweight i18n layer for the Construction Company System
 * ---------------------------------------------------------------------------
 *
 * روش کار (بدون دست‌زدن به صدها فایل موجود):
 *   زبان مبدأ سیستم «دری/فارسی» است و تمام متن‌های صفحه‌ها به همان زبان نوشته شده‌اند.
 *   وقتی کاربر زبان دیگری (پښتو یا English) را انتخاب کند، خروجی نهایی هر صفحه پیش از
 *   ارسال به مرورگر از یک فیلتر عبور می‌کند و عبارت‌های فارسی با معادل زبان انتخاب‌شده
 *   (از فایل‌های lang/ps.php و lang/en.php) جایگزین می‌شوند.
 *
 *   - اگر زبان «fa» باشد هیچ پردازشی انجام نمی‌شود (سرعت و رفتار سیستم دقیقاً مثل قبل).
 *   - اگر عبارتی در فرهنگ‌واژه نباشد، همان متن فارسی نمایش داده می‌شود (هیچ‌چیز خراب نمی‌شود).
 *   - مقدار فیلدهای فرم (value و textarea) هرگز ترجمه نمی‌شوند تا اطلاعات کاربر
 *     هنگام ذخیره در دیتابیس تغییر نکند.
 *   - خروجی‌های غیر متنی (دانلود فایل/تصویر/PDF) اصلاً از فیلتر عبور نمی‌کنند.
 */

/** زبان پیش‌فرض و زبان مبدأ متن‌های برنامه */
define('I18N_SOURCE_LANG', 'fa');

/** نام کوکی نگه‌دارنده زبان انتخاب‌شده */
define('I18N_COOKIE', 'ccs_lang');

/**
 * فهرست زبان‌های پشتیبانی‌شده
 * dir: جهت نوشتار صفحه، native: نامی که در منوی انتخاب زبان دیده می‌شود
 */
function i18nLanguages(): array
{
    return [
        'fa' => ['native' => 'دری', 'english' => 'Dari', 'dir' => 'rtl', 'short' => 'دری'],
        'ps' => ['native' => 'پښتو', 'english' => 'Pashto', 'dir' => 'rtl', 'short' => 'پښتو'],
        'en' => ['native' => 'English', 'english' => 'English', 'dir' => 'ltr', 'short' => 'EN'],
    ];
}

/** آیا کد زبان معتبر است؟ */
function i18nIsValidLang($lang): bool
{
    return is_string($lang) && isset(i18nLanguages()[$lang]);
}

/** زبان فعال کاربر جاری */
function currentLang(): string
{
    static $lang = null;
    if ($lang !== null) {
        return $lang;
    }
    if (isset($_SESSION['app_lang']) && i18nIsValidLang($_SESSION['app_lang'])) {
        $lang = $_SESSION['app_lang'];
    } elseif (isset($_COOKIE[I18N_COOKIE]) && i18nIsValidLang($_COOKIE[I18N_COOKIE])) {
        $lang = $_COOKIE[I18N_COOKIE];
        $_SESSION['app_lang'] = $lang;
    } else {
        $lang = I18N_SOURCE_LANG;
    }
    return $lang;
}

/** ثبت زبان انتخاب‌شده در نشست و کوکی (یک سال) */
function i18nSetLang(string $lang): void
{
    if (!i18nIsValidLang($lang)) {
        return;
    }
    $_SESSION['app_lang'] = $lang;
    if (!headers_sent()) {
        setcookie(I18N_COOKIE, $lang, [
            'expires'  => time() + 31536000,
            'path'     => '/',
            'samesite' => 'Lax',
        ]);
    }
    $_COOKIE[I18N_COOKIE] = $lang;
}

/** جهت نوشتار زبان جاری: rtl یا ltr */
function langDir(): string
{
    $langs = i18nLanguages();
    return $langs[currentLang()]['dir'] ?? 'rtl';
}

/** آیا زبان جاری راست‌به‌چپ است؟ */
function langIsRtl(): bool
{
    return langDir() === 'rtl';
}

/** نشانی فایل CSS بوت‌استرپ متناسب با جهت زبان جاری */
function i18nBootstrapCss(): string
{
    return BASE_URL . '/assets/vendor/bootstrap/css/' . (langIsRtl() ? 'bootstrap.rtl.min.css' : 'bootstrap.min.css');
}

/**
 * فرهنگ‌واژهٔ زبان جاری (آرایهٔ «متن فارسی» => «ترجمه»)
 * فقط یک‌بار از دیسک خوانده و در حافظه نگه داشته می‌شود.
 */
function i18nDictionary(?string $lang = null): array
{
    static $cache = [];
    $lang = $lang ?: currentLang();
    if ($lang === I18N_SOURCE_LANG) {
        return [];
    }
    if (isset($cache[$lang])) {
        return $cache[$lang];
    }
    $file = __DIR__ . '/../lang/' . $lang . '.php';
    $dict = is_file($file) ? require $file : [];
    if (!is_array($dict)) {
        $dict = [];
    }
    // حذف ترجمه‌های خالی تا متن مبدأ (فارسی) دست‌نخورده بماند
    $dict = array_filter($dict, static fn($v, $k) => is_string($v) && $v !== '' && $k !== '', ARRAY_FILTER_USE_BOTH);
    return $cache[$lang] = $dict;
}

/**
 * ترجمهٔ یک عبارت به زبان جاری (در صورت نبودن در فرهنگ‌واژه، خود متن برگردانده می‌شود)
 * برای استفاده در کدهای جدید: echo t('ذخیره');
 */
function t(string $text, ?string $lang = null): string
{
    $dict = i18nDictionary($lang);
    if (!$dict) {
        return $text;
    }
    if (isset($dict[$text])) {
        return $dict[$text];
    }
    $trimmed = trim($text);
    return $dict[$trimmed] ?? $text;
}

/** الگوی نویسه‌های کناری که هنگام تطبیق نادیده گرفته می‌شوند (فاصله، نقطه، پرانتز، ...) */
function i18nTrimClass(): string
{
    return '[\s\.\'"()\[\]{}=<>/|:،؛-]';
}

/**
 * ترجمهٔ یک قطعه متن (محتوای بین دو تگ یا مقدار یک ویژگی).
 * ۱) تطبیق کامل  ۲) تطبیق پس از حذف نویسه‌های کناری  ۳) تطبیق عبارت‌های داخل متن
 * نکته: هیچ‌گاه بخشی از یک کلمه ترجمه نمی‌شود (مرز کلمه بررسی می‌شود).
 */
function i18nTranslateChunk(string $text): string
{
    if ($text === '') {
        return $text;
    }
    // اگر متن هیچ حرف فارسی/عربی ندارد، کاری لازم نیست (بررسی سریع بایتی)
    if (strpos($text, "\xd8") === false && strpos($text, "\xd9") === false
        && strpos($text, "\xda") === false && strpos($text, "\xdb") === false) {
        return $text;
    }
    $dict = i18nDictionary();
    if (!$dict) {
        return $text;
    }

    // ۱) تطبیق کامل
    if (isset($dict[$text])) {
        return $dict[$text];
    }

    // ۲) حذف نویسه‌های کناری و تطبیق دوباره (بعد از ترجمه دوباره سرجایش گذاشته می‌شوند)
    $cls  = i18nTrimClass();
    $body = preg_replace('#^' . $cls . '+#u', '', $text);
    if ($body === null) {
        return $text;
    }
    $prefix = substr($text, 0, strlen($text) - strlen($body));
    $core   = preg_replace('#' . $cls . '+$#u', '', $body);
    if ($core === null) {
        return $text;
    }
    $suffix = substr($body, strlen($core));
    if ($core !== '' && isset($dict[$core])) {
        return $prefix . $dict[$core] . $suffix;
    }

    // ۳) ترجمهٔ عبارت‌های شناخته‌شده در میان متن (با رعایت مرز کلمه)
    $re = i18nPhraseRegex();
    if ($re === null) {
        return $text;
    }
    $out = preg_replace_callback(
        $re,
        static fn($m) => i18nDictionary()[$m[0]] ?? $m[0],
        $text
    );

    return $out === null ? $text : $out;
}

/**
 * الگوی آمادهٔ همهٔ عبارت‌های فرهنگ‌واژه (طولانی‌ترین‌ها اول) همراه با بررسی مرز کلمه.
 * فقط یک‌بار در هر درخواست ساخته می‌شود.
 */
function i18nPhraseRegex(): ?string
{
    static $built = false;
    static $re = null;
    if ($built) {
        return $re;
    }
    $built = true;
    $dict = i18nDictionary();
    if (!$dict) {
        return $re = null;
    }
    /* فقط عبارت‌های «به‌اندازهٔ کافی بلند» داخل یک متن ترکیبی جایگزین می‌شوند.
       دلیل: واژه‌های کوتاه مثل «شرکت»، «پروژه» یا «نام» ممکن است بخشی از دادهٔ کاربر
       (نام شرکت/پروژه/شخص) باشند؛ اگر آن‌ها را وسط متن ترجمه کنیم، اطلاعات خود کاربر
       دستکاری می‌شود (مثلاً «شرکت ساختمانی نمونه» → «Company ساختمانی نمونه»).
       عبارت‌های کوتاه همچنان با «تطبیق کامل» (مرحله ۱ و ۲) ترجمه می‌شوند. */
    $minInnerLen = 10;   // به نویسه (کاراکتر) — نه بایت
    $keys = array_keys($dict);
    usort($keys, static fn($a, $b) => strlen($b) <=> strlen($a));
    $parts = [];
    foreach ($keys as $key) {
        if (mb_strlen((string)$key, 'UTF-8') < $minInnerLen) { continue; }
        $parts[] = preg_quote((string)$key, '#');
    }
    if (!$parts) {
        return $re = null;
    }
    // مرز کلمه: نویسهٔ قبل/بعد نباید حرف/رقم/نیم‌فاصله باشد (تا هیچ‌گاه وسط یک کلمه بریده نشود)
    $edge    = '[\p{L}\p{M}\p{N}\x{200C}]';
    $pattern = '#(?<!' . $edge . ')(?:' . implode('|', $parts) . ')(?!' . $edge . ')#u';
    // اطمینان از معتبر بودن الگو پیش از استفاده
    if (@preg_match($pattern, '') === false) {
        return $re = null;
    }
    return $re = $pattern;
}

/** ترجمهٔ ویژگی‌های متنی یک تگ (title، placeholder، ...) - ویژگی value هرگز ترجمه نمی‌شود */
function i18nTranslateTag(string $tag): string
{
    if (strpos($tag, '=') === false) {
        return $tag;
    }
    $attrs = 'title|placeholder|alt|aria-label|data-confirm|data-title|label|summary';
    $out = preg_replace_callback(
        '#\b(' . $attrs . ')\s*=\s*(["\'])(.*?)\2#is',
        static fn($m) => $m[1] . '=' . $m[2] . i18nTranslateChunk($m[3]) . $m[2],
        $tag
    );

    return $out === null ? $tag : $out;
}

/** ترجمهٔ رشته‌های متنی داخل <script> (مثل برچسب نمودارها) - فقط تطبیق کامل */
function i18nTranslateScript(string $js): string
{
    if (strpos($js, "\xd8") === false && strpos($js, "\xd9") === false
        && strpos($js, "\xda") === false && strpos($js, "\xdb") === false) {
        return $js;
    }
    $dict = i18nDictionary();
    if (!$dict) {
        return $js;
    }
    $out = preg_replace_callback(
        '#(["\'])([^"\'\\\\\r\n]*)\1#',
        static function ($m) use ($dict) {
            $value = $m[2];
            if ($value === '' || !isset($dict[$value])) {
                $trimmed = trim($value);
                if ($trimmed === '' || !isset($dict[$trimmed])) {
                    return $m[0];
                }
                return $m[1] . str_replace($trimmed, $dict[$trimmed], $value) . $m[1];
            }
            return $m[1] . $dict[$value] . $m[1];
        },
        $js
    );

    return $out === null ? $js : $out;
}

/**
 * ترجمهٔ کامل خروجی HTML یک صفحه.
 * صفحه به «تگ» و «متن» تقسیم می‌شود و فقط متن‌ها ترجمه می‌شوند؛ بنابراین نه ساختار HTML
 * به هم می‌ریزد و نه مقدار فیلدهای فرم (value/textarea) که دوباره به سرور فرستاده می‌شوند.
 */
function i18nTranslateHtml(string $html): string
{
    $dict = i18nDictionary();
    $ltr  = !langIsRtl();
    if (!$dict && !$ltr) {
        return $html;
    }

    // ---- ۱) تنظیم جهت صفحه برای زبان‌های چپ‌به‌راست (صفحه‌های چاپی که خودشان <html> دارند) ----
    if ($ltr) {
        $html = str_replace(
            [
                '<html lang="fa" dir="rtl">',
                "<html lang='fa' dir='rtl'>",
                '<body dir="rtl">',
                'bootstrap.rtl.min.css',
            ],
            [
                '<html lang="' . currentLang() . '" dir="ltr">',
                '<html lang="' . currentLang() . '" dir="ltr">',
                '<body dir="ltr">',
                'bootstrap.min.css',
            ],
            $html
        );
    }

    if (!$dict) {
        return $html;
    }

    // ---- ۲) جداسازی تگ‌ها از متن‌ها ----
    $tokens = preg_split('#(<[^>]*>)#s', $html, -1, PREG_SPLIT_DELIM_CAPTURE);
    if (!is_array($tokens)) {
        return $html;
    }

    $out      = '';
    $skip     = 0;     // داخل textarea یا style هستیم؟ (محتوای واردشدهٔ کاربر ترجمه نمی‌شود)
    $inScript = false;

    foreach ($tokens as $token) {
        if ($token === '') {
            continue;
        }
        if ($token[0] === '<' && substr($token, -1) === '>') {
            $lower = strtolower($token);
            if (strncmp($lower, '<textarea', 9) === 0 || strncmp($lower, '<style', 6) === 0) {
                $skip++;
            } elseif (strncmp($lower, '</textarea', 10) === 0 || strncmp($lower, '</style', 7) === 0) {
                $skip = $skip > 0 ? $skip - 1 : 0;
            } elseif (strncmp($lower, '<script', 7) === 0) {
                $inScript = true;
            } elseif (strncmp($lower, '</script', 8) === 0) {
                $inScript = false;
            }
            $out .= i18nTranslateTag($token);
            continue;
        }
        if ($skip > 0) {
            $out .= $token;
        } elseif ($inScript) {
            $out .= i18nTranslateScript($token);
        } else {
            $out .= i18nTranslateChunk($token);
        }
    }

    return $out;
}

/** آیا پاسخ جاری (بر اساس هدر Content-Type) قابل ترجمه است؟ */
function i18nResponseIsTranslatable(): bool
{
    foreach (headers_list() as $header) {
        if (stripos($header, 'content-type:') === 0) {
            $value = strtolower($header);
            if (strpos($value, 'text/html') !== false) {
                return true;
            }
            // خروجی اکسل سیستم در واقع جدول HTML است
            if (strpos($value, 'ms-excel') !== false || strpos($value, 'text/csv') !== false) {
                return true;
            }
            return false; // تصویر، PDF، JSON و ... ترجمه نمی‌شوند
        }
    }
    return true; // پیش‌فرض PHP همان text/html است
}

/** غیرفعال‌کردن فیلتر ترجمه برای پاسخ جاری (مثلاً هنگام ارسال فایل باینری) */
function i18nDisable(): void
{
    $GLOBALS['__i18n_disabled'] = true;
    // اگر بافر ترجمه هنوز باز است، آن را خالی و آزاد کن تا فایل مستقیماً استریم شود
    if (!empty($GLOBALS['__i18n_ob_active']) && ob_get_level() > 0) {
        @ob_end_flush();
        $GLOBALS['__i18n_ob_active'] = false;
    }
}

/** تابع فیلتر خروجی (به ob_start داده می‌شود) */
function i18nOutputFilter(string $buffer): string
{
    if (!empty($GLOBALS['__i18n_disabled'])) {
        return $buffer;
    }
    if (currentLang() === I18N_SOURCE_LANG) {
        return $buffer;
    }
    if (trim($buffer) === '' || !i18nResponseIsTranslatable()) {
        return $buffer;
    }
    return i18nTranslateHtml($buffer);
}

/** پردازش پارامتر ?lang=xx برای تعویض زبان */
function i18nHandleSwitch(): void
{
    if (!isset($_GET['lang'])) {
        return;
    }
    $lang = (string)$_GET['lang'];
    if (!i18nIsValidLang($lang)) {
        unset($_GET['lang']);
        return;
    }
    i18nSetLang($lang);
    unset($_GET['lang']);

    // در درخواست‌های GET آدرس را بدون پارامتر lang تازه‌سازی می‌کنیم تا در لینک‌ها باقی نماند
    if (($_SERVER['REQUEST_METHOD'] ?? 'GET') === 'GET' && !headers_sent()) {
        $path = strtok((string)($_SERVER['REQUEST_URI'] ?? ''), '?');
        $query = $_GET ? '?' . http_build_query($_GET) : '';
        header('Location: ' . ($path !== false ? $path : '') . $query);
        exit;
    }
}

/** راه‌اندازی لایهٔ چندزبانه (از config.php صدا زده می‌شود) */
function i18nBoot(): void
{
    if (!empty($GLOBALS['__i18n_booted'])) {
        return;
    }
    $GLOBALS['__i18n_booted'] = true;
    i18nHandleSwitch();
    if (currentLang() === I18N_SOURCE_LANG) {
        return; // زبان مبدأ: هیچ سرباری به سیستم اضافه نمی‌شود
    }
    ob_start('i18nOutputFilter');
    $GLOBALS['__i18n_ob_active'] = true;
}

/**
 * ساخت منوی انتخاب زبان (برای نوار بالای صفحه و صفحهٔ ورود)
 * $style: 'dropdown' برای نوار بالا، 'inline' برای صفحهٔ ورود
 */
function i18nLanguageSwitcher(string $style = 'dropdown'): string
{
    $current = currentLang();
    $langs   = i18nLanguages();
    $params  = $_GET;
    unset($params['lang']);

    $linkFor = static function (string $code) use ($params): string {
        $params['lang'] = $code;
        return '?' . http_build_query($params);
    };

    if ($style === 'inline') {
        $out = '<div class="lang-switch-inline text-center">';
        $i = 0;
        foreach ($langs as $code => $info) {
            $active = $code === $current ? ' active' : '';
            $out .= ($i++ ? '<span class="lang-sep">|</span>' : '')
                . '<a class="lang-link' . $active . '" href="' . e($linkFor($code)) . '" lang="' . e($code) . '">'
                . e($info['native']) . '</a>';
        }
        return $out . '</div>';
    }

    $out  = '<div class="dropdown lang-switch no-print">';
    $out .= '<button class="btn btn-sm btn-light dropdown-toggle" data-bs-toggle="dropdown" type="button" '
          . 'title="' . e(t('تغییر زبان')) . '" aria-label="' . e(t('تغییر زبان')) . '">'
          . '<i class="fa-solid fa-language"></i> <span class="d-none d-sm-inline">' . e($langs[$current]['short']) . '</span>'
          . '</button>';
    $out .= '<ul class="dropdown-menu dropdown-menu-end">';
    foreach ($langs as $code => $info) {
        $active = $code === $current ? ' active' : '';
        $out .= '<li><a class="dropdown-item' . $active . '" href="' . e($linkFor($code)) . '" lang="' . e($code) . '">'
              . ($code === $current ? '<i class="fa-solid fa-check"></i> ' : '')
              . e($info['native']) . '</a></li>';
    }
    return $out . '</ul></div>';
}
