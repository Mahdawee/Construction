<?php
require_once __DIR__ . '/../config/config.php';
require_once __DIR__ . '/../includes/auth.php';
require_once __DIR__ . '/_calc.php';

$user = requireLogin();
$pdo = getDb();
$projectId = requireCurrentProject($pdo, $user);
if (!canEditData($user)) { http_response_code(403); include __DIR__ . '/../403.php'; exit; }

$pageTitle = 'تولید خودکار معاشات ماهانه';
$month = $_GET['month'] ?? date('Y-m');
if (!preg_match('/^\d{4}-\d{2}$/', $month)) { $month = date('Y-m'); }
$monthStart = $month . '-01';
$monthEnd = date('Y-m-t', strtotime($monthStart));
$daysInMonth = (int)date('t', strtotime($monthStart));
$result = null;

if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    verifyCsrf();
    $month = $_POST['month'] ?? $month;
    if (!preg_match('/^\d{4}-\d{2}$/', $month)) { $month = date('Y-m'); }
    $monthStart = $month . '-01';
    $monthEnd = date('Y-m-t', strtotime($monthStart));
    $daysInMonth = (int)date('t', strtotime($monthStart));

    $empStmt = $pdo->prepare("SELECT * FROM employees WHERE project_id = :pid AND status = 'active' ORDER BY full_name");
    $empStmt->execute([':pid' => $projectId]);
    $employees = $empStmt->fetchAll();

    $inserted = 0; $updated = 0;
    foreach ($employees as $emp) {
        $present = payrollPresentDays($pdo, (int)$emp['id'], $monthStart, $monthEnd);
        $advByCur = payrollAdvancesByCurrency($pdo, $emp['kahta_account_id'] ? (int)$emp['kahta_account_id'] : null, $monthStart, $monthEnd);
        $salaryCur = (int)($emp['salary_currency_id'] ?: 1);
        $advance = $advByCur[$salaryCur] ?? 0.0;

        $existsStmt = $pdo->prepare('SELECT * FROM payrolls WHERE employee_id = :eid AND pay_month = :mon');
        $existsStmt->execute([':eid' => $emp['id'], ':mon' => $month]);
        $existing = $existsStmt->fetch();

        if ($existing) {
            // رکورد موجود دستی ویرایش شده ممکن است؛ فقط مقادیر خودکار را تازه می‌کنیم
            $paidDays = (int)$existing['paid_days'];
            $calc = payrollRecalc((float)$emp['salary_amount'], $paidDays, $daysInMonth,
                (float)$existing['deductions'], (float)$existing['additions'],
                (float)$existing['topup_allowance'], (float)$existing['tax_amount'], $advance);
            $pdo->prepare('UPDATE payrolls SET project_id=:pid, present_days=:pr, monthly_salary=:sal,
                gross_payable=:gross, advance_amount=:adv, net_salary=:net, currency_id=:cur WHERE id=:id')
                ->execute([':pid'=>$projectId, ':pr'=>$present, ':sal'=>$emp['salary_amount'],
                    ':gross'=>$calc['gross_payable'], ':adv'=>$advance, ':net'=>$calc['net_salary'],
                    ':cur'=>$salaryCur, ':id'=>$existing['id']]);
            $updated++;
            auditLog('update', 'payrolls', (int)$existing['id'], 'بازنولید خودکار معاش ماه ' . $month);
        } else {
            $paidDays = $present;
            $calc = payrollRecalc((float)$emp['salary_amount'], $paidDays, $daysInMonth, 0, 0, 0, 0, $advance);
            $pdo->prepare('INSERT INTO payrolls (project_id, employee_id, pay_month, present_days, paid_days,
                monthly_salary, gross_payable, deductions, additions, topup_allowance, tax_amount,
                advance_amount, net_salary, currency_id, created_by)
                VALUES (:pid,:eid,:mon,:pr,:pd,:sal,:gross,0,0,0,0,:adv,:net,:cur,:cb)')
                ->execute([':pid'=>$projectId, ':eid'=>$emp['id'], ':mon'=>$month, ':pr'=>$present, ':pd'=>$paidDays,
                    ':sal'=>$emp['salary_amount'], ':gross'=>$calc['gross_payable'], ':adv'=>$advance,
                    ':net'=>$calc['net_salary'], ':cur'=>$salaryCur, ':cb'=>$user['id']]);
            $inserted++;
            auditLog('create', 'payrolls', (int)$pdo->lastInsertId(), 'تولید خودکار معاش ماه ' . $month);
        }
    }
    $result = ['inserted' => $inserted, 'updated' => $updated];
    if ($inserted + $updated === 0) {
        flash('danger', 'کارمند فعالی در این پروژه یافت نشد.');
    } else {
        flash('success', "تولید معاش ماه $month انجام شد: $inserted جدید، $updated به‌روزشده.");
        redirect('list.php?project_id=' . $projectId . '&month=' . $month);
    }
}

include __DIR__ . '/../includes/header.php';
?>
<div class="card" style="max-width:640px">
    <div class="card-header"><?= e($pageTitle) ?></div>
    <div class="card-body">
        <p class="text-muted">معاش همه کارمندان فعال پروژه برای ماه انتخاب‌شده تولید می‌شود:</p>
        <ul class="small text-muted">
            <li>روزهای حاضر به‌صورت خودکار از <strong>حاضری روزانه</strong> خوانده می‌شود.</li>
            <li>پیش‌پرداخت همان ماه از <strong>کهاتهٔ متصل به کارمند</strong> جمع می‌شود.</li>
            <li>رکوردهای موجود <strong>بازنویسی دستی نمی‌شوند</strong>؛ فقط مقادیر خودکار (حاضری، معاش، پیش‌پرداخت) تازه و خالص دوباره محاسبه می‌شود.</li>
            <li>فرمول: معاش × روزهای قابل پرداخت ÷ روزهای ماه − کسر − مالیه − پیش‌پرداخت + اضافه + توپ‌اپ</li>
        </ul>
        <form method="post" class="d-flex gap-2 align-items-end">
            <input type="hidden" name="csrf_token" value="<?= e(csrfToken()) ?>">
            <div>
                <label class="form-label required">ماه معاش</label>
                <input type="month" name="month" class="form-control" required value="<?= e($month) ?>">
            </div>
            <button type="submit" class="btn btn-primary"><i class="fa-solid fa-gears"></i> تولید معاشات</button>
            <a href="list.php?project_id=<?= $projectId ?>" class="btn btn-secondary">انصراف</a>
        </form>
    </div>
</div>
<?php include __DIR__ . '/../includes/footer.php'; ?>
