<?php
require_once __DIR__ . '/../config/config.php';
require_once __DIR__ . '/../includes/auth.php';

$user = requireLogin();
$pdo = getDb();
$projectId = requireCurrentProject($pdo, $user);
$pageTitle = 'معاشات کارمندان';

$month = $_GET['month'] ?? date('Y-m');
if (!preg_match('/^\d{4}-\d{2}$/', $month)) { $month = date('Y-m'); }

$stmt = $pdo->prepare("SELECT pr.*, e.full_name, e.position, e.employment_type, c.code AS cur_code
    FROM payrolls pr JOIN employees e ON e.id = pr.employee_id
    LEFT JOIN currencies c ON c.id = pr.currency_id
    WHERE pr.project_id = :pid AND pr.pay_month = :mon ORDER BY e.full_name");
$stmt->execute([':pid' => $projectId, ':mon' => $month]);
$rows = $stmt->fetchAll();

$totNet = [];
foreach ($rows as $r) {
    $code = $r['cur_code'] ?: '-';
    $totNet[$code] = ($totNet[$code] ?? 0) + (float)$r['net_salary'];
}
$typeLabels = ['permanent' => 'دایمی', 'contract' => 'قراردادی', 'daily_wage' => 'روزمزد'];

include __DIR__ . '/../includes/header.php';
?>
<div class="card mb-3">
    <div class="card-body py-2">
        <form method="get" class="d-flex gap-2 align-items-end">
            <input type="hidden" name="project_id" value="<?= $projectId ?>">
            <div>
                <label class="form-label mb-1">ماه معاش</label>
                <input type="month" name="month" class="form-control form-control-sm" value="<?= e($month) ?>" onchange="this.form.submit()">
            </div>
        </form>
    </div>
</div>

<?php if (!empty($totNet)): ?>
<div class="row g-2 mb-3">
    <?php foreach ($totNet as $code => $t): ?>
    <div class="col-md-4 col-6"><div class="stat-card py-2">
        <div class="stat-label">جمع خالص قابل پرداخت (<?= e(currencyLabel($code === '-' ? null : $code)) ?>)</div>
        <div class="stat-value fw-bold"><?= formatMoney($t) ?></div>
    </div></div>
    <?php endforeach; ?>
</div>
<?php endif; ?>

<div class="card">
    <div class="card-header d-flex justify-content-between align-items-center flex-wrap gap-2">
        <span>معاش ماه <?= e($month) ?> (<?= count($rows) ?> کارمند)</span>
        <div class="d-flex gap-2">
            <a href="<?= BASE_URL ?>/export/export.php?module=payroll&project_id=<?= $projectId ?>&month=<?= e($month) ?>" class="btn btn-sm btn-success"><i class="fa-solid fa-file-excel"></i> اکسل</a>
            <?php if (canEditData($user)): ?>
            <a href="generate.php?project_id=<?= $projectId ?>&month=<?= e($month) ?>" class="btn btn-sm btn-primary"><i class="fa-solid fa-gears"></i> تولید خودکار</a>
            <?php endif; ?>
        </div>
    </div>
    <div class="table-responsive">
        <table class="table table-hover mb-0">
            <thead><tr><th>#</th><th>کارمند</th><th>حاضر / قابل پرداخت</th><th>معاش ماهانه</th><th>قابل پرداخت ناخالص</th><th>کسر / اضافه / توپ‌اپ / مالیه</th><th>پیش‌پرداخت</th><th>خالص</th><th>عملیات</th></tr></thead>
            <tbody>
            <?php if (empty($rows)): ?>
                <tr><td colspan="9" class="text-center text-muted py-3">برای این ماه معاشی تولید نشده است. از دکمه «تولید خودکار» استفاده کنید.</td></tr>
            <?php endif; ?>
            <?php foreach ($rows as $r): ?>
                <tr>
                    <td><?= (int)$r['id'] ?></td>
                    <td><?= e($r['full_name']) ?><div class="small text-muted"><?= e($r['position'] ?? '') ?> (<?= e($typeLabels[$r['employment_type']] ?? '') ?>)</div></td>
                    <td><?= (int)$r['present_days'] ?> / <?= (int)$r['paid_days'] ?></td>
                    <td><?= formatMoney($r['monthly_salary']) ?></td>
                    <td><?= formatMoney($r['gross_payable']) ?></td>
                    <td><?= formatMoney($r['deductions']) ?> / <?= formatMoney($r['additions']) ?> / <?= formatMoney($r['topup_allowance']) ?> / <?= formatMoney($r['tax_amount']) ?></td>
                    <td><?= formatMoney($r['advance_amount']) ?></td>
                    <td class="fw-bold"><?= formatMoney($r['net_salary']) ?> <?= currencyLabel($r['cur_code']) ?></td>
                    <td class="text-nowrap">
                        <a href="payslip.php?id=<?= (int)$r['id'] ?>" target="_blank" class="btn btn-sm btn-outline-secondary"><i class="fa-solid fa-print"></i></a>
                        <?php if (canEditData($user)): ?>
                        <a href="form.php?id=<?= (int)$r['id'] ?>&project_id=<?= $projectId ?>" class="btn btn-sm btn-outline-primary"><i class="fa-solid fa-pen"></i></a>
                        <?php endif; ?>
                        <?php if (canDeleteData($user)): ?>
                        <form action="delete.php" method="post" class="d-inline">
                            <input type="hidden" name="csrf_token" value="<?= e(csrfToken()) ?>">
                            <input type="hidden" name="id" value="<?= (int)$r['id'] ?>">
                            <button type="submit" class="btn btn-sm btn-outline-danger" data-confirm="آیا از حذف این رکورد معاش مطمئن هستید؟"><i class="fa-solid fa-trash"></i></button>
                        </form>
                        <?php endif; ?>
                    </td>
                </tr>
            <?php endforeach; ?>
            </tbody>
        </table>
    </div>
</div>
<?php include __DIR__ . '/../includes/footer.php'; ?>
