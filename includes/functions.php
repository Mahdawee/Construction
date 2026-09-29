<?php
/**
 * توابع کمکی عمومی
 */

/** خروجی امن HTML */
function e(?string $value): string
{
    return htmlspecialchars($value ?? '', ENT_QUOTES, 'UTF-8');
}

/** انتقال به یک آدرس دیگر و توقف اجرا */
function redirect(string $url): void
{
    if (!headers_sent()) {
        header('Location: ' . $url);
        exit;
    }

    /* اگر به هر دلیلی خروجی زودتر ارسال شده باشد (مثلاً یک اخطار PHP یا فاصلهٔ اضافی در
       یکی از فایل‌ها)، دستور header دیگر کار نمی‌کند. در این حالت با HTML/JS هدایت می‌کنیم
       تا کاربر حتماً به صفحهٔ مقصد برسد و پیام موفقیت را ببیند. */
    $safe = htmlspecialchars($url, ENT_QUOTES, 'UTF-8');
    echo '<meta http-equiv="refresh" content="0;url=' . $safe . '">';
    echo '<script>window.location.replace(' . json_encode($url, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE) . ');</script>';
    echo '<noscript><p style="font-family:Tahoma,sans-serif;direction:rtl">در حال انتقال... '
        . '<a href="' . $safe . '">اگر منتقل نشدید اینجا کلیک کنید</a></p></noscript>';
    exit;
}

/** تنظیم پیام فلش (نمایش یک‌بار پس از ریدایرکت) */
function flash(string $type, string $message): void
{
    $_SESSION['flash'][] = ['type' => $type, 'message' => $message];
}

/** دریافت و پاک کردن پیام‌های فلش */
function getFlashes(): array
{
    $flashes = $_SESSION['flash'] ?? [];
    unset($_SESSION['flash']);
    return $flashes;
}

/** تولید/بازیابی توکن CSRF */
function csrfToken(): string
{
    if (empty($_SESSION['csrf_token'])) {
        $_SESSION['csrf_token'] = bin2hex(random_bytes(32));
    }
    return $_SESSION['csrf_token'];
}

/** بررسی صحت توکن CSRF - در صورت نامعتبر بودن متوقف می‌شود */
function verifyCsrf(): void
{
    $token = $_POST['csrf_token'] ?? '';
    if (!$token || !hash_equals($_SESSION['csrf_token'] ?? '', $token)) {
        http_response_code(400);
        die('درخواست نامعتبر است (CSRF). لطفاً صفحه را دوباره بارگذاری کنید.');
    }
}

/** فرمت نمایش مبلغ پول با جداکننده هزارگان */
function formatMoney($amount, int $decimals = 2): string
{
    if ($amount === null || $amount === '') {
        return '0';
    }
    // اگر عدد صحیح باشد بدون اعشار نمایش بده
    $amount = (float)$amount;
    if ($decimals === 2 && floor($amount) == $amount) {
        $decimals = 0;
    }
    return number_format($amount, $decimals);
}

/** نام واحد پولی بر اساس کد */
function currencyLabel(?string $code): string
{
    $map = ['AFN' => 'افغانی', 'USD' => 'دالر'];
    return $map[$code] ?? ($code ?? '');
}

/** ثبت یک رکورد در جدول فعالیت کاربران (Audit Log) */
function auditLog(string $action, string $module, ?int $recordId = null, string $description = '', $oldData = null, $newData = null): void
{
    try {
        $pdo = getDb();
        $stmt = $pdo->prepare(
            'INSERT INTO audit_log (user_id, username, action, module, record_id, description, old_data, new_data, ip_address)
             VALUES (:uid, :uname, :action, :module, :rid, :desc, :old, :new, :ip)'
        );
        $user = currentUser();
        $stmt->execute([
            ':uid'    => $user['id'] ?? null,
            ':uname'  => $user['username'] ?? null,
            ':action' => $action,
            ':module' => $module,
            ':rid'    => $recordId,
            ':desc'   => $description,
            ':old'    => $oldData !== null ? json_encode($oldData, JSON_UNESCAPED_UNICODE) : null,
            ':new'    => $newData !== null ? json_encode($newData, JSON_UNESCAPED_UNICODE) : null,
            ':ip'     => $_SERVER['REMOTE_ADDR'] ?? null,
        ]);
    } catch (Throwable $e) {
        // ثبت لاگ هرگز نباید باعث توقف برنامه شود
        error_log('Audit log error: ' . $e->getMessage());
    }
}

/**
 * تولید کد خودکار برای یک کهاته بر اساس نوع آن (مثال: S1, S2, M1, C3 ...)
 */
