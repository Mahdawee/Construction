<?php
/**
 * ---------------------------------------------------------------------------
 * بررسی و به‌روزرسانی خودکار ساختار دیتابیس
 * ---------------------------------------------------------------------------
 * وقتی فایل‌های نسخهٔ جدید برنامه را کپی می‌کنید ولی جدول‌های تازه هنوز در
 * دیتابیس ساخته نشده‌اند، PHP خطای «Table doesn't exist» می‌داد. با این فایل:
 *
 *   • برنامه خودش نبودِ جدول‌ها را تشخیص می‌دهد،
 *   • فایل مهاجرت مربوطه را از پوشهٔ database اجرا می‌کند (بی‌خطر و تکرارپذیر)،
 *   • و اگر کاربر دیتابیس اجازهٔ ساخت جدول نداشته باشد، به‌جای خطای قرمز PHP
 *     یک صفحهٔ راهنمای فارسی با روش دستی نشان می‌دهد.
 *
 * هیچ جدول یا دادهٔ موجودی حذف یا تغییر داده نمی‌شود.
 */

/** آیا جدول در دیتابیس وجود دارد؟ (نتیجه در همان درخواست کش می‌شود) */
function schemaTableExists(PDO $pdo, string $table, bool $refresh = false): bool
{
    static $cache = [];
    if (!$refresh && array_key_exists($table, $cache)) {
        return $cache[$table];
    }
    $safe = str_replace('`', '', $table);
    try {
        // یک پرس‌وجوی بسیار سبک: اگر جدول نباشد استثنا می‌دهد
        $pdo->query('SELECT 1 FROM `' . $safe . '` LIMIT 0');
        $cache[$table] = true;
    } catch (Throwable $e) {
        $cache[$table] = false;
    }
    return $cache[$table];
}

/**
 * جدا کردن دستورهای یک فایل SQL بر اساس «;»
 * (نقطه‌ویرگول داخل رشته‌ها و کامنت‌ها نادیده گرفته می‌شود)
 */
function schemaSplitSql(string $sql): array
{
    $statements = [];
    $current = '';
    $len = strlen($sql);
    $inSingle = $inDouble = $inBacktick = $inLineComment = $inBlockComment = false;

    for ($i = 0; $i < $len; $i++) {
        $ch = $sql[$i];
        $next = $i + 1 < $len ? $sql[$i + 1] : '';

        if ($inLineComment) {
            $current .= $ch;
            if ($ch === "\n") { $inLineComment = false; }
            continue;
        }
        if ($inBlockComment) {
            $current .= $ch;
            if ($ch === '*' && $next === '/') { $current .= $next; $i++; $inBlockComment = false; }
            continue;
        }
        if (!$inSingle && !$inDouble && !$inBacktick) {
            if ($ch === '-' && $next === '-') { $inLineComment = true; $current .= $ch; continue; }
            if ($ch === '#') { $inLineComment = true; $current .= $ch; continue; }
            if ($ch === '/' && $next === '*') { $inBlockComment = true; $current .= $ch; continue; }
        }
        if ($ch === "'" && !$inDouble && !$inBacktick) { $inSingle = !$inSingle; }
        elseif ($ch === '"' && !$inSingle && !$inBacktick) { $inDouble = !$inDouble; }
        elseif ($ch === '`' && !$inSingle && !$inDouble) { $inBacktick = !$inBacktick; }

        if ($ch === ';' && !$inSingle && !$inDouble && !$inBacktick) {
            $statements[] = $current;
            $current = '';
            continue;
        }
        $current .= $ch;
    }
    if (trim($current) !== '') {
        $statements[] = $current;
    }

    // حذف دستورهای خالی یا فقط-کامنت
    return array_values(array_filter(array_map('trim', $statements), static function ($st) {
        $clean = trim(preg_replace('/^\s*(--[^\n]*|#[^\n]*|\/\*[\s\S]*?\*\/)\s*/m', '', $st));
        return $clean !== '';
    }));
}

/** اجرای یک فایل SQL (در صورت خطا استثنا پرتاب می‌شود) */
function schemaRunSqlFile(PDO $pdo, string $file): int
{
    if (!is_file($file)) {
        throw new RuntimeException('فایل به‌روزرسانی پیدا نشد: ' . $file);
    }
    $sql = file_get_contents($file);
    if ($sql === false || trim($sql) === '') {
        throw new RuntimeException('فایل به‌روزرسانی خالی است: ' . $file);
    }
    $count = 0;
    foreach (schemaSplitSql($sql) as $statement) {
        $pdo->exec($statement);
        $count++;
    }
    return $count;
}

/**
 * اطمینان از وجود جدول‌های یک بخش؛ در صورت نبودن، فایل مهاجرت اجرا می‌شود.
 *
 * @param string[] $tables      نام جدول‌های لازم
 * @param string   $migration   نام فایل داخل پوشهٔ database
 * @return array{ok:bool,created:bool,missing:string[],error:string}
 */
