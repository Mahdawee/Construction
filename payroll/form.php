<?php
require_once __DIR__ . '/../config/config.php';
require_once __DIR__ . '/../includes/auth.php';
require_once __DIR__ . '/_calc.php';

$user = requireLogin();
$pdo = getDb();
$projectId = requireCurrentProject($pdo, $user);
if (!canEditData($user)) { http_response_code(403); include __DIR__ . '/../403.php'; exit; }

$id = isset($_GET['id']) ? (int)$_GET['id'] : null;
$stmt = $pdo->prepare('SELECT * FROM payrolls WHERE id = :id AND project_id = :pid');
$stmt->execute([':id' => $id, ':pid' => $projectId]);
$p = $stmt->fetch();
if (!$p) { flash('danger', 'رکورد یافت نشد.'); redirect('list.php?project_id=' . $projectId); }

$empStmt = $pdo->prepare('SELECT full_name FROM employees WHERE id = :eid');
$empStmt->execute([':eid' => $p['employee_id']]);
$empName = $empStmt->fetchColumn() ?: ('#' . $p['employee_id']);
$pageTitle = 'ویرایش معاش: ' . $empName . ' (' . $p['pay_month'] . ')';
$errors = [];
$daysInMonth = (int)date('t', strtotime($p['pay_month'] . '-01'));

if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    verifyCsrf();
    $paidDays = max(0, (int)($_POST['paid_days'] ?? 0));
    $monthlySalary = max(0, (float)str_replace(',', '', $_POST['monthly_salary'] ?? 0));
    $deductions = max(0, (float)str_replace(',', '', $_POST['deductions'] ?? 0));
    $additions = max(0, (float)str_replace(',', '', $_POST['additions'] ?? 0));
    $topup = max(0, (float)str_replace(',', '', $_POST['topup_allowance'] ?? 0));
    $tax = max(0, (float)str_replace(',', '', $_POST['tax_amount'] ?? 0));
    $advance = max(0, (float)str_replace(',', '', $_POST['advance_amount'] ?? 0));
    $notes = trim($_POST['notes'] ?? '');

    if ($paidDays > 31) { $errors[] = 'روزهای قابل پرداخت نمی‌تواند بیشتر از ۳۱ باشد.'; }

    if (empty($errors)) {
        $calc = payrollRecalc($monthlySalary, $paidDays, $daysInMonth, $deductions, $additions, $topup, $tax, $advance);
        $pdo->prepare('UPDATE payrolls SET paid_days=:pd, monthly_salary=:sal, gross_payable=:gross,
            deductions=:ded, additions=:add, topup_allowance=:top, tax_amount=:tax, advance_amount=:adv,
            net_salary=:net, notes=:notes WHERE id=:id AND project_id=:pid')
            ->execute([':pd'=>$paidDays, ':sal'=>$monthlySalary, ':gross'=>$calc['gross_payable'],
                ':ded'=>$deductions, ':add'=>$additions, ':top'=>$topup, ':tax'=>$tax, ':adv'=>$advance,
                ':net'=>$calc['net_salary'], ':notes'=>$notes ?: null, ':id'=>$id, ':pid'=>$projectId]);
        auditLog('update', 'payrolls', $id, 'ویرایش دستی معاش ماه ' . $p['pay_month']);
        flash('success', 'معاش ویرایش و دوباره محاسبه شد.');
        redirect('list.php?project_id=' . $projectId . '&month=' . $p['pay_month']);
    }
    $p = array_merge($p, ['paid_days'=>$paidDays, 'monthly_salary'=>$monthlySalary, 'deductions'=>$deductions,
        'additions'=>$additions, 'topup_allowance'=>$topup, 'tax_amount'=>$tax, 'advance_amount'=>$advance, 'notes'=>$notes]);
}

include __DIR__ . '/../includes/header.php';
?>
<div class="card" style="max-width:720px">
    <div class="card-header"><?= e($pageTitle) ?></div>
    <div class="card-body">
        <?php foreach ($errors as $err): ?><div class="alert alert-danger py-2"><?= e($err) ?></div><?php endforeach; ?>
        <div class="alert alert-info py-2 small">
            روزهای حاضر از حاضری روزانه: <strong><?= (int)$p['present_days'] ?></strong> |
            روزهای ماه: <strong><?= $daysInMonth ?></strong> |
            فرمول خالص: معاش × قابل پرداخت ÷ روزهای ماه − کسر − مالیه − پیش‌پرداخت + اضافه + توپ‌اپ
        </div>
        <form method="post">
            <input type="hidden" name="csrf_token" value="<?= e(csrfToken()) ?>">
            <div class="row">
                <div class="col-md-6 mb-3">
                    <label class="form-label required">روزهای قابل پرداخت</label>
                    <input type="number" min="0" max="31" name="paid_days" class="form-control" required value="<?= (int)$p['paid_days'] ?>">
                </div>
                <div class="col-md-6 mb-3">
                    <label class="form-label required">معاش ماهانه</label>
                    <input type="number" step="0.01" min="0" name="monthly_salary" class="form-control" required value="<?= e((string)$p['monthly_salary']) ?>">
                </div>
            </div>
            <div class="row">
                <div class="col-md-6 mb-3">
                    <label class="form-label">کسر (Deduction)</label>
                    <input type="number" step="0.01" min="0" name="deductions" class="form-control" value="<?= e((string)$p['deductions']) ?>">
                </div>
                <div class="col-md-6 mb-3">
                    <label class="form-label">اضافه (Addition)</label>
                    <input type="number" step="0.01" min="0" name="additions" class="form-control" value="<?= e((string)$p['additions']) ?>">
                </div>
            </div>
            <div class="row">
                <div class="col-md-4 mb-3">
                    <label class="form-label">توپ‌اپ / کریدت کارت</label>
                    <input type="number" step="0.01" min="0" name="topup_allowance" class="form-control" value="<?= e((string)$p['topup_allowance']) ?>">
                </div>
                <div class="col-md-4 mb-3">
                    <label class="form-label">مالیه (Tax)</label>
                    <input type="number" step="0.01" min="0" name="tax_amount" class="form-control" value="<?= e((string)$p['tax_amount']) ?>">
                </div>
                <div class="col-md-4 mb-3">
                    <label class="form-label">پیش‌پرداخت ماه</label>
                    <input type="number" step="0.01" min="0" name="advance_amount" id="advanceAmount" class="form-control" value="<?= e((string)$p['advance_amount']) ?>">
                    <?php $openAdv = payrollOpenAdvance($pdo, (int)$p['employee_id'], (int)$p['id']); ?>
                    <div class="form-text">
                        پیش‌پرداخت تسویه‌نشده در کهاتهٔ این کارمند: <strong><?= formatMoney($openAdv) ?></strong>
                        <?php if ($openAdv > 0): ?>
                        <a href="#" class="ms-1" onclick="document.getElementById('advanceAmount').value=<?= (float)$openAdv ?>;return false;">درج همین مبلغ</a>
                        <?php endif; ?>
                    </div>
                </div>
            </div>
            <div class="mb-3">
                <label class="form-label">ملاحظات</label>
                <textarea name="notes" class="form-control" rows="2"><?= e($p['notes'] ?? '') ?></textarea>
            </div>
            <button type="submit" class="btn btn-primary"><i class="fa-solid fa-save"></i> ذخیره و محاسبه مجدد</button>
            <a href="list.php?project_id=<?= $projectId ?>&month=<?= e($p['pay_month']) ?>" class="btn btn-secondary">انصراف</a>
        </form>
    </div>
</div>
<?php include __DIR__ . '/../includes/footer.php'; ?>
