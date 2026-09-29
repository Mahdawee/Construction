<?php
/**
 * قفل دورهٔ مالی — «بستن دفتر» تا یک تاریخ مشخص برای هر پروژه
 *
 * بعد از بستن دفتر، کاربران عادی (مدیر پروژه، محاسب، ناظر) نمی‌توانند سندی با تاریخ
 * تا آن روز ثبت، ویرایش یا حذف کنند. فقط سوپر ادمین می‌تواند.
 */
require_once __DIR__ . '/../config/config.php';
require_once __DIR__ . '/../includes/auth.php';

$user = requireRole(['super_admin']);
$pdo = getDb();
$pageTitle = 'قفل دورهٔ مالی';

$projects = accessibleProjects($pdo, $user);

if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    verifyCsrf();
    $pid = (int)($_POST['project_id'] ?? 0);
    $action = $_POST['action'] ?? '';
    $valid = false;
    foreach ($projects as $p) { if ((int)$p['id'] === $pid) { $valid = true; break; } }
    if (!$valid) {
        flash('danger', 'پروژه معتبر نیست.');
    } elseif ($action === 'unlock') {
        setPeriodLockDate($pdo, $pid, null);
        auditLog('update', 'settings', $pid, 'باز کردن قفل دورهٔ مالی پروژه');
        flash('success', 'قفل دورهٔ مالی این پروژه برداشته شد.');
    } else {
        $date = sanitizeDate($_POST['lock_date'] ?? null);
        if (!$date) {
            flash('danger', 'تاریخ معتبر نیست.');
        } else {
            setPeriodLockDate($pdo, $pid, $date);
            auditLog('update', 'settings', $pid, 'بستن دفتر مالی تا تاریخ ' . $date);
            flash('success', 'دفتر مالی این پروژه تا تاریخ ' . $date . ' بسته شد.');
        }
    }
    redirect('period_lock.php');
}

include __DIR__ . '/../includes/header.php';
?>
<div class="card" style="max-width:900px">
    <div class="card-header"><i class="fa-solid fa-lock"></i> قفل دورهٔ مالی (بستن دفتر)</div>
    <div class="card-body">
        <div class="alert alert-info py-2 small">
            وقتی حساب یک ماه یا یک سال را بستید، تاریخ آن را این‌جا ثبت کنید. بعد از آن
            <strong>مدیر پروژه، محاسب و ناظر</strong> نمی‌توانند سندی با تاریخ تا آن روز ثبت، ویرایش یا حذف کنند
            و پیام روشن می‌گیرند. سوپر ادمین همیشه می‌تواند (برای اصلاحات ضروری).
        </div>
        <div class="table-responsive">
            <table class="table table-hover align-middle mb-0">
                <thead><tr><th>پروژه</th><th>وضعیت دفتر</th><th>بستن تا تاریخ</th><th>عملیات</th></tr></thead>
                <tbody>
                <?php foreach ($projects as $p): $lock = periodLockDate($pdo, (int)$p['id'], true); ?>
                <tr>
                    <td><?= e($p['name']) ?><div><small class="text-muted"><?= e($p['company_name']) ?></small></div></td>
                    <td>
                        <?php if ($lock): ?>
                            <span class="badge bg-danger">بسته تا <?= e($lock) ?></span>
                            <div><small class="text-muted"><?= toJalali($lock) ?></small></div>
                        <?php else: ?>
                            <span class="badge bg-success">باز</span>
                        <?php endif; ?>
                    </td>
                    <td>
                        <form method="post" class="d-flex gap-1">
                            <input type="hidden" name="csrf_token" value="<?= e(csrfToken()) ?>">
                            <input type="hidden" name="project_id" value="<?= (int)$p['id'] ?>">
                            <input type="date" name="lock_date" class="form-control form-control-sm" value="<?= e($lock ?: '') ?>" style="max-width:170px">
                            <button class="btn btn-sm btn-primary"><i class="fa-solid fa-lock"></i> بستن</button>
                        </form>
                    </td>
                    <td>
                        <?php if ($lock): ?>
                        <form method="post">
                            <input type="hidden" name="csrf_token" value="<?= e(csrfToken()) ?>">
                            <input type="hidden" name="project_id" value="<?= (int)$p['id'] ?>">
                            <input type="hidden" name="action" value="unlock">
                            <button class="btn btn-sm btn-outline-danger" data-confirm="قفل دورهٔ مالی این پروژه برداشته شود؟"><i class="fa-solid fa-lock-open"></i> باز کردن</button>
                        </form>
                        <?php endif; ?>
                    </td>
                </tr>
                <?php endforeach; ?>
                <?php if (empty($projects)): ?>
                <tr><td colspan="4" class="text-center text-muted py-3">پروژه‌ای وجود ندارد</td></tr>
                <?php endif; ?>
                </tbody>
            </table>
        </div>
    </div>
</div>
<?php include __DIR__ . '/../includes/footer.php'; ?>
