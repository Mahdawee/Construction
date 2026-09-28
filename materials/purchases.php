<?php
/**
 * خریدهای مواد ساختمانی — لیست کامل با جستجو و فیلتر (ماده، فروشنده، تاریخ، باقی‌دار)
 */
require_once __DIR__ . '/../config/config.php';
require_once __DIR__ . '/../includes/auth.php';

$user = requireLogin();
$pdo = getDb();
$projectId = requireCurrentProject($pdo, $user);
require_once __DIR__ . '/../includes/schema.php';
schemaRequireTables($pdo, ['materials', 'material_purchases'], 'migrate_v2_2_materials.sql', 'خرید مواد');
$pageTitle = 'خرید مواد ساختمانی';

$search     = trim($_GET['q'] ?? '');
$materialId = (int)($_GET['material_id'] ?? 0);
$supplierId = (int)($_GET['supplier_kahta_id'] ?? 0);
$dateFrom   = sanitizeDate($_GET['from'] ?? null);
$dateTo     = sanitizeDate($_GET['to'] ?? null);
$onlyOpen   = !empty($_GET['open']);

$where  = ['p.project_id = :pid'];
$params = [':pid' => $projectId];
if ($search !== '') {
    $where[] = '(m.name LIKE :q OR p.supplier_name LIKE :q OR p.bill_no LIKE :q OR p.notes LIKE :q OR k.name LIKE :q OR k.code LIKE :q)';
    $params[':q'] = "%$search%";
}
if ($materialId) { $where[] = 'p.material_id = :mid'; $params[':mid'] = $materialId; }
if ($supplierId) { $where[] = 'p.supplier_kahta_id = :sid'; $params[':sid'] = $supplierId; }
if ($dateFrom)   { $where[] = 'p.purchase_date >= :from'; $params[':from'] = $dateFrom; }
if ($dateTo)     { $where[] = 'p.purchase_date <= :to';   $params[':to'] = $dateTo; }
if ($onlyOpen)   { $where[] = 'p.total_amount > p.paid_amount'; }

