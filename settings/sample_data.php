<?php
/**
 * نصب و حذف «دیتای نمونه» با یک کلیک (فقط سوپر ادمین)
 *
 * نکته: این صفحه عمداً در پوشهٔ settings است، نه در پوشهٔ database؛ چون router.php
 * (حالت اجرا روی یک پورت با start.bat / start.sh) کل پوشهٔ database را می‌بندد.
 * فایل‌های SQL همچنان در پوشهٔ database می‌مانند و فقط از سمت سرور خوانده می‌شوند.
 *
 * این صفحه فایل‌های database/sample_data.sql و database/sample_data_remove.sql را
 * از داخل خود برنامه اجرا می‌کند تا کاربر برای آزمایش سیستم مجبور نشود با
 * phpMyAdmin کار کند. همهٔ رکوردهای نمونه شناسهٔ ۹۰۰۰ به بالا دارند، بنابراین
 * حذف آن‌ها هیچ آسیبی به داده‌های واقعی نمی‌رساند.
 */
require_once __DIR__ . '/../config/config.php';
require_once __DIR__ . '/../includes/auth.php';
require_once __DIR__ . '/../includes/schema.php';

$user = requireRole(['super_admin']);
$pdo = getDb();
$pageTitle = 'دیتای نمونه (آزمایشی)';

$sampleFile = __DIR__ . '/../database/sample_data.sql';
$removeFile = __DIR__ . '/../database/sample_data_remove.sql';

/** شناسهٔ پروژهٔ نمونه (همان مقداری که در sample_data.sql ثبت می‌شود) */
const SAMPLE_PROJECT_ID = 9000;

/** جدول‌هایی که دیتای نمونه در آن‌ها رکورد می‌سازد */
$sampleTables = [
    'projects'               => 'پروژهٔ نمونه',
    'kahta_accounts'         => 'کهاته‌ها',
    'money_receipts'         => 'رسیدات پول',
    'expenses'               => 'مصارف',
    'kahta_advances'         => 'پیش‌پرداخت‌ها',
    'revenue_to_sarafi'      => 'عواید تسلیم به صرافی',
    'customers'              => 'مشتریان',
    'contracts'              => 'قراردادها',
    'contractor_settlements' => 'تسویه قراردادی‌ها',
    'machinery'              => 'ماشین‌آلات',
    'machinery_logs'         => 'لاگ‌بوک ماشین‌آلات',
    'employees'              => 'کارمندان',
    'employee_attendance'    => 'حاضری روزانه',
    'employee_leaves'        => 'مرخصی‌ها',
    'payrolls'               => 'معاشات کارمندان',
    'materials'              => 'مواد ساختمانی',
    'material_purchases'     => 'خرید مواد',
    'project_invoices'       => 'صورت‌حساب‌های دولت',
    'users'                  => 'کاربران نمونه',
];

if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    verifyCsrf();
    $action = $_POST['action'] ?? '';

    if ($action === 'install') {
        try {
            // اگر جدول‌های نسخهٔ ۲.۲ هنوز ساخته نشده‌اند، اول آن‌ها را بساز
            $ensure = schemaEnsureTables($pdo, ['materials', 'material_purchases'], 'migrate_v2_2_materials.sql');
            if (!$ensure['ok']) {
                throw new RuntimeException($ensure['error']);
            }
            // جدول‌ها و ستون‌های نسخه ۲.۳ (حساب صرافی و کهاتهٔ ماشین‌آلات)
            $ensure23 = schemaEnsureSchema($pdo, ['project_invoices'], ['machinery' => ['kahta_account_id']], 'migrate_v2_3_sarafi.sql');
            if (!$ensure23['ok']) {
                throw new RuntimeException($ensure23['error']);
            }
            $count = schemaRunSqlFile($pdo, $sampleFile);
            // پروژهٔ جاری را روی پروژهٔ نمونه بگذار تا کاربر بلافاصله داده‌ها را ببیند
            $exists = (int)$pdo->query('SELECT COUNT(*) FROM projects WHERE id = ' . SAMPLE_PROJECT_ID)->fetchColumn();
            if ($exists) {
                $_SESSION['current_project_id'] = SAMPLE_PROJECT_ID;
            }
            auditLog('create', 'database', null, 'نصب دیتای نمونه (' . $count . ' دستور)');
            flash('success', 'دیتای نمونه نصب شد. پروژهٔ «پروژهٔ نمونه (آزمایشی)» ساخته و انتخاب شد؛ حالا می‌توانید همهٔ بخش‌های برنامه را با داده‌های آماده آزمایش کنید.');
        } catch (Throwable $e) {
            flash('danger', 'نصب دیتای نمونه انجام نشد: ' . $e->getMessage());
        }
        redirect('sample_data.php');
    }

    if ($action === 'remove') {
        try {
            $count = schemaRunSqlFile($pdo, $removeFile);
            // اگر پروژهٔ جاری همان پروژهٔ نمونه بود، به اولین پروژهٔ واقعی برگرد
            if ((int)($_SESSION['current_project_id'] ?? 0) === SAMPLE_PROJECT_ID) {
                $first = $pdo->query('SELECT MIN(id) FROM projects')->fetchColumn();
                if ($first) {
                    $_SESSION['current_project_id'] = (int)$first;
                } else {
                    unset($_SESSION['current_project_id']);
                }
            }
            auditLog('delete', 'database', null, 'حذف دیتای نمونه (' . $count . ' دستور)');
            flash('success', 'دیتای نمونه پاک شد و داده‌های واقعی شما دست‌نخورده باقی ماند.');
        } catch (Throwable $e) {
            flash('danger', 'حذف دیتای نمونه انجام نشد: ' . $e->getMessage());
        }
        redirect('sample_data.php');
    }
}

