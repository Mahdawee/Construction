<?php
require_once __DIR__ . '/../config/config.php';
require_once __DIR__ . '/../includes/auth.php';

$user = requireLogin();
$pdo = getDb();
$projectId = requireCurrentProject($pdo, $user);
if (!canDeleteData($user)) { http_response_code(403); include __DIR__ . '/../403.php'; exit; }
if ($_SERVER['REQUEST_METHOD'] !== 'POST') { redirect('logbook.php?project_id=' . $projectId); }
verifyCsrf();

$id = (int)($_POST['id'] ?? 0);
$stmt = $pdo->prepare('SELECT machinery_id FROM machinery_logs WHERE id = :id AND project_id = :pid');
$stmt->execute([':id' => $id, ':pid' => $projectId]);
$row = $stmt->fetch();
$returnUrl = 'logbook.php?project_id=' . $projectId . ($row ? '&machinery_id=' . (int)$row['machinery_id'] : '');
if ($row) {
    $pdo->prepare('DELETE FROM machinery_logs WHERE id = :id')->execute([':id' => $id]);
    auditLog('delete', 'machinery_logs', $id, 'حذف ثبت لاگ‌بوک ماشین', $row);
    flash('success', 'رکورد حذف شد.');
} else {
    flash('danger', 'رکورد یافت نشد.');
}
redirect($returnUrl);
