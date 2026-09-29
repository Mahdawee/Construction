<?php
/**
 * بازگرداندن یک رکورد حذف‌شده از روی «ثبت فعالیت‌ها»
 *
 * هنگام حذف، نسخهٔ کامل رکورد در ستون old_data ذخیره می‌شود؛ این صفحه همان داده را
 * دوباره در جدول اصلی درج می‌کند. فقط سوپر ادمین و فقط برای عملیات‌های «حذف».
 */
require_once __DIR__ . '/../config/config.php';
require_once __DIR__ . '/../includes/auth.php';

$user = requireRole(['super_admin']);
$pdo = getDb();
if ($_SERVER['REQUEST_METHOD'] !== 'POST') { redirect('list.php'); }
verifyCsrf();

/** جدول‌هایی که بازگردانی برایشان مجاز است */
$restorable = [
    'kahta_accounts' => 'کهاته', 'expenses' => 'مصرف', 'money_receipts' => 'رسید',
    'kahta_advances' => 'پیش‌پرداخت', 'revenue_to_sarafi' => 'عاید تسلیم‌شده',
    'customers' => 'مشتری', 'contracts' => 'قرارداد', 'contractor_settlements' => 'سطر تسویه',
    'machinery' => 'ماشین', 'machinery_logs' => 'رکورد لاگ‌بوک', 'employees' => 'کارمند',
    'employee_leaves' => 'مرخصی', 'payrolls' => 'لیست معاش', 'materials' => 'ماده',
    'material_purchases' => 'خرید مواد', 'project_invoices' => 'صورت‌حساب', 'projects' => 'پروژه',
];

$logId = (int)($_POST['log_id'] ?? 0);
$stmt = $pdo->prepare('SELECT * FROM audit_log WHERE id = :id');
$stmt->execute([':id' => $logId]);
$log = $stmt->fetch();

if (!$log || $log['action'] !== 'delete' || empty($log['old_data'])) {
    flash('danger', 'این رکورد قابل بازگردانی نیست (نسخهٔ قبلی ذخیره نشده است).');
    redirect('list.php');
}
$table = $log['module'];
if (!isset($restorable[$table])) {
    flash('danger', 'بازگردانی این نوع رکورد پشتیبانی نمی‌شود.');
    redirect('list.php');
}

$data = json_decode($log['old_data'], true);
if (!is_array($data) || empty($data)) {
    flash('danger', 'اطلاعات نسخهٔ قبلی خوانا نیست.');
    redirect('list.php');
}

// اگر رکورد با همان شناسه دوباره ساخته شده باشد، دوباره درج نمی‌کنیم
if (!empty($data['id'])) {
    $chk = $pdo->prepare('SELECT COUNT(*) FROM `' . $table . '` WHERE id = :id');
    $chk->execute([':id' => (int)$data['id']]);
    if ((int)$chk->fetchColumn() > 0) {
        flash('info', 'این رکورد از قبل در سیستم موجود است.');
        redirect('list.php');
    }
}

try {
    $cols = array_keys($data);
    $sql = 'INSERT INTO `' . $table . '` (`' . implode('`, `', $cols) . '`) VALUES ('
         . implode(', ', array_map(static fn($c) => ':' . $c, $cols)) . ')';
    $ins = $pdo->prepare($sql);
    foreach ($data as $k => $v) { $ins->bindValue(':' . $k, $v); }
    $ins->execute();
    auditLog('create', $table, (int)($data['id'] ?? 0), 'بازگردانی رکورد حذف‌شده: ' . $restorable[$table], null, $data);
    flash('success', $restorable[$table] . ' با موفقیت بازگردانده شد.');
} catch (Throwable $e) {
    flash('danger', 'بازگردانی ممکن نشد: ' . $e->getMessage()
        . ' — احتمالاً رکوردهای مرتبط (پروژه، کهاته یا کاربر) دیگر وجود ندارند.');
}
redirect('list.php');