function generateKahtaCode(PDO $pdo, int $projectId, string $typeCode): string
{
    $stmt = $pdo->prepare(
        "SELECT code FROM kahta_accounts WHERE project_id = :pid AND code LIKE :pattern"
    );
    $stmt->execute([':pid' => $projectId, ':pattern' => $typeCode . '%']);
    $max = 0;
    foreach ($stmt->fetchAll() as $row) {
        if (preg_match('/^' . preg_quote($typeCode, '/') . '(\d+)$/', $row['code'], $m)) {
            $max = max($max, (int)$m[1]);
        }
    }
    return $typeCode . ($max + 1);
}

/**
 * پیشنهاد شمارهٔ سریال بعدی (در محدودهٔ همان پروژه) برای فیلدهای «نمبر دیتابیس/سند».
 * فقط مقادیر کاملاً عددیِ ثبت‌شدهٔ قبلی را در نظر می‌گیرد و عدد بعدی را به صورت رشته برمی‌گرداند.
 * $table/$column/$projectColumn همیشه توسط کد برنامه (نه ورودی کاربر) مقداردهی می‌شوند.
 */
function suggestNextDocNo(PDO $pdo, string $table, string $column, string $projectColumn, int $projectId): string
{
    $sql = "SELECT MAX(CAST($column AS UNSIGNED)) FROM $table WHERE $projectColumn = :pid AND $column REGEXP '^[0-9]+$'";
    $stmt = $pdo->prepare($sql);
    $stmt->execute([':pid' => $projectId]);
    $max = (int)($stmt->fetchColumn() ?: 0);
    return (string)($max + 1);
}

/** دریافت شناسه نوع کهاته بر اساس کد آن (مثلاً 'S', 'C', 'U') */
function getKahtaTypeIdByCode(PDO $pdo, string $code): ?int
{
    $stmt = $pdo->prepare('SELECT id FROM kahta_types WHERE code = :code');
    $stmt->execute([':code' => $code]);
    $id = $stmt->fetchColumn();
    return $id !== false ? (int)$id : null;
}

/**
 * ایجاد خودکار یک حساب کهاته جدید برای یک رکورد دیگر (مشتری/کارمند/پیمانکار)
 * و بازگرداندن شناسهٔ آن. برای پیوند خودکار مشتریان، کارمندان و قراردادی‌ها استفاده می‌شود.
 */
function createAutoKahtaAccount(PDO $pdo, int $projectId, string $typeCode, string $name, ?string $phone = null, ?string $notes = null): ?int
{
    $name = trim($name);
    if ($name === '') { return null; }
    $typeId = getKahtaTypeIdByCode($pdo, $typeCode);
    if (!$typeId) { return null; }
    $code = generateKahtaCode($pdo, $projectId, $typeCode);
    $stmt = $pdo->prepare('INSERT INTO kahta_accounts (project_id, kahta_type_id, code, name, phone, notes, is_active) VALUES (:pid,:tid,:code,:name,:phone,:notes,1)');
    $stmt->execute([':pid' => $projectId, ':tid' => $typeId, ':code' => $code, ':name' => $name, ':phone' => $phone, ':notes' => $notes]);
    return (int)$pdo->lastInsertId();
}

/**
 * تبدیل «۱۴۰۵/۰۶» (ماه معاش) به یک تاریخ میلادی تقریبی برای مرتب‌سازی زمانی
 * اگر قالب شناخته نشود، تاریخ امروز برگردانده می‌شود.
 */
function payMonthToDate(?string $payMonth): string
{
    if (!$payMonth || !preg_match('/^(\d{4})[\/-](\d{1,2})$/', trim($payMonth), $m)) {
        return date('Y-m-d');
    }
    $jy = (int)$m[1]; $jm = (int)$m[2];
    if ($jy > 1500) {           // اگر میلادی داده شده باشد
        return sprintf('%04d-%02d-28', $jy, min(12, max(1, $jm)));
    }
    // تقریب: ماه شمسی n از حدود (n+2) میلادی سال (jy+621) شروع می‌شود
    $gYear = $jy + 621;
    $gMonth = $jm + 2;
    if ($gMonth > 12) { $gMonth -= 12; $gYear++; }
    return sprintf('%04d-%02d-20', $gYear, $gMonth);
}

/**
 * ---------------------------------------------------------------------------
 * قفل دورهٔ مالی
 * ---------------------------------------------------------------------------
 * برای هر پروژه می‌توان یک «تاریخ بستن دفتر» تعیین کرد. پس از آن، ثبت/ویرایش/حذف
 * سندهایی که تاریخشان تا آن روز است فقط برای سوپر ادمین ممکن می‌ماند.
 * مقدار در جدول settings با کلید period_lock_<project_id> نگهداری می‌شود.
 */
