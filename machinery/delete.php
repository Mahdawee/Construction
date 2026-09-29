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
$stmt = $pdo->prepare('SELECT * FROM machinery WHERE id = :id AND project_id = :pid');
$stmt->execute([':id' => $id, ':pid' => $projectId]);
$machine = $stmt->fetch();

if ($machine) {
    // جلوگیری از حذف رکورد دارای گردش مالی (برای حفظ تاریخچه)
    $deps = countDependents($pdo, [['machinery_logs','machinery_id','رکورد لاگ‌بوک'],['contract_machinery','machinery_id','اتصال به قرارداد']], $id);
    if ($deps) {
        flash('danger', dependentsMessage($deps, 'ماشین', 'وضعیت آن را به «غیرفعال» تغییر دهید.'));
        redirect('list.php?project_id=' . $projectId);
    }
    $pdo->prepare('DELETE FROM machinery WHERE id = :id')->execute([':id' => $id]);
    // کهاتهٔ خودکار این رکورد اگر هیچ گردشی ندارد، همراهش پاک می‌شود (کهاتهٔ یتیم نماند)
    $__kid = (int)($machine['kahta_account_id'] ?? 0);
    if ($__kid) {
        $__deps = countDependents($pdo, [['kahta_advances','kahta_account_id','پیش‌پرداخت'],['expenses','kahta_account_id','مصرف']], $__kid);
        if (!$__deps) {
            $pdo->prepare('DELETE FROM kahta_accounts WHERE id = :k')->execute([':k' => $__kid]);
            auditLog('delete', 'kahta_accounts', $__kid, 'حذف کهاتهٔ خودکار بدون گردش', $machine);
        }
    }
    deleteUploadedFile($machine['attachment_path']);
    auditLog('delete', 'machinery', $id, 'حذف ماشین: ' . $machine['name'], $machine);
    flash('success', 'ماشین حذف شد.');
} else {
    flash('danger', 'ماشین یافت نشد.');
}
redirect('list.php?project_id=' . $projectId);
