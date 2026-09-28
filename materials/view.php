<?php
/**
 * صورت‌حساب یک ماده ساختمانی: مجموع خرید، پرداخت، باقی‌مانده و فهرست خریدها
 */
require_once __DIR__ . '/../config/config.php';
require_once __DIR__ . '/../includes/auth.php';

$user = requireLogin();
$pdo = getDb();
$projectId = requireCurrentProject($pdo, $user);
require_once __DIR__ . '/../includes/schema.php';
schemaRequireTables($pdo, ['materials', 'material_purchases'], 'migrate_v2_2_materials.sql', 'مواد ساختمانی');

$id = (int)($_GET['id'] ?? 0);
$stmt = $pdo->prepare('SELECT m.*, c.code AS cur_code FROM materials m
    LEFT JOIN currencies c ON c.id = m.currency_id WHERE m.id = :id AND m.project_id = :pid');
$stmt->execute([':id' => $id, ':pid' => $projectId]);
$material = $stmt->fetch();
if (!$material) { flash('danger', 'ماده یافت نشد.'); redirect('list.php?project_id=' . $projectId); }

$pageTitle = 'صورت‌حساب ماده: ' . $material['name'];

$purStmt = $pdo->prepare("SELECT p.*, k.code AS kahta_code, k.name AS kahta_name, c.code AS cur_code
    FROM material_purchases p
    LEFT JOIN kahta_accounts k ON k.id = p.supplier_kahta_id
    LEFT JOIN currencies c ON c.id = p.currency_id
    WHERE p.material_id = :id AND p.project_id = :pid
    ORDER BY p.purchase_date DESC, p.id DESC");
$purStmt->execute([':id' => $id, ':pid' => $projectId]);
$purchases = $purStmt->fetchAll();

$sum = [];   // جمع‌بندی به تفکیک واحد پولی
$qtyTotal = 0.0;
foreach ($purchases as $p) {
    $code = $p['cur_code'] ?: '-';
    if (!isset($sum[$code])) { $sum[$code] = ['total' => 0.0, 'paid' => 0.0, 'qty' => 0.0]; }
    $sum[$code]['total'] += (float)$p['total_amount'];
    $sum[$code]['paid']  += (float)$p['paid_amount'];
    $sum[$code]['qty']   += (float)$p['quantity'];
    $qtyTotal += (float)$p['quantity'];
}

// بیلانس به تفکیک فروشنده
$bySupplier = [];
foreach ($purchases as $p) {
    $key = $p['kahta_code'] ? ($p['kahta_code'] . ' - ' . $p['kahta_name']) : ($p['supplier_name'] ?: 'نامشخص');
    $curCode = $p['cur_code'] ?: '-';
    $k = $key . '|' . $curCode;
    if (!isset($bySupplier[$k])) {
        $bySupplier[$k] = ['name' => $key, 'cur' => $curCode, 'total' => 0.0, 'paid' => 0.0, 'kahta_id' => (int)$p['supplier_kahta_id']];
    }
    $bySupplier[$k]['total'] += (float)$p['total_amount'];
    $bySupplier[$k]['paid']  += (float)$p['paid_amount'];
}

include __DIR__ . '/../includes/header.php';
?>
<div class="d-flex justify-content-between align-items-center mb-3 flex-wrap gap-2">
    <a href="list.php?project_id=<?= $projectId ?>" class="btn btn-sm btn-outline-secondary"><i class="fa-solid fa-arrow-right"></i> بازگشت به مواد ساختمانی</a>
    <div class="d-flex gap-2">
        <?php if (canEditData($user)): ?>
        <a href="purchase_form.php?material_id=<?= (int)$material['id'] ?>&project_id=<?= $projectId ?>&return=material" class="btn btn-sm btn-primary"><i class="fa-solid fa-cart-plus"></i> ثبت خرید جدید</a>
        <a href="form.php?id=<?= (int)$material['id'] ?>&project_id=<?= $projectId ?>" class="btn btn-sm btn-outline-primary"><i class="fa-solid fa-pen"></i> ویرایش ماده</a>
        <?php endif; ?>
    </div>
</div>

<div class="card mb-3">
    <div class="card-header">اطلاعات ماده</div>
    <div class="card-body">
        <div class="row g-3">
            <div class="col-md-3"><strong>نام:</strong> <?= e($material['name']) ?></div>
            <div class="col-md-2"><strong>واحد:</strong> <?= e($material['unit']) ?></div>
            <div class="col-md-3"><strong>دسته:</strong> <?= e($material['category']) ?></div>
            <div class="col-md-2"><strong>نرخ پیش‌فرض:</strong> <?= $material['default_price'] !== null ? formatMoney($material['default_price']) : '-' ?></div>
            <div class="col-md-2"><strong>وضعیت:</strong> <?= $material['is_active'] ? '<span class="badge bg-success">فعال</span>' : '<span class="badge bg-secondary">غیرفعال</span>' ?></div>
        </div>
        <?php if (!empty($material['notes'])): ?>
        <div class="mt-2"><strong>ملاحظات:</strong> <?= nl2br(e($material['notes'])) ?></div>
        <?php endif; ?>
        <div class="mt-2"><strong>مجموع مقدار خریداری‌شده:</strong> <?= formatMoney($qtyTotal, 2) ?> <?= e($material['unit']) ?></div>
    </div>
</div>

<?php foreach ($sum as $code => $s): ?>
<div class="row g-2 mb-3">
    <div class="col-md-4 col-6"><div class="stat-card py-2"><div class="stat-label">مجموع خرید (<?= e(currencyLabel($code)) ?>)</div><div class="stat-value"><?= formatMoney($s['total']) ?></div></div></div>
    <div class="col-md-4 col-6"><div class="stat-card bg-expense py-2"><div class="stat-label">پرداخت‌شده (<?= e(currencyLabel($code)) ?>)</div><div class="stat-value"><?= formatMoney($s['paid']) ?></div></div></div>
    <div class="col-md-4 col-6"><div class="stat-card bg-usd py-2"><div class="stat-label">باقی‌مانده (<?= e(currencyLabel($code)) ?>)</div><div class="stat-value fw-bold"><?= formatMoney($s['total'] - $s['paid']) ?></div></div></div>
</div>
<?php endforeach; ?>

<?php if (!empty($bySupplier)): ?>
<div class="card mb-3">
    <div class="card-header">بیلانس به تفکیک فروشنده</div>
    <div class="table-responsive">
        <table class="table table-sm mb-0">
            <thead><tr><th>فروشنده</th><th>واحد پولی</th><th>مجموع خرید</th><th>پرداخت‌شده</th><th>باقی‌مانده</th><th></th></tr></thead>
            <tbody>
            <?php foreach ($bySupplier as $s): $bal = $s['total'] - $s['paid']; ?>
                <tr>
                    <td><?= e($s['name']) ?></td>
                    <td><?= e(currencyLabel($s['cur'])) ?></td>
                    <td><?= formatMoney($s['total']) ?></td>
                    <td class="text-success"><?= formatMoney($s['paid']) ?></td>
                    <td class="<?= round($bal, 2) > 0 ? 'text-danger fw-bold' : '' ?>"><?= formatMoney($bal) ?></td>
                    <td class="text-nowrap">
                        <?php if ($s['kahta_id']): ?>
                        <a href="<?= BASE_URL ?>/kahta/view.php?id=<?= (int)$s['kahta_id'] ?>&project_id=<?= $projectId ?>" class="btn btn-sm btn-outline-secondary">کهاته</a>
                        <?php endif; ?>
                    </td>
                </tr>
            <?php endforeach; ?>
            </tbody>
        </table>
    </div>
</div>
<?php endif; ?>

<div class="card">
    <div class="card-header">خریدهای این ماده (<?= count($purchases) ?> مورد)</div>
    <div class="table-responsive">
        <table class="table table-hover mb-0 align-middle">
            <thead><tr>
                <th>#</th><th>تاریخ</th><th>مقدار</th><th>نرخ</th><th>مبلغ کل</th><th>پرداخت‌شده</th><th>باقی‌مانده</th><th>فروشنده</th><th>نمبر بل</th><th>ملاحظات</th><th>عملیات</th>
            </tr></thead>
            <tbody>
            <?php if (empty($purchases)): ?>
                <tr><td colspan="11" class="text-center text-muted py-3">برای این ماده خریدی ثبت نشده است</td></tr>
            <?php endif; ?>
            <?php foreach ($purchases as $i => $p): $remain = (float)$p['total_amount'] - (float)$p['paid_amount']; ?>
                <tr>
                    <td><?= $i + 1 ?></td>
                    <td class="text-nowrap"><?= e($p['purchase_date']) ?><?php if (!empty($p['purchase_date_shamsi'])): ?><div><small class="text-muted"><?= e($p['purchase_date_shamsi']) ?></small></div><?php endif; ?></td>
                    <td><?= formatMoney($p['quantity'], 2) ?> <small class="text-muted"><?= e($p['unit'] ?: $material['unit']) ?></small></td>
                    <td><?= formatMoney($p['unit_price']) ?></td>
                    <td class="fw-bold"><?= formatMoney($p['total_amount']) ?> <small class="text-muted"><?= e(currencyLabel($p['cur_code'])) ?></small></td>
                    <td class="text-success"><?= formatMoney($p['paid_amount']) ?></td>
                    <td class="<?= round($remain, 2) > 0 ? 'text-danger fw-bold' : '' ?>"><?= formatMoney($remain) ?></td>
                    <td><?= e($p['kahta_code'] ? $p['kahta_code'] . ' - ' . $p['kahta_name'] : ($p['supplier_name'] ?: '-')) ?></td>
                    <td><?= e($p['bill_no']) ?></td>
                    <td><?= e($p['notes']) ?></td>
                    <td class="text-nowrap">
                        <?php if (canEditData($user)): ?>
                        <a href="purchase_form.php?id=<?= (int)$p['id'] ?>&project_id=<?= $projectId ?>&return=material" class="btn btn-sm btn-outline-primary"><i class="fa-solid fa-pen"></i></a>
                        <?php endif; ?>
                        <?php if (canDeleteData($user)): ?>
                        <form method="post" action="purchase_delete.php" class="d-inline">
                            <input type="hidden" name="csrf_token" value="<?= e(csrfToken()) ?>">
                            <input type="hidden" name="id" value="<?= (int)$p['id'] ?>">
                            <input type="hidden" name="material_id" value="<?= (int)$material['id'] ?>">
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
