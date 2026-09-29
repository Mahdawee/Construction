<?php
/** ثبت/ویرایش صورت‌حساب (انوایس) پروژه به دولت یا کارفرما */
require_once __DIR__ . '/../config/config.php';
require_once __DIR__ . '/../includes/auth.php';
require_once __DIR__ . '/../includes/schema.php';

$user = requireLogin();
$pdo = getDb();
$projectId = requireCurrentProject($pdo, $user);
if (!canEditData($user)) { http_response_code(403); include __DIR__ . '/../403.php'; exit; }
schemaRequireSchema($pdo, ['project_invoices'], [], 'migrate_v2_3_sarafi.sql', 'صورت‌حساب‌های دولت');

$id = isset($_GET['id']) ? (int)$_GET['id'] : null;
$inv = [
    'invoice_no' => '', 'invoice_date' => date('Y-m-d'), 'invoice_date_shamsi' => '',
    'title' => '', 'payer' => '', 'amount' => '', 'currency_id' => 1,
    'collected_amount' => 0, 'collected_date' => '', 'sarafi_company_id' => '', 'notes' => '',
];
if ($id) {
    $st = $pdo->prepare('SELECT * FROM project_invoices WHERE id = :id AND project_id = :pid');
    $st->execute([':id' => $id, ':pid' => $projectId]);
    $inv = $st->fetch();
    if (!$inv) { flash('danger', 'صورت‌حساب یافت نشد.'); redirect('invoices.php?project_id=' . $projectId); }
}
$pageTitle = $id ? 'ویرایش صورت‌حساب' : 'صورت‌حساب جدید';
$errors = [];
$currencies = $pdo->query('SELECT * FROM currencies ORDER BY id')->fetchAll();
$sarafis = $pdo->query('SELECT id, name FROM sarafi_companies ORDER BY name')->fetchAll();

// صرافی پیش‌فرض پروژه
$defSarafi = $pdo->prepare('SELECT sarafi_company_id FROM projects WHERE id = :pid');
$defSarafi->execute([':pid' => $projectId]);
$defaultSarafiId = (int)$defSarafi->fetchColumn();

if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    verifyCsrf();
    $invoiceNo  = trim($_POST['invoice_no'] ?? '');
    $invoiceDate = sanitizeDate($_POST['invoice_date'] ?? null);
    $shamsi     = trim($_POST['invoice_date_shamsi'] ?? '');
    $title      = trim($_POST['title'] ?? '');
    $payer      = trim($_POST['payer'] ?? '');
    $amount     = (float)str_replace(',', '', $_POST['amount'] ?? 0);
    $currencyId = (int)($_POST['currency_id'] ?? 1);
    $collected  = (float)str_replace(',', '', $_POST['collected_amount'] ?? 0);
    $collectedDate = sanitizeDate($_POST['collected_date'] ?? null);
    $sarafiId   = (int)($_POST['sarafi_company_id'] ?? 0) ?: null;
    $notes      = trim($_POST['notes'] ?? '');

    if (!$invoiceDate) { $errors[] = 'تاریخ صورت‌حساب الزامی و باید معتبر باشد.'; }
    if ($amount <= 0)  { $errors[] = 'مبلغ صورت‌حساب باید بزرگتر از صفر باشد.'; }
    if ($collected < 0) { $errors[] = 'مبلغ وصول‌شده نمی‌تواند منفی باشد.'; }
    if ($collected > $amount) { $errors[] = 'مبلغ وصول‌شده نمی‌تواند از مبلغ صورت‌حساب بیشتر باشد.'; }
    if ($collected > 0 && !$collectedDate) { $collectedDate = $invoiceDate; }
    if ($shamsi === '' && $invoiceDate) { $shamsi = toJalali($invoiceDate); }

    $status = $collected <= 0 ? 'pending' : ($collected >= $amount ? 'collected' : 'partial');

    if (empty($errors)) {
        $data = [
            ':no' => $invoiceNo ?: null, ':dt' => $invoiceDate, ':sh' => $shamsi ?: null,
            ':title' => $title ?: null, ':payer' => $payer ?: null, ':amt' => $amount,
            ':cur' => $currencyId, ':col' => $collected, ':cdt' => $collectedDate,
            ':sar' => $sarafiId, ':st' => $status, ':notes' => $notes ?: null,
        ];
        if ($id) {
            $sql = 'UPDATE project_invoices SET invoice_no=:no, invoice_date=:dt, invoice_date_shamsi=:sh,
                    title=:title, payer=:payer, amount=:amt, currency_id=:cur, collected_amount=:col,
                    collected_date=:cdt, sarafi_company_id=:sar, status=:st, notes=:notes
                    WHERE id=:id AND project_id=:pid';
            $data[':id'] = $id; $data[':pid'] = $projectId;
            $pdo->prepare($sql)->execute($data);
            auditLog('update', 'project_invoices', $id, 'ویرایش صورت‌حساب: ' . ($invoiceNo ?: $title));
            flash('success', 'صورت‌حساب ویرایش شد.');
        } else {
            $sql = 'INSERT INTO project_invoices (project_id, invoice_no, invoice_date, invoice_date_shamsi,
                    title, payer, amount, currency_id, collected_amount, collected_date, sarafi_company_id,
                    status, notes, created_by)
                    VALUES (:pid,:no,:dt,:sh,:title,:payer,:amt,:cur,:col,:cdt,:sar,:st,:notes,:cb)';
            $data[':pid'] = $projectId; $data[':cb'] = $user['id'];
            $pdo->prepare($sql)->execute($data);
            $newId = (int)$pdo->lastInsertId();
            auditLog('create', 'project_invoices', $newId, 'ثبت صورت‌حساب جدید: ' . ($invoiceNo ?: $title));
            flash('success', 'صورت‌حساب جدید ثبت شد.');
        }
        redirect('invoices.php?project_id=' . $projectId);
    }
    $inv = [
        'invoice_no' => $invoiceNo, 'invoice_date' => $invoiceDate, 'invoice_date_shamsi' => $shamsi,
        'title' => $title, 'payer' => $payer, 'amount' => $amount, 'currency_id' => $currencyId,
        'collected_amount' => $collected, 'collected_date' => $collectedDate,
        'sarafi_company_id' => $sarafiId, 'notes' => $notes,
    ];
}