function schemaEnsureTables(PDO $pdo, array $tables, string $migration, string $cacheKey = ''): array
{
    $result = ['ok' => true, 'created' => false, 'missing' => [], 'error' => ''];
    $cacheKey = $cacheKey ?: md5($migration);

    // اگر در همین نشست یک‌بار بررسی و تائید شده، دوباره به دیتابیس دست نمی‌زنیم
    if (!empty($_SESSION['__schema_ok'][$cacheKey])) {
        return $result;
    }

    $missing = [];
    foreach ($tables as $table) {
        if (!schemaTableExists($pdo, $table)) {
            $missing[] = $table;
        }
    }
    if (!$missing) {
        $_SESSION['__schema_ok'][$cacheKey] = true;
        return $result;
    }

    $result['missing'] = $missing;
    try {
        schemaRunSqlFile($pdo, __DIR__ . '/../database/' . $migration);
        // بررسی دوباره (بدون استفاده از کش)
        foreach ($tables as $table) {
            if (!schemaTableExists($pdo, $table, true)) {
                throw new RuntimeException('جدول «' . $table . '» ساخته نشد.');
            }
        }
        $result['created'] = true;
        $_SESSION['__schema_ok'][$cacheKey] = true;
        if (function_exists('auditLog')) {
            auditLog('update', 'database', null, 'ساخت خودکار جدول‌های: ' . implode('، ', $missing));
        }
    } catch (Throwable $e) {
        $result['ok'] = false;
        $result['error'] = $e->getMessage();
    }
    return $result;
}

/**
 * نگهبان صفحه‌ها: اگر جدول‌ها نبودند و ساخته هم نشدند، به‌جای خطای PHP یک
 * صفحهٔ راهنمای فارسی نشان می‌دهد و اجرای صفحه را متوقف می‌کند.
 */
function schemaRequireTables(PDO $pdo, array $tables, string $migration, string $sectionTitle = ''): void
{
    $status = schemaEnsureTables($pdo, $tables, $migration);
    if ($status['ok']) {
        if ($status['created'] && function_exists('flash')) {
            flash('info', 'جدول‌های این بخش برای اولین بار ساخته شد و بخش آمادهٔ استفاده است.');
        }
        return;
    }

    $GLOBALS['__schema_error']   = $status;
    $GLOBALS['__schema_file']    = $migration;
    $GLOBALS['__schema_section'] = $sectionTitle;
    include __DIR__ . '/../database/upgrade_needed.php';
    exit;
}

/**
 * آیا ستون موردنظر در جدول وجود دارد؟ (روش قابل حمل: خواندن صفر سطر از همان ستون)
 */
function schemaColumnExists(PDO $pdo, string $table, string $column, bool $refresh = false): bool
{
    static $cache = [];
    $key = $table . '.' . $column;
    if (!$refresh && isset($cache[$key])) {
        return $cache[$key];
    }
    try {
        $pdo->query('SELECT `' . $column . '` FROM `' . $table . '` LIMIT 0');
        return $cache[$key] = true;
    } catch (Throwable $e) {
        return $cache[$key] = false;
    }
}

/**
 * اطمینان از وجود جدول‌ها و ستون‌های یک نسخه؛ در صورت نبود، فایل مهاجرت اجرا می‌شود.
 * $columns به شکل ['machinery' => ['kahta_account_id']] داده می‌شود.
 */
function schemaEnsureSchema(PDO $pdo, array $tables, array $columns, string $migration, string $cacheKey = ''): array
{
    $result = ['ok' => true, 'created' => false, 'missing' => [], 'error' => ''];
    $cacheKey = $cacheKey ?: md5($migration . serialize($columns));
    if (!empty($_SESSION['__schema_ok'][$cacheKey])) {
        return $result;
    }

    $missing = [];
    foreach ($tables as $table) {
        if (!schemaTableExists($pdo, $table)) { $missing[] = $table; }
    }
    foreach ($columns as $table => $cols) {
        if (!schemaTableExists($pdo, $table)) { continue; }
        foreach ((array)$cols as $col) {
            if (!schemaColumnExists($pdo, $table, $col)) { $missing[] = $table . '.' . $col; }
        }
    }
    if (!$missing) {
        $_SESSION['__schema_ok'][$cacheKey] = true;
        return $result;
    }

    $result['missing'] = $missing;
    try {
        schemaRunSqlFile($pdo, __DIR__ . '/../database/' . $migration);
        foreach ($tables as $table) {
            if (!schemaTableExists($pdo, $table, true)) {
                throw new RuntimeException('جدول «' . $table . '» ساخته نشد.');
            }
        }
        foreach ($columns as $table => $cols) {
            foreach ((array)$cols as $col) {
                if (!schemaColumnExists($pdo, $table, $col, true)) {
                    throw new RuntimeException('ستون «' . $table . '.' . $col . '» ساخته نشد.');
                }
            }
        }
        $result['created'] = true;
        $_SESSION['__schema_ok'][$cacheKey] = true;
        if (function_exists('auditLog')) {
            auditLog('update', 'database', null, 'به‌روزرسانی خودکار دیتابیس: ' . implode('، ', $missing));
        }
    } catch (Throwable $e) {
        $result['ok'] = false;
        $result['error'] = $e->getMessage();
    }
    return $result;
}

