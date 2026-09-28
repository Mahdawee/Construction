<?php
/**
 * ---------------------------------------------------------------------------
 * بیلانس و صورت‌حساب‌ها (جستجو و فیلتر در همهٔ بخش‌ها)
 * ---------------------------------------------------------------------------
 * این صفحه حساب همهٔ طرف‌های پروژه را در یک جدول جمع می‌کند تا با یک جستجو یا فیلتر
 * بفهمید «چقدر اضافه شده، چقدر پول داده شده و آیا باقی‌دار است یا نه»:
 *
 *   ۱) کهاته‌ها (پرسونل، ماشینری، بخش‌های داخلی، قراردادی‌ها، فروشنده‌ها، مشتریان)
 *      اضافه‌شده = پیش‌پرداخت‌های داده‌شده  |  تسویه = مصارف تائیدشده به نام او
 *      باقیمانده = پولی که هنوز نزد اوست
 *   ۲) قراردادهای پیمانکاری (تسویه قراردادی‌ها)
 *      اضافه‌شده = کارکرد  |  تسویه = تادیه  |  باقیمانده = طلب پیمانکار از ما
 *   ۳) تامین‌کنندگان مواد ساختمانی و خودِ مواد
 *      اضافه‌شده = ارزش خرید  |  تسویه = پرداخت‌شده  |  باقیمانده = بدهی ما به فروشنده
 */
require_once __DIR__ . '/../config/config.php';
require_once __DIR__ . '/../includes/auth.php';

$user = requireLogin();
$pdo = getDb();
$projectId = requireCurrentProject($pdo, $user);
require_once __DIR__ . '/../includes/schema.php';
schemaRequireTables($pdo, ['materials', 'material_purchases'], 'migrate_v2_2_materials.sql', 'بیلانس و صورت‌حساب‌ها');
$pageTitle = 'بیلانس و صورت‌حساب‌ها';

$search   = trim($_GET['q'] ?? '');
$typeFilter = trim($_GET['type'] ?? '');          // '' | kahta:S | contract | supplier | material
$curFilter  = trim($_GET['cur'] ?? '');           // '' | AFN | USD
$onlyOpen = !empty($_GET['open']);
$sort     = $_GET['sort'] ?? 'balance';           // balance | name | type

// کد واحدهای پولی
$curCodes = [];
foreach ($pdo->query('SELECT id, code FROM currencies ORDER BY id')->fetchAll() as $c) {
    $curCodes[(int)$c['id']] = $c['code'];
}
$afn = $curCodes[1] ?? 'AFN';
$usd = $curCodes[2] ?? 'USD';

$rows = [];

/** افزودن یک سطر بیلانس (سطرهای کاملاً صفر نادیده گرفته می‌شوند مگر اینکه خواسته شود) */
$addRow = static function (array $row) use (&$rows) {
    $row['balance'] = round((float)$row['charged'] - (float)$row['paid'], 2);
    $rows[] = $row;
};

// ---------------------------------------------------------------- ۱) کهاته‌ها
$kahtaSql = "SELECT k.id, k.code, k.name, k.phone, t.code AS type_code, t.name_fa AS type_name,
    COALESCE((SELECT SUM(a.amount) FROM kahta_advances a WHERE a.kahta_account_id = k.id AND a.currency_id = 1),0) AS adv_afn,
    COALESCE((SELECT SUM(a.amount) FROM kahta_advances a WHERE a.kahta_account_id = k.id AND a.currency_id = 2),0) AS adv_usd,
    COALESCE((SELECT SUM(e.amount) FROM expenses e WHERE e.kahta_account_id = k.id AND e.currency_id = 1 AND e.approval_status = 'approved'),0) AS exp_afn,
    COALESCE((SELECT SUM(e.amount) FROM expenses e WHERE e.kahta_account_id = k.id AND e.currency_id = 2 AND e.approval_status = 'approved'),0) AS exp_usd
    FROM kahta_accounts k JOIN kahta_types t ON t.id = k.kahta_type_id
    WHERE k.project_id = :pid ORDER BY t.code, k.code";
