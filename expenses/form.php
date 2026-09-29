<?php
require_once __DIR__ . '/../config/config.php';
require_once __DIR__ . '/../includes/auth.php';

$user = requireLogin();
$pdo = getDb();
$projectId = requireCurrentProject($pdo, $user);
if (!canEditData($user)) { http_response_code(403); include __DIR__ . '/../403.php'; exit; }

$id = isset($_GET['id']) ? (int)$_GET['id'] : null;
$kahtaFilter = (int)($_GET['kahta_account_id'] ?? 0);
$ex = [
    'voucher_no' => '', 'expense_date' => date('Y-m-d'), 'expense_date_shamsi' => '', 'shamsi_month' => '',
    'details' => '', 'payer' => '', 'kahta_account_id' => $kahtaFilter ?: '', 'received_via' => '', 'bill_no' => '',
    'paid_from' => '', 'category_id' => '', 'amount' => '', 'currency_id' => 1, 'notes' => '',
];
if ($id) {
    $stmt = $pdo->prepare('SELECT * FROM expenses WHERE id = :id AND project_id = :pid');
    $stmt->execute([':id' => $id, ':pid' => $projectId]);
    $ex = $stmt->fetch();
    if (!$ex) { flash('danger', 'مصرف یافت نشد.'); redirect('list.php?project_id=' . $projectId); }
} else {
    $ex['voucher_no'] = suggestNextDocNo($pdo, 'expenses', 'voucher_no', 'project_id', $projectId);
}
$pageTitle = $id ? 'ویرایش مصرف' : 'ثبت مصرف جدید';
$errors = [];
$currencies = $pdo->query('SELECT * FROM currencies ORDER BY id')->fetchAll();
$categories = $pdo->query('SELECT * FROM expense_categories ORDER BY name_fa')->fetchAll();
require_once __DIR__ . '/../includes/schema.php';
$hasMachineKahta = schemaColumnExists($pdo, 'machinery', 'kahta_account_id');
$machineJoin = $hasMachineKahta
    ? "LEFT JOIN machinery mc ON mc.kahta_account_id = k.id AND mc.project_id = k.project_id"
    : "LEFT JOIN machinery mc ON 1 = 0";
