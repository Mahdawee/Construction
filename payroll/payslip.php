<?php
require_once __DIR__ . '/../config/config.php';
require_once __DIR__ . '/../includes/auth.php';

$user = requireLogin();
$pdo = getDb();
// سند فقط از پروژهٔ جاری کاربر قابل چاپ است (جلوگیری از دیدن اسناد پروژهٔ دیگر)
$projectId = requireCurrentProject($pdo, $user);
$id = (int)($_GET['id'] ?? 0);

$stmt = $pdo->prepare("SELECT pr.*, e.full_name, e.father_name, e.tazkira_no, e.position, e.department,
        e.employment_type, c.name_fa AS cur_name, c.code AS cur_code,
        p.name AS project_name, comp.name AS company_name, comp.logo_path AS company_logo
    FROM payrolls pr
    JOIN employees e ON e.id = pr.employee_id
    LEFT JOIN currencies c ON c.id = pr.currency_id
    JOIN projects p ON p.id = pr.project_id
    JOIN companies comp ON comp.id = p.company_id
    WHERE pr.id = :id AND pr.project_id = :pid");
$stmt->execute([':id' => $id, ':pid' => $projectId]);
$pr = $stmt->fetch();
if (!$pr || !hasProjectAccess($pdo, $user, (int)$pr['project_id'])) {
    die('رکورد یافت نشد یا دسترسی ندارید.');
}
$typeLabels = ['permanent' => 'دایمی', 'contract' => 'قراردادی', 'daily_wage' => 'روزمزد'];
$daysInMonth = (int)date('t', strtotime($pr['pay_month'] . '-01'));
?>
<!DOCTYPE html>
<html lang="fa" dir="rtl">
<head>
<meta charset="UTF-8">
<title>فیش معاش - <?= e($pr['full_name']) ?> (<?= e($pr['pay_month']) ?>)</title>
<link rel="stylesheet" href="<?= BASE_URL ?>/assets/vendor/bootstrap/css/bootstrap.rtl.min.css">
<link rel="stylesheet" href="<?= BASE_URL ?>/assets/css/fonts.css?v=<?= e(APP_VERSION) ?>">
<link rel="stylesheet" href="<?= BASE_URL ?>/assets/css/style.css">
</head>
<body onload="window.print()">
<div class="container py-4">
    <div class="voucher-box">
        <div class="text-center mb-3">
            <?php if (!empty($pr['company_logo'])): ?>
            <img src="<?= BASE_URL ?>/company_logos/<?= e($pr['company_logo']) ?>" alt="لوگو" style="max-height:80px;max-width:220px;object-fit:contain;margin-bottom:8px">
            <?php endif; ?>
            <h4><?= e($pr['company_name']) ?></h4>
            <h6 class="text-muted">پروژه: <?= e($pr['project_name']) ?></h6>
            <h5 class="mt-3">فیش معاش (Pay Slip) — ماه <?= e($pr['pay_month']) ?></h5>
        </div>
        <table class="table table-bordered">
            <tr><th style="width:180px">نام کارمند</th><td><?= e($pr['full_name']) ?></td>
                <th style="width:180px">نام پدر</th><td><?= e($pr['father_name'] ?? '-') ?></td></tr>
            <tr><th>نمبر تذکره</th><td><?= e($pr['tazkira_no'] ?? '-') ?></td>
                <th>سمت / بخش</th><td><?= e($pr['position'] ?? '-') ?> <?= $pr['department'] ? '/ ' . e($pr['department']) : '' ?></td></tr>
            <tr><th>نوع استخدام</th><td><?= e($typeLabels[$pr['employment_type']] ?? '') ?></td>
                <th>واحد پولی</th><td><?= e($pr['cur_name'] ?? '-') ?></td></tr>
        </table>
        <table class="table table-bordered table-striped">
            <thead><tr><th>شرح</th><th>مقدار</th></tr></thead>
            <tbody>
                <tr><td>معاش ماهانه</td><td><?= formatMoney($pr['monthly_salary']) ?></td></tr>
                <tr><td>روزهای ماه / حاضر / قابل پرداخت</td><td><?= $daysInMonth ?> / <?= (int)$pr['present_days'] ?> / <?= (int)$pr['paid_days'] ?></td></tr>
                <tr><td>معاش ناخالص قابل پرداخت</td><td><?= formatMoney($pr['gross_payable']) ?></td></tr>
                <tr><td>کسر (Deduction)</td><td>(<?= formatMoney($pr['deductions']) ?>)</td></tr>
                <tr><td>مالیه (Tax)</td><td>(<?= formatMoney($pr['tax_amount']) ?>)</td></tr>
                <tr><td>پیش‌پرداخت ماه</td><td>(<?= formatMoney($pr['advance_amount']) ?>)</td></tr>
                <tr><td>اضافه (Addition)</td><td><?= formatMoney($pr['additions']) ?></td></tr>
                <tr><td>توپ‌اپ / کریدت کارت</td><td><?= formatMoney($pr['topup_allowance']) ?></td></tr>
                <tr class="table-secondary fw-bold fs-5"><td>معاش خالص قابل پرداخت</td><td><?= formatMoney($pr['net_salary']) ?> <?= e($pr['cur_name'] ?? '') ?></td></tr>
            </tbody>
        </table>
        <?php if (!empty($pr['notes'])): ?>
        <p><strong>ملاحظات:</strong> <?= nl2br(e($pr['notes'])) ?></p>
        <?php endif; ?>
        <div class="row mt-5 text-center">
            <div class="col-4"><div style="border-top:1px solid #333;padding-top:6px">امضای کارمند (گیرنده)</div></div>
            <div class="col-4"><div style="border-top:1px solid #333;padding-top:6px">مدیر مالی</div></div>
            <div class="col-4"><div style="border-top:1px solid #333;padding-top:6px">پراجکت منجر</div></div>
        </div>
    </div>
    <div class="text-center mt-3 no-print">
        <button class="btn btn-primary" onclick="window.print()"><i class="fa-solid fa-print"></i> چاپ</button>
    </div>
</div>
</body>
</html>