include __DIR__ . '/../includes/header.php';
?>
<div class="card" style="max-width:760px">
    <div class="card-header"><?= e($pageTitle) ?></div>
    <div class="card-body">
        <?php foreach ($errors as $err): ?><div class="alert alert-danger py-2"><?= e($err) ?></div><?php endforeach; ?>
        <div class="alert alert-info py-2 small">
            صورت‌حساب = مطالبات پروژه از دولت/کارفرما. هر مبلغی که در «وصول‌شده» بنویسید، در
            <strong>حساب صرافی</strong> به‌عنوان پول واردشده محاسبه می‌شود.
        </div>
        <form method="post">
            <input type="hidden" name="csrf_token" value="<?= e(csrfToken()) ?>">
            <div class="row">
                <div class="col-md-4 mb-3">
                    <label class="form-label">نمبر صورت‌حساب</label>
                    <input type="text" name="invoice_no" class="form-control" value="<?= e($inv['invoice_no']) ?>" placeholder="مثلاً: INV-014">
                </div>
                <div class="col-md-4 mb-3">
                    <label class="form-label required">تاریخ</label>
                    <input type="date" name="invoice_date" class="form-control" required value="<?= e($inv['invoice_date']) ?>">
                </div>
                <div class="col-md-4 mb-3">
                    <label class="form-label">تاریخ شمسی</label>
                    <input type="text" name="invoice_date_shamsi" class="form-control" value="<?= e($inv['invoice_date_shamsi']) ?>" placeholder="خودکار پر می‌شود">
                </div>
            </div>
            <div class="mb-3">
                <label class="form-label">شرح کار / عنوان صورت وضعیت</label>
                <input type="text" name="title" class="form-control" value="<?= e($inv['title']) ?>" placeholder="مثلاً: صورت وضعیت شماره ۳ — اعمار بلاک A">
            </div>
            <div class="row">
                <div class="col-md-6 mb-3">
                    <label class="form-label">پرداخت‌کننده (دولت / کارفرما)</label>
                    <input type="text" name="payer" class="form-control" value="<?= e($inv['payer']) ?>" placeholder="مثلاً: ریاست فواید عامه">
                </div>
                <div class="col-md-6 mb-3">
                    <label class="form-label">صرافی دریافت‌کنندهٔ پول</label>
                    <select name="sarafi_company_id" class="form-select">
                        <option value="">-- انتخاب کنید --</option>
                        <?php foreach ($sarafis as $s): $sel = (int)($inv['sarafi_company_id'] ?: $defaultSarafiId) === (int)$s['id']; ?>
                        <option value="<?= (int)$s['id'] ?>" <?= $sel ? 'selected' : '' ?>><?= e($s['name']) ?></option>
                        <?php endforeach; ?>
                    </select>
                </div>
            </div>
            <div class="row">
                <div class="col-md-4 mb-3">
                    <label class="form-label required">مبلغ صورت‌حساب</label>
                    <input type="number" step="0.01" name="amount" class="form-control" required value="<?= e($inv['amount']) ?>">
                </div>
                <div class="col-md-2 mb-3">
                    <label class="form-label">واحد پولی</label>
                    <select name="currency_id" class="form-select">
                        <?php foreach ($currencies as $c): ?>
                        <option value="<?= (int)$c['id'] ?>" <?= (int)$inv['currency_id'] === (int)$c['id'] ? 'selected' : '' ?>><?= e(currencyLabel($c['code'])) ?></option>
                        <?php endforeach; ?>
                    </select>
                </div>
                <div class="col-md-3 mb-3">
                    <label class="form-label">مبلغ وصول‌شده</label>
                    <input type="number" step="0.01" name="collected_amount" class="form-control" value="<?= e($inv['collected_amount']) ?>">
                </div>
                <div class="col-md-3 mb-3">
                    <label class="form-label">تاریخ وصول</label>
                    <input type="date" name="collected_date" class="form-control" value="<?= e($inv['collected_date']) ?>">
                </div>
            </div>
            <div class="mb-3">
                <label class="form-label">ملاحظات</label>
                <textarea name="notes" class="form-control" rows="2"><?= e($inv['notes']) ?></textarea>
            </div>
            <button type="submit" class="btn btn-primary"><i class="fa-solid fa-save"></i> ذخیره</button>
            <a href="invoices.php?project_id=<?= $projectId ?>" class="btn btn-secondary">انصراف</a>
        </form>
    </div>
</div>
<?php include __DIR__ . '/../includes/footer.php'; ?>
