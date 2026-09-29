<?php
require_once __DIR__ . '/../config/config.php';
require_once __DIR__ . '/../includes/auth.php';

$user = requireLogin();
$pdo = getDb();
$projectId = requireCurrentProject($pdo, $user);
if (!canDeleteData($user)) { http_response_code(403); include __DIR__ . '/../403.php'; exit; }
if ($_SERVER['REQUEST_METHOD'] !== 'POST') { redirect('list.php?project_id=' . $projectId); }
verifyCsrf();

$id = (int)($_POST['id'] ?? 0);
$stmt = $pdo->prepare('SELECT contract_id FROM contractor_settlements WHERE id = :id AND project_id = :pid');
$stmt->execute([':id' => $id, ':pid' => $projectId]);
$row = $stmt->fetch();
$returnUrl = 'list.php?project_id=' . $projectId . ($row ? '&contract_id=' . (int)$row['contract_id'] : '');
if ($row) {
    $pdo->prepare('DELETE FROM contractor_settlements WHERE id = :id')->execute([':id' => $id]);
    auditLog('delete', 'contractor_settlements', $id, 'حذف رکورد تسویه‌حساب قراردادی', $row);
    flash('success', 'رکورد حذف شد.');
} else {
    flash('danger', 'رکورد یافت نشد.');
}
redirect($returnUrl);