$kStmt = $pdo->prepare($kahtaSql);
$kStmt->execute([':pid' => $projectId]);
foreach ($kStmt->fetchAll() as $k) {
    $pairs = [
        [$afn, (float)$k['adv_afn'], (float)$k['exp_afn']],
        [$usd, (float)$k['adv_usd'], (float)$k['exp_usd']],
    ];
    $any = false;
    foreach ($pairs as [$code, $charged, $paid]) {
        if ($charged == 0.0 && $paid == 0.0) { continue; }
        $any = true;
        $addRow([
            'group' => 'kahta', 'type_key' => 'kahta:' . $k['type_code'], 'type_label' => $k['type_name'],
            'code' => $k['code'], 'name' => $k['name'], 'extra' => $k['phone'],
            'cur' => $code, 'charged' => $charged, 'paid' => $paid,
            'charged_label' => 'پیش‌پرداخت', 'paid_label' => 'مصرف مستند',
            'meaning' => 'نزد او',
            'link' => BASE_URL . '/kahta/view.php?id=' . (int)$k['id'] . '&project_id=' . $projectId,
        ]);
    }
    if (!$any) {   // کهاتهٔ بدون گردش هم دیده شود (برای جستجو)
        $addRow([
            'group' => 'kahta', 'type_key' => 'kahta:' . $k['type_code'], 'type_label' => $k['type_name'],
            'code' => $k['code'], 'name' => $k['name'], 'extra' => $k['phone'],
            'cur' => $afn, 'charged' => 0, 'paid' => 0,
            'charged_label' => 'پیش‌پرداخت', 'paid_label' => 'مصرف مستند',
            'meaning' => 'نزد او',
            'link' => BASE_URL . '/kahta/view.php?id=' . (int)$k['id'] . '&project_id=' . $projectId,
        ]);
    }
}

// -------------------------------------------------- ۲) قراردادهای پیمانکاری
$ctSql = "SELECT ct.id, ct.contract_no, ct.title, k.code AS kahta_code, k.name AS kahta_name, s.currency_id,
    SUM(CASE WHEN s.entry_type = 'work' THEN s.amount ELSE 0 END) AS work_total,
    SUM(CASE WHEN s.entry_type = 'payment' THEN s.amount ELSE 0 END) AS pay_total
    FROM contractor_settlements s
    JOIN contracts ct ON ct.id = s.contract_id
    LEFT JOIN kahta_accounts k ON k.id = ct.kahta_account_id
    WHERE s.project_id = :pid
    GROUP BY ct.id, ct.contract_no, ct.title, k.code, k.name, s.currency_id
    ORDER BY ct.contract_no, ct.title";
$cStmt = $pdo->prepare($ctSql);
$cStmt->execute([':pid' => $projectId]);
foreach ($cStmt->fetchAll() as $c) {
    $addRow([
        'group' => 'contract', 'type_key' => 'contract', 'type_label' => 'قرارداد پیمانکاری',
        'code' => $c['contract_no'] ?: ('#' . $c['id']),
        'name' => ($c['kahta_name'] ? $c['kahta_name'] . ' — ' : '') . $c['title'],
        'extra' => $c['kahta_code'],
        'cur' => $curCodes[(int)$c['currency_id']] ?? '-',
        'charged' => (float)$c['work_total'], 'paid' => (float)$c['pay_total'],
        'charged_label' => 'کارکرد', 'paid_label' => 'تادیه',
        'meaning' => 'طلب او',
        'link' => BASE_URL . '/settlements/statement.php?contract_id=' . (int)$c['id'] . '&project_id=' . $projectId,
    ]);
}

// ------------------------------------------- ۳) تامین‌کنندگان مواد ساختمانی
$supSql = "SELECT p.supplier_kahta_id, k.code AS kahta_code, k.name AS kahta_name, p.supplier_name, p.currency_id,
    SUM(p.total_amount) AS buy_total, SUM(p.paid_amount) AS paid_total
    FROM material_purchases p
    LEFT JOIN kahta_accounts k ON k.id = p.supplier_kahta_id
    WHERE p.project_id = :pid
    GROUP BY p.supplier_kahta_id, k.code, k.name, p.supplier_name, p.currency_id";
