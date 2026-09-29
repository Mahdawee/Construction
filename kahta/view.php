<?php
/**
 * ---------------------------------------------------------------------------
 * صورت‌حساب تفصیلی یک کهاته (دفتر معین)
 * ---------------------------------------------------------------------------
 * همهٔ گردش حساب یک طرف‌حساب در یک جدول زمان‌بندی‌شده دیده می‌شود:
 *   پیش‌پرداخت (پولی که به او داده‌ایم)  |  مصرف مستند (پولی که خرج کرده و سند داده)
 *   و «باقیماندهٔ لحظه‌به‌لحظه» تا بدانید در هر تاریخ چقدر نزد او بوده است.
 * جدول برای هر واحد پولی جداگانه ساخته می‌شود و جستجو/فیلتر تاریخ و چاپ دارد.
 */
require_once __DIR__ . '/../config/config.php';
require_once __DIR__ . '/../includes/auth.php';
require_once __DIR__ . '/../includes/schema.php';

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

$pageTitle = 'صورت‌حساب کهاته: ' . $kahta['code'] . ' - ' . $kahta['name'];

// ------------------------------------------------------------------ فیلترها
$from    = sanitizeDate($_GET['from'] ?? null);
$to      = sanitizeDate($_GET['to'] ?? null);
$search  = trim($_GET['q'] ?? '');
$kind    = $_GET['kind'] ?? '';        // '' | advance | expense
$curOnly = trim($_GET['cur'] ?? '');   // '' | AFN | USD

$currencies = $pdo->query('SELECT id, code FROM currencies ORDER BY id')->fetchAll();
$curCodes = [];
foreach ($currencies as $c) { $curCodes[(int)$c['id']] = $c['code']; }

// ------------------------------------------------------- ساخت سطرهای دفتر معین
$entries = [];

