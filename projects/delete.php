<?php
require_once __DIR__ . '/../config/config.php';
require_once __DIR__ . '/../includes/auth.php';

$user = requireRole(['super_admin']);
if ($_SERVER['REQUEST_METHOD'] !== 'POST') { redirect('list.php'); }
verifyCsrf();

$pdo = getDb();
$id = (int)($_POST['id'] ?? 0);
$stmt = $pdo->prepare('SELECT * FROM projects WHERE id = :id');
$stmt->execute([':id' => $id]);
$project = $stmt->fetch();

if (!$project) {
    flash('danger', 'پروژه یافت نشد.');
    redirect('list.php');
}

// جلوگیری از حذف رکورد دارای گردش مالی (برای حفظ تاریخچه)
$deps = countDependents($pdo, [['expenses','project_id','مصرف'],['money_receipts','project_id','رسید'],['kahta_accounts','project_id','کهاته'],['employees','project_id','کارمند'],['contracts','project_id','قرارداد'],['machinery','project_id','ماشین']], $id);
if ($deps) {
    flash('danger', dependentsMessage($deps, 'پروژه', 'وضعیت آن را به «تکمیل‌شده» یا «معلق» تغییر دهید.'));
    redirect('list.php');
}
$del = $pdo->prepare('DELETE FROM projects WHERE id = :id');
$del->execute([':id' => $id]);
auditLog('delete', 'projects', $id, 'حذف پروژه: ' . $project['name'], $project);
flash('success', 'پروژه حذف شد.');
redirect('list.php');