$sStmt = $pdo->prepare($supSql);
$sStmt->execute([':pid' => $projectId]);
foreach ($sStmt->fetchAll() as $s) {
    $name = $s['kahta_name'] ?: ($s['supplier_name'] ?: 'فروشندهٔ نامشخص');
    $link = $s['supplier_kahta_id']
        ? BASE_URL . '/materials/purchases.php?project_id=' . $projectId . '&supplier_kahta_id=' . (int)$s['supplier_kahta_id']
        : BASE_URL . '/materials/purchases.php?project_id=' . $projectId;
    $addRow([
        'group' => 'supplier', 'type_key' => 'supplier', 'type_label' => 'تامین‌کننده مواد',
        'code' => $s['kahta_code'] ?: '', 'name' => $name, 'extra' => '',
        'cur' => $curCodes[(int)$s['currency_id']] ?? '-',
        'charged' => (float)$s['buy_total'], 'paid' => (float)$s['paid_total'],
        'charged_label' => 'خرید مواد', 'paid_label' => 'پرداخت',
        'meaning' => 'بدهی ما',
        'link' => $link,
    ]);
}

// --------------------------------------------- ۴) مواد ساختمانی (به تفکیک ماده)
// این سطرها با سطرهای «تامین‌کننده» هم‌پوشانی دارند، بنابراین فقط وقتی نمایش داده
// می‌شوند که کاربر همین نوع را فیلتر کرده باشد (تا مجموع‌ها دوبار حساب نشوند).
if ($typeFilter === 'material') {
    $mSql = "SELECT m.id, m.name, m.unit, p.currency_id,
        SUM(p.total_amount) AS buy_total, SUM(p.paid_amount) AS paid_total, SUM(p.quantity) AS qty
        FROM material_purchases p JOIN materials m ON m.id = p.material_id
        WHERE p.project_id = :pid
        GROUP BY m.id, m.name, m.unit, p.currency_id
        ORDER BY m.name";
    $mStmt = $pdo->prepare($mSql);
    $mStmt->execute([':pid' => $projectId]);
    foreach ($mStmt->fetchAll() as $m) {
        $addRow([
            'group' => 'material', 'type_key' => 'material', 'type_label' => 'ماده ساختمانی',
            'code' => '', 'name' => $m['name'],
            'extra' => formatMoney($m['qty'], 2) . ' ' . $m['unit'],
            'cur' => $curCodes[(int)$m['currency_id']] ?? '-',
            'charged' => (float)$m['buy_total'], 'paid' => (float)$m['paid_total'],
            'charged_label' => 'خرید', 'paid_label' => 'پرداخت',
            'meaning' => 'بدهی ما',
            'link' => BASE_URL . '/materials/view.php?id=' . (int)$m['id'] . '&project_id=' . $projectId,
        ]);
    }
}

// ------------------------------------------------------------ فیلتر و مرتب‌سازی
$filtered = array_filter($rows, static function ($r) use ($search, $typeFilter, $curFilter, $onlyOpen) {
    if ($typeFilter !== '' && $r['type_key'] !== $typeFilter) { return false; }
    if ($typeFilter === '' && $r['group'] === 'material') { return false; }
    if ($curFilter !== '' && $r['cur'] !== $curFilter) { return false; }
    if ($onlyOpen && round((float)$r['balance'], 2) == 0.0) { return false; }
    if ($search !== '') {
        $hay = mb_strtolower($r['name'] . ' ' . $r['code'] . ' ' . $r['extra'] . ' ' . $r['type_label'], 'UTF-8');
        if (mb_strpos($hay, mb_strtolower($search, 'UTF-8')) === false) { return false; }
    }
    return true;
});
$filtered = array_values($filtered);

usort($filtered, static function ($a, $b) use ($sort) {
    if ($sort === 'name') { return strcoll($a['name'], $b['name']); }
    if ($sort === 'type') { return strcmp($a['type_key'], $b['type_key']) ?: strcoll($a['name'], $b['name']); }
    return abs((float)$b['balance']) <=> abs((float)$a['balance']);
});

// جمع‌بندی سطرهای نمایش‌داده‌شده
$summary = [];
foreach ($filtered as $r) {
    $cur = $r['cur'];
    if (!isset($summary[$cur])) { $summary[$cur] = ['charged' => 0.0, 'paid' => 0.0, 'balance' => 0.0, 'open' => 0]; }
    $summary[$cur]['charged'] += (float)$r['charged'];
    $summary[$cur]['paid']    += (float)$r['paid'];
    $summary[$cur]['balance'] += (float)$r['balance'];
    if (round((float)$r['balance'], 2) != 0.0) { $summary[$cur]['open']++; }
}