/** نگهبان صفحه‌ها برای جدول‌ها + ستون‌ها (نسخهٔ کامل‌تر schemaRequireTables) */
function schemaRequireSchema(PDO $pdo, array $tables, array $columns, string $migration, string $sectionTitle = ''): void
{
    $status = schemaEnsureSchema($pdo, $tables, $columns, $migration);
    if ($status['ok']) {
        if ($status['created'] && function_exists('flash')) {
            flash('info', 'دیتابیس برای این بخش به‌طور خودکار به‌روزرسانی شد.');
        }
        return;
    }
    $GLOBALS['__schema_error']   = $status;
    $GLOBALS['__schema_file']    = $migration;
    $GLOBALS['__schema_section'] = $sectionTitle;
    include __DIR__ . '/../database/upgrade_needed.php';
    exit;
}

/**
 * ساخت کهاتهٔ خودکار (نوع M) برای ماشین‌هایی که هنوز کهاته ندارند.
 * هزینهٔ اجرا ناچیز است و نتیجه در نشست کش می‌شود.
 */
function backfillMachineryKahtas(PDO $pdo, int $projectId): int
{
    if (!schemaColumnExists($pdo, 'machinery', 'kahta_account_id')) {
        return 0;
    }
    $stmt = $pdo->prepare('SELECT id, name, plate_or_serial_no FROM machinery WHERE project_id = :pid AND (kahta_account_id IS NULL OR kahta_account_id = 0)');
    $stmt->execute([':pid' => $projectId]);
    $rows = $stmt->fetchAll();
    if (!$rows) {
        return 0;
    }
    $added = 0;
    $upd = $pdo->prepare('UPDATE machinery SET kahta_account_id = :kid WHERE id = :id');
    foreach ($rows as $m) {
        $label = $m['name'] . ($m['plate_or_serial_no'] ? ' (' . $m['plate_or_serial_no'] . ')' : '');
        $kid = createAutoKahtaAccount($pdo, $projectId, 'M', $label, null, 'ایجاد خودکار به همراه ماشین: ' . $m['name']);
        if ($kid) {
            $upd->execute([':kid' => $kid, ':id' => (int)$m['id']]);
            $added++;
        }
    }
    if ($added && function_exists('auditLog')) {
        auditLog('create', 'kahta_accounts', null, 'ایجاد خودکار کهاته برای ' . $added . ' ماشین');
    }
    return $added;
}

/** فهرست آمادهٔ مواد پرکاربرد (برای دکمهٔ «افزودن فهرست پیش‌فرض») */
function defaultMaterialsList(): array
{
    return [
        ['سمنت', 'بوجی', 'مصالح ساختمانی'],
        ['سیخ گول', 'کیلو', 'آهن‌آلات'],
        ['سیخ چهارکنج', 'کیلو', 'آهن‌آلات'],
        ['سیم تار (بایندنگ)', 'کیلو', 'آهن‌آلات'],
        ['کرش', 'موټر', 'مصالح ساختمانی'],
        ['ریگ', 'موټر', 'مصالح ساختمانی'],
        ['جغل', 'موټر', 'مصالح ساختمانی'],
        ['خاک', 'موټر', 'مصالح ساختمانی'],
        ['خشت پخته', 'دانه', 'مصالح ساختمانی'],
        ['بلاک سمنتی', 'دانه', 'مصالح ساختمانی'],
        ['سنگ', 'موټر', 'مصالح ساختمانی'],
        ['چوب', 'متر مکعب', 'مصالح ساختمانی'],
        ['میخ', 'کیلو', 'متفرقه'],
        ['رنگ', 'لیتر', 'متفرقه'],
        ['لوله پی‌وی‌سی', 'دانه', 'متفرقه'],
        ['تیل دیزل', 'لیتر', 'سوخت'],
    ];
}

/** درج فهرست پیش‌فرض مواد برای یک پروژه (موارد تکراری دوباره ثبت نمی‌شوند) */
function seedDefaultMaterials(PDO $pdo, int $projectId, ?int $userId = null): int
{
    $check  = $pdo->prepare('SELECT COUNT(*) FROM materials WHERE project_id = :pid AND name = :name');
    $insert = $pdo->prepare('INSERT INTO materials (project_id, name, unit, category, created_by)
                             VALUES (:pid, :name, :unit, :cat, :uid)');
    $added = 0;
    foreach (defaultMaterialsList() as [$name, $unit, $category]) {
        $check->execute([':pid' => $projectId, ':name' => $name]);
        if ((int)$check->fetchColumn() > 0) {
            continue;   // از قبل موجود است
        }
        $insert->execute([':pid' => $projectId, ':name' => $name, ':unit' => $unit, ':cat' => $category, ':uid' => $userId]);
        $added++;
    }
    return $added;
}
