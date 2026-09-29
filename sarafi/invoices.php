<?php
/**
 * صورت‌حساب‌های (انوایس) پروژه به دولت/کارفرما — پول وصول‌شدهٔ آن‌ها به حساب صرافی می‌رود.
 */
require_once __DIR__ . '/../config/config.php';
require_once __DIR__ . '/../includes/auth.php';
require_once __DIR__ . '/../includes/schema.php';

$user = requireLogin();
$pdo = getDb();
$projectId = requireCurrentProject($pdo, $user);
schemaRequireSchema($pdo, ['project_invoices'], [], 'migrate_v2_3_sarafi.sql', 'صورت‌حساب‌های دولت');
$pageTitle = 'صورت‌حساب‌های دولت (انوایس)';

$search = trim($_GET['q'] ?? '');
$status = $_GET['status'] ?? '';

$sql = "SELECT i.*, c.code AS cur, s.name AS sarafi_name FROM project_invoices i
        LEFT JOIN currencies c ON c.id = i.currency_id
        LEFT JOIN sarafi_companies s ON s.id = i.sarafi_company_id
        WHERE i.project_id = :pid";
$params = [':pid' => $projectId];
if ($search !== '') {
    $sql .= " AND (i.invoice_no LIKE :q OR i.title LIKE :q OR i.payer LIKE :q)";
    $params[':q'] = '%' . $search . '%';
}
if (in_array($status, ['pending', 'partial', 'collected'], true)) {
    $sql .= " AND i.status = :st";
    $params[':st'] = $status;
}
$sql .= " ORDER BY i.invoice_date DESC, i.id DESC";
$st = $pdo->prepare($sql);
$st->execute($params);
$invoices = $st->fetchAll();

$totals = [];
foreach ($invoices as $inv) {
    $cur = $inv['cur'] ?? '-';
    $totals[$cur]['amount']    = ($totals[$cur]['amount'] ?? 0) + (float)$inv['amount'];
    $totals[$cur]['collected'] = ($totals[$cur]['collected'] ?? 0) + (float)$inv['collected_amount'];
}
$statusLabels = ['pending' => ['وصول‌نشده', 'secondary'], 'partial' => ['قسمی وصول‌شده', 'warning'], 'collected' => ['وصول‌شده', 'success']];

include __DIR__ . '/../includes/header.php';
?>
<div class="row g-2 mb-3">
    <?php foreach ($totals as $cur => $t): ?>
    <div class="col-lg-3 col-md-4 col-6"><div class="stat-card bg-afn"><div class="stat-label">مجموع صورت‌حساب‌ها (<?= e(currencyLabel($cur)) ?>)</div><div class="stat-value"><?= formatMoney($t['amount']) ?></div></div></div>
    <div class="col-lg-3 col-md-4 col-6"><div class="stat-card bg-usd"><div class="stat-label">وصول‌شده (<?= e(currencyLabel($cur)) ?>)</div><div class="stat-value"><?= formatMoney($t['collected']) ?></div></div></div>
    <div class="col-lg-3 col-md-4 col-6"><div class="stat-card bg-balance"><div class="stat-label">طلب ما از کارفرما (<?= e(currencyLabel($cur)) ?>)</div><div class="stat-value"><?= formatMoney($t['amount'] - $t['collected']) ?></div></div></div>
    <?php endforeach; ?>
</div>