// گزینه‌های فیلتر نوع
$kahtaTypes = $pdo->query('SELECT code, name_fa FROM kahta_types ORDER BY id')->fetchAll();

include __DIR__ . '/../includes/header.php';
?>
<div class="card mb-3">
    <div class="card-body py-2">
        <form method="get" class="d-flex gap-2 align-items-end flex-wrap">
            <input type="hidden" name="project_id" value="<?= $projectId ?>">
            <div class="flex-grow-1" style="min-width:210px">
                <label class="form-label mb-1">جستجو (نام، کد، تلفن)</label>
                <input type="text" name="q" class="form-control form-control-sm" placeholder="مثلاً: احمد، S3، سمنت ..." value="<?= e($search) ?>">
            </div>
            <div>
                <label class="form-label mb-1">بخش</label>
                <select name="type" class="form-select form-select-sm" onchange="this.form.submit()" style="min-width:180px">
                    <option value="">همه بخش‌ها</option>
                    <?php foreach ($kahtaTypes as $t): ?>
                    <option value="kahta:<?= e($t['code']) ?>" <?= $typeFilter === 'kahta:' . $t['code'] ? 'selected' : '' ?>>کهاته - <?= e($t['name_fa']) ?></option>
                    <?php endforeach; ?>
                    <option value="contract" <?= $typeFilter === 'contract' ? 'selected' : '' ?>>قراردادهای پیمانکاری</option>
                    <option value="supplier" <?= $typeFilter === 'supplier' ? 'selected' : '' ?>>تامین‌کنندگان مواد</option>
                    <option value="material" <?= $typeFilter === 'material' ? 'selected' : '' ?>>مواد ساختمانی</option>
                </select>
            </div>
            <div>
                <label class="form-label mb-1">واحد پولی</label>
                <select name="cur" class="form-select form-select-sm" onchange="this.form.submit()">
                    <option value="">همه</option>
                    <?php foreach ($curCodes as $code): ?>
                    <option value="<?= e($code) ?>" <?= $curFilter === $code ? 'selected' : '' ?>><?= e(currencyLabel($code)) ?></option>
                    <?php endforeach; ?>
                </select>
            </div>
            <div>
                <label class="form-label mb-1">ترتیب</label>
                <select name="sort" class="form-select form-select-sm" onchange="this.form.submit()">
                    <option value="balance" <?= $sort === 'balance' ? 'selected' : '' ?>>بزرگ‌ترین باقیمانده</option>
                    <option value="name" <?= $sort === 'name' ? 'selected' : '' ?>>نام</option>
                    <option value="type" <?= $sort === 'type' ? 'selected' : '' ?>>بخش</option>
                </select>
            </div>
            <div class="form-check form-switch mb-2">
                <input class="form-check-input" type="checkbox" name="open" value="1" id="openOnly" <?= $onlyOpen ? 'checked' : '' ?> onchange="this.form.submit()">
                <label class="form-check-label" for="openOnly">فقط باقی‌دارها</label>
            </div>
            <div class="mb-2 d-flex gap-1">
                <button class="btn btn-sm btn-outline-secondary"><i class="fa-solid fa-magnifying-glass"></i> جستجو</button>
                <?php if ($search !== '' || $typeFilter !== '' || $curFilter !== '' || $onlyOpen || $sort !== 'balance'): ?>
                <a href="list.php?project_id=<?= $projectId ?>" class="btn btn-sm btn-outline-secondary">حذف فیلتر</a>
                <?php endif; ?>
            </div>
        </form>
    </div>
</div>

<div class="row g-2 mb-3">
    <?php foreach ($summary as $cur => $s): ?>
    <div class="col-md-3 col-6"><div class="stat-card py-2"><div class="stat-label">مجموع اضافه‌شده (<?= e(currencyLabel($cur)) ?>)</div><div class="stat-value"><?= formatMoney($s['charged']) ?></div></div></div>
    <div class="col-md-3 col-6"><div class="stat-card bg-expense py-2"><div class="stat-label">مجموع پرداخت/تسویه (<?= e(currencyLabel($cur)) ?>)</div><div class="stat-value"><?= formatMoney($s['paid']) ?></div></div></div>
    <div class="col-md-3 col-6"><div class="stat-card bg-usd py-2"><div class="stat-label">مجموع باقیمانده (<?= e(currencyLabel($cur)) ?>)</div><div class="stat-value fw-bold"><?= formatMoney($s['balance']) ?></div></div></div>
    <div class="col-md-3 col-6"><div class="stat-card py-2"><div class="stat-label">تعداد باقی‌دار (<?= e(currencyLabel($cur)) ?>)</div><div class="stat-value"><?= (int)$s['open'] ?></div></div></div>
    <?php endforeach; ?>
