<?php
/**
 * ثبت/ویرایش خرید مواد ساختمانی
 * «مقدار × نرخ = مبلغ کل» و «پرداخت‌شده» برای محاسبهٔ باقی‌مانده (بیلانس فروشنده و ماده)
 */
require_once __DIR__ . '/../config/config.php';
require_once __DIR__ . '/../includes/auth.php';

$user = requireLogin();
$pdo = getDb();
$projectId = requireCurrentProject($pdo, $user);
require_once __DIR__ . '/../includes/schema.php';
schemaRequireTables($pdo, ['materials', 'material_purchases'], 'migrate_v2_2_materials.sql', 'خرید مواد');
if (!canEditData($user)) { http_response_code(403); include __DIR__ . '/../403.php'; exit; }

$id = isset($_GET['id']) ? (int)$_GET['id'] : null;
$returnTo = ($_GET['return'] ?? $_POST['return'] ?? '') === 'material' ? 'material' : 'list';

$purchase = [
    'material_id' => (int)($_GET['material_id'] ?? 0) ?: '',
    'purchase_date' => date('Y-m-d'), 'purchase_date_shamsi' => '',
    'quantity' => '', 'unit' => '', 'unit_price' => '', 'total_amount' => '', 'paid_amount' => '',
    'currency_id' => 1, 'supplier_kahta_id' => (int)($_GET['supplier_kahta_id'] ?? 0) ?: '',
    'supplier_name' => '', 'bill_no' => '', 'notes' => '', 'expense_id' => null,
];
if ($id) {
    $stmt = $pdo->prepare('SELECT * FROM material_purchases WHERE id = :id AND project_id = :pid');
    $stmt->execute([':id' => $id, ':pid' => $projectId]);
    $purchase = $stmt->fetch();
    if (!$purchase) { flash('danger', 'رکورد خرید یافت نشد.'); redirect('purchases.php?project_id=' . $projectId); }
}
$pageTitle = $id ? 'ویرایش خرید مواد' : 'ثبت خرید مواد';
$errors = [];

$currencies = $pdo->query('SELECT * FROM currencies ORDER BY id')->fetchAll();

$matStmt = $pdo->prepare('SELECT id, name, unit, default_price, currency_id FROM materials WHERE project_id = :pid AND (is_active = 1 OR id = :cur) ORDER BY name');
$matStmt->execute([':pid' => $projectId, ':cur' => (int)($purchase['material_id'] ?: 0)]);
$materials = $matStmt->fetchAll();

$kahtaStmt = $pdo->prepare('SELECT id, code, name FROM kahta_accounts WHERE project_id = :pid AND is_active = 1 ORDER BY code');
$kahtaStmt->execute([':pid' => $projectId]);
$kahtas = $kahtaStmt->fetchAll();

