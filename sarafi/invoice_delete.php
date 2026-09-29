<?php
/** حذف یک صورت‌حساب (انوایس) دولت */
require_once __DIR__ . '/../config/config.php';
require_once __DIR__ . '/../includes/auth.php';

$user = requireLogin();
$pdo = getDb();
$projectId = requireCurrentProject($pdo, $user);
if (!canDeleteData($user)) { http_response_code(403); include __DIR__ . '/../403.php'; exit; }
if ($_SERVER['REQUEST_METHOD'] !== 'POST') { redirect('invoices.php?project_id=' . $projectId); }
verifyCsrf();

$id = (int)($_POST['id'] ?? 0);
$stmt = $pdo->prepare('SELECT invoice_no, title FROM project_invoices WHERE id = :id AND project_id = :pid');
$stmt->execute([':id' => $id, ':pid' => $projectId]);
$row = $stmt->fetch();
if ($row) {
    $pdo->prepare('DELETE FROM project_invoices WHERE id = :id')->execute([':id' => $id]);
    auditLog('delete', 'project_invoices', $id, 'حذف صورت‌حساب: ' . ($row['invoice_no'] ?: $row['title']));
    flash('success', 'صورت‌حساب حذف شد.');
} else {
    flash('danger', 'صورت‌حساب یافت نشد.');
}
redirect('invoices.php?project_id=' . $projectId);
