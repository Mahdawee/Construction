<?php
require_once __DIR__ . '/../config/config.php';
require_once __DIR__ . '/../includes/auth.php';
require_once __DIR__ . '/../includes/upload.php';

$user = requireLogin();
$pdo = getDb();
$projectId = requireCurrentProject($pdo, $user);
if (!canDeleteData($user)) { http_response_code(403); include __DIR__ . '/../403.php'; exit; }
if ($_SERVER['REQUEST_METHOD'] !== 'POST') { redirect('list.php?project_id=' . $projectId); }
verifyCsrf();

$id = (int)($_POST['id'] ?? 0);
$stmt = $pdo->prepare('SELECT * FROM employees WHERE id = :id AND project_id = :pid');
$stmt->execute([':id' => $id, ':pid' => $projectId]);
$employee = $stmt->fetch();

if ($employee) {
    // جلوگیری از حذف رکورد دارای گردش مالی (برای حفظ تاریخچه)
    $deps = countDependents($pdo, [['payrolls','employee_id','لیست معاش'],['employee_attendance','employee_id','روز حاضری'],['employee_leaves','employee_id','مرخصی']], $id);
    if ($deps) {
        flash('danger', dependentsMessage($deps, 'کارمند', 'وضعیت او را به «ترک وظیفه» تغییر دهید.'));
        redirect('list.php?project_id=' . $projectId);
    }
    $pdo->prepare('DELETE FROM employees WHERE id = :id')->execute([':id' => $id]);
    // کهاتهٔ خودکار این رکورد اگر هیچ گردشی ندارد، همراهش پاک می‌شود (کهاتهٔ یتیم نماند)
    $__kid = (int)($employee['kahta_account_id'] ?? 0);
    if ($__kid) {
        $__deps = countDependents($pdo, [['kahta_advances','kahta_account_id','پیش‌پرداخت'],['expenses','kahta_account_id','مصرف']], $__kid);
        if (!$__deps) {
            $pdo->prepare('DELETE FROM kahta_accounts WHERE id = :k')->execute([':k' => $__kid]);
            auditLog('delete', 'kahta_accounts', $__kid, 'حذف کهاتهٔ خودکار بدون گردش', $employee);
        }
    }
    deleteUploadedFile($employee['attachment_path']);
    auditLog('delete', 'employees', $id, 'حذف کارمند: ' . $employee['full_name'], $employee);
    flash('success', 'کارمند حذف شد.');
} else {
    flash('danger', 'کارمند یافت نشد.');
}
redirect('list.php?project_id=' . $projectId);