if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    verifyCsrf();
    $materialId   = (int)($_POST['material_id'] ?? 0);
    $purchaseDate = sanitizeDate($_POST['purchase_date'] ?? null);
    $dateShamsi   = trim($_POST['purchase_date_shamsi'] ?? '');
    $quantity     = (float)str_replace(',', '', $_POST['quantity'] ?? 0);
    $unit         = trim($_POST['unit'] ?? '');
    $unitPrice    = (float)str_replace(',', '', $_POST['unit_price'] ?? 0);
    $totalRaw     = trim(str_replace(',', '', $_POST['total_amount'] ?? ''));
    $totalAmount  = $totalRaw === '' ? round($quantity * $unitPrice, 2) : (float)$totalRaw;
    $paidAmount   = (float)str_replace(',', '', $_POST['paid_amount'] ?? 0);
    $currencyId   = (int)($_POST['currency_id'] ?? 1);
    $supplierId   = (int)($_POST['supplier_kahta_id'] ?? 0) ?: null;
    $supplierName = trim($_POST['supplier_name'] ?? '');
    $billNo       = trim($_POST['bill_no'] ?? '');
    $notes        = trim($_POST['notes'] ?? '');
    $alsoExpense  = !empty($_POST['also_expense']);

    if (!$materialId)   { $errors[] = 'انتخاب ماده الزامی است.'; }
    if (!$purchaseDate) { $errors[] = 'تاریخ خرید الزامی و باید معتبر باشد.'; }
    if ($lockErr = periodLockError($pdo, $projectId, $purchaseDate, $user)) { $errors[] = $lockErr; }
    if ($quantity <= 0) { $errors[] = 'مقدار باید بزرگتر از صفر باشد.'; }
    if ($totalAmount < 0) { $errors[] = 'مبلغ کل نمی‌تواند منفی باشد.'; }
    if ($paidAmount < 0)  { $errors[] = 'مبلغ پرداخت‌شده نمی‌تواند منفی باشد.'; }
    if ($paidAmount > $totalAmount) { $errors[] = 'مبلغ پرداخت‌شده نمی‌تواند از مبلغ کل بیشتر باشد.'; }
    if ($materialId && !belongsToProject($pdo, 'materials', $materialId, $projectId)) {
        $errors[] = 'مادهٔ انتخاب‌شده به این پروژه تعلق ندارد.';
    }
    if ($supplierId && !belongsToProject($pdo, 'kahta_accounts', $supplierId, $projectId)) {
        $errors[] = 'کهاتهٔ فروشندهٔ انتخاب‌شده به این پروژه تعلق ندارد.';
    }

    // ماده باید متعلق به همین پروژه باشد
    if ($materialId) {
        $chk = $pdo->prepare('SELECT name FROM materials WHERE id = :id AND project_id = :pid');
        $chk->execute([':id' => $materialId, ':pid' => $projectId]);
        $materialName = $chk->fetchColumn();
        if (!$materialName) { $errors[] = 'ماده انتخاب‌شده معتبر نیست.'; }
    }

    if (empty($errors)) {
        if ($id) {
            $stmt = $pdo->prepare('UPDATE material_purchases SET material_id=:mid, purchase_date=:dt, purchase_date_shamsi=:dts,
                    quantity=:qty, unit=:unit, unit_price=:price, total_amount=:total, paid_amount=:paid, currency_id=:cur,
                    supplier_kahta_id=:sup, supplier_name=:supname, bill_no=:bill, notes=:notes
                    WHERE id=:id AND project_id=:pid');
            $stmt->execute([':mid'=>$materialId, ':dt'=>$purchaseDate, ':dts'=>$dateShamsi ?: null, ':qty'=>$quantity,
                ':unit'=>$unit ?: null, ':price'=>$unitPrice, ':total'=>$totalAmount, ':paid'=>$paidAmount, ':cur'=>$currencyId,
                ':sup'=>$supplierId, ':supname'=>$supplierName ?: null, ':bill'=>$billNo ?: null, ':notes'=>$notes ?: null,
                ':id'=>$id, ':pid'=>$projectId]);
            auditLog('update', 'material_purchases', $id, 'ویرایش خرید مواد: ' . ($materialName ?? ''));
            flash('success', 'خرید مواد ویرایش شد.');
        } else {
            $expenseId = null;
            // در صورت درخواست کاربر، همین خرید به‌عنوان یک «مصرف» هم ثبت می‌شود (در حالت «در انتظار تائید»)
            if ($alsoExpense && $totalAmount > 0) {
                $catId = $pdo->query("SELECT id FROM expense_categories WHERE name_fa = 'مواد ساختمانی' LIMIT 1")->fetchColumn();
                $expStmt = $pdo->prepare("INSERT INTO expenses (project_id, expense_date, expense_date_shamsi, details, kahta_account_id,
                        bill_no, category_id, amount, currency_id, notes, created_by, approval_status)
                        VALUES (:pid,:dt,:dts,:det,:kid,:bill,:cat,:amt,:cur,:notes,:cb,'pending')");
                $expStmt->execute([':pid'=>$projectId, ':dt'=>$purchaseDate, ':dts'=>$dateShamsi ?: null,
                    ':det'=>'خرید ' . ($materialName ?? '') . ' - مقدار ' . $quantity . ' ' . $unit,
                    ':kid'=>$supplierId, ':bill'=>$billNo ?: null, ':cat'=>$catId ?: null, ':amt'=>$totalAmount,
                    ':cur'=>$currencyId, ':notes'=>$notes ?: null, ':cb'=>$user['id']]);
                $expenseId = (int)$pdo->lastInsertId();
                auditLog('create', 'expenses', $expenseId, 'ثبت خودکار مصرف از خرید مواد');
            }

            $stmt = $pdo->prepare('INSERT INTO material_purchases (project_id, material_id, purchase_date, purchase_date_shamsi,
                    quantity, unit, unit_price, total_amount, paid_amount, currency_id, supplier_kahta_id, supplier_name,
                    bill_no, expense_id, notes, created_by)
                    VALUES (:pid,:mid,:dt,:dts,:qty,:unit,:price,:total,:paid,:cur,:sup,:supname,:bill,:exp,:notes,:cb)');
            $stmt->execute([':pid'=>$projectId, ':mid'=>$materialId, ':dt'=>$purchaseDate, ':dts'=>$dateShamsi ?: null,
                ':qty'=>$quantity, ':unit'=>$unit ?: null, ':price'=>$unitPrice, ':total'=>$totalAmount, ':paid'=>$paidAmount,
                ':cur'=>$currencyId, ':sup'=>$supplierId, ':supname'=>$supplierName ?: null, ':bill'=>$billNo ?: null,
                ':exp'=>$expenseId, ':notes'=>$notes ?: null, ':cb'=>$user['id']]);
            $newId = (int)$pdo->lastInsertId();
            auditLog('create', 'material_purchases', $newId, 'ثبت خرید مواد: ' . ($materialName ?? ''));
            flash('success', 'خرید مواد ثبت شد.' . ($expenseId ? ' یک مصرف در انتظار تائید نیز ساخته شد.' : ''));
        }
        redirect($returnTo === 'material'
            ? ('view.php?id=' . $materialId . '&project_id=' . $projectId)
            : ('purchases.php?project_id=' . $projectId));
    }

    $purchase = ['material_id'=>$materialId, 'purchase_date'=>$purchaseDate, 'purchase_date_shamsi'=>$dateShamsi,
          'quantity'=>$quantity, 'unit'=>$unit, 'unit_price'=>$unitPrice, 'total_amount'=>$totalAmount,
          'paid_amount'=>$paidAmount, 'currency_id'=>$currencyId, 'supplier_kahta_id'=>$supplierId,
          'supplier_name'=>$supplierName, 'bill_no'=>$billNo, 'notes'=>$notes, 'expense_id'=>null];
}