$advStmt = $pdo->prepare("SELECT a.id, a.advance_date AS dt, a.amount, a.currency_id, a.source, a.notes,
    c.code AS cur_code FROM kahta_advances a LEFT JOIN currencies c ON c.id = a.currency_id
    WHERE a.kahta_account_id = :id ORDER BY a.advance_date, a.id");
$advStmt->execute([':id' => $id]);
$sourceLabels = ['internal' => 'منابع داخلی', 'site' => 'ساحه', 'center' => 'مرکز'];
foreach ($advStmt->fetchAll() as $a) {
    $entries[] = [
        'kind' => 'advance', 'kind_label' => 'پیش‌پرداخت',
        'date' => $a['dt'], 'date_shamsi' => toJalali($a['dt']),
        'ref' => '#' . (int)$a['id'],
        'desc' => 'پیش‌پرداخت از ' . ($sourceLabels[$a['source']] ?? $a['source']) . ($a['notes'] ? ' — ' . $a['notes'] : ''),
        'in' => (float)$a['amount'], 'out' => 0.0,
        'cur' => $a['cur_code'] ?? ($curCodes[(int)$a['currency_id']] ?? '-'),
        'status' => '', 'status_color' => '',
        'edit' => BASE_URL . '/advances/form.php?id=' . (int)$a['id'] . '&project_id=' . $projectId . '&kahta_account_id=' . $id,
    ];
}

$expStmt = $pdo->prepare("SELECT ex.id, ex.expense_date AS dt, ex.amount, ex.currency_id, ex.details, ex.voucher_no,
    ex.bill_no, ex.approval_status, c.code AS cur_code, cat.name_fa AS category_name
    FROM expenses ex LEFT JOIN currencies c ON c.id = ex.currency_id
    LEFT JOIN expense_categories cat ON cat.id = ex.category_id
    WHERE ex.kahta_account_id = :id ORDER BY ex.expense_date, ex.id");
$expStmt->execute([':id' => $id]);
$approvalLabels = ['pending' => ['در انتظار', 'secondary'], 'approved' => ['تائیدشده', 'success'], 'rejected' => ['ردشده', 'danger'], 'recheck' => ['بازبینی', 'warning']];
foreach ($expStmt->fetchAll() as $ex) {
    [$stLabel, $stColor] = $approvalLabels[$ex['approval_status']] ?? ['-', 'secondary'];
    $entries[] = [
        'kind' => 'expense', 'kind_label' => 'مصرف',
        'date' => $ex['dt'], 'date_shamsi' => toJalali($ex['dt']),
        'ref' => $ex['voucher_no'] ?: ('#' . (int)$ex['id']),
        'desc' => ($ex['category_name'] ? '[' . $ex['category_name'] . '] ' : '') . ($ex['details'] ?: '-') . ($ex['bill_no'] ? ' — بل: ' . $ex['bill_no'] : ''),
        'in' => 0.0,
        // فقط مصارف تائیدشده از حساب او کم می‌شوند؛ بقیه فقط برای اطلاع نمایش داده می‌شوند
        'out' => $ex['approval_status'] === 'approved' ? (float)$ex['amount'] : 0.0,
        'amount_raw' => (float)$ex['amount'],
        'cur' => $ex['cur_code'] ?? ($curCodes[(int)$ex['currency_id']] ?? '-'),
        'status' => $stLabel, 'status_color' => $stColor,
        'edit' => BASE_URL . '/expenses/form.php?id=' . (int)$ex['id'] . '&project_id=' . $projectId,
    ];
}

// ------------------------------------------------- معاشات پرداخت‌شده (کهاتهٔ پرسونل)
// معاش، «پول در دست» نیست؛ بنابراین در باقیماندهٔ کهاته حساب نمی‌شود و جدول جدا دارد.
$payrolls = [];
if (schemaTableExists($pdo, 'payrolls')) {
    $pr = $pdo->prepare("SELECT pr.*, em.full_name, c.code AS cur_code
        FROM payrolls pr JOIN employees em ON em.id = pr.employee_id
        LEFT JOIN currencies c ON c.id = pr.currency_id
        WHERE em.kahta_account_id = :id ORDER BY pr.pay_month DESC, pr.id DESC");
    $pr->execute([':id' => $id]);
    $payrolls = $pr->fetchAll();
}

// ------------------------------------------ خرید مواد از این فروشنده (کهاتهٔ V)
$purchases = [];
$purchaseTotals = [];
if (schemaTableExists($pdo, 'material_purchases')) {
    $pu = $pdo->prepare("SELECT mp.*, m.name AS material_name, c.code AS cur_code
        FROM material_purchases mp LEFT JOIN materials m ON m.id = mp.material_id
        LEFT JOIN currencies c ON c.id = mp.currency_id
        WHERE mp.supplier_kahta_id = :id ORDER BY mp.purchase_date, mp.id");
    $pu->execute([':id' => $id]);
    $purchases = $pu->fetchAll();
    foreach ($purchases as $row) {
        $cur = $row['cur_code'] ?? '-';
        $purchaseTotals[$cur]['total'] = ($purchaseTotals[$cur]['total'] ?? 0) + (float)$row['total_amount'];
        $purchaseTotals[$cur]['paid']  = ($purchaseTotals[$cur]['paid'] ?? 0) + (float)$row['paid_amount'];
    }
}

// ----- کسر پیش‌پرداخت از معاش: پیش‌پرداختی که با معاش تسویه شده از حساب کم می‌شود
if (schemaTableExists($pdo, 'payrolls')) {
    $ps = $pdo->prepare("SELECT pr.id, pr.pay_month, pr.advance_amount, c.code AS cur_code
        FROM payrolls pr JOIN employees em ON em.id = pr.employee_id
        LEFT JOIN currencies c ON c.id = pr.currency_id
        WHERE em.kahta_account_id = :id AND pr.advance_amount > 0");
    $ps->execute([':id' => $id]);
    foreach ($ps->fetchAll() as $pr) {
        $monthEnd = payMonthToDate($pr['pay_month']);
        $entries[] = [
            'kind' => 'payroll', 'kind_label' => 'کسر از معاش',
            'date' => $monthEnd, 'date_shamsi' => $pr['pay_month'],
            'ref' => 'معاش ' . $pr['pay_month'],
            'desc' => 'کسر پیش‌پرداخت از معاش ماه ' . $pr['pay_month'],
            'in' => 0.0, 'out' => (float)$pr['advance_amount'],
            'cur' => $pr['cur_code'] ?? ($curCodes[1] ?? 'AFN'),
            'status' => '', 'status_color' => '',
            'edit' => BASE_URL . '/payroll/form.php?id=' . (int)$pr['id'] . '&project_id=' . $projectId,
        ];
    }
}

// مرتب‌سازی زمانی (ملاک محاسبهٔ باقیماندهٔ لحظه‌ای)
usort($entries, static fn($a, $b) => [$a['date'], $a['kind']] <=> [$b['date'], $b['kind']]);

// گروه‌بندی بر اساس واحد پولی + باقیماندهٔ در حال اجرا (قبل از فیلتر تا عدد درست بماند)
$byCur = [];
foreach ($entries as $row) {
    $cur = $row['cur'];
    if (!isset($byCur[$cur])) { $byCur[$cur] = ['rows' => [], 'in' => 0.0, 'out' => 0.0, 'pending' => 0.0]; }
    $byCur[$cur]['in']  += $row['in'];
    $byCur[$cur]['out'] += $row['out'];
    if ($row['kind'] === 'expense' && $row['out'] == 0.0) { $byCur[$cur]['pending'] += $row['amount_raw'] ?? 0; }
    $row['running'] = $byCur[$cur]['in'] - $byCur[$cur]['out'];
    $byCur[$cur]['rows'][] = $row;
}

/** اعمال فیلترهای نمایشی روی سطرها (باقیماندهٔ محاسبه‌شده دست‌نخورده می‌ماند) */
$applyFilter = static function (array $rows) use ($from, $to, $search, $kind) {
    return array_values(array_filter($rows, static function ($r) use ($from, $to, $search, $kind) {
        if ($from && $r['date'] < $from) { return false; }
        if ($to   && $r['date'] > $to)   { return false; }
        if ($kind !== '' && $r['kind'] !== $kind) { return false; }
        if ($search !== '') {
            $hay = mb_strtolower($r['desc'] . ' ' . $r['ref'] . ' ' . $r['date'] . ' ' . $r['date_shamsi'], 'UTF-8');
            if (mb_strpos($hay, mb_strtolower($search, 'UTF-8')) === false) { return false; }
        }
        return true;
    }));
};

$perPage = 100;
$page = max(1, (int)($_GET['page'] ?? 1));
$hasFilter = $from || $to || $search !== '' || $kind !== '' || $curOnly !== '';
include __DIR__ . '/../includes/header.php';
?>
<div class="d-flex justify-content-between align-items-center mb-3 flex-wrap gap-2">
    <a href="list.php?project_id=<?= $projectId ?>" class="btn btn-sm btn-outline-secondary"><i class="fa-solid fa-arrow-right"></i> بازگشت به کهاته‌ها</a>
    <div class="d-flex gap-2 flex-wrap">
        <a href="statement.php?id=<?= (int)$kahta['id'] ?>&project_id=<?= $projectId ?>&print=1<?= $from ? '&from=' . e($from) : '' ?><?= $to ? '&to=' . e($to) : '' ?>" target="_blank" class="btn btn-sm btn-outline-dark"><i class="fa-solid fa-print"></i> چاپ صورت‌حساب</a>
        <?php if (canEditData($user)): ?>
        <a href="../advances/form.php?project_id=<?= $projectId ?>&kahta_account_id=<?= (int)$kahta['id'] ?>" class="btn btn-sm btn-outline-success"><i class="fa-solid fa-hand-holding-dollar"></i> پیش‌پرداخت جدید</a>
        <a href="../expenses/form.php?project_id=<?= $projectId ?>&kahta_account_id=<?= (int)$kahta['id'] ?>" class="btn btn-sm btn-outline-primary"><i class="fa-solid fa-plus"></i> مصرف جدید</a>
        <a href="form.php?id=<?= (int)$kahta['id'] ?>&project_id=<?= $projectId ?>" class="btn btn-sm btn-outline-secondary"><i class="fa-solid fa-pen"></i> ویرایش</a>
        <?php endif; ?>
    </div>
</div>

<div class="card mb-3">
    <div class="card-body py-2">
        <div class="d-flex align-items-center gap-2 flex-wrap">
            <span class="badge bg-dark"><?= e($kahta['code']) ?></span>
            <span class="badge bg-secondary"><?= e($kahta['type_name']) ?></span>
            <strong><?= e($kahta['name']) ?></strong>
            <?php if (!empty($kahta['phone'])): ?><span class="text-muted small"><i class="fa-solid fa-phone"></i> <?= e($kahta['phone']) ?></span><?php endif; ?>
            <?php if (!$kahta['is_active']): ?><span class="badge bg-warning text-dark">غیرفعال</span><?php endif; ?>
            <?php if (!empty($kahta['notes'])): ?><span class="text-muted small">| <?= e($kahta['notes']) ?></span><?php endif; ?>
        </div>
    </div>
</div>

<!-- خلاصهٔ بیلانس به تفکیک واحد پولی -->
<div class="row g-2 mb-3">
    <?php if (empty($byCur)): ?>
        <div class="col-12"><div class="alert alert-light border mb-0 py-2 small">هنوز هیچ گردشی برای این کهاته ثبت نشده است.</div></div>
    <?php endif; ?>
    <?php foreach ($byCur as $cur => $g): $bal = $g['in'] - $g['out']; ?>
    <div class="col-lg-3 col-md-4 col-6"><div class="stat-card bg-afn"><div class="stat-label">دریافت‌کرده (<?= e(currencyLabel($cur)) ?>)</div><div class="stat-value"><?= formatMoney($g['in']) ?></div></div></div>
    <div class="col-lg-3 col-md-4 col-6"><div class="stat-card bg-expense"><div class="stat-label">مصرف مستند (<?= e(currencyLabel($cur)) ?>)</div><div class="stat-value"><?= formatMoney($g['out']) ?></div></div></div>
    <div class="col-lg-3 col-md-4 col-6"><div class="stat-card bg-balance"><div class="stat-label">باقیمانده نزد او (<?= e(currencyLabel($cur)) ?>)</div><div class="stat-value"><?= formatMoney($bal) ?></div></div></div>
    <?php if ($g['pending'] > 0): ?>
    <div class="col-lg-3 col-md-4 col-6"><div class="stat-card bg-neutral"><div class="stat-label">مصرف تائیدنشده (<?= e(currencyLabel($cur)) ?>)</div><div class="stat-value"><?= formatMoney($g['pending']) ?></div><div class="stat-sub">هنوز از حساب کم نشده</div></div></div>
    <?php endif; ?>
    <?php endforeach; ?>
</div>

<!-- فیلتر و جستجو -->
<div class="card mb-3">
    <div class="card-body py-2">
        <form method="get" class="d-flex gap-2 align-items-end flex-wrap">
            <input type="hidden" name="id" value="<?= (int)$kahta['id'] ?>">
            <input type="hidden" name="project_id" value="<?= $projectId ?>">
            <div class="flex-grow-1" style="min-width:180px">
                <label class="form-label mb-1">جستجو در شرح/نمبر/تاریخ</label>
                <input type="text" name="q" class="form-control form-control-sm" value="<?= e($search) ?>" placeholder="مثلاً: تیل، بل ۱۲۳، ۱۴۰۵/۰۶">
            </div>
            <div><label class="form-label mb-1">از تاریخ</label><input type="date" name="from" class="form-control form-control-sm" value="<?= e($from) ?>"></div>
            <div><label class="form-label mb-1">تا تاریخ</label><input type="date" name="to" class="form-control form-control-sm" value="<?= e($to) ?>"></div>
            <div>
                <label class="form-label mb-1">نوع رکورد</label>
                <select name="kind" class="form-select form-select-sm" onchange="this.form.submit()">
                    <option value="">همه</option>
                    <option value="advance" <?= $kind === 'advance' ? 'selected' : '' ?>>فقط پیش‌پرداخت‌ها</option>
                    <option value="expense" <?= $kind === 'expense' ? 'selected' : '' ?>>فقط مصارف</option>
                    <option value="payroll" <?= $kind === 'payroll' ? 'selected' : '' ?>>فقط کسر از معاش</option>
                </select>
            </div>
            <div>
                <label class="form-label mb-1">واحد پولی</label>
                <select name="cur" class="form-select form-select-sm" onchange="this.form.submit()">
                    <option value="">همه</option>
                    <?php foreach ($curCodes as $code): ?>
                    <option value="<?= e($code) ?>" <?= $curOnly === $code ? 'selected' : '' ?>><?= e(currencyLabel($code)) ?></option>
                    <?php endforeach; ?>
                </select>
            </div>
            <div class="mb-2 d-flex gap-1">
                <button class="btn btn-sm btn-outline-secondary"><i class="fa-solid fa-magnifying-glass"></i> اعمال</button>
                <?php if ($hasFilter): ?><a href="view.php?id=<?= (int)$kahta['id'] ?>&project_id=<?= $projectId ?>" class="btn btn-sm btn-outline-secondary">حذف فیلتر</a><?php endif; ?>
            </div>
        </form>
    </div>
</div>

<!-- دفتر معین به تفکیک واحد پولی -->
<?php foreach ($byCur as $cur => $g): ?>
    <?php
    if ($curOnly !== '' && $curOnly !== $cur) { continue; }
    $allRows = $applyFilter($g['rows']);
    $totalRows = count($allRows);
    $pages = max(1, (int)ceil($totalRows / $perPage));
    $curPage = min($page, $pages);
    $rows = array_slice($allRows, ($curPage - 1) * $perPage, $perPage);
    $pageIn = array_sum(array_column($rows, 'in'));
    $pageOut = array_sum(array_column($rows, 'out'));
    ?>
    <div class="card mb-3">
        <div class="card-header d-flex justify-content-between align-items-center flex-wrap gap-2">
            <span><i class="fa-solid fa-book"></i> صورت‌حساب <strong><?= e(currencyLabel($cur)) ?></strong> — <?= $totalRows ?> رکورد<?= $hasFilter ? ' (فیلترشده از ' . count($g['rows']) . ')' : '' ?><?= $pages > 1 ? ' | صفحهٔ ' . $curPage . ' از ' . $pages : '' ?></span>
            <span class="small">باقیماندهٔ نهایی: <strong class="<?= round($g['in'] - $g['out'], 2) != 0.0 ? 'text-danger' : 'text-success' ?>"><?= formatMoney($g['in'] - $g['out']) ?></strong> <?= e(currencyLabel($cur)) ?></span>
        </div>
        <div class="table-responsive">
            <table class="table table-sm table-hover mb-0 align-middle">
                <thead><tr>
                    <th>#</th><th>تاریخ</th><th>تاریخ شمسی</th><th>نوع</th><th>شرح</th><th>نمبر</th>
                    <th class="text-success">دریافت (+)</th><th class="text-danger">مصرف (−)</th><th>باقیمانده</th><th>وضعیت</th><th></th>
                </tr></thead>
                <tbody>
                <?php if (empty($rows)): ?>
                    <tr><td colspan="11" class="text-center text-muted py-3">رکوردی با این فیلتر پیدا نشد</td></tr>
                <?php endif; ?>
                <?php foreach ($rows as $i => $r): ?>
                    <tr>
                        <td><?= $i + 1 ?></td>
                        <td class="text-nowrap"><?= e($r['date']) ?></td>
                        <td class="text-nowrap"><?= e($r['date_shamsi']) ?></td>
                        <td><span class="badge bg-<?= $r['kind'] === 'advance' ? 'success' : ($r['kind'] === 'payroll' ? 'info text-dark' : 'danger') ?>"><?= e($r['kind_label']) ?></span></td>
                        <td><?= e(mb_strimwidth($r['desc'], 0, 70, '…')) ?></td>
                        <td class="text-nowrap"><small><?= e($r['ref']) ?></small></td>
                        <td class="text-success"><?= $r['in'] > 0 ? formatMoney($r['in']) : '' ?></td>
                        <td class="text-danger"><?= $r['out'] > 0 ? formatMoney($r['out']) : ($r['kind'] === 'expense' ? '<small class="text-muted">' . formatMoney($r['amount_raw'] ?? 0) . '</small>' : '') ?></td>
                        <td class="fw-bold"><?= formatMoney($r['running']) ?></td>
                        <td><?= $r['status'] ? '<span class="badge bg-' . e($r['status_color']) . '">' . e($r['status']) . '</span>' : '' ?></td>
                        <td class="text-nowrap"><?php if (canEditData($user)): ?><a href="<?= e($r['edit']) ?>" class="btn btn-sm btn-outline-primary py-0"><i class="fa-solid fa-pen"></i></a><?php endif; ?></td>
                    </tr>
                <?php endforeach; ?>
                </tbody>
                <tfoot class="table-light">
                    <tr class="fw-bold">
                        <td colspan="6">جمع سطرهای نمایش‌داده‌شده</td>
                        <td class="text-success"><?= formatMoney($pageIn) ?></td>
                        <td class="text-danger"><?= formatMoney($pageOut) ?></td>
                        <td colspan="3"><?= formatMoney($pageIn - $pageOut) ?></td>
                    </tr>
                </tfoot>
            </table>
        </div>
        <?php if ($pages > 1): ?>
        <div class="card-footer py-2 d-flex justify-content-center gap-1 flex-wrap">
            <?php
            $baseQs = ['id' => (int)$kahta['id'], 'project_id' => $projectId];
            foreach (['q' => $search, 'from' => $from, 'to' => $to, 'kind' => $kind, 'cur' => $curOnly] as $k => $v) {
                if ($v !== '' && $v !== null) { $baseQs[$k] = $v; }
            }
            for ($pg = 1; $pg <= $pages; $pg++):
                $baseQs['page'] = $pg; ?>
                <a href="view.php?<?= http_build_query($baseQs) ?>" class="btn btn-sm <?= $pg === $curPage ? 'btn-primary' : 'btn-outline-secondary' ?>"><?= $pg ?></a>
            <?php endfor; ?>
        </div>
        <?php endif; ?>
    </div>
<?php endforeach; ?>

<?php if (!empty($purchases)): ?>
<!-- خرید مواد از این فروشنده -->
<div class="row g-2 mb-3">
    <?php foreach ($purchaseTotals as $cur => $t): ?>
    <div class="col-lg-3 col-md-4 col-6"><div class="stat-card bg-afn"><div class="stat-label">خرید مواد (<?= e(currencyLabel($cur)) ?>)</div><div class="stat-value"><?= formatMoney($t['total']) ?></div></div></div>
    <div class="col-lg-3 col-md-4 col-6"><div class="stat-card bg-expense"><div class="stat-label">پرداخت‌شده (<?= e(currencyLabel($cur)) ?>)</div><div class="stat-value"><?= formatMoney($t['paid']) ?></div></div></div>
    <div class="col-lg-3 col-md-4 col-6"><div class="stat-card bg-balance"><div class="stat-label">بدهی ما به او (<?= e(currencyLabel($cur)) ?>)</div><div class="stat-value"><?= formatMoney($t['total'] - $t['paid']) ?></div></div></div>
    <?php endforeach; ?>
</div>
<div class="card mb-3">
    <div class="card-header d-flex justify-content-between align-items-center flex-wrap gap-2">
        <span><i class="fa-solid fa-truck-ramp-box"></i> خرید مواد از این فروشنده (<?= count($purchases) ?> بل)</span>
        <a href="../materials/purchases.php?project_id=<?= $projectId ?>&supplier_kahta_id=<?= (int)$kahta['id'] ?>" class="btn btn-sm btn-outline-secondary">مشاهده در بخش خرید مواد</a>
    </div>
    <div class="table-responsive">
        <table class="table table-sm table-hover mb-0 align-middle">
            <thead><tr><th>#</th><th>تاریخ</th><th>شمسی</th><th>ماده</th><th>مقدار</th><th>نرخ</th><th>مبلغ کل</th><th>پرداخت‌شده</th><th>باقی</th><th>بل</th></tr></thead>
            <tbody>
            <?php $runDebt = 0; foreach ($purchases as $i => $pu): $runDebt += (float)$pu['total_amount'] - (float)$pu['paid_amount']; ?>
                <tr>
                    <td><?= $i + 1 ?></td>
                    <td class="text-nowrap"><?= e($pu['purchase_date']) ?></td>
                    <td class="text-nowrap"><?= e($pu['purchase_date_shamsi'] ?: toJalali($pu['purchase_date'])) ?></td>
                    <td><?= e($pu['material_name'] ?? '-') ?></td>
                    <td><?= formatMoney($pu['quantity'], 2) ?> <small class="text-muted"><?= e($pu['unit']) ?></small></td>
                    <td><?= formatMoney($pu['unit_price']) ?></td>
                    <td class="fw-bold"><?= formatMoney($pu['total_amount']) ?></td>
                    <td class="text-success"><?= formatMoney($pu['paid_amount']) ?></td>
                    <td class="text-danger"><?= formatMoney((float)$pu['total_amount'] - (float)$pu['paid_amount']) ?></td>
                    <td><small><?= e($pu['bill_no'] ?: '-') ?></small></td>
                </tr>
            <?php endforeach; ?>
            </tbody>
        </table>
    </div>
</div>
<?php endif; ?>

<?php if (!empty($payrolls)): ?>
<!-- معاشات پرداخت‌شده به این کارمند -->
<div class="card mb-3">
    <div class="card-header d-flex justify-content-between align-items-center flex-wrap gap-2">
        <span><i class="fa-solid fa-sack-dollar"></i> معاشات این کارمند (<?= count($payrolls) ?> ماه)</span>
        <small class="text-muted">معاش «پول در دست» نیست، برای همین در باقیماندهٔ بالا حساب نمی‌شود.</small>
    </div>
    <div class="table-responsive">
        <table class="table table-sm table-hover mb-0 align-middle">
            <thead><tr><th>#</th><th>ماه</th><th>روز حاضر</th><th>معاش ماهوار</th><th>کسرات</th><th>پیش‌پرداخت</th><th>معاش خالص</th><th>واحد</th><th></th></tr></thead>
            <tbody>
            <?php foreach ($payrolls as $i => $pr): ?>
                <tr>
                    <td><?= $i + 1 ?></td>
                    <td class="text-nowrap"><?= e($pr['pay_month']) ?></td>
                    <td><?= (int)$pr['present_days'] ?></td>
                    <td><?= formatMoney($pr['monthly_salary']) ?></td>
                    <td class="text-danger"><?= formatMoney($pr['deductions']) ?></td>
                    <td class="text-danger"><?= formatMoney($pr['advance_amount']) ?></td>
                    <td class="fw-bold text-success"><?= formatMoney($pr['net_salary']) ?></td>
                    <td><?= e(currencyLabel($pr['cur_code'])) ?></td>
                    <td><a href="../payroll/payslip.php?id=<?= (int)$pr['id'] ?>&project_id=<?= $projectId ?>" target="_blank" class="btn btn-sm btn-outline-secondary py-0" title="فیش معاش"><i class="fa-solid fa-print"></i></a></td>
                </tr>
            <?php endforeach; ?>
            </tbody>
        </table>
    </div>
</div>
<?php endif; ?>
<?php include __DIR__ . '/../includes/footer.php'; ?>