// شمارش رکوردهای نمونهٔ موجود (شناسهٔ ۹۰۰۰ به بالا)
$existing = 0;
$rowsPerTable = [];
foreach ($sampleTables as $table => $label) {
    $n = 0;
    if (schemaTableExists($pdo, $table)) {
        try {
            $n = (int)$pdo->query('SELECT COUNT(*) FROM `' . $table . '` WHERE id >= 9000')->fetchColumn();
        } catch (Throwable $e) {
            $n = 0;
        }
    }
    $rowsPerTable[$label] = $n;
    $existing += $n;
}
$filesOk = is_file($sampleFile) && is_file($removeFile);

include __DIR__ . '/../includes/header.php';
?>
<div class="row">
    <div class="col-lg-8">
        <div class="card mb-3">
            <div class="card-header d-flex align-items-center justify-content-between flex-wrap gap-2">
                <span><i class="fa-solid fa-flask"></i> دیتای نمونه برای آزمایش سیستم</span>
                <?php if ($existing > 0): ?>
                    <span class="badge bg-success">نصب‌شده — <?= number_format($existing) ?> رکورد</span>
                <?php else: ?>
                    <span class="badge bg-secondary">نصب نشده</span>
                <?php endif; ?>
            </div>
            <div class="card-body">
                <p class="mb-2">با یک کلیک یک «پروژهٔ ساختگی کامل» ساخته می‌شود تا بتوانید همهٔ بخش‌های برنامه را با داده‌های واقع‌نما امتحان کنید؛ بدون اینکه لازم باشد چیزی را دستی وارد کنید.</p>
                <ul class="small text-muted mb-3">
                    <li>داده‌ها در یک پروژهٔ جداگانه به نام «پروژهٔ نمونه (آزمایشی)» ثبت می‌شوند و با پروژه‌های واقعی شما قاطی نمی‌شوند.</li>
                    <li>همهٔ رکوردهای نمونه شناسهٔ ۹۰۰۰ به بالا دارند و هر وقت بخواهید با یک کلیک پاک می‌شوند.</li>
                    <li>داده‌های واقعی شما تغییر نمی‌کند و اجرای دوبارهٔ نصب هم بی‌خطر است.</li>
                    <li>سه کاربر آزمایشی هم ساخته می‌شود: manager، accountant و viewer با رمز <code dir="ltr">Demo@1234</code>.</li>
                </ul>

                <?php if (!$filesOk): ?>
                    <div class="alert alert-warning mb-3">فایل‌های دیتای نمونه در پوشهٔ database پیدا نشد.</div>
                <?php endif; ?>

                <form method="post" class="d-inline">
                    <input type="hidden" name="csrf_token" value="<?= htmlspecialchars(csrfToken()) ?>">
                    <input type="hidden" name="action" value="install">
                    <button type="submit" class="btn btn-primary" <?= $filesOk ? '' : 'disabled' ?>
                            onclick="return confirm('دیتای نمونه نصب شود؟');">
                        <i class="fa-solid fa-download"></i> نصب دیتای نمونه
                    </button>
                </form>
                <form method="post" class="d-inline">
                    <input type="hidden" name="csrf_token" value="<?= htmlspecialchars(csrfToken()) ?>">
                    <input type="hidden" name="action" value="remove">
                    <button type="submit" class="btn btn-outline-danger" <?= ($filesOk && $existing > 0) ? '' : 'disabled' ?>
                            onclick="return confirm('همهٔ دیتای نمونه پاک شود؟');">
                        <i class="fa-solid fa-trash"></i> حذف دیتای نمونه
                    </button>
                </form>
                <a class="btn btn-outline-secondary" href="<?= BASE_URL ?>/index.php"><i class="fa-solid fa-gauge"></i> رفتن به داشبورد</a>
            </div>
        </div>
    </div>

    <div class="col-lg-4">
        <div class="card mb-3">
            <div class="card-header"><i class="fa-solid fa-list-check"></i> رکوردهای نمونهٔ موجود</div>
            <div class="table-responsive">
                <table class="table table-sm table-striped mb-0">
                    <tbody>
                    <?php foreach ($rowsPerTable as $label => $n): ?>
                        <tr>
                            <td><?= htmlspecialchars($label) ?></td>
                            <td class="text-start"><?= $n > 0 ? number_format($n) : '-' ?></td>
                        </tr>
                    <?php endforeach; ?>
                    </tbody>
                </table>
            </div>
        </div>
    </div>
</div>
<?php include __DIR__ . '/../includes/footer.php'; ?>
