<?php
/**
 * مواد ساختمانی — کاتالوگ مواد (سیخ گول، سمنت، کرش، ریگ و ...) همراه با بیلانس هر ماده
 * «چقدر خریداری شده، چقدر پول داده شده و چقدر باقی است»
 */
require_once __DIR__ . '/../config/config.php';
require_once __DIR__ . '/../includes/auth.php';

$user = requireLogin();
$pdo = getDb();
$projectId = requireCurrentProject($pdo, $user);
require_once __DIR__ . '/../includes/schema.php';
schemaRequireTables($pdo, ['materials', 'material_purchases'], 'migrate_v2_2_materials.sql', 'مواد ساختمانی');
$pageTitle = 'مواد ساختمانی';

// افزودن فهرست آمادهٔ مواد پرکاربرد (برای پروژه‌های تازه که هنوز ماده‌ای ندارند)
if ($_SERVER['REQUEST_METHOD'] === 'POST' && ($_POST['action'] ?? '') === 'seed_defaults') {
    verifyCsrf();
    if (!canEditData($user)) { http_response_code(403); include __DIR__ . '/../403.php'; exit; }
    $added = seedDefaultMaterials($pdo, $projectId, (int)$user['id']);
    auditLog('create', 'materials', null, 'افزودن فهرست پیش‌فرض مواد ساختمانی: ' . $added . ' مورد');
    flash($added ? 'success' : 'info', $added
        ? ($added . ' ماده به فهرست اضافه شد.')
        : 'همهٔ مواد پیش‌فرض از قبل موجود بودند.');
    redirect('list.php?project_id=' . $projectId);
}

// آیا این پروژه اصلاً ماده‌ای دارد؟ (برای نمایش دکمهٔ فهرست پیش‌فرض)
$countStmt = $pdo->prepare('SELECT COUNT(*) FROM materials WHERE project_id = :pid');
$countStmt->execute([':pid' => $projectId]);
$hasAnyMaterial = (int)$countStmt->fetchColumn() > 0;

$search       = trim($_GET['q'] ?? '');
$categoryFilter = trim($_GET['category'] ?? '');
$statusFilter = $_GET['status'] ?? '';
$onlyOpen     = !empty($_GET['open']);

$where  = ['m.project_id = :pid'];
$params = [':pid' => $projectId];
if ($search !== '') {
    $where[] = '(m.name LIKE :q OR m.unit LIKE :q OR m.category LIKE :q OR m.notes LIKE :q)';
    $params[':q'] = "%$search%";
}
if ($categoryFilter !== '') { $where[] = 'm.category = :cat'; $params[':cat'] = $categoryFilter; }
if ($statusFilter === 'active')   { $where[] = 'm.is_active = 1'; }
if ($statusFilter === 'inactive') { $where[] = 'm.is_active = 0'; }

$sql = "SELECT m.*, c.code AS cur_code,
        COALESCE((SELECT SUM(p.quantity) FROM material_purchases p WHERE p.material_id = m.id),0) AS qty_total,
        COALESCE((SELECT SUM(p.total_amount) FROM material_purchases p WHERE p.material_id = m.id AND p.currency_id = 1),0) AS buy_afn,
        COALESCE((SELECT SUM(p.paid_amount)  FROM material_purchases p WHERE p.material_id = m.id AND p.currency_id = 1),0) AS paid_afn,
        COALESCE((SELECT SUM(p.total_amount) FROM material_purchases p WHERE p.material_id = m.id AND p.currency_id = 2),0) AS buy_usd,
        COALESCE((SELECT SUM(p.paid_amount)  FROM material_purchases p WHERE p.material_id = m.id AND p.currency_id = 2),0) AS paid_usd,
        (SELECT COUNT(*) FROM material_purchases p WHERE p.material_id = m.id) AS purchase_count
        FROM materials m
        LEFT JOIN currencies c ON c.id = m.currency_id
        WHERE " . implode(' AND ', $where) . "
        ORDER BY m.category, m.name";
$stmt = $pdo->prepare($sql);
$stmt->execute($params);
$materials = $stmt->fetchAll();

// «فقط باقی‌دارها» پس از محاسبه اعمال می‌شود
if ($onlyOpen) {
    $materials = array_values(array_filter($materials, static function ($m) {
        return round((float)$m['buy_afn'] - (float)$m['paid_afn'], 2) != 0.0
            || round((float)$m['buy_usd'] - (float)$m['paid_usd'], 2) != 0.0;
    }));
}

$catStmt = $pdo->prepare("SELECT DISTINCT category FROM materials WHERE project_id = :pid AND category IS NOT NULL AND category <> '' ORDER BY category");
$catStmt->execute([':pid' => $projectId]);
$categories = $catStmt->fetchAll(PDO::FETCH_COLUMN);

$sumBuyAfn = $sumPaidAfn = $sumBuyUsd = $sumPaidUsd = 0.0;
foreach ($materials as $m) {
    $sumBuyAfn  += (float)$m['buy_afn'];
    $sumPaidAfn += (float)$m['paid_afn'];
    $sumBuyUsd  += (float)$m['buy_usd'];
    $sumPaidUsd += (float)$m['paid_usd'];
}