function periodLockDate(PDO $pdo, int $projectId, bool $refresh = false): ?string
{
    static $cache = [];
    if (!$refresh && array_key_exists($projectId, $cache)) { return $cache[$projectId]; }
    try {
        $stmt = $pdo->prepare('SELECT setting_value FROM settings WHERE setting_key = :k');
        $stmt->execute([':k' => 'period_lock_' . $projectId]);
        $v = $stmt->fetchColumn();
    } catch (Throwable $e) {
        $v = null;
    }
    $v = $v && preg_match('/^\d{4}-\d{2}-\d{2}$/', (string)$v) ? (string)$v : null;
    return $cache[$projectId] = $v;
}

/** ذخیرهٔ تاریخ قفل دوره (null یعنی باز کردن کامل) */
function setPeriodLockDate(PDO $pdo, int $projectId, ?string $date): void
{
    $key = 'period_lock_' . $projectId;
    if ($date === null || $date === '') {
        $pdo->prepare('DELETE FROM settings WHERE setting_key = :k')->execute([':k' => $key]);
    } else {
        $pdo->prepare('DELETE FROM settings WHERE setting_key = :k')->execute([':k' => $key]);
        $pdo->prepare('INSERT INTO settings (setting_key, setting_value) VALUES (:k, :v)')
            ->execute([':k' => $key, ':v' => $date]);
    }
    periodLockDate($pdo, $projectId, true);
}

/**
 * اگر تاریخ سند داخل دورهٔ بسته‌شده باشد، پیام خطا برمی‌گرداند؛ در غیر این‌صورت null.
 * سوپر ادمین محدود نمی‌شود.
 */
function periodLockError(PDO $pdo, int $projectId, ?string $date, array $user): ?string
{
    if (($user['role_key'] ?? '') === 'super_admin' || !$date) { return null; }
    $lock = periodLockDate($pdo, $projectId);
    if ($lock && $date <= $lock) {
        return 'دفتر مالی تا تاریخ ' . $lock . ' (' . toJalali($lock) . ') بسته شده است؛ '
             . 'ثبت یا تغییر سند با تاریخ ' . $date . ' ممکن نیست. برای اصلاح با سوپر ادمین تماس بگیرید.';
    }
    return null;
}

/**
 * شناسهٔ کتگوری «متفرقه» (اگر نبود ساخته می‌شود)
 * برای اینکه هیچ مصرفی بدون کتگوری نماند و از نمودارها و گزارش‌ها جا نیفتد.
 */
function ensureMiscCategory(PDO $pdo): ?int
{
    static $id = null;
    if ($id !== null) { return $id; }
    $stmt = $pdo->prepare("SELECT id FROM expense_categories WHERE name_fa = 'متفرقه' LIMIT 1");
    $stmt->execute();
    $found = $stmt->fetchColumn();
    if ($found) { return $id = (int)$found; }
    try {
        $pdo->prepare("INSERT INTO expense_categories (name_fa) VALUES ('متفرقه')")->execute();
        return $id = (int)$pdo->lastInsertId();
    } catch (Throwable $e) {
        return null;
    }
}

/**
 * آیا رکورد موردنظر واقعاً متعلق به همین پروژه است؟
 * جلوی «نشت بین‌پروژه‌ای» را می‌گیرد: مثلاً ثبت مصرف پروژهٔ A روی کهاتهٔ پروژهٔ B.
 * $table باید از فهرست سفید باشد (نام جدول مستقیماً در SQL می‌رود).
 */
function belongsToProject(PDO $pdo, string $table, $id, int $projectId): bool
{
    $allowed = [
        'kahta_accounts', 'expenses', 'money_receipts', 'kahta_advances', 'revenue_to_sarafi',
        'customers', 'contracts', 'contractor_settlements', 'machinery', 'machinery_logs',
        'employees', 'employee_attendance', 'employee_leaves', 'payrolls',
        'materials', 'material_purchases', 'project_invoices',
    ];
    $id = (int)$id;
    if ($id <= 0 || !in_array($table, $allowed, true)) {
        return false;
    }
    $stmt = $pdo->prepare('SELECT COUNT(*) FROM `' . $table . '` WHERE id = :id AND project_id = :pid');
    $stmt->execute([':id' => $id, ':pid' => $projectId]);
    return (int)$stmt->fetchColumn() > 0;
}

/**
 * کوتاه‌کردن امن یک رشته تا حداکثر طول ستون دیتابیس (جلوگیری از خطای MySQL در حالت strict)
 */
function limitLen(?string $value, int $max): ?string
{
    if ($value === null) { return null; }
    $value = trim($value);
    return mb_substr($value, 0, $max, 'UTF-8');
}

/**
 * آیا رکوردهای وابسته وجود دارند؟ (برای جلوگیری از حذف رکورد دارای گردش مالی)
 * خروجی: آرایهٔ ['عنوان فارسی' => تعداد] فقط برای مواردی که تعدادشان بیشتر از صفر است.
 * $deps به شکل [['جدول', 'ستون', 'برچسب فارسی'], ...]
 */
