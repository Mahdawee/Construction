<?php
/**
 * صورت‌حساب چاپی یک کهاته (به تفکیک واحد پولی، با باقیماندهٔ لحظه‌ای و جای امضا)
 * با ?print=1 پنجرهٔ چاپ خودکار باز می‌شود.
 */
require_once __DIR__ . '/../config/config.php';
require_once __DIR__ . '/../includes/auth.php';

$user = requireLogin();
$pdo = getDb();
$projectId = requireCurrentProject($pdo, $user);

$id = (int)($_GET['id'] ?? 0);
$stmt = $pdo->prepare("SELECT k.*, t.name_fa AS type_name FROM kahta_accounts k
    JOIN kahta_types t ON t.id = k.kahta_type_id WHERE k.id = :id AND k.project_id = :pid");
$stmt->execute([':id' => $id, ':pid' => $projectId]);
$kahta = $stmt->fetch();
if (!$kahta) { flash('danger', 'کهاته یافت نشد.'); redirect('list.php?project_id=' . $projectId); }

$from = sanitizeDate($_GET['from'] ?? null);
$to   = sanitizeDate($_GET['to'] ?? null);

$info = $pdo->prepare("SELECT p.name AS project_name, c.name AS company_name, c.address, c.phone, c.logo_path
    FROM projects p JOIN companies c ON c.id = p.company_id WHERE p.id = :pid");
$info->execute([':pid' => $projectId]);
$head = $info->fetch() ?: ['project_name' => '', 'company_name' => '', 'address' => '', 'phone' => '', 'logo_path' => null];

// ---- گردش حساب
$entries = [];
$sourceLabels = ['internal' => 'منابع داخلی', 'site' => 'ساحه', 'center' => 'مرکز'];
$q1 = $pdo->prepare("SELECT a.id, a.advance_date AS dt, a.amount, a.source, a.notes, c.code AS cur
    FROM kahta_advances a LEFT JOIN currencies c ON c.id = a.currency_id
    WHERE a.kahta_account_id = :id ORDER BY a.advance_date, a.id");
$q1->execute([':id' => $id]);
foreach ($q1->fetchAll() as $a) {
    $entries[] = ['dt' => $a['dt'], 'kind' => 'پیش‌پرداخت', 'sort' => 0,
        'desc' => 'پیش‌پرداخت از ' . ($sourceLabels[$a['source']] ?? $a['source']) . ($a['notes'] ? ' — ' . $a['notes'] : ''),
        'ref' => '#' . (int)$a['id'], 'in' => (float)$a['amount'], 'out' => 0.0, 'cur' => $a['cur'] ?? '-'];
}
$q2 = $pdo->prepare("SELECT ex.id, ex.expense_date AS dt, ex.amount, ex.details, ex.voucher_no, ex.bill_no,
    ex.approval_status, c.code AS cur, cat.name_fa AS category_name
    FROM expenses ex LEFT JOIN currencies c ON c.id = ex.currency_id
    LEFT JOIN expense_categories cat ON cat.id = ex.category_id
    WHERE ex.kahta_account_id = :id AND ex.approval_status = 'approved' ORDER BY ex.expense_date, ex.id");
$q2->execute([':id' => $id]);
foreach ($q2->fetchAll() as $ex) {
    $entries[] = ['dt' => $ex['dt'], 'kind' => 'مصرف', 'sort' => 1,
        'desc' => ($ex['category_name'] ? '[' . $ex['category_name'] . '] ' : '') . ($ex['details'] ?: '-') . ($ex['bill_no'] ? ' — بل: ' . $ex['bill_no'] : ''),
        'ref' => $ex['voucher_no'] ?: ('#' . (int)$ex['id']), 'in' => 0.0, 'out' => (float)$ex['amount'], 'cur' => $ex['cur'] ?? '-'];
}
usort($entries, static fn($a, $b) => [$a['dt'], $a['sort']] <=> [$b['dt'], $b['sort']]);

$byCur = [];
foreach ($entries as $row) {
    $cur = $row['cur'];
    if (!isset($byCur[$cur])) { $byCur[$cur] = ['rows' => [], 'in' => 0.0, 'out' => 0.0, 'opening' => 0.0]; }
    $byCur[$cur]['in'] += $row['in'];
    $byCur[$cur]['out'] += $row['out'];
    $row['running'] = $byCur[$cur]['in'] - $byCur[$cur]['out'];
    if (($from && $row['dt'] < $from) || ($to && $row['dt'] > $to)) {
        $byCur[$cur]['opening'] = $row['running'];   // مانده تا پیش از شروع بازه
        continue;
    }
    $byCur[$cur]['rows'][] = $row;
}
?>
<!DOCTYPE html>
<html lang="fa" dir="rtl">
<head>
<meta charset="UTF-8">
<title>صورت‌حساب کهاته <?= e($kahta['code']) ?> - <?= e($kahta['name']) ?></title>
<link rel="stylesheet" href="<?= BASE_URL ?>/assets/vendor/bootstrap/css/bootstrap.rtl.min.css">
<style>
    body { font-family: Vazirmatn, Tahoma, sans-serif; padding: 18px; font-size: 12.5px; }
    .doc-head { display: flex; justify-content: space-between; align-items: center; border-bottom: 2px solid #333; padding-bottom: 8px; margin-bottom: 12px; }
    table { width: 100%; border-collapse: collapse; }
    th, td { border: 1px solid #999; padding: 4px 6px; }
    thead th { background: #eef2f6; }
    .sign { margin-top: 26px; display: flex; justify-content: space-between; }
    .sign div { text-align: center; width: 30%; border-top: 1px dashed #666; padding-top: 6px; }
    @media print { .no-print { display: none } }
</style>
</head>
<body<?= !empty($_GET['print']) ? ' onload="window.print()"' : '' ?>>
<div class="doc-head">
    <div>
        <h5 class="mb-1"><?= e($head['company_name']) ?></h5>
        <div>پروژه: <?= e($head['project_name']) ?></div>
        <?php if (!empty($head['phone'])): ?><div>تلفن: <?= e($head['phone']) ?></div><?php endif; ?>
    </div>
    <div class="text-center">
        <h5 class="mb-1">صورت‌حساب کهاته</h5>
        <div><strong><?= e($kahta['code']) ?></strong> — <?= e($kahta['name']) ?></div>
        <div class="small"><?= e($kahta['type_name']) ?><?= $kahta['phone'] ? ' | ' . e($kahta['phone']) : '' ?></div>
    </div>
    <div class="text-start small">
        <div>تاریخ چاپ: <?= date('Y-m-d') ?></div>
        <div><?= toJalali(date('Y-m-d')) ?></div>
        <?php if ($from || $to): ?><div>بازه: <?= e($from ?: '...') ?> تا <?= e($to ?: '...') ?></div><?php endif; ?>
    </div>
</div>

<?php if (empty($byCur)): ?>
    <p class="text-center">برای این کهاته گردشی ثبت نشده است.</p>
<?php endif; ?>

<?php foreach ($byCur as $cur => $g): ?>
<h6 class="mt-3">صورت‌حساب <?= e(currencyLabel($cur)) ?></h6>
<table>
    <thead><tr><th>#</th><th>تاریخ</th><th>شمسی</th><th>نوع</th><th>شرح</th><th>نمبر</th><th>دریافت (+)</th><th>مصرف (−)</th><th>باقیمانده</th></tr></thead>
    <tbody>
    <?php if ($from && $g['opening'] != 0.0): ?>
        <tr><td colspan="8"><em>مانده از قبل (پیش از <?= e($from) ?>)</em></td><td><strong><?= formatMoney($g['opening']) ?></strong></td></tr>
    <?php endif; ?>
    <?php foreach ($g['rows'] as $i => $r): ?>
        <tr>
            <td><?= $i + 1 ?></td>
            <td><?= e($r['dt']) ?></td>
            <td><?= toJalali($r['dt']) ?></td>
            <td><?= e($r['kind']) ?></td>
            <td><?= e($r['desc']) ?></td>
            <td><?= e($r['ref']) ?></td>
            <td><?= $r['in'] > 0 ? formatMoney($r['in']) : '' ?></td>
            <td><?= $r['out'] > 0 ? formatMoney($r['out']) : '' ?></td>
            <td><strong><?= formatMoney($r['running']) ?></strong></td>
        </tr>
    <?php endforeach; ?>
    </tbody>
    <tfoot>
        <tr>
            <th colspan="6">جمع کل</th>
            <th><?= formatMoney($g['in']) ?></th>
            <th><?= formatMoney($g['out']) ?></th>
            <th><?= formatMoney($g['in'] - $g['out']) ?></th>
        </tr>
    </tfoot>
</table>
<div class="mt-1 small">باقیماندهٔ نهایی <?= e(currencyLabel($cur)) ?>: <strong><?= formatMoney($g['in'] - $g['out']) ?></strong>
    (<?= ($g['in'] - $g['out']) > 0 ? 'نزد ' . e($kahta['name']) . ' باقی است' : (($g['in'] - $g['out']) < 0 ? 'ما به او بدهکاریم' : 'تسویه') ?>)</div>
<?php endforeach; ?>

<div class="sign">
    <div>امضای <?= e($kahta['name']) ?></div>
    <div>مدیر مالی</div>
    <div>پراجکت منجر</div>
</div>

<div class="text-center mt-4 no-print">
    <button class="btn btn-primary" onclick="window.print()"><i class="fa-solid fa-print"></i> چاپ</button>
    <a href="view.php?id=<?= (int)$kahta['id'] ?>&project_id=<?= $projectId ?>" class="btn btn-outline-secondary">بازگشت</a>
</div>
</body>
</html>
