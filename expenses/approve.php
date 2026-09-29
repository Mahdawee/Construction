<?php
require_once __DIR__ . '/../config/config.php';
require_once __DIR__ . '/../includes/auth.php';

$user = requireLogin();
$pdo = getDb();
$projectId = requireCurrentProject($pdo, $user);
if (!canApproveExpenses($user)) { http_response_code(403); include __DIR__ . '/../403.php'; exit; }

$id = (int)($_GET['id'] ?? $_POST['id'] ?? 0);
$stmt = $pdo->prepare("SELECT ex.*, c.code AS cur_code, cat.name_fa AS category_name
    FROM expenses ex LEFT JOIN currencies c ON c.id = ex.currency_id LEFT JOIN expense_categories cat ON cat.id = ex.category_id
    WHERE ex.id = :id AND ex.project_id = :pid");
$stmt->execute([':id' => $id, ':pid' => $projectId]);
$ex = $stmt->fetch();
if (!$ex) { flash('danger', 'مصرف یافت نشد.'); redirect('list.php?project_id=' . $projectId); }

$statusLabels = ['pending' => ['در انتظار تائید', 'secondary'], 'approved' => ['تائیدشده', 'success'], 'rejected' => ['ردشده', 'danger'], 'recheck' => ['نیازمند بازبینی', 'warning']];

/* تفکیک وظایف: مدیر پروژه نمی‌تواند سندی را که خودش ثبت کرده تائید کند.
   (سوپر ادمین به‌عنوان بالاترین سطح، استثناست تا سیستم در شرکت‌های کوچک قفل نشود.) */
$selfApproval = !isSuperAdmin($user) && (int)($ex['created_by'] ?? 0) === (int)$user['id'];

if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    if ($selfApproval) {
        flash('danger', 'شما این سند را خودتان ثبت کرده‌اید؛ تائید آن باید توسط شخص دیگری (سوپر ادمین) انجام شود.');
        redirect('list.php?project_id=' . $projectId);
    }
    verifyCsrf();
    $action = $_POST['action'] ?? '';
    $notes = trim($_POST['approval_notes'] ?? '');
    if (!in_array($action, ['approved', 'rejected', 'recheck'], true)) {
        flash('danger', 'عملیات نامعتبر است.');
        redirect('approve.php?id=' . $id . '&project_id=' . $projectId);
    }
    $stmt = $pdo->prepare('UPDATE expenses SET approval_status = :st, approved_by = :uid, approved_at = NOW(), approval_notes = :notes WHERE id = :id AND project_id = :pid');
    $stmt->execute([':st' => $action, ':uid' => $user['id'], ':notes' => $notes, ':id' => $id, ':pid' => $projectId]);
    $labels = ['approved' => 'تائید', 'rejected' => 'رد', 'recheck' => 'ارجاع به بازبینی مجدد'];
    auditLog('update', 'expenses', $id, 'مصرف ' . $labels[$action] . ' شد');
    flash('success', 'وضعیت مصرف با موفقیت به‌روزرسانی شد.');
    redirect('list.php?project_id=' . $projectId);
}

$pageTitle = 'تائید/رد مصرف';
include __DIR__ . '/../includes/header.php';
[$curLabel, $curColor] = $statusLabels[$ex['approval_status']] ?? ['-', 'secondary'];
?>
<div class="card" style="max-width:640px">
    <div class="card-header">تائید / رد / بازبینی مصرف</div>
    <div class="card-body">
        <table class="table table-sm">
            <tr><th>تاریخ</th><td><?= e($ex['expense_date']) ?></td></tr>
            <tr><th>تفصیل</th><td><?= e($ex['details']) ?></td></tr>
            <tr><th>کتگوری</th><td><?= e($ex['category_name'] ?? '-') ?></td></tr>
            <tr><th>مبلغ</th><td class="fw-bold"><?= formatMoney($ex['amount']) ?> <?= currencyLabel($ex['cur_code']) ?></td></tr>
            <tr><th>وضعیت فعلی</th><td><span class="badge bg-<?= $curColor ?>"><?= $curLabel ?></span></td></tr>
        </table>
        <form method="post">
            <input type="hidden" name="csrf_token" value="<?= e(csrfToken()) ?>">
            <input type="hidden" name="id" value="<?= (int)$ex['id'] ?>">
            <div class="mb-3">
                <label class="form-label">ملاحظات تائید/رد (اختیاری)</label>
                <textarea name="approval_notes" class="form-control" rows="2"><?= e($ex['approval_notes'] ?? '') ?></textarea>
            </div>
            <?php if ($selfApproval): ?>
            <div class="alert alert-warning py-2 mb-2">
                این سند را <strong>خودتان</strong> ثبت کرده‌اید. برای رعایت تفکیک وظایف، تائید آن باید توسط شخص دیگری انجام شود.
            </div>
            <?php endif; ?>
            <button type="submit" name="action" value="approved" class="btn btn-success" <?= $selfApproval ? 'disabled' : '' ?>><i class="fa-solid fa-check"></i> تائید</button>
            <button type="submit" name="action" value="rejected" class="btn btn-danger" <?= $selfApproval ? 'disabled' : '' ?>><i class="fa-solid fa-xmark"></i> رد</button>
            <button type="submit" name="action" value="recheck" class="btn btn-warning" <?= $selfApproval ? 'disabled' : '' ?>><i class="fa-solid fa-rotate"></i> ارجاع به چک مجدد</button>
            <a href="list.php?project_id=<?= $projectId ?>" class="btn btn-secondary">انصراف</a>
        </form>
    </div>
</div>
<?php include __DIR__ . '/../includes/footer.php'; ?>