include __DIR__ . '/../includes/header.php';
?>
<div class="row g-2 mb-3">
    <div class="col-md-3 col-6"><div class="stat-card py-2"><div class="stat-label">مجموع خرید (AFN)</div><div class="stat-value"><?= formatMoney($sumBuyAfn) ?></div></div></div>
    <div class="col-md-3 col-6"><div class="stat-card bg-expense py-2"><div class="stat-label">پرداخت‌شده (AFN)</div><div class="stat-value"><?= formatMoney($sumPaidAfn) ?></div></div></div>
    <div class="col-md-3 col-6"><div class="stat-card py-2"><div class="stat-label">باقی‌مانده (AFN)</div><div class="stat-value fw-bold"><?= formatMoney($sumBuyAfn - $sumPaidAfn) ?></div></div></div>
    <div class="col-md-3 col-6"><div class="stat-card bg-usd py-2"><div class="stat-label">باقی‌مانده (USD)</div><div class="stat-value fw-bold"><?= formatMoney($sumBuyUsd - $sumPaidUsd) ?></div></div></div>
</div>

<div class="card">
    <div class="card-header d-flex justify-content-between align-items-center flex-wrap gap-2">
        <form method="get" class="d-flex gap-1 flex-wrap align-items-center">
            <input type="hidden" name="project_id" value="<?= $projectId ?>">
            <input type="text" name="q" class="form-control form-control-sm" placeholder="جستجوی نام ماده، واحد، دسته ..." value="<?= e($search) ?>" style="min-width:190px">
            <select name="category" class="form-select form-select-sm" onchange="this.form.submit()">
                <option value="">همه دسته‌ها</option>
                <?php foreach ($categories as $cat): ?>
                <option value="<?= e($cat) ?>" <?= $categoryFilter === $cat ? 'selected' : '' ?>><?= e($cat) ?></option>
                <?php endforeach; ?>
            </select>
            <select name="status" class="form-select form-select-sm" onchange="this.form.submit()">
                <option value="">همه وضعیت‌ها</option>
                <option value="active" <?= $statusFilter === 'active' ? 'selected' : '' ?>>فعال</option>
                <option value="inactive" <?= $statusFilter === 'inactive' ? 'selected' : '' ?>>غیرفعال</option>
            </select>
            <div class="form-check form-switch mx-1">
                <input class="form-check-input" type="checkbox" name="open" value="1" id="onlyOpen" <?= $onlyOpen ? 'checked' : '' ?> onchange="this.form.submit()">
                <label class="form-check-label" for="onlyOpen">فقط باقی‌دار</label>
            </div>
            <button class="btn btn-sm btn-outline-secondary"><i class="fa-solid fa-magnifying-glass"></i></button>
            <?php if ($search !== '' || $categoryFilter !== '' || $statusFilter !== '' || $onlyOpen): ?>
            <a href="list.php?project_id=<?= $projectId ?>" class="btn btn-sm btn-outline-secondary">حذف فیلتر</a>
            <?php endif; ?>
        </form>
        <div class="d-flex gap-2">
            <a href="<?= BASE_URL ?>/export/export.php?module=materials&project_id=<?= $projectId ?>&q=<?= urlencode($search) ?>" class="btn btn-sm btn-success"><i class="fa-solid fa-file-excel"></i> اکسل</a>
            <a href="purchases.php?project_id=<?= $projectId ?>" class="btn btn-sm btn-outline-primary"><i class="fa-solid fa-truck-ramp-box"></i> خریدهای مواد</a>
            <?php if (canEditData($user)): ?>
            <a href="form.php?project_id=<?= $projectId ?>" class="btn btn-sm btn-primary"><i class="fa-solid fa-plus"></i> ماده جدید</a>
            <?php endif; ?>
        </div>
    </div>
    <div class="table-responsive">
        <table class="table table-hover mb-0 align-middle">
            <thead><tr>
                <th>#</th><th>نام ماده</th><th>واحد</th><th>دسته</th><th>نرخ پیش‌فرض</th>
                <th>مقدار خریداری‌شده</th><th>مجموع خرید</th><th>پرداخت‌شده</th><th>باقی‌مانده</th>
                <th>وضعیت</th><th>عملیات</th>
            </tr></thead>
            <tbody>
            <?php if (empty($materials)): ?>
                <tr><td colspan="11" class="text-center text-muted py-3">
                    هیچ ماده‌ای ثبت نشده است
                    <?php if (!$hasAnyMaterial && canEditData($user)): ?>
                    <div class="mt-3">
                        <form method="post" class="d-inline">
                            <input type="hidden" name="csrf_token" value="<?= e(csrfToken()) ?>">
                            <input type="hidden" name="action" value="seed_defaults">
                            <button type="submit" class="btn btn-outline-primary btn-sm">
                                <i class="fa-solid fa-wand-magic-sparkles"></i> افزودن فهرست آمادهٔ مواد پرکاربرد
                            </button>
                        </form>
                        <div class="small text-muted mt-2">سمنت، سیخ گول، کرش، ریگ، جغل و ... ـ بعداً می‌توانید آن‌ها را ویرایش یا حذف کنید.</div>
                    </div>
                    <?php endif; ?>
                </td></tr>
            <?php endif; ?>
            <?php foreach ($materials as $i => $m):
                $balAfn = (float)$m['buy_afn'] - (float)$m['paid_afn'];
                $balUsd = (float)$m['buy_usd'] - (float)$m['paid_usd'];
                $hasDebt = round($balAfn, 2) != 0.0 || round($balUsd, 2) != 0.0;
            ?>
                <tr>
                    <td><?= $i + 1 ?></td>
                    <td>
                        <a href="view.php?id=<?= (int)$m['id'] ?>&project_id=<?= $projectId ?>" class="fw-bold text-decoration-none"><?= e($m['name']) ?></a>
                        <?php if ((int)$m['purchase_count'] > 0): ?><span class="badge bg-light text-dark"><?= (int)$m['purchase_count'] ?> خرید</span><?php endif; ?>
                    </td>
                    <td><?= e($m['unit']) ?></td>
                    <td><?= e($m['category']) ?></td>
                    <td><?= $m['default_price'] !== null ? formatMoney($m['default_price']) . ' ' . e(currencyLabel($m['cur_code'])) : '-' ?></td>
                    <td><?= $m['qty_total'] !== null ? formatMoney($m['qty_total'], 2) : '0' ?> <small class="text-muted"><?= e($m['unit']) ?></small></td>
                    <td>
                        <?php if ((float)$m['buy_afn']): ?><div><?= formatMoney($m['buy_afn']) ?> <small class="text-muted">AFN</small></div><?php endif; ?>
                        <?php if ((float)$m['buy_usd']): ?><div><?= formatMoney($m['buy_usd']) ?> <small class="text-muted">USD</small></div><?php endif; ?>
                        <?php if (!(float)$m['buy_afn'] && !(float)$m['buy_usd']): ?>-<?php endif; ?>
                    </td>
                    <td>
                        <?php if ((float)$m['paid_afn']): ?><div><?= formatMoney($m['paid_afn']) ?> <small class="text-muted">AFN</small></div><?php endif; ?>
                        <?php if ((float)$m['paid_usd']): ?><div><?= formatMoney($m['paid_usd']) ?> <small class="text-muted">USD</small></div><?php endif; ?>
                        <?php if (!(float)$m['paid_afn'] && !(float)$m['paid_usd']): ?>-<?php endif; ?>
                    </td>
                    <td class="fw-bold <?= $hasDebt ? 'text-danger' : '' ?>">
                        <?php if (round($balAfn, 2) != 0.0): ?><div><?= formatMoney($balAfn) ?> <small class="text-muted">AFN</small></div><?php endif; ?>
                        <?php if (round($balUsd, 2) != 0.0): ?><div><?= formatMoney($balUsd) ?> <small class="text-muted">USD</small></div><?php endif; ?>
                        <?php if (!$hasDebt): ?><span class="badge bg-success">تسویه</span><?php endif; ?>
                    </td>
                    <td><?= $m['is_active'] ? '<span class="badge bg-success">فعال</span>' : '<span class="badge bg-secondary">غیرفعال</span>' ?></td>
                    <td class="text-nowrap">
                        <a href="view.php?id=<?= (int)$m['id'] ?>&project_id=<?= $projectId ?>" class="btn btn-sm btn-outline-secondary" title="صورت‌حساب ماده"><i class="fa-solid fa-list"></i></a>
                        <?php if (canEditData($user)): ?>
                        <a href="purchase_form.php?material_id=<?= (int)$m['id'] ?>&project_id=<?= $projectId ?>" class="btn btn-sm btn-outline-success" title="ثبت خرید"><i class="fa-solid fa-cart-plus"></i></a>
                        <a href="form.php?id=<?= (int)$m['id'] ?>&project_id=<?= $projectId ?>" class="btn btn-sm btn-outline-primary" title="ویرایش"><i class="fa-solid fa-pen"></i></a>
                        <?php endif; ?>
                        <?php if (canDeleteData($user)): ?>
                        <form method="post" action="delete.php" class="d-inline">
                            <input type="hidden" name="csrf_token" value="<?= e(csrfToken()) ?>">
                            <input type="hidden" name="id" value="<?= (int)$m['id'] ?>">
                            <input type="hidden" name="project_id" value="<?= $projectId ?>">
                            <button type="submit" class="btn btn-sm btn-outline-danger" data-confirm="آیا از حذف این ماده مطمئن هستید؟"><i class="fa-solid fa-trash"></i></button>
                        </form>
                        <?php endif; ?>
                    </td>
                </tr>
            <?php endforeach; ?>
            </tbody>
        </table>
    </div>
</div>
<?php include __DIR__ . '/../includes/footer.php'; ?>
