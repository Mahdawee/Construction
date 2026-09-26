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
