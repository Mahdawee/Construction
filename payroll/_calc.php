<?php
/**
 * توابع مشترک محاسبه معاشات (مورد استفاده تولید خودکار و فورم ویرایش)
 */
function payrollRecalc(float $monthlySalary, int $paidDays, int $daysInMonth, float $deductions, float $additions, float $topup, float $tax, float $advances): array
{
    $gross = $daysInMonth > 0 ? round($monthlySalary * $paidDays / $daysInMonth, 2) : 0.0;
    $net = round($gross - $deductions - $tax - $advances + $additions + $topup, 2);
    return ['gross_payable' => $gross, 'net_salary' => $net];
}

/** روزهای حاضر یک کارمند در یک ماه از حاضری روزانه */
function payrollPresentDays(PDO $pdo, int $employeeId, string $monthStart, string $monthEnd): int
{
    $stmt = $pdo->prepare("SELECT COUNT(*) FROM employee_attendance
        WHERE employee_id = :eid AND attendance_date BETWEEN :s AND :e AND status = 'present'");
    $stmt->execute([':eid' => $employeeId, ':s' => $monthStart, ':e' => $monthEnd]);
    return (int)$stmt->fetchColumn();
}

/** جمع پیش‌پرداخت‌های یک کهاته در یک ماه (به تفکیک واحد پولی برمی‌گرداند) */
function payrollAdvancesByCurrency(PDO $pdo, ?int $kahtaId, string $monthStart, string $monthEnd): array
{
    if (!$kahtaId) { return []; }
    $stmt = $pdo->prepare('SELECT currency_id, COALESCE(SUM(amount),0) AS total FROM kahta_advances
        WHERE kahta_account_id = :kid AND advance_date BETWEEN :s AND :e GROUP BY currency_id');
    $stmt->execute([':kid' => $kahtaId, ':s' => $monthStart, ':e' => $monthEnd]);
    $out = [];
    foreach ($stmt->fetchAll() as $r) { $out[(int)$r['currency_id']] = (float)$r['total']; }
    return $out;
}

/**
 * پیش‌پرداخت تسویه‌نشدهٔ یک کارمند از روی «کهاتهٔ» خودش
 * = مجموع پیش‌پرداخت‌های داده‌شده − مصارف مستند او − آنچه در معاش ماه‌های قبل کسر شده
 * (برای پیشنهاد خودکار مبلغ «پیش‌پرداخت» در فرم معاش)
 */
function payrollOpenAdvance(PDO $pdo, int $employeeId, ?int $excludePayrollId = null): float
{
    $stmt = $pdo->prepare('SELECT kahta_account_id, salary_currency_id FROM employees WHERE id = :eid');
    $stmt->execute([':eid' => $employeeId]);
    $emp = $stmt->fetch();
    if (!$emp || empty($emp['kahta_account_id'])) {
        return 0.0;
    }
    $kid = (int)$emp['kahta_account_id'];
    $cur = (int)($emp['salary_currency_id'] ?: 1);

    $q = $pdo->prepare("SELECT
        COALESCE((SELECT SUM(a.amount) FROM kahta_advances a WHERE a.kahta_account_id = :k1 AND a.currency_id = :c1),0) -
        COALESCE((SELECT SUM(e.amount) FROM expenses e WHERE e.kahta_account_id = :k2 AND e.currency_id = :c2 AND e.approval_status = 'approved'),0) -
        COALESCE((SELECT SUM(p.advance_amount) FROM payrolls p WHERE p.employee_id = :eid AND p.id != :pid),0)");
    $q->execute([':k1' => $kid, ':c1' => $cur, ':k2' => $kid, ':c2' => $cur, ':eid' => $employeeId, ':pid' => $excludePayrollId ?: 0]);
    return max(0.0, round((float)$q->fetchColumn(), 2));
}
