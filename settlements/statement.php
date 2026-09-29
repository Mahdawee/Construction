<?php
require_once __DIR__ . '/../config/config.php';
require_once __DIR__ . '/../includes/auth.php';

$user = requireLogin();
$pdo = getDb();
$projectId = requireCurrentProject($pdo, $user);

$contractId = (int)($_GET['contract_id'] ?? 0);
$month = $_GET['month'] ?? '';
if ($month !== '' && !preg_match('/^\d{4}-\d{2}$/', $month)) { $month = ''; }

$stmt = $pdo->prepare("SELECT ct.*, k.code AS kahta_code, k.name AS kahta_name, k.phone AS kahta_phone,
        p.name AS project_name, comp.name AS company_name, comp.logo_path AS company_logo, cur.code AS cur_code
    FROM contracts ct
    LEFT JOIN kahta_accounts k ON k.id = ct.kahta_account_id
    JOIN projects p ON p.id = ct.project_id
    JOIN companies comp ON comp.id = p.company_id
    LEFT JOIN currencies cur ON cur.id = ct.currency_id
    WHERE ct.id = :id AND ct.project_id = :pid");
$stmt->execute([':id' => $contractId, ':pid' => $projectId]);
$ct = $stmt->fetch();
if (!$ct || !hasProjectAccess($pdo, $user, $projectId)) {
    die('قرارداد یافت نشد یا دسترسی ندارید.');
}

$where = ['s.project_id = :pid', 's.contract_id = :cid'];
$params = [':pid' => $projectId, ':cid' => $contractId];
if ($month !== '') { $where[] = "DATE_FORMAT(s.entry_date, '%Y-%m') = :mon"; $params[':mon'] = $month; }
$stmt = $pdo->prepare("SELECT s.*, c.code AS cur_code FROM contractor_settlements s
    LEFT JOIN currencies c ON c.id = s.currency_id
    WHERE " . implode(' AND ', $where) . ' ORDER BY s.entry_date ASC, s.id ASC');
$stmt->execute($params);
$entries = $stmt->fetchAll();

$running = [];
foreach ($entries as &$e) {
    $key = (string)$e['currency_id'];
    $running[$key] = ($running[$key] ?? 0) + ($e['entry_type'] === 'work' ? (float)$e['amount'] : -(float)$e['amount']);
    $e['running_balance'] = $running[$key];
    $e['signed'] = $e['entry_type'] === 'work' ? (float)$e['amount'] : -(float)$e['amount'];
}
unset($e);
$totals = [];
foreach ($entries as $e) {
    $code = $e['cur_code'] ?: '-';
    if (!isset($totals[$code])) { $totals[$code] = ['work' => 0, 'payment' => 0]; }
    $totals[$code][$e['entry_type']] += (float)$e['amount'];
}
$typeLabels = ['work' => 'کارکرد', 'payment' => 'تادیه'];
?>
<!DOCTYPE html>
<html lang="fa" dir="rtl">
<head>
<meta charset="UTF-8">
<title>صورت‌حساب تسویه‌حساب - <?= e($ct['contract_no'] ?: $ct['id']) ?></title>
<link rel="stylesheet" href="<?= BASE_URL ?>/assets/vendor/bootstrap/css/bootstrap.rtl.min.css">
<link rel="stylesheet" href="<?= BASE_URL ?>/assets/css/fonts.css?v=<?= e(APP_VERSION) ?>">
<link rel="stylesheet" href="<?= BASE_URL ?>/assets/css/style.css">
</head>
<body<?= !empty($_GET['print']) ? ' onload="window.print()"' : '' ?>>
<div class="container py-4">
    <div class="voucher-box">
        <div class="text-center mb-3">
            <?php if (!empty($ct['company_logo'])): ?>
            <img src="<?= BASE_URL ?>/company_logos/<?= e($ct['company_logo']) ?>" alt="لوگو" style="max-height:80px;max-width:220px;object-fit:contain;margin-bottom:8px">
            <?php endif; ?>
            <h4><?= e($ct['company_name']) ?></h4>
            <h6 class="text-muted">پروژه: <?= e($ct['project_name']) ?></h6>
            <h5 class="mt-3">صورت‌حساب جاری قراردادی (کارکرد − تادیه = باقی)</h5>
        </div>
        <table class="table table-bordered">
            <tr><th style="width:180px">نمبر قرارداد</th><td><?= e($ct['contract_no'] ?: $ct['id']) ?></td>
                <th style="width:180px">عنوان</th><td><?= e($ct['title']) ?></td></tr>
            <tr><th>قراردادی (کهاته)</th><td><?= $ct['kahta_code'] ? e($ct['kahta_code']) . ' - ' . e($ct['kahta_name']) : '-' ?></td>
                <th>تماس</th><td><?= e($ct['kahta_phone'] ?? '-') ?></td></tr>
            <tr><th>مبلغ قرارداد</th><td><?= $ct['amount'] ? formatMoney($ct['amount']) . ' ' . currencyLabel($ct['cur_code']) : '-' ?></td>
                <th>دوره</th><td><?= $month !== '' ? e($month) : 'کامل' ?></td></tr>
        </table>
        <table class="table table-bordered table-striped">
            <thead><tr><th>#</th><th>تاریخ</th><th>شرح</th><th>مقدار × نرخ</th><th>کارکرد</th><th>تادیه</th><th>باقی‌مانده</th></tr></thead>
            <tbody>
            <?php if (empty($entries)): ?>
                <tr><td colspan="7" class="text-center">رکوردی ثبت نشده است</td></tr>
            <?php endif; ?>
            <?php foreach ($entries as $i => $e): ?>
                <tr>
                    <td><?= $i + 1 ?></td>
                    <td><?= e($e['entry_date']) ?></td>
                    <td><?= e($e['description'] ?: '-') ?></td>
                    <td><?= $e['work_qty'] !== null ? formatMoney($e['work_qty']) . ' ' . e($e['work_unit'] ?? '') . ' × ' . formatMoney($e['unit_price']) : '-' ?></td>
                    <td><?= $e['entry_type'] === 'work' ? formatMoney($e['amount']) . ' ' . currencyLabel($e['cur_code']) : '-' ?></td>
                    <td><?= $e['entry_type'] === 'payment' ? formatMoney($e['amount']) . ' ' . currencyLabel($e['cur_code']) : '-' ?></td>
                    <td class="fw-bold"><?= formatMoney($e['running_balance']) . ' ' . currencyLabel($e['cur_code']) ?></td>
                </tr>
            <?php endforeach; ?>
            <?php foreach ($totals as $code => $t): ?>
                <tr class="table-secondary fw-bold">
                    <td colspan="4">مجموع (<?= currencyLabel($code === '-' ? null : $code) ?>)</td>
                    <td><?= formatMoney($t['work']) ?></td>
                    <td><?= formatMoney($t['payment']) ?></td>
                    <td><?= formatMoney($t['work'] - $t['payment']) ?></td>
                </tr>
            <?php endforeach; ?>
            </tbody>
        </table>
        <div class="row mt-5 text-center">
            <div class="col-3"><div style="border-top:1px solid #333;padding-top:6px">محل امضای قراردادی</div></div>
            <div class="col-3"><div style="border-top:1px solid #333;padding-top:6px">پراجکت منجر</div></div>
            <div class="col-3"><div style="border-top:1px solid #333;padding-top:6px">مدیر مالی</div></div>
            <div class="col-3"><div style="border-top:1px solid #333;padding-top:6px">مدیر اداری</div></div>
        </div>
    </div>
    <div class="text-center mt-3 no-print">
        <button class="btn btn-primary" onclick="window.print()"><i class="fa-solid fa-print"></i> چاپ</button>
    </div>
</div>
</body>
</html>
