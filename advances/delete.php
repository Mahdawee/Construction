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
$returnKahtaId = (int)($_POST['return_kahta_account_id'] ?? 0);
$returnUrl = $returnKahtaId ? ('../kahta/view.php?id=' . $returnKahtaId . '&project_id=' . $projectId) : ('list.php?project_id=' . $projectId);
$stmt = $pdo->prepare('SELECT * FROM kahta_advances WHERE id = :id AND project_id = :pid');
$stmt->execute([':id' => $id, ':pid' => $projectId]);
$adv = $stmt->fetch();
if ($adv) {
    $pdo->prepare('DELETE FROM kahta_advances WHERE id = :id')->execute([':id' => $id]);
    auditLog('delete', 'kahta_advances', $id, 'حذف پیش‌پرداخت', $adv);
    flash('success', 'رکورد حذف شد.');
} else {
    flash('danger', 'رکورد یافت نشد.');
}
redirect($returnUrl);
