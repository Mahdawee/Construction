<?php
/**
 * حذف یک ماده ساختمانی (اگر خریدی به نامش ثبت شده باشد، حذف انجام نمی‌شود)
 */
require_once __DIR__ . '/../config/config.php';
require_once __DIR__ . '/../includes/auth.php';

$user = requireLogin();
$pdo = getDb();
$projectId = requireCurrentProject($pdo, $user);
require_once __DIR__ . '/../includes/schema.php';
schemaRequireTables($pdo, ['materials', 'material_purchases'], 'migrate_v2_2_materials.sql', 'مواد ساختمانی');
if (!canDeleteData($user)) { http_response_code(403); include __DIR__ . '/../403.php'; exit; }
if ($_SERVER['REQUEST_METHOD'] !== 'POST') { redirect('list.php?project_id=' . $projectId); }
verifyCsrf();

$id = (int)($_POST['id'] ?? 0);
$stmt = $pdo->prepare('SELECT * FROM materials WHERE id = :id AND project_id = :pid');
$stmt->execute([':id' => $id, ':pid' => $projectId]);
$material = $stmt->fetch();

if (!$material) {
    flash('danger', 'ماده یافت نشد.');
    redirect('list.php?project_id=' . $projectId);
}

$cntStmt = $pdo->prepare('SELECT COUNT(*) FROM material_purchases WHERE material_id = :id');
$cntStmt->execute([':id' => $id]);
$purchaseCount = (int)$cntStmt->fetchColumn();

if ($purchaseCount > 0) {
    flash('danger', 'این ماده ' . $purchaseCount . ' خرید ثبت‌شده دارد و حذف نمی‌شود؛ می‌توانید آن را «غیرفعال» کنید.');
    redirect('list.php?project_id=' . $projectId);
}

$pdo->prepare('DELETE FROM materials WHERE id = :id AND project_id = :pid')->execute([':id' => $id, ':pid' => $projectId]);
auditLog('delete', 'materials', $id, 'حذف ماده ساختمانی: ' . $material['name'], $material);
flash('success', 'ماده ساختمانی حذف شد.');
redirect('list.php?project_id=' . $projectId);