$stmt = $pdo->prepare("SELECT p.*, m.name AS material_name, m.unit AS material_unit,
        k.code AS kahta_code, k.name AS kahta_name, c.code AS cur_code
        FROM material_purchases p
        JOIN materials m ON m.id = p.material_id
        LEFT JOIN kahta_accounts k ON k.id = p.supplier_kahta_id
        LEFT JOIN currencies c ON c.id = p.currency_id
        WHERE " . implode(' AND ', $where) . "
        ORDER BY p.purchase_date DESC, p.id DESC");
$stmt->execute($params);
$purchases = $stmt->fetchAll();

$totals = [];
foreach ($purchases as $p) {
    $code = $p['cur_code'] ?: '-';
    if (!isset($totals[$code])) { $totals[$code] = ['total' => 0.0, 'paid' => 0.0]; }
    $totals[$code]['total'] += (float)$p['total_amount'];
    $totals[$code]['paid']  += (float)$p['paid_amount'];
}

$matStmt = $pdo->prepare('SELECT id, name, unit FROM materials WHERE project_id = :pid ORDER BY name');
$matStmt->execute([':pid' => $projectId]);
$materials = $matStmt->fetchAll();

$supStmt = $pdo->prepare("SELECT DISTINCT k.id, k.code, k.name FROM material_purchases p
    JOIN kahta_accounts k ON k.id = p.supplier_kahta_id WHERE p.project_id = :pid ORDER BY k.code");
$supStmt->execute([':pid' => $projectId]);
$suppliers = $supStmt->fetchAll();

include __DIR__ . '/../includes/header.php';
?>
<div class="card mb-3">
    <div class="card-body py-2">
        <form method="get" class="d-flex gap-2 align-items-end flex-wrap">
            <input type="hidden" name="project_id" value="<?= $projectId ?>">
            <div>
                <label class="form-label mb-1">جستجو</label>
                <input type="text" name="q" class="form-control form-control-sm" placeholder="ماده، فروشنده، نمبر بل ..." value="<?= e($search) ?>" style="min-width:180px">
            </div>
            <div>
                <label class="form-label mb-1">ماده</label>
                <select name="material_id" class="form-select form-select-sm" onchange="this.form.submit()" style="min-width:160px">
                    <option value="0">همه مواد</option>
                    <?php foreach ($materials as $m): ?>
                    <option value="<?= (int)$m['id'] ?>" <?= $materialId === (int)$m['id'] ? 'selected' : '' ?>><?= e($m['name']) ?></option>
                    <?php endforeach; ?>
                </select>
            </div>
            <div>
                <label class="form-label mb-1">فروشنده</label>
                <select name="supplier_kahta_id" class="form-select form-select-sm" onchange="this.form.submit()" style="min-width:160px">
                    <option value="0">همه فروشنده‌ها</option>
                    <?php foreach ($suppliers as $s): ?>
                    <option value="<?= (int)$s['id'] ?>" <?= $supplierId === (int)$s['id'] ? 'selected' : '' ?>><?= e($s['code']) ?> - <?= e($s['name']) ?></option>
                    <?php endforeach; ?>
                </select>
            </div>
            <div>
                <label class="form-label mb-1">از تاریخ</label>
                <input type="date" name="from" class="form-control form-control-sm" value="<?= e((string)$dateFrom) ?>">
            </div>
            <div>
                <label class="form-label mb-1">تا تاریخ</label>
                <input type="date" name="to" class="form-control form-control-sm" value="<?= e((string)$dateTo) ?>">
            </div>
            <div class="form-check form-switch mb-2">
                <input class="form-check-input" type="checkbox" name="open" value="1" id="openOnly" <?= $onlyOpen ? 'checked' : '' ?> onchange="this.form.submit()">
                <label class="form-check-label" for="openOnly">فقط باقی‌دار</label>
            </div>
            <div class="mb-2 d-flex gap-1">
                <button class="btn btn-sm btn-outline-secondary"><i class="fa-solid fa-magnifying-glass"></i> جستجو</button>
                <?php if ($search !== '' || $materialId || $supplierId || $dateFrom || $dateTo || $onlyOpen): ?>
                <a href="purchases.php?project_id=<?= $projectId ?>" class="btn btn-sm btn-outline-secondary">حذف فیلتر</a>
                <?php endif; ?>
            </div>
        </form>
    </div>
</div>

<?php if (!empty($totals)): ?>
<div class="row g-2 mb-3">
    <?php foreach ($totals as $code => $t): ?>
    <div class="col-md-4 col-6"><div class="stat-card py-2"><div class="stat-label">مجموع خرید (<?= e(currencyLabel($code)) ?>)</div><div class="stat-value"><?= formatMoney($t['total']) ?></div></div></div>
    <div class="col-md-4 col-6"><div class="stat-card bg-expense py-2"><div class="stat-label">پرداخت‌شده (<?= e(currencyLabel($code)) ?>)</div><div class="stat-value"><?= formatMoney($t['paid']) ?></div></div></div>
    <div class="col-md-4 col-6"><div class="stat-card bg-usd py-2"><div class="stat-label">باقی‌مانده (<?= e(currencyLabel($code)) ?>)</div><div class="stat-value fw-bold"><?= formatMoney($t['total'] - $t['paid']) ?></div></div></div>
    <?php endforeach; ?>
</div>
<?php endif; ?>

<div class="card">
    <div class="card-header d-flex justify-content-between align-items-center flex-wrap gap-2">
        <span>لیست خریدها (<?= count($purchases) ?> مورد)</span>
        <div class="d-flex gap-2">
            <a href="<?= BASE_URL ?>/export/export.php?module=material_purchases&project_id=<?= $projectId ?>&q=<?= urlencode($search) ?>&material_id=<?= $materialId ?>&from=<?= e((string)$dateFrom) ?>&to=<?= e((string)$dateTo) ?>" class="btn btn-sm btn-success"><i class="fa-solid fa-file-excel"></i> اکسل</a>
            <a href="list.php?project_id=<?= $projectId ?>" class="btn btn-sm btn-outline-secondary"><i class="fa-solid fa-cubes"></i> کاتالوگ مواد</a>
            <?php if (canEditData($user)): ?>
            <a href="purchase_form.php?project_id=<?= $projectId ?>" class="btn btn-sm btn-primary"><i class="fa-solid fa-plus"></i> خرید جدید</a>
            <?php endif; ?>
        </div>
    </div>
    <div class="table-responsive">
        <table class="table table-hover mb-0 align-middle">
            <thead><tr>
                <th>#</th><th>تاریخ</th><th>ماده</th><th>مقدار</th><th>نرخ فی واحد</th>
                <th>مبلغ کل</th><th>پرداخت‌شده</th><th>باقی‌مانده</th><th>فروشنده</th><th>نمبر بل</th><th>عملیات</th>
            </tr></thead>
            <tbody>
            <?php if (empty($purchases)): ?>
                <tr><td colspan="11" class="text-center text-muted py-3">هیچ خریدی ثبت نشده است</td></tr>
            <?php endif; ?>
            <?php foreach ($purchases as $i => $p):
                $remain = (float)$p['total_amount'] - (float)$p['paid_amount'];
            ?>
                <tr>
                    <td><?= $i + 1 ?></td>
                    <td class="text-nowrap">
                        <?= e($p['purchase_date']) ?>
                        <?php if (!empty($p['purchase_date_shamsi'])): ?><div><small class="text-muted"><?= e($p['purchase_date_shamsi']) ?></small></div><?php endif; ?>
                    </td>
                    <td><a href="view.php?id=<?= (int)$p['material_id'] ?>&project_id=<?= $projectId ?>" class="text-decoration-none"><?= e($p['material_name']) ?></a></td>
                    <td><?= formatMoney($p['quantity'], 2) ?> <small class="text-muted"><?= e($p['unit'] ?: $p['material_unit']) ?></small></td>
                    <td><?= formatMoney($p['unit_price']) ?></td>
                    <td class="fw-bold"><?= formatMoney($p['total_amount']) ?> <small class="text-muted"><?= e(currencyLabel($p['cur_code'])) ?></small></td>
                    <td class="text-success"><?= formatMoney($p['paid_amount']) ?></td>
                    <td class="<?= round($remain, 2) > 0 ? 'text-danger fw-bold' : '' ?>">
                        <?= formatMoney($remain) ?>
                        <?php if (round($remain, 2) <= 0): ?><span class="badge bg-success">تسویه</span><?php endif; ?>
                    </td>
                    <td><?= e($p['kahta_code'] ? $p['kahta_code'] . ' - ' . $p['kahta_name'] : ($p['supplier_name'] ?: '-')) ?></td>
                    <td><?= e($p['bill_no']) ?></td>
                    <td class="text-nowrap">
                        <?php if (!empty($p['expense_id'])): ?>
                        <a href="<?= BASE_URL ?>/expenses/list.php?project_id=<?= $projectId ?>&q=<?= urlencode((string)$p['bill_no']) ?>" class="btn btn-sm btn-outline-info" title="در مصارف ثبت شده است"><i class="fa-solid fa-file-invoice-dollar"></i></a>
                        <?php endif; ?>
                        <?php if (canEditData($user)): ?>
                        <a href="purchase_form.php?id=<?= (int)$p['id'] ?>&project_id=<?= $projectId ?>" class="btn btn-sm btn-outline-primary"><i class="fa-solid fa-pen"></i></a>
                        <?php endif; ?>
                        <?php if (canDeleteData($user)): ?>
                        <form method="post" action="purchase_delete.php" class="d-inline">
                            <input type="hidden" name="csrf_token" value="<?= e(csrfToken()) ?>">
                            <input type="hidden" name="id" value="<?= (int)$p['id'] ?>">
                            <input type="hidden" name="project_id" value="<?= $projectId ?>">
                            <button type="submit" class="btn btn-sm btn-outline-danger" data-confirm="آیا از حذف این خرید مطمئن هستید؟"><i class="fa-solid fa-trash"></i></button>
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