</div>

<div class="card">
    <div class="card-header d-flex justify-content-between align-items-center flex-wrap gap-2">
        <span>نتیجه: <?= count($filtered) ?> حساب</span>
        <small class="text-muted">«اضافه‌شده» یعنی آنچه به حساب طرف اضافه شده و «پرداخت/تسویه» یعنی آنچه تسویه شده است.</small>
    </div>
    <div class="table-responsive">
        <table class="table table-hover mb-0 align-middle">
            <thead><tr>
                <th>#</th><th>بخش</th><th>کد</th><th>نام</th><th>واحد پولی</th>
                <th>اضافه‌شده</th><th>پرداخت/تسویه</th><th>باقیمانده</th><th>وضعیت</th><th>صورت‌حساب</th>
            </tr></thead>
            <tbody>
            <?php if (empty($filtered)): ?>
                <tr><td colspan="10" class="text-center text-muted py-3">هیچ حسابی با این فیلتر پیدا نشد</td></tr>
            <?php endif; ?>
            <?php foreach ($filtered as $i => $r): $bal = (float)$r['balance']; ?>
                <tr>
                    <td><?= $i + 1 ?></td>
                    <td><span class="badge bg-secondary"><?= e($r['type_label']) ?></span></td>
                    <td><?= $r['code'] !== '' ? '<span class="badge bg-dark">' . e($r['code']) . '</span>' : '-' ?></td>
                    <td>
                        <?= e($r['name']) ?>
                        <?php if (!empty($r['extra'])): ?><div><small class="text-muted"><?= e($r['extra']) ?></small></div><?php endif; ?>
                    </td>
                    <td><?= e(currencyLabel($r['cur'])) ?></td>
                    <td><?= formatMoney($r['charged']) ?><div><small class="text-muted"><?= e($r['charged_label']) ?></small></div></td>
                    <td class="text-success"><?= formatMoney($r['paid']) ?><div><small class="text-muted"><?= e($r['paid_label']) ?></small></div></td>
                    <td class="fw-bold <?= round($bal, 2) != 0.0 ? 'text-danger' : '' ?>">
                        <?= formatMoney($bal) ?>
                        <?php if (round($bal, 2) != 0.0): ?><div><small class="text-muted"><?= e($r['meaning']) ?></small></div><?php endif; ?>
                    </td>
                    <td>
                        <?= round($bal, 2) != 0.0
                            ? '<span class="badge bg-danger">باقی‌دار</span>'
                            : '<span class="badge bg-success">تسویه</span>' ?>
                    </td>
                    <td><a href="<?= e($r['link']) ?>" class="btn btn-sm btn-outline-primary"><i class="fa-solid fa-arrow-left"></i> مشاهده</a></td>
                </tr>
            <?php endforeach; ?>
            </tbody>
        </table>
    </div>
</div>

<div class="card mt-3">
    <div class="card-header">راهنمای محاسبه بیلانس</div>
    <div class="card-body py-2">
        <ul class="mb-0 small text-muted">
            <li><strong>کهاته‌ها:</strong> اضافه‌شده = پیش‌پرداخت‌های داده‌شده به او، تسویه = مصارف <em>تائیدشدهٔ</em> ثبت‌شده به نامش، باقیمانده = پولی که هنوز نزد اوست.</li>
            <li><strong>قراردادهای پیمانکاری:</strong> اضافه‌شده = کارکرد، تسویه = تادیه، باقیمانده = طلب پیمانکار از ما.</li>
            <li><strong>تامین‌کنندگان مواد و مواد ساختمانی:</strong> اضافه‌شده = ارزش خرید، تسویه = پرداخت‌شده، باقیمانده = بدهی ما به فروشنده.</li>
        </ul>
    </div>
</div>
<?php include __DIR__ . '/../includes/footer.php'; ?>