$backUrl = $returnTo === 'material' && !empty($purchase['material_id'])
    ? ('view.php?id=' . (int)$purchase['material_id'] . '&project_id=' . $projectId)
    : ('purchases.php?project_id=' . $projectId);

include __DIR__ . '/../includes/header.php';
?>
<div class="card" style="max-width:860px">
    <div class="card-header"><?= e($pageTitle) ?></div>
    <div class="card-body">
        <?php foreach ($errors as $err): ?><div class="alert alert-danger py-2"><?= e($err) ?></div><?php endforeach; ?>
        <form method="post" id="purchaseForm">
            <input type="hidden" name="csrf_token" value="<?= e(csrfToken()) ?>">
            <input type="hidden" name="return" value="<?= e($returnTo) ?>">
            <div class="row">
                <div class="col-md-5 mb-3">
                    <label class="form-label required">ماده ساختمانی</label>
                    <select name="material_id" id="materialSelect" class="form-select" required>
                        <option value="">-- انتخاب کنید --</option>
                        <?php foreach ($materials as $m): ?>
                        <option value="<?= (int)$m['id'] ?>"
                                data-unit="<?= e($m['unit']) ?>"
                                data-price="<?= e((string)$m['default_price']) ?>"
                                <?= (int)$purchase['material_id'] === (int)$m['id'] ? 'selected' : '' ?>>
                            <?= e($m['name']) ?><?= $m['unit'] ? ' (' . e($m['unit']) . ')' : '' ?>
                        </option>
                        <?php endforeach; ?>
                    </select>
                </div>
                <div class="col-md-4 mb-3">
                    <label class="form-label required">تاریخ خرید (میلادی)</label>
                    <input type="date" name="purchase_date" class="form-control" required value="<?= e((string)$purchase['purchase_date']) ?>">
                </div>
                <div class="col-md-3 mb-3">
                    <label class="form-label">تاریخ شمسی</label>
                    <input type="text" name="purchase_date_shamsi" class="form-control" value="<?= e((string)$purchase['purchase_date_shamsi']) ?>" placeholder="۱۴۰۵/۰۵/۱۱">
                </div>
            </div>
            <div class="row">
                <div class="col-md-3 mb-3">
                    <label class="form-label required">مقدار</label>
                    <input type="number" step="0.001" min="0" name="quantity" id="qty" class="form-control" required value="<?= e((string)$purchase['quantity']) ?>">
                </div>
                <div class="col-md-2 mb-3">
                    <label class="form-label">واحد</label>
                    <input type="text" name="unit" id="unit" class="form-control" value="<?= e((string)$purchase['unit']) ?>">
                </div>
                <div class="col-md-3 mb-3">
                    <label class="form-label">نرخ فی واحد</label>
                    <input type="number" step="0.01" min="0" name="unit_price" id="price" class="form-control" value="<?= e((string)$purchase['unit_price']) ?>">
                </div>
                <div class="col-md-4 mb-3">
                    <label class="form-label">مبلغ کل</label>
                    <input type="number" step="0.01" min="0" name="total_amount" id="total" class="form-control" value="<?= e((string)$purchase['total_amount']) ?>">
                    <small class="text-muted">اگر خالی بماند، «مقدار × نرخ» محاسبه می‌شود.</small>
                </div>
            </div>
            <div class="row">
                <div class="col-md-4 mb-3">
                    <label class="form-label">پرداخت‌شده</label>
                    <input type="number" step="0.01" min="0" name="paid_amount" id="paid" class="form-control" value="<?= e((string)$purchase['paid_amount']) ?>">
                    <small class="text-muted">باقی‌مانده: <span id="remainPreview" class="fw-bold">-</span></small>
                </div>
                <div class="col-md-4 mb-3">
                    <label class="form-label required">واحد پولی</label>
                    <select name="currency_id" class="form-select" required>
                        <?php foreach ($currencies as $c): ?>
                        <option value="<?= (int)$c['id'] ?>" <?= (int)$purchase['currency_id'] === (int)$c['id'] ? 'selected' : '' ?>><?= e($c['name_fa']) ?></option>
                        <?php endforeach; ?>
                    </select>
                </div>
                <div class="col-md-4 mb-3">
                    <label class="form-label">نمبر بل</label>
                    <input type="text" name="bill_no" class="form-control" value="<?= e((string)$purchase['bill_no']) ?>">
                </div>
            </div>
            <div class="row">
                <div class="col-md-6 mb-3">
                    <label class="form-label">فروشنده (از کهاته‌ها)</label>
                    <select name="supplier_kahta_id" class="form-select">
                        <option value="">-- ندارد --</option>
                        <?php foreach ($kahtas as $k): ?>
                        <option value="<?= (int)$k['id'] ?>" <?= (int)$purchase['supplier_kahta_id'] === (int)$k['id'] ? 'selected' : '' ?>><?= e($k['code']) ?> - <?= e($k['name']) ?></option>
                        <?php endforeach; ?>
                    </select>
                    <small class="text-muted">برای دیدن بیلانس فروشنده، بهتر است از کهاته استفاده کنید.</small>
                </div>
                <div class="col-md-6 mb-3">
                    <label class="form-label">یا نام فروشنده (متن آزاد)</label>
                    <input type="text" name="supplier_name" class="form-control" value="<?= e((string)$purchase['supplier_name']) ?>">
                </div>
            </div>
            <div class="mb-3">
                <label class="form-label">ملاحظات</label>
                <textarea name="notes" class="form-control" rows="2"><?= e((string)$purchase['notes']) ?></textarea>
            </div>
            <?php if (!$id): ?>
            <div class="form-check mb-3">
                <input type="checkbox" name="also_expense" id="also_expense" class="form-check-input" value="1">
                <label class="form-check-label" for="also_expense">این خرید به‌عنوان «مصرف» هم ثبت شود (در کتگوری مواد ساختمانی، در انتظار تائید)</label>
            </div>
            <?php endif; ?>
            <button type="submit" class="btn btn-primary"><i class="fa-solid fa-save"></i> ذخیره</button>
            <a href="<?= e($backUrl) ?>" class="btn btn-secondary">انصراف</a>
        </form>
    </div>