<div class="card">
    <div class="card-header d-flex justify-content-between align-items-center flex-wrap gap-2">
        <span>صورت‌حساب‌های پروژه (<?= count($invoices) ?>)</span>
        <div class="d-flex gap-2 flex-wrap">
            <form method="get" class="d-flex gap-1">
                <input type="hidden" name="project_id" value="<?= $projectId ?>">
                <input type="text" name="q" class="form-control form-control-sm" placeholder="جستجو..." value="<?= e($search) ?>" style="max-width:170px">
                <select name="status" class="form-select form-select-sm" onchange="this.form.submit()" style="max-width:160px">
                    <option value="">همه وضعیت‌ها</option>
                    <?php foreach ($statusLabels as $k => $v): ?>
                    <option value="<?= $k ?>" <?= $status === $k ? 'selected' : '' ?>><?= $v[0] ?></option>
                    <?php endforeach; ?>
                </select>
                <button class="btn btn-sm btn-outline-secondary"><i class="fa-solid fa-magnifying-glass"></i></button>
            </form>
            <a href="statement.php?project_id=<?= $projectId ?>" class="btn btn-sm btn-outline-secondary"><i class="fa-solid fa-scale-balanced"></i> حساب صرافی</a>
            <?php if (canEditData($user)): ?>
            <a href="invoice_form.php?project_id=<?= $projectId ?>" class="btn btn-sm btn-primary"><i class="fa-solid fa-plus"></i> صورت‌حساب جدید</a>
            <?php endif; ?>
        </div>
    </div>
    <div class="table-responsive">
        <table class="table table-hover mb-0 align-middle">
            <thead><tr>
                <th>#</th><th>نمبر</th><th>تاریخ</th><th>شمسی</th><th>شرح</th><th>پرداخت‌کننده</th>
                <th>مبلغ</th><th>وصول‌شده</th><th>باقی</th><th>وضعیت</th><th>عملیات</th>
            </tr></thead>
            <tbody>
            <?php if (empty($invoices)): ?>
                <tr><td colspan="11" class="text-center text-muted py-3">هنوز صورت‌حسابی ثبت نشده است</td></tr>
            <?php endif; ?>
            <?php foreach ($invoices as $i => $inv): [$stLabel, $stColor] = $statusLabels[$inv['status']] ?? ['-', 'secondary']; ?>
                <tr>
                    <td><?= $i + 1 ?></td>
                    <td><span class="badge bg-dark"><?= e($inv['invoice_no'] ?: '#' . (int)$inv['id']) ?></span></td>
                    <td class="text-nowrap"><?= e($inv['invoice_date']) ?></td>
                    <td class="text-nowrap"><?= e($inv['invoice_date_shamsi'] ?: toJalali($inv['invoice_date'])) ?></td>
                    <td><?= e(mb_strimwidth($inv['title'] ?? '-', 0, 45, '…')) ?></td>
                    <td><?= e($inv['payer'] ?: '-') ?></td>
                    <td class="fw-bold"><?= formatMoney($inv['amount']) ?> <small class="text-muted"><?= e(currencyLabel($inv['cur'])) ?></small></td>
                    <td class="text-success"><?= formatMoney($inv['collected_amount']) ?></td>
                    <td class="text-danger"><?= formatMoney((float)$inv['amount'] - (float)$inv['collected_amount']) ?></td>
                    <td><span class="badge bg-<?= $stColor ?>"><?= $stLabel ?></span></td>
                    <td class="text-nowrap">
                        <?php if (canEditData($user)): ?>
                        <a href="invoice_form.php?id=<?= (int)$inv['id'] ?>&project_id=<?= $projectId ?>" class="btn btn-sm btn-outline-primary"><i class="fa-solid fa-pen"></i></a>
                        <?php endif; ?>
                        <?php if (canDeleteData($user)): ?>
                        <form action="invoice_delete.php" method="post" class="d-inline">
                            <input type="hidden" name="csrf_token" value="<?= e(csrfToken()) ?>">
                            <input type="hidden" name="id" value="<?= (int)$inv['id'] ?>">
                            <button type="submit" class="btn btn-sm btn-outline-danger" data-confirm="آیا از حذف این صورت‌حساب مطمئن هستید؟"><i class="fa-solid fa-trash"></i></button>
                        </form>
                        <?php endif; ?>
                    </td>
                </tr>
            <?php endforeach; ?>
            </tbody>
        </table>
    </div>
</div>
<div class="card mt-3"><div class="card-body py-2"><small class="text-muted">
    صورت‌حساب (انوایس) = مطالبات پروژه از دولت/کارفرما. هر مبلغی که از آن <strong>وصول</strong> شود،
    به‌طور خودکار در «حساب صرافی» به‌عنوان پول واردشده ثبت می‌شود.
</small></div></div>
<?php include __DIR__ . '/../includes/footer.php'; ?>