function countDependents(PDO $pdo, array $deps, int $id): array
{
    $found = [];
    foreach ($deps as [$table, $column, $label]) {
        try {
            $stmt = $pdo->prepare('SELECT COUNT(*) FROM `' . $table . '` WHERE `' . $column . '` = :id');
            $stmt->execute([':id' => $id]);
            $n = (int)$stmt->fetchColumn();
            if ($n > 0) { $found[$label] = $n; }
        } catch (Throwable $e) {
            // جدول هنوز ساخته نشده — نادیده گرفته می‌شود
        }
    }
    return $found;
}

/** متن فارسی «این رکورد حذف نمی‌شود چون ...» از خروجی countDependents() */
function dependentsMessage(array $found, string $what, string $instead): string
{
    $parts = [];
    foreach ($found as $label => $n) { $parts[] = $n . ' ' . $label; }
    return 'این ' . $what . ' حذف نشد چون در سیستم گردش دارد (' . implode('، ', $parts) . '). '
         . 'برای حفظ تاریخچهٔ مالی، به‌جای حذف ' . $instead;
}

/**
 * تبدیل تاریخ میلادی (Y-m-d) به تاریخ شمسی/هجری خورشیدی
 * خروجی نمونه: ۱۴۰۵/۰۷/۰۶ (با ارقام فارسی) یا 1405/07/06
 */
function toJalali(?string $gregorian, bool $persianDigits = true): string
{
    if (!$gregorian) { return ''; }
    $ts = strtotime($gregorian);
    if ($ts === false) { return ''; }
    $gy = (int)date('Y', $ts); $gm = (int)date('n', $ts); $gd = (int)date('j', $ts);

    $gDaysInMonth = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
    $jDaysInMonth = [31, 31, 31, 31, 31, 31, 30, 30, 30, 30, 30, 29];

    $gy2 = $gm > 2 ? $gy + 1 : $gy;
    $days = 355666 + (365 * $gy) + (int)(($gy2 + 3) / 4) - (int)(($gy2 + 99) / 100)
          + (int)(($gy2 + 399) / 400) + $gd;
    for ($i = 0; $i < $gm - 1; $i++) { $days += $gDaysInMonth[$i]; }

    $jy = -1595 + (33 * (int)($days / 12053));
    $days %= 12053;
    $jy += 4 * (int)($days / 1461);
    $days %= 1461;
    if ($days > 365) {
        $jy += (int)(($days - 1) / 365);
        $days = ($days - 1) % 365;
    }
    $jm = 0; $jd = 0;
    for ($i = 0; $i < 12; $i++) {
        if ($days < $jDaysInMonth[$i]) { $jm = $i + 1; $jd = $days + 1; break; }
        $days -= $jDaysInMonth[$i];
    }
    if ($jm === 0) { $jm = 12; $jd = $days + 1; }

    $out = sprintf('%04d/%02d/%02d', $jy, $jm, $jd);
    if ($persianDigits) {
        $out = strtr($out, ['0' => '۰', '1' => '۱', '2' => '۲', '3' => '۳', '4' => '۴',
                            '5' => '۵', '6' => '۶', '7' => '۷', '8' => '۸', '9' => '۹']);
    }
    return $out;
}

/** تبدیل رشته ورودی تاریخ (yyyy-mm-dd) به مقدار معتبر یا null */
function sanitizeDate(?string $date): ?string
{
    if (!$date) {
        return null;
    }
    $d = DateTime::createFromFormat('Y-m-d', $date);
    return ($d && $d->format('Y-m-d') === $date) ? $date : null;
}

/** صفحه‌بندی ساده - محاسبه آفست */
function paginate(int $totalRows, int $perPage, int $currentPage): array
{
    $totalPages = max(1, (int)ceil($totalRows / $perPage));
    $currentPage = max(1, min($currentPage, $totalPages));
    $offset = ($currentPage - 1) * $perPage;
    return [$totalPages, $currentPage, $offset];
}

/** ساخت رشته کوئری برای لینک‌های صفحه‌بندی/فیلتر با نگه‌داشتن پارامترهای فعلی */
function queryWith(array $overrides): string
{
    $params = array_merge($_GET, $overrides);
    return '?' . http_build_query($params);
}

/**
 * محاسبه مبلغ معادل (تبدیل‌شده) بر اساس مبلغ اصلی و نرخ تبدیل ارز.
 * اگر نرخ معتبر نباشد، null برمی‌گرداند.
 */
function calcExchangeAmount(float $amount, ?float $rate): ?float
{
    if ($rate === null || $rate <= 0 || $amount <= 0) {
        return null;
    }
    return round($amount * $rate, 2);
}
