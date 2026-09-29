<?php
require_once __DIR__ . '/../config/config.php';
require_once __DIR__ . '/../includes/auth.php';

$user = requireLogin();
$pdo = getDb();
// سند فقط از پروژهٔ جاری کاربر قابل چاپ است (جلوگیری از دیدن اسناد پروژهٔ دیگر)
$projectId = requireCurrentProject($pdo, $user);
$machineryId = (int)($_GET['machinery_id'] ?? 0);
$month = $_GET['month'] ?? '';
if ($machineryId <= 0 || !preg_match('/^\d{4}-\d{2}$/', $month)) {
    die('ماشین و ماه معتبر مشخص کنید.');
}

$stmt = $pdo->prepare("SELECT m.*, p.name AS project_name, comp.name AS company_name, comp.logo_path AS company_logo
    FROM machinery m JOIN projects p ON p.id = m.project_id
    JOIN companies comp ON comp.id = p.company_id
    WHERE m.id = :mid AND m.project_id = :pid");
$stmt->execute([':mid' => $machineryId, ':pid' => $projectId]);
$mach = $stmt->fetch();
if (!$mach || !hasProjectAccess($pdo, $user, (int)$mach['project_id'])) {
    die('دسترسی ندارید یا ماشین یافت نشد.');
}

$logStmt = $pdo->prepare("SELECT * FROM machinery_logs WHERE machinery_id = :mid
    AND DATE_FORMAT(log_date, '%Y-%m') = :mon ORDER BY log_date ASC");
$logStmt->execute([':mid' => $machineryId, ':mon' => $month]);
$logs = $logStmt->fetchAll();

$totAdded = 0; $totUsed = 0; $totHours = 0;
foreach ($logs as $l) { $totAdded += (float)($l['fuel_added'] ?? 0); $totUsed += (float)($l['fuel_used'] ?? 0); $totHours += (float)($l['work_hours'] ?? 0); }
?>
<!DOCTYPE html>
<html lang="fa" dir="rtl">
<head>
<meta charset="UTF-8">
<title>راپور ماهانه ماشین - <?= e($mach['name']) ?> (<?= e($month) ?>)</title>
<link rel="stylesheet" href="<?= BASE_URL ?>/assets/vendor/bootstrap/css/bootstrap.rtl.min.css">
<link rel="stylesheet" href="<?= BASE_URL ?>/assets/css/fonts.css?v=<?= e(APP_VERSION) ?>">
<link rel="stylesheet" href="<?= BASE_URL ?>/assets/css/style.css">
</head>
<body<?= !empty($_GET['print']) ? ' onload="window.print()"' : '' ?>>
<div class="container py-4">
    <div class="voucher-box">
        <div class="text-center mb-3">
            <?php if (!empty($mach['company_logo'])): ?>
            <img src="<?= BASE_URL ?>/company_logos/<?= e($mach['company_logo']) ?>" alt="لوگو" style="max-height:80px;max-width:220px;object-fit:contain;margin-bottom:8px">
            <?php endif; ?>
            <h4><?= e($mach['company_name']) ?></h4>
            <h6 class="text-muted">پروژه: <?= e($mach['project_name']) ?></h6>
            <h5 class="mt-3">راپور ماهانه تیل و کارکرد ماشین — <?= e($month) ?></h5>
        </div>
        <table class="table table-bordered">
            <tr><th style="width:160px">نام ماشین</th><td><?= e($mach['name']) ?></td>
                <th style="width:160px">نوع / پلیت</th><td><?= e($mach['machine_type'] ?? '-') ?> <?= e($mach['plate_or_serial_no'] ?? '') ?></td></tr>
            <tr><th>تیل افزوده‌شده (لیتر)</th><td class="fw-bold"><?= formatMoney($totAdded) ?></td>
                <th>تیل مصرف‌شده (لیتر)</th><td class="fw-bold"><?= formatMoney($totUsed) ?></td></tr>
            <tr><th>جمع ساعت کار</th><td class="fw-bold"><?= formatMoney($totHours) ?></td>
                <th>تعداد روز ثبت</th><td class="fw-bold"><?= count($logs) ?></td></tr>
        </table>
        <table class="table table-bordered table-striped">
            <thead><tr><th>تاریخ</th><th>دریور</th><th>مقصد/هدف</th><th>خروج/ورود</th><th>کیلومتر</th><th>ساعت کار</th><th>تیل +</th><th>تیل −</th></tr></thead>
            <tbody>
            <?php foreach ($logs as $l): ?>
                <tr>
                    <td><?= e($l['log_date']) ?></td>
                    <td><?= e($l['driver_name'] ?: '-') ?></td>
                    <td><?= e($l['destination'] ?: '-') ?></td>
                    <td><?= $l['time_out'] ? e(substr($l['time_out'], 0, 5)) : '-' ?> / <?= $l['time_in'] ? e(substr($l['time_in'], 0, 5)) : '-' ?></td>
                    <td><?= $l['km_out'] ?? '-' ?> ← <?= $l['km_in'] ?? '-' ?></td>
                    <td><?= $l['work_hours'] ?? '-' ?></td>
                    <td><?= $l['fuel_added'] ?? '-' ?></td>
                    <td><?= $l['fuel_used'] ?? '-' ?></td>
                </tr>
            <?php endforeach; ?>
            </tbody>
        </table>
        <div class="row mt-5 text-center">
            <div class="col-4"><div style="border-top:1px solid #333;padding-top:6px">امضای لاگ‌بوک‌دار / دریور</div></div>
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
