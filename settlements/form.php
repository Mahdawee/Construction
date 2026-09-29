<?php
require_once __DIR__ . '/../config/config.php';
require_once __DIR__ . '/../includes/auth.php';

$user = requireLogin();
$pdo = getDb();
$projectId = requireCurrentProject($pdo, $user);
if (!canEditData($user)) { http_response_code(403); include __DIR__ . '/../403.php'; exit; }

$id = isset($_GET['id']) ? (int)$_GET['id'] : null;
$presetContract = (int)($_GET['contract_id'] ?? 0);

$contractsStmt = $pdo->prepare("SELECT ct.id, ct.contract_no, ct.title, ct.currency_id AS contract_currency,
        k.code AS kahta_code, k.name AS kahta_name
    FROM contracts ct LEFT JOIN kahta_accounts k ON k.id = ct.kahta_account_id
    WHERE ct.project_id = :pid AND ct.party_type = 'kahta' ORDER BY ct.contract_no, ct.title");
$contractsStmt->execute([':pid' => $projectId]);
$contracts = $contractsStmt->fetchAll();
if (empty($contracts)) { flash('danger', 'اول باید یک قرارداد با پیمانکار/فروشنده ثبت کنید.'); redirect('../contracts/list.php?project_id=' . $projectId); }

$s = ['contract_id' => $presetContract ?: $contracts[0]['id'], 'entry_date' => date('Y-m-d'),
    'entry_type' => 'work', 'description' => '', 'work_qty' => '', 'work_unit' => '',
    'unit_price' => '', 'amount' => '', 'currency_id' => 1, 'notes' => ''];
if ($id) {
    $stmt = $pdo->prepare('SELECT * FROM contractor_settlements WHERE id = :id AND project_id = :pid');
    $stmt->execute([':id' => $id, ':pid' => $projectId]);
    $s = $stmt->fetch();
    if (!$s) { flash('danger', 'رکورد یافت نشد.'); redirect('list.php?project_id=' . $projectId); }
}
$pageTitle = $id ? 'ویرایش رکورد تسویه‌حساب' : 'ثبت کارکرد / تادیه جدید';
$errors = [];
$currencies = $pdo->query('SELECT * FROM currencies ORDER BY id')->fetchAll();

if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    verifyCsrf();
    $contractId = (int)($_POST['contract_id'] ?? 0);
    $entryDate = sanitizeDate($_POST['entry_date'] ?? null);
    $entryType = in_array($_POST['entry_type'] ?? '', ['work', 'payment'], true) ? $_POST['entry_type'] : 'work';
    $description = trim($_POST['description'] ?? '');
    $qtyRaw = trim($_POST['work_qty'] ?? '');
    $qty = $qtyRaw === '' ? null : (float)str_replace(',', '', $qtyRaw);
    $unit = trim($_POST['work_unit'] ?? '');
    $priceRaw = trim($_POST['unit_price'] ?? '');
    $price = $priceRaw === '' ? null : (float)str_replace(',', '', $priceRaw);
    $amount = (float)str_replace(',', '', $_POST['amount'] ?? 0);
    $currencyId = (int)($_POST['currency_id'] ?? 1);
    $notes = trim($_POST['notes'] ?? '');

    // اعتبارسنجی قرارداد متعلق به همین پروژه و از نوع کهاته
    $validContract = false;
    $contractCurrency = null;
    foreach ($contracts as $c) {
        if ((int)$c['id'] === $contractId) { $validContract = true; $contractCurrency = $c['contract_currency']; break; }
    }
    if (!$validContract) { $errors[] = 'قرارداد معتبر انتخاب کنید.'; }
    if (!$entryDate) { $errors[] = 'تاریخ الزامی و باید معتبر باشد.'; }
    if ($amount <= 0) { $errors[] = 'مبلغ باید بزرگتر از صفر باشد.'; }
    if ($lockErr = periodLockError($pdo, $projectId, $entryDate, $user)) { $errors[] = $lockErr; }
    if ($qty !== null && $qty < 0) { $errors[] = 'مقدار کار نمی‌تواند منفی باشد.'; }
    if ($contractId && !belongsToProject($pdo, 'contracts', $contractId, $projectId)) {
        $errors[] = 'قرارداد انتخاب‌شده به این پروژه تعلق ندارد.';
    }
    // --- هشدارها ---
    $warnings = [];
    if (!empty($contractCurrency) && (int)$contractCurrency !== (int)$currencyId) {
        $warnings[] = 'واحد پولی این سطر با واحد پولی قرارداد فرق دارد؛ صورت‌حساب قرارداد دو ارز جداگانه نشان خواهد داد.';
    }
    if ($entryType === 'payment' && $amount > 0) {
        $bStmt = $pdo->prepare("SELECT
            COALESCE(SUM(CASE WHEN entry_type='work' THEN amount ELSE 0 END),0) -
            COALESCE(SUM(CASE WHEN entry_type='payment' THEN amount ELSE 0 END),0)
            FROM contractor_settlements WHERE contract_id = :cid AND currency_id = :cur AND id != :sid");
        $bStmt->execute([':cid' => $contractId, ':cur' => $currencyId, ':sid' => $id ?: 0]);
        $remain = (float)$bStmt->fetchColumn();
        if ($amount > $remain) {
            $warnings[] = 'این تادیه از باقیماندهٔ کارکرد بیشتر است (باقیماندهٔ فعلی: ' . formatMoney($remain)
                . '). ثبت شد ولی حساب قراردادی منفی می‌شود.';
        }
    }
    if ($warnings) { $_SESSION['__pending_warnings'] = $warnings; }

    if (empty($errors)) {
        if ($contractCurrency && !$currencyId) { $currencyId = (int)$contractCurrency; }
        if ($id) {
            $stmt = $pdo->prepare('UPDATE contractor_settlements SET contract_id=:cid, entry_date=:dt, entry_type=:tp,
                description=:ds, work_qty=:qty, work_unit=:unit, unit_price=:price, amount=:amt, currency_id=:cur, notes=:notes
                WHERE id=:id AND project_id=:pid');
            $stmt->execute([':cid'=>$contractId, ':dt'=>$entryDate, ':tp'=>$entryType, ':ds'=>$description ?: null,
                ':qty'=>$qty, ':unit'=>$unit ?: null, ':price'=>$price, ':amt'=>$amount, ':cur'=>$currencyId,
                ':notes'=>$notes ?: null, ':id'=>$id, ':pid'=>$projectId]);
            auditLog('update', 'contractor_settlements', $id, 'ویرایش رکورد تسویه‌حساب قراردادی');
            flash('success', 'رکورد ویرایش شد.');
            foreach ($_SESSION['__pending_warnings'] ?? [] as $w) { flash('warning', $w); }
            unset($_SESSION['__pending_warnings']);
        } else {
            $stmt = $pdo->prepare('INSERT INTO contractor_settlements (project_id, contract_id, entry_date, entry_type,
                description, work_qty, work_unit, unit_price, amount, currency_id, notes, created_by)
                VALUES (:pid,:cid,:dt,:tp,:ds,:qty,:unit,:price,:amt,:cur,:notes,:cb)');
            $stmt->execute([':pid'=>$projectId, ':cid'=>$contractId, ':dt'=>$entryDate, ':tp'=>$entryType,
                ':ds'=>$description ?: null, ':qty'=>$qty, ':unit'=>$unit ?: null, ':price'=>$price,
                ':amt'=>$amount, ':cur'=>$currencyId, ':notes'=>$notes ?: null, ':cb'=>$user['id']]);
            $newId = (int)$pdo->lastInsertId();
            auditLog('create', 'contractor_settlements', $newId, 'ثبت کارکرد/تادیه قراردادی');
            flash('success', 'رکورد جدید ثبت شد.');
            foreach ($_SESSION['__pending_warnings'] ?? [] as $w) { flash('warning', $w); }
            unset($_SESSION['__pending_warnings']);
        }
        redirect('list.php?project_id=' . $projectId . '&contract_id=' . $contractId);
    }
    $s = ['contract_id'=>$contractId, 'entry_date'=>$entryDate, 'entry_type'=>$entryType, 'description'=>$description,
        'work_qty'=>$qtyRaw, 'work_unit'=>$unit, 'unit_price'=>$priceRaw, 'amount'=>$_POST['amount'], 'currency_id'=>$currencyId, 'notes'=>$notes];
}

include __DIR__ . '/../includes/header.php';
?>
<div class="card" style="max-width:720px">
    <div class="card-header"><?= e($pageTitle) ?></div>
    <div class="card-body">
        <?php foreach ($errors as $err): ?><div class="alert alert-danger py-2"><?= e($err) ?></div><?php endforeach; ?>
        <form method="post">
            <input type="hidden" name="csrf_token" value="<?= e(csrfToken()) ?>">
            <div class="row">
                <div class="col-md-7 mb-3">
                    <label class="form-label required">قرارداد (پیمانکار/فروشنده)</label>
                    <select name="contract_id" class="form-select" required>
                        <?php foreach ($contracts as $c): ?>
                        <option value="<?= (int)$c['id'] ?>" <?= (int)$s['contract_id'] === (int)$c['id'] ? 'selected' : '' ?>>
                            <?= e($c['contract_no'] ?: $c['id']) ?> - <?= e($c['title']) ?><?= $c['kahta_name'] ? ' (' . e($c['kahta_name']) . ')' : '' ?>
                        </option>
                        <?php endforeach; ?>
                    </select>
                </div>
                <div class="col-md-5 mb-3">
                    <label class="form-label required">تاریخ</label>
                    <input type="date" name="entry_date" class="form-control" required value="<?= e($s['entry_date']) ?>">
                </div>
            </div>
            <div class="mb-3">
                <label class="form-label required">نوع رکورد</label>
                <div class="d-flex gap-3">
                    <label class="form-check"><input type="radio" name="entry_type" value="work" class="form-check-input" <?= ($s['entry_type'] ?? 'work') === 'work' ? 'checked' : '' ?>> کارکرد (طلب قراردادی از پروژه)</label>
                    <label class="form-check"><input type="radio" name="entry_type" value="payment" class="form-check-input" <?= ($s['entry_type'] ?? '') === 'payment' ? 'checked' : '' ?>> تادیه (پرداخت به قراردادی)</label>
                </div>
            </div>
            <div class="mb-3">
                <label class="form-label">شرح / میاشت (مثل: 2026-Jan یا «۷۳ ټانکر آب»)</label>
                <input type="text" name="description" class="form-control" value="<?= e($s['description'] ?? '') ?>" maxlength="255">
            </div>
            <div class="row">
                <div class="col-md-4 mb-3">
                    <label class="form-label">مقدار کار</label>
                    <input type="number" step="0.01" min="0" name="work_qty" id="work_qty" class="form-control" value="<?= e((string)($s['work_qty'] ?? '')) ?>">
                </div>
                <div class="col-md-4 mb-3">
                    <label class="form-label">واحد (ساعت/روز/متر/...)</label>
                    <input type="text" name="work_unit" class="form-control" value="<?= e($s['work_unit'] ?? '') ?>" maxlength="30" placeholder="ساعت">
                </div>
                <div class="col-md-4 mb-3">
                    <label class="form-label">نرخ فی واحد</label>
                    <input type="number" step="0.01" min="0" name="unit_price" id="unit_price" class="form-control" value="<?= e((string)($s['unit_price'] ?? '')) ?>">
                </div>
            </div>
            <div class="row">
                <div class="col-md-6 mb-3">
                    <label class="form-label required">مبلغ</label>
                    <input type="number" step="0.01" min="0.01" name="amount" id="amount" class="form-control" required value="<?= e((string)$s['amount']) ?>">
                    <div class="form-text">با وارد کردن مقدار و نرخ، مبلغ خودکار محاسبه می‌شود (قابل ویرایش دستی).</div>
                </div>
                <div class="col-md-6 mb-3">
                    <label class="form-label required">واحد پولی</label>
                    <select name="currency_id" class="form-select" required>
                        <?php foreach ($currencies as $c): ?>
                        <option value="<?= (int)$c['id'] ?>" <?= (int)$s['currency_id'] === (int)$c['id'] ? 'selected' : '' ?>><?= e($c['name_fa']) ?></option>
                        <?php endforeach; ?>
                    </select>
                </div>
            </div>
            <div class="mb-3">
                <label class="form-label">ملاحظات</label>
                <textarea name="notes" class="form-control" rows="2"><?= e($s['notes'] ?? '') ?></textarea>
            </div>
            <button type="submit" class="btn btn-primary"><i class="fa-solid fa-save"></i> ذخیره</button>
            <a href="list.php?project_id=<?= $projectId ?>" class="btn btn-secondary">انصراف</a>
        </form>
    </div>
</div>
<script>
document.addEventListener('DOMContentLoaded', function () {
    var q = document.getElementById('work_qty'), p = document.getElementById('unit_price'), a = document.getElementById('amount');
    function recalc() {
        var qv = parseFloat(q.value), pv = parseFloat(p.value);
        if (!isNaN(qv) && !isNaN(pv) && qv >= 0 && pv >= 0) { a.value = (qv * pv).toFixed(2); }
    }
    q.addEventListener('input', recalc);
    p.addEventListener('input', recalc);
});
</script>
<?php include __DIR__ . '/../includes/footer.php'; ?>