</div>
<script>
(function () {
    var sel = document.getElementById('materialSelect');
    var qty = document.getElementById('qty');
    var price = document.getElementById('price');
    var total = document.getElementById('total');
    var paid = document.getElementById('paid');
    var unit = document.getElementById('unit');
    var remain = document.getElementById('remainPreview');
    if (!sel || !qty || !price || !total) { return; }

    function calcTotal() {
        var q = parseFloat(qty.value || '0');
        var p = parseFloat(price.value || '0');
        if (!isNaN(q) && !isNaN(p) && (q > 0 || p > 0)) {
            total.value = (Math.round(q * p * 100) / 100).toFixed(2);
        }
        calcRemain();
    }
    function calcRemain() {
        var t = parseFloat(total.value || '0');
        var pd = parseFloat(paid.value || '0');
        if (isNaN(t)) { t = 0; }
        if (isNaN(pd)) { pd = 0; }
        remain.textContent = (Math.round((t - pd) * 100) / 100).toLocaleString('en-US');
    }
    sel.addEventListener('change', function () {
        var opt = sel.options[sel.selectedIndex];
        if (!opt) { return; }
        if (unit && !unit.value) { unit.value = opt.getAttribute('data-unit') || ''; }
        var dp = opt.getAttribute('data-price');
        if (price && !price.value && dp) { price.value = dp; }
        calcTotal();
    });
    qty.addEventListener('input', calcTotal);
    price.addEventListener('input', calcTotal);
    total.addEventListener('input', calcRemain);
    if (paid) { paid.addEventListener('input', calcRemain); }
    calcRemain();
})();
</script>
<?php include __DIR__ . '/../includes/footer.php'; ?>
