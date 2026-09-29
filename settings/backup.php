<?php
/**
 * پشتیبان‌گیری از دیتابیس با یک کلیک (فقط سوپر ادمین)
 *
 * یک فایل .sql کامل (ساختار + داده‌ها) می‌سازد و مستقیم دانلود می‌کند؛ بدون نیاز به
 * phpMyAdmin یا دسترسی به خط فرمان. همین فایل را می‌توان بعداً از تب Import برگرداند.
 */
require_once __DIR__ . '/../config/config.php';
require_once __DIR__ . '/../includes/auth.php';

$user = requireRole(['super_admin']);
$pdo = getDb();
$pageTitle = 'پشتیبان‌گیری از دیتابیس';

/** فهرست جدول‌های دیتابیس (سازگار با MySQL و SQLite) */
function backupTableList(PDO $pdo): array
{
    $driver = $pdo->getAttribute(PDO::ATTR_DRIVER_NAME);
    $sql = $driver === 'sqlite'
        ? "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name"
        : 'SHOW TABLES';
    $tables = [];
    foreach ($pdo->query($sql)->fetchAll(PDO::FETCH_NUM) as $row) {
        $tables[] = $row[0];
    }
    return $tables;
}

/** یک مقدار را برای درج در فایل SQL امن می‌کند */
function backupQuote(PDO $pdo, $value): string
{
    if ($value === null) { return 'NULL'; }
    if (is_int($value) || is_float($value)) { return (string)$value; }
    return $pdo->quote((string)$value);
}

if (($_POST['action'] ?? '') === 'download') {
    verifyCsrf();
    $driver = $pdo->getAttribute(PDO::ATTR_DRIVER_NAME);
    $tables = backupTableList($pdo);
    $fileName = 'backup_' . DB_NAME . '_' . date('Y-m-d_H-i') . '.sql';

    while (ob_get_level() > 0) { ob_end_clean(); }
    header('Content-Type: application/sql; charset=utf-8');
    header('Content-Disposition: attachment; filename="' . $fileName . '"');
    header('Cache-Control: no-store');

    echo "-- نسخهٔ پشتیبان سیستم مدیریت مالی پروژه‌های ساختمانی\n";
    echo '-- دیتابیس: ' . DB_NAME . ' | تاریخ: ' . date('Y-m-d H:i:s') . ' (' . toJalali(date('Y-m-d')) . ")\n";
    echo "-- بازیابی: phpMyAdmin > دیتابیس خالی > Import > همین فایل > Go\n";
    echo "-- ---------------------------------------------------------------------------\n\n";
    echo "SET NAMES utf8mb4;\nSET FOREIGN_KEY_CHECKS = 0;\n\n";

    foreach ($tables as $table) {
        // ساختار جدول
        if ($driver === 'mysql') {
            $create = $pdo->query('SHOW CREATE TABLE `' . $table . '`')->fetch(PDO::FETCH_NUM);
            if (!empty($create[1])) {
                echo "DROP TABLE IF EXISTS `$table`;\n" . $create[1] . ";\n\n";
            }
        }
        // داده‌ها (دسته‌های ۲۰۰تایی تا فایل قابل ایمپورت بماند)
        $rows = $pdo->query('SELECT * FROM `' . $table . '`');
        $buffer = [];
        $cols = null;
        foreach ($rows as $row) {
            if ($cols === null) {
                $cols = '`' . implode('`, `', array_keys($row)) . '`';
            }
            $vals = [];
            foreach ($row as $v) { $vals[] = backupQuote($pdo, $v); }
            $buffer[] = '(' . implode(', ', $vals) . ')';
            if (count($buffer) >= 200) {
                echo "INSERT INTO `$table` ($cols) VALUES\n" . implode(",\n", $buffer) . ";\n";
                $buffer = [];
            }
        }
        if ($buffer) {
            echo "INSERT INTO `$table` ($cols) VALUES\n" . implode(",\n", $buffer) . ";\n";
        }
        echo "\n";
        flush();
    }
    echo "SET FOREIGN_KEY_CHECKS = 1;\n-- پایان نسخهٔ پشتیبان\n";
    auditLog('create', 'database', null, 'دانلود نسخهٔ پشتیبان دیتابیس');
    exit;
}

// آمار برای نمایش
$tables = backupTableList($pdo);
$totalRows = 0;
$tableStats = [];
foreach ($tables as $tbl) {
    try {
        $n = (int)$pdo->query('SELECT COUNT(*) FROM `' . $tbl . '`')->fetchColumn();
    } catch (Throwable $e) { $n = 0; }
    $tableStats[$tbl] = $n;
    $totalRows += $n;
}
arsort($tableStats);

include __DIR__ . '/../includes/header.php';
?>
<div class="row">
    <div class="col-lg-7">
        <div class="card mb-3">
            <div class="card-header"><i class="fa-solid fa-download"></i> نسخهٔ پشتیبان دیتابیس</div>
            <div class="card-body">
                <p class="mb-2">با یک کلیک یک فایل <code>.sql</code> شامل <strong>ساختار و تمام داده‌های</strong> سیستم دانلود می‌شود.</p>
                <ul class="small text-muted">
                    <li>فایل را در جای امن (فلش یا کمپیوتر دیگر) نگه دارید؛ هفته‌ای یک‌بار توصیه می‌شود.</li>
                    <li>برای بازگرداندن: phpMyAdmin ← یک دیتابیس خالی ← تب <strong>Import</strong> ← همین فایل ← Go.</li>
                    <li>فایل‌های ضمیمه (پوشه‌های <code>uploads/</code> و <code>company_logos/</code>) جداگانه کپی شوند.</li>
                </ul>
                <form method="post" class="d-inline">
                    <input type="hidden" name="csrf_token" value="<?= e(csrfToken()) ?>">
                    <input type="hidden" name="action" value="download">
                    <button type="submit" class="btn btn-primary">
                        <i class="fa-solid fa-file-arrow-down"></i> دانلود نسخهٔ پشتیبان (<?= number_format($totalRows) ?> رکورد)
                    </button>
                </form>
                <a href="<?= BASE_URL ?>/index.php" class="btn btn-outline-secondary">بازگشت</a>
            </div>
        </div>
    </div>
    <div class="col-lg-5">
        <div class="card">
            <div class="card-header">حجم داده‌ها</div>
            <div class="table-responsive" style="max-height:340px;overflow:auto">
                <table class="table table-sm table-striped mb-0">
                    <tbody>
                    <?php foreach ($tableStats as $tbl => $n): if ($n === 0) continue; ?>
                        <tr><td><code><?= e($tbl) ?></code></td><td class="text-start"><?= number_format($n) ?></td></tr>
                    <?php endforeach; ?>
                    </tbody>
                </table>
            </div>
        </div>
    </div>
</div>
<?php include __DIR__ . '/../includes/footer.php'; ?>