$kahtaStmt = $pdo->prepare("SELECT k.id, k.code, k.name, t.code AS type_code,
        mc.daily_rate, mc.monthly_rate, mc.rental_type, mc.currency_id AS machine_cur,
        em.salary_amount, em.salary_currency_id
    FROM kahta_accounts k
    JOIN kahta_types t ON t.id = k.kahta_type_id
    $machineJoin
    LEFT JOIN employees em ON em.kahta_account_id = k.id AND em.project_id = k.project_id
    WHERE k.project_id = :pid AND k.is_active = 1 ORDER BY k.code");
$kahtaStmt->execute([':pid' => $projectId]);
$kahtas = $kahtaStmt->fetchAll();

if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    verifyCsrf();
    $voucherNo = limitLen($_POST['voucher_no'] ?? '', 40);
    $expenseDate = sanitizeDate($_POST['expense_date'] ?? null);
    $expenseDateShamsi = trim($_POST['expense_date_shamsi'] ?? '');
    $shamsiMonth = trim($_POST['shamsi_month'] ?? '');
    $details = trim($_POST['details'] ?? '');
    $payer = limitLen($_POST['payer'] ?? '', 150);
    $kahtaId = (int)($_POST['kahta_account_id'] ?? 0) ?: null;
    $receivedVia = trim($_POST['received_via'] ?? '');
    $billNo = limitLen($_POST['bill_no'] ?? '', 60);
    $paidFrom = trim($_POST['paid_from'] ?? '');
    $categoryId = (int)($_POST['category_id'] ?? 0) ?: null;
    // کتگوری اجباری است؛ اگر انتخاب نشد، «متفرقه» به‌طور خودکار استفاده می‌شود
    if (!$categoryId) {
        $categoryId = ensureMiscCategory($pdo);
    }
    $amount = (float)str_replace(',', '', $_POST['amount'] ?? 0);
    $currencyId = (int)($_POST['currency_id'] ?? 1);
    $notes = trim($_POST['notes'] ?? '');

    if (!$expenseDate) { $errors[] = 'تاریخ مصرف الزامی و باید معتبر باشد.'; }
    if ($amount <= 0) { $errors[] = 'مبلغ باید بزرگتر از صفر باشد.'; }
    if ($lockErr = periodLockError($pdo, $projectId, $expenseDate, $user)) { $errors[] = $lockErr; }
    if ($kahtaId && !belongsToProject($pdo, 'kahta_accounts', $kahtaId, $projectId)) {
        $errors[] = 'کهاتهٔ انتخاب‌شده به این پروژه تعلق ندارد.';
    }
    // --- هشدارها (مانع ثبت نمی‌شوند، فقط اطلاع‌رسانی) ---
    $warnings = [];
    if ($voucherNo !== '') {
        $dupStmt = $pdo->prepare('SELECT COUNT(*) FROM expenses WHERE project_id = :pid AND voucher_no = :vn AND id != :id');
        $dupStmt->execute([':pid' => $projectId, ':vn' => $voucherNo, ':id' => $id ?: 0]);
        if ((int)$dupStmt->fetchColumn() > 0) {
            $warnings[] = 'نمبر سند «' . $voucherNo . '» قبلاً در این پروژه استفاده شده است.';
        }
    }
    if ($expenseDate && $expenseDate > date('Y-m-d', strtotime('+31 days'))) {
        $warnings[] = 'تاریخ این مصرف بیش از یک ماه در آینده است؛ مطمئن شوید درست وارد شده.';
    }
    if ($expenseDate && $expenseDate < date('Y-m-d', strtotime('-5 years'))) {
        $warnings[] = 'تاریخ این مصرف بیش از ۵ سال قدیمی است؛ مطمئن شوید درست وارد شده.';
    }
    if ($kahtaId && $amount > 0) {
        $balStmt = $pdo->prepare("SELECT
            COALESCE((SELECT SUM(a.amount) FROM kahta_advances a WHERE a.kahta_account_id = :k1 AND a.currency_id = :c1),0) -
            COALESCE((SELECT SUM(e.amount) FROM expenses e WHERE e.kahta_account_id = :k2 AND e.currency_id = :c2 AND e.approval_status = 'approved' AND e.id != :eid),0)");
        $balStmt->execute([':k1' => $kahtaId, ':c1' => $currencyId, ':k2' => $kahtaId, ':c2' => $currencyId, ':eid' => $id ?: 0]);
        $kahtaBalance = (float)$balStmt->fetchColumn();
        if ($amount > $kahtaBalance) {
            $warnings[] = 'این مبلغ از موجودی کهاته بیشتر است (موجودی: ' . formatMoney($kahtaBalance)
                . ' — مبلغ این مصرف: ' . formatMoney($amount) . '). ثبت شد ولی باقیماندهٔ کهاته منفی می‌شود.';
        }
    }
    if ($warnings) { $_SESSION['__pending_warnings'] = $warnings; }

    if (empty($errors)) {
        if ($id) {
            // هرگونه ویرایش، مصرف را دوباره به وضعیت «در انتظار تائید» برمی‌گرداند تا سوپر ادمین مقدار جدید را بازبینی کند
            $stmt = $pdo->prepare("UPDATE expenses SET voucher_no=:vn, expense_date=:ed, expense_date_shamsi=:eds, shamsi_month=:sm, details=:det, payer=:payer, kahta_account_id=:kid, received_via=:rv, bill_no=:bn, paid_from=:pf, category_id=:cat, amount=:amt, currency_id=:cur, notes=:notes, approval_status='pending', approved_by=NULL, approved_at=NULL WHERE id=:id AND project_id=:pid");
            $stmt->execute([':vn'=>$voucherNo, ':ed'=>$expenseDate, ':eds'=>$expenseDateShamsi, ':sm'=>$shamsiMonth, ':det'=>$details, ':payer'=>$payer, ':kid'=>$kahtaId, ':rv'=>$receivedVia, ':bn'=>$billNo, ':pf'=>$paidFrom, ':cat'=>$categoryId, ':amt'=>$amount, ':cur'=>$currencyId, ':notes'=>$notes, ':id'=>$id, ':pid'=>$projectId]);
            auditLog('update', 'expenses', $id, 'ویرایش مصرف (نیازمند تائید مجدد)');
            flash('success', 'مصرف ویرایش شد و برای تائید مجدد ارسال شد.');
            foreach ($_SESSION['__pending_warnings'] ?? [] as $w) { flash('warning', $w); }
            unset($_SESSION['__pending_warnings']);
        } else {
            $stmt = $pdo->prepare("INSERT INTO expenses (project_id, voucher_no, expense_date, expense_date_shamsi, shamsi_month, details, payer, kahta_account_id, received_via, bill_no, paid_from, category_id, amount, currency_id, notes, created_by, approval_status) VALUES (:pid,:vn,:ed,:eds,:sm,:det,:payer,:kid,:rv,:bn,:pf,:cat,:amt,:cur,:notes,:cb,'pending')");
            $stmt->execute([':pid'=>$projectId, ':vn'=>$voucherNo, ':ed'=>$expenseDate, ':eds'=>$expenseDateShamsi, ':sm'=>$shamsiMonth, ':det'=>$details, ':payer'=>$payer, ':kid'=>$kahtaId, ':rv'=>$receivedVia, ':bn'=>$billNo, ':pf'=>$paidFrom, ':cat'=>$categoryId, ':amt'=>$amount, ':cur'=>$currencyId, ':notes'=>$notes, ':cb'=>$user['id']]);
            $newId = (int)$pdo->lastInsertId();
            auditLog('create', 'expenses', $newId, 'ثبت مصرف جدید (در انتظار تائید)');
            flash('success', 'مصرف جدید ثبت شد و در انتظار تائید است.');
            foreach ($_SESSION['__pending_warnings'] ?? [] as $w) { flash('warning', $w); }
            unset($_SESSION['__pending_warnings']);
        }
        redirect('list.php?project_id=' . $projectId . ($kahtaFilter ? '&kahta_account_id=' . $kahtaFilter : ''));
    }
    $ex = compact('voucherNo','expenseDate','expenseDateShamsi','shamsiMonth','details','payer','kahtaId','receivedVia','billNo','paidFrom','categoryId','amount','currencyId','notes');
    $ex['voucher_no']=$voucherNo; $ex['expense_date']=$expenseDate; $ex['expense_date_shamsi']=$expenseDateShamsi; $ex['shamsi_month']=$shamsiMonth;
    $ex['kahta_account_id']=$kahtaId; $ex['received_via']=$receivedVia; $ex['bill_no']=$billNo; $ex['paid_from']=$paidFrom; $ex['category_id']=$categoryId; $ex['currency_id']=$currencyId;
}

include __DIR__ . '/../includes/header.php';
?>
<div class="card" style="max-width:860px">
    <div class="card-header"><?= e($pageTitle) ?></div>
    <div class="card-body">
        <?php foreach ($errors as $err): ?><div class="alert alert-danger py-2"><?= e($err) ?></div><?php endforeach; ?>
        <form method="post">
            <input type="hidden" name="csrf_token" value="<?= e(csrfToken()) ?>">
            <div class="row">
                <div class="col-md-3 mb-3">
                    <label class="form-label">نمبر دیتابیس/بل</label>
                    <input type="text" name="voucher_no" class="form-control" value="<?= e($ex['voucher_no']) ?>">
                </div>
                <div class="col-md-3 mb-3">
                    <label class="form-label required">تاریخ (میلادی)</label>
                    <input type="date" name="expense_date" class="form-control" required value="<?= e($ex['expense_date']) ?>">
                </div>
                <div class="col-md-3 mb-3">
                    <label class="form-label">تاریخ شمسی</label>
                    <input type="text" name="expense_date_shamsi" class="form-control" value="<?= e($ex['expense_date_shamsi']) ?>">
                </div>
                <div class="col-md-3 mb-3">
                    <label class="form-label">ماه شمسی</label>
                    <input type="text" name="shamsi_month" class="form-control" value="<?= e($ex['shamsi_month']) ?>">
                </div>
            </div>
            <div class="row">
                <div class="col-md-4 mb-3">
                    <label class="form-label">مصرف کننده / پرداخت کننده</label>
                    <input type="text" name="payer" class="form-control" value="<?= e($ex['payer']) ?>">
                </div>
                <div class="col-md-4 mb-3">
                    <label class="form-label">گیرنده / حساب (کهاته)</label>
                    <select name="kahta_account_id" class="form-select">
                        <option value="">-- بدون کهاته --</option>
                        <?php foreach ($kahtas as $k): ?>
                        <option value="<?= (int)$k['id'] ?>" <?= (int)$ex['kahta_account_id'] === (int)$k['id'] ? 'selected' : '' ?>
                            data-kind="<?= $k['type_code'] === 'M' && ($k['daily_rate'] || $k['monthly_rate']) ? 'machine' : ($k['type_code'] === 'S' && $k['salary_amount'] > 0 ? 'employee' : '') ?>"
                            data-daily="<?= e((string)($k['daily_rate'] ?? '')) ?>"
                            data-monthly="<?= e((string)($k['monthly_rate'] ?? '')) ?>"
                            data-rental="<?= e((string)($k['rental_type'] ?? 'daily')) ?>"
                            data-salary="<?= e((string)($k['salary_amount'] ?? '')) ?>"
                            data-cur="<?= (int)($k['machine_cur'] ?: $k['salary_currency_id'] ?: 0) ?>"
                        ><?= e($k['code']) ?> - <?= e($k['name']) ?></option>
                        <?php endforeach; ?>
                    </select>
                </div>
                <div class="col-md-4 mb-3">
                    <label class="form-label">بدست / از طریق</label>
                    <input type="text" name="received_via" class="form-control" value="<?= e($ex['received_via']) ?>">
                </div>
            </div>
            <div class="row">
                <div class="col-md-3 mb-3">
                    <label class="form-label">نمبر بل</label>
                    <input type="text" name="bill_no" class="form-control" value="<?= e($ex['bill_no']) ?>">
                </div>
                <div class="col-md-3 mb-3">
                    <label class="form-label">پرداخت از</label>
                    <input type="text" name="paid_from" class="form-control" value="<?= e($ex['paid_from']) ?>">
                </div>
                <div class="col-md-3 mb-3">
                    <label class="form-label">کتگوری</label>
                    <select name="category_id" class="form-select" required>
                        <option value="">-- انتخاب کنید --</option>
                        <?php foreach ($categories as $c): ?>
                        <option value="<?= (int)$c['id'] ?>" <?= (int)$ex['category_id'] === (int)$c['id'] ? 'selected' : '' ?>><?= e($c['name_fa']) ?></option>
                        <?php endforeach; ?>
                    </select>
                </div>
                <div class="col-md-3 mb-3">
                    <label class="form-label required">واحد پولی</label>
                    <select name="currency_id" class="form-select" required>
                        <?php foreach ($currencies as $c): ?>
                        <option value="<?= (int)$c['id'] ?>" <?= (int)$ex['currency_id'] === (int)$c['id'] ? 'selected' : '' ?>><?= e($c['name_fa']) ?></option>
                        <?php endforeach; ?>
                    </select>
                </div>
            </div>
            <!-- محاسبهٔ خودکار: فقط وقتی کهاتهٔ ماشین‌آلات یا پرسونل انتخاب شود ظاهر می‌شود -->
            <div class="card border-primary mb-3 d-none" id="autoCalcBox">
                <div class="card-body py-2">
                    <div class="d-flex align-items-center justify-content-between mb-2 flex-wrap gap-2">
                        <strong class="small"><i class="fa-solid fa-calculator"></i> <span id="acTitle">محاسبهٔ خودکار</span></strong>
                        <small class="text-muted">این محاسبه فقط کمکی است؛ می‌توانید مبلغ را دستی هم بنویسید.</small>
                    </div>
                    <div class="row g-2 align-items-end">
                        <div class="col-md-3">
                            <label class="form-label mb-1 small">واحد محاسبه</label>
                            <select id="acUnit" class="form-select form-select-sm">
                                <option value="day">روزانه</option>
                                <option value="month">ماهانه</option>
                            </select>
                        </div>
                        <div class="col-md-3">
                            <label class="form-label mb-1 small" id="acCountLabel">تعداد روز</label>
                            <input type="number" step="0.5" min="0" id="acCount" class="form-control form-control-sm" placeholder="مثلاً: 12">
                        </div>
                        <div class="col-md-3">
                            <label class="form-label mb-1 small">نرخ هر واحد</label>
                            <input type="number" step="0.01" min="0" id="acRate" class="form-control form-control-sm">
                        </div>
                        <div class="col-md-3">
                            <button type="button" class="btn btn-sm btn-primary w-100" id="acApply"><i class="fa-solid fa-equals"></i> محاسبه و درج در مبلغ</button>
                        </div>
                    </div>
                    <div class="small mt-2" id="acResult"></div>
                </div>
            </div>
            <div class="row">
                <div class="col-md-3 mb-3">
                    <label class="form-label required">مبلغ</label>
                    <input type="number" step="0.01" name="amount" id="expenseAmount" class="form-control" required value="<?= e((string)$ex['amount']) ?>">
                    <div class="form-text">ورود دستی همیشه ممکن است.</div>
                </div>
            </div>
            <div class="mb-3">
                <label class="form-label">تفصیل</label>
                <textarea name="details" class="form-control" rows="2"><?= e($ex['details']) ?></textarea>
            </div>
            <div class="mb-3">
                <label class="form-label">ملاحظات</label>
                <textarea name="notes" class="form-control" rows="2"><?= e($ex['notes']) ?></textarea>
            </div>
            <button type="submit" class="btn btn-primary"><i class="fa-solid fa-save"></i> ذخیره</button>
            <a href="list.php?project_id=<?= $projectId ?><?= $kahtaFilter ? '&kahta_account_id='.$kahtaFilter : '' ?>" class="btn btn-secondary">انصراف</a>
        </form>
    </div>
</div>

<script>
(function () {
    var sel   = document.querySelector('select[name="kahta_account_id"]');
    var box   = document.getElementById('autoCalcBox');
    if (!sel || !box) { return; }
    var unit  = document.getElementById('acUnit');
    var count = document.getElementById('acCount');
    var rate  = document.getElementById('acRate');
    var title = document.getElementById('acTitle');
    var label = document.getElementById('acCountLabel');
    var out   = document.getElementById('acResult');
    var amount = document.getElementById('expenseAmount');
    var curSel = document.querySelector('select[name="currency_id"]');
    var detail = document.querySelector('textarea[name="details"]');

    function current() { return sel.options[sel.selectedIndex] || null; }

    function refresh() {
        var o = current();
        var kind = o ? (o.dataset.kind || '') : '';
        if (!kind) { box.classList.add('d-none'); return; }
        box.classList.remove('d-none');
        if (kind === 'machine') {
            title.textContent = 'محاسبهٔ خودکار کرایهٔ ماشین';
            unit.value = (o.dataset.rental === 'monthly') ? 'month' : 'day';
        } else {
            title.textContent = 'محاسبهٔ خودکار معاش پرسونل';
            unit.value = 'month';
        }
        syncRate();
    }

    function syncRate() {
        var o = current();
        if (!o) { return; }
        var kind = o.dataset.kind || '';
        var v = '';
        if (kind === 'machine') {
            v = unit.value === 'month' ? (o.dataset.monthly || '') : (o.dataset.daily || '');
        } else if (kind === 'employee') {
            var salary = parseFloat(o.dataset.salary || '0') || 0;
            v = unit.value === 'month' ? salary : (salary / 30).toFixed(2);
        }
        rate.value = v;
        label.textContent = unit.value === 'month' ? 'تعداد ماه' : 'تعداد روز';
        if (o.dataset.cur && o.dataset.cur !== '0' && curSel) { curSel.value = o.dataset.cur; }
        calc();
    }

    function calc() {
        var c = parseFloat(count.value || '0') || 0;
        var r = parseFloat(rate.value || '0') || 0;
        var total = Math.round(c * r * 100) / 100;
        out.innerHTML = c && r
            ? '<span class="text-muted">' + c + ' × ' + r.toLocaleString() + ' = </span><strong>' + total.toLocaleString() + '</strong>'
            : '<span class="text-muted">تعداد و نرخ را وارد کنید.</span>';
        return total;
    }

    sel.addEventListener('change', refresh);
    unit.addEventListener('change', syncRate);
    count.addEventListener('input', calc);
    rate.addEventListener('input', calc);
    document.getElementById('acApply').addEventListener('click', function () {
        var total = calc();
        if (total > 0) {
            amount.value = total;
            var o = current();
            if (detail && !detail.value.trim() && o) {
                detail.value = (o.dataset.kind === 'machine' ? 'کرایهٔ ' : 'معاش ') + o.text.split(' - ').slice(1).join(' - ')
                    + ' — ' + count.value + (unit.value === 'month' ? ' ماه' : ' روز');
            }
        }
    });
    refresh();
})();
</script>
<?php include __DIR__ . '/../includes/footer.php'; ?>
