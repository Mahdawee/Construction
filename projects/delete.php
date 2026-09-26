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

$del = $pdo->prepare('DELETE FROM projects WHERE id = :id');
$del->execute([':id' => $id]);
auditLog('delete', 'projects', $id, 'حذف پروژه: ' . $project['name']);
flash('success', 'پروژه حذف شد.');
redirect('list.php');
