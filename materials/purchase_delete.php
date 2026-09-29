<?php
/**
 * حذف یک رکورد خرید مواد
 * توجه: اگر برای این خرید یک «مصرف» هم ثبت شده باشد، آن مصرف حذف نمی‌شود
 * (حذف مصارف فقط از ماژول مصارف انجام می‌شود تا سوابق مالی دست‌نخورده بماند).
 */
require_once __DIR__ . '/../config/config.php';
require_once __DIR__ . '/../includes/auth.php';

$user = requireLogin();
$pdo = getDb();
$projectId = requireCurrentProject($pdo, $user);
require_once __DIR__ . '/../includes/schema.php';
schemaRequireTables($pdo, ['materials', 'material_purchases'], 'migrate_v2_2_materials.sql', 'خرید مواد');
if (!canDeleteData($user)) { http_response_code(403); include __DIR__ . '/../403.php'; exit; }
if ($_SERVER['REQUEST_METHOD'] !== 'POST') { redirect('purchases.php?project_id=' . $projectId); }
verifyCsrf();

$id = (int)($_POST['id'] ?? 0);
$stmt = $pdo->prepare('SELECT p.*, m.name AS material_name FROM material_purchases p
    JOIN materials m ON m.id = p.material_id WHERE p.id = :id AND p.project_id = :pid');
$stmt->execute([':id' => $id, ':pid' => $projectId]);
$purchase = $stmt->fetch();

if ($purchase) {
    $pdo->prepare('DELETE FROM material_purchases WHERE id = :id AND project_id = :pid')->execute([':id' => $id, ':pid' => $projectId]);
    auditLog('delete', 'material_purchases', $id, 'حذف خرید مواد: ' . $purchase['material_name'], $purchase);
    flash('success', 'خرید مواد حذف شد.' . (!empty($purchase['expense_id']) ? ' (مصرف مرتبط با آن حذف نشد)' : ''));
} else {
    flash('danger', 'رکورد خرید یافت نشد.');
}

$materialId = (int)($_POST['material_id'] ?? 0);
redirect($materialId
    ? ('view.php?id=' . $materialId . '&project_id=' . $projectId)
    : ('purchases.php?project_id=' . $projectId));
