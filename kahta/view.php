<?php
require_once __DIR__ . '/../config/config.php';
require_once __DIR__ . '/../includes/auth.php';

$user = requireLogin();
$pdo = getDb();
$projectId = requireCurrentProject($pdo, $user);

$id = (int)($_GET['id'] ?? 0);
$stmt = $pdo->prepare("SELECT k.*, t.name_fa AS type_name, t.code AS type_code
    FROM kahta_accounts k JOIN kahta_types t ON t.id = k.kahta_type_id
    WHERE k.id = :id AND k.project_id = :pid");
$stmt->execute([':id' => $id, ':pid' => $projectId]);
$kahta = $stmt->fetch();
if (!$kahta) { flash('danger', 'کهاته یافت نشد.'); redirect('list.php?project_id=' . $projectId); }

$pageTitle = 'جزئیات کهاته: ' . $kahta['code'] . ' - ' . $kahta['name'];

$balStmt = $pdo->prepare("SELECT
    COALESCE((SELECT SUM(a.amount) FROM kahta_advances a WHERE a.kahta_account_id = k.id AND a.currency_id = 1),0) AS adv_afn,
    COALESCE((SELECT SUM(a.amount) FROM kahta_advances a WHERE a.kahta_account_id = k.id AND a.currency_id = 2),0) AS adv_usd,
    COALESCE((SELECT SUM(e.amount) FROM expenses e WHERE e.kahta_account_id = k.id AND e.currency_id = 1 AND e.approval_status = 'approved'),0) AS exp_afn,
    COALESCE((SELECT SUM(e.amount) FROM expenses e WHERE e.kahta_account_id = k.id AND e.currency_id = 2 AND e.approval_status = 'approved'),0) AS exp_usd
    FROM kahta_accounts k WHERE k.id = :id");
$balStmt->execute([':id' => $id]);
$bal = $balStmt->fetch();

$advStmt = $pdo->prepare("SELECT a.*, c.code AS cur_code FROM kahta_advances a JOIN currencies c ON c.id = a.currency_id
    WHERE a.kahta_account_id = :id ORDER BY a.advance_date DESC, a.id DESC LIMIT 10");
$advStmt->execute([':id' => $id]);
$advances = $advStmt->fetchAll();
$advCountStmt = $pdo->prepare('SELECT COUNT(*) FROM kahta_advances WHERE kahta_account_id = :id');
$advCountStmt->execute([':id' => $id]);
$advTotalCount = (int)$advCountStmt->fetchColumn();

$expStmt = $pdo->prepare("SELECT ex.*, c.code AS cur_code, cat.name_fa AS category_name FROM expenses ex
    LEFT JOIN currencies c ON c.id = ex.currency_id LEFT JOIN expense_categories cat ON cat.id = ex.category_id
    WHERE ex.kahta_account_id = :id ORDER BY ex.expense_date DESC, ex.id DESC LIMIT 10");
$expStmt->execute([':id' => $id]);
$expenses = $expStmt->fetchAll();
$expCountStmt = $pdo->prepare('SELECT COUNT(*) FROM expenses WHERE kahta_account_id = :id');
$expCountStmt->execute([':id' => $id]);
$expTotalCount = (int)$expCountStmt->fetchColumn();

include __DIR__ . '/../includes/header.php';
?>
<div class="d-flex justify-content-between align-items-center mb-3 flex-wrap gap-2">
    <a href="list.php?project_id=<?= $projectId ?>" class="btn btn-sm btn-outline-secondary"><i class="fa-solid fa-arrow-right"></i> بازگشت به لیست کهاته‌ها</a>
    <?php if (canEditData($user)): ?>
    <a href="form.php?id=<?= (int)$kahta['id'] ?>&project_id=<?= $projectId ?>" class="btn btn-sm btn-outline-primary"><i class="fa-solid fa-pen"></i> ویرایش کهاته</a>
    <?php endif; ?>
</div>

<div class="card mb-3">
    <div class="card-header">اطلاعات کهاته</div>
    <div class="card-body">
        <div class="row g-3">
            <div class="col-md-2"><strong>کد:</strong> <span class="badge bg-dark"><?= e($kahta['code']) ?></span></div>
            <div class="col-md-3"><strong>نوع:</strong> <?= e($kahta['type_name']) ?></div>
            <div class="col-md-4"><strong>نام:</strong> <?= e($kahta['name']) ?></div>
            <div class="col-md-3"><strong>تلفن:</strong> <?= e($kahta['phone']) ?></div>
        </div>
        <?php if (!empty($kahta['notes'])): ?>
        <div class="mt-2"><strong>ملاحظات:</strong> <?= nl2br(e($kahta['notes'])) ?></div>
        <?php endif; ?>
    </div>
</div>

<div class="row g-2 mb-3">
    <div class="col-md-3 col-6"><div class="stat-card py-2"><div class="stat-label">دریافتی (AFN)</div><div class="stat-value"><?= formatMoney($bal['adv_afn']) ?></div></div></div>
    <div class="col-md-3 col-6"><div class="stat-card py-2"><div class="stat-label">دریافتی (USD)</div><div class="stat-value"><?= formatMoney($bal['adv_usd']) ?></div></div></div>
    <div class="col-md-3 col-6"><div class="stat-card bg-expense py-2"><div class="stat-label">مصرف‌شده (AFN)</div><div class="stat-value"><?= formatMoney($bal['exp_afn']) ?></div></div></div>
    <div class="col-md-3 col-6"><div class="stat-card bg-expense py-2"><div class="stat-label">مصرف‌شده (USD)</div><div class="stat-value"><?= formatMoney($bal['exp_usd']) ?></div></div></div>
</div>
<div class="row g-2 mb-3">
    <div class="col-md-3 col-6"><div class="stat-card py-2"><div class="stat-label">باقیمانده (AFN)</div><div class="stat-value fw-bold"><?= formatMoney($bal['adv_afn'] - $bal['exp_afn']) ?></div></div></div>
    <div class="col-md-3 col-6"><div class="stat-card py-2"><div class="stat-label">باقیمانده (USD)</div><div class="stat-value fw-bold"><?= formatMoney($bal['adv_usd'] - $bal['exp_usd']) ?></div></div></div>
</div>

<div class="card mb-3">
    <div class="card-header d-flex justify-content-between align-items-center">
        <span>پیش‌پرداخت‌ها (آخرین ۱۰ مورد از <?= $advTotalCount ?>)</span>
        <div class="d-flex gap-2">
            <?php if ($advTotalCount > 10): ?>
            <a href="../advances/list.php?project_id=<?= $projectId ?>&kahta_account_id=<?= (int)$kahta['id'] ?>" class="btn btn-sm btn-outline-secondary">مشاهده همه</a>
            <?php endif; ?>
            <?php if (canEditData($user)): ?>
            <a href="../advances/form.php?project_id=<?= $projectId ?>&kahta_account_id=<?= (int)$kahta['id'] ?>" class="btn btn-sm btn-primary"><i class="fa-solid fa-plus"></i> پرداخت پیش‌پرداخت جدید</a>
            <?php endif; ?>
        </div>
    </div>
    <div class="table-responsive">
        <table class="table table-hover mb-0">
            <thead><tr><th>#</th><th>تاریخ</th><th>منبع</th><th>مبلغ</th><th>واحد</th><th>ملاحظات</th><th>عملیات</th></tr></thead>
            <tbody>
            <?php if (empty($advances)): ?>
                <tr><td colspan="7" class="text-center text-muted py-3">پیش‌پرداختی ثبت نشده است</td></tr>
            <?php endif; ?>
            <?php $sourceLabels = ['internal' => 'منابع داخلی', 'site' => 'ساحه', 'center' => 'مرکز']; ?>
            <?php foreach ($advances as $a): ?>
                <tr>
                    <td><?= (int)$a['id'] ?></td>
                    <td><?= e($a['advance_date']) ?></td>
                    <td><?= e($sourceLabels[$a['source']] ?? $a['source']) ?></td>
                    <td class="fw-bold"><?= formatMoney($a['amount']) ?></td>
                    <td><?= currencyLabel($a['cur_code']) ?></td>
                    <td><?= e(mb_strimwidth($a['notes'] ?? '', 0, 30, '...')) ?></td>
                    <td>
                        <?php if (canEditData($user)): ?>
                        <a href="../advances/form.php?id=<?= (int)$a['id'] ?>&project_id=<?= $projectId ?>&kahta_account_id=<?= (int)$kahta['id'] ?>" class="btn btn-sm btn-outline-primary"><i class="fa-solid fa-pen"></i></a>
                        <?php endif; ?>
                        <?php if (canDeleteData($user)): ?>
                        <form action="../advances/delete.php" method="post" class="d-inline">
                            <input type="hidden" name="csrf_token" value="<?= e(csrfToken()) ?>">
                            <input type="hidden" name="id" value="<?= (int)$a['id'] ?>">
                            <input type="hidden" name="return_kahta_account_id" value="<?= (int)$kahta['id'] ?>">
                            <button type="submit" class="btn btn-sm btn-outline-danger" data-confirm="آیا از حذف این پیش‌پرداخت مطمئن هستید؟"><i class="fa-solid fa-trash"></i></button>
                        </form>
                        <?php endif; ?>
                    </td>
                </tr>
            <?php endforeach; ?>
            </tbody>
        </table>
    </div>
</div>

<div class="card mb-3">
    <div class="card-header d-flex justify-content-between align-items-center">
        <span>مصارف (آخرین ۱۰ مورد از <?= $expTotalCount ?>)</span>
        <div class="d-flex gap-2">
            <?php if ($expTotalCount > 10): ?>
            <a href="../expenses/list.php?project_id=<?= $projectId ?>&kahta_account_id=<?= (int)$kahta['id'] ?>" class="btn btn-sm btn-outline-secondary">مشاهده همه</a>
            <?php endif; ?>
            <?php if (canEditData($user)): ?>
            <a href="../expenses/form.php?project_id=<?= $projectId ?>&kahta_account_id=<?= (int)$kahta['id'] ?>" class="btn btn-sm btn-primary"><i class="fa-solid fa-plus"></i> مصرف جدید</a>
            <?php endif; ?>
        </div>
    </div>
    <div class="table-responsive">
        <table class="table table-hover mb-0">
            <thead><tr><th>#</th><th>تاریخ</th><th>کتگوری</th><th>مبلغ</th><th>واحد</th><th>وضعیت</th><th>عملیات</th></tr></thead>
            <tbody>
            <?php if (empty($expenses)): ?>
                <tr><td colspan="7" class="text-center text-muted py-3">مصرفی ثبت نشده است</td></tr>
            <?php endif; ?>
            <?php $approvalLabels = ['pending' => ['در انتظار', 'secondary'], 'approved' => ['تائیدشده', 'success'], 'rejected' => ['ردشده', 'danger'], 'recheck' => ['بازبینی مجدد', 'warning']]; ?>
            <?php foreach ($expenses as $ex): [$stLabel, $stColor] = $approvalLabels[$ex['approval_status']] ?? ['-', 'secondary']; ?>
                <tr>
                    <td><?= e($ex['voucher_no']) ?: (int)$ex['id'] ?></td>
                    <td><?= e($ex['expense_date']) ?></td>
                    <td><?= e($ex['category_name'] ?? '-') ?></td>
                    <td class="fw-bold"><?= formatMoney($ex['amount']) ?></td>
                    <td><?= currencyLabel($ex['cur_code']) ?></td>
                    <td><span class="badge bg-<?= $stColor ?>"><?= $stLabel ?></span></td>
                    <td>
                        <a href="../expenses/print.php?id=<?= (int)$ex['id'] ?>" target="_blank" class="btn btn-sm btn-outline-secondary"><i class="fa-solid fa-print"></i></a>
                        <?php if (canEditData($user)): ?>
                        <a href="../expenses/form.php?id=<?= (int)$ex['id'] ?>&project_id=<?= $projectId ?>" class="btn btn-sm btn-outline-primary"><i class="fa-solid fa-pen"></i></a>
                        <?php endif; ?>
                    </td>
                </tr>
            <?php endforeach; ?>
            </tbody>
        </table>
    </div>
</div>
<?php include __DIR__ . '/../includes/footer.php'; ?>
