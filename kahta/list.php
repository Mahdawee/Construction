<?php
/**
 * ---------------------------------------------------------------------------
 * کهاته‌ها + بیلانس و صورت‌حساب‌ها (ادغام‌شده در نسخه ۲.۳)
 * ---------------------------------------------------------------------------
 * این صفحه دو کار قبلی را یک‌جا انجام می‌دهد:
 *   ۱) فهرست کهاته‌های پروژه با مشخصات ابتدایی (کد، نوع، نام، تلفن) و وضعیت بیلانس
 *      → با کلیک روی هر سطر، یک پاپ‌آپ باز می‌شود که بیلانس همان کهاته را به تفکیک
 *        هر واحد پولی نشان می‌دهد (چقدر گرفته، چقدر مصرف مستند داده، چقدر نزد اوست).
 *   ۲) بیلانس سایر بخش‌ها (قراردادهای پیمانکاری، تامین‌کنندگان مواد و خود مواد)
 *      → از فیلتر «بخش» انتخاب می‌شوند؛ دقیقاً مثل صفحهٔ قدیمی «بیلانس و صورت‌حساب‌ها».
 */
require_once __DIR__ . '/../config/config.php';
require_once __DIR__ . '/../includes/auth.php';
require_once __DIR__ . '/../includes/schema.php';

$user = requireLogin();
$pdo = getDb();
$projectId = requireCurrentProject($pdo, $user);
$pageTitle = 'کهاته‌ها و بیلانس‌ها';

$search     = trim($_GET['q'] ?? '');
$typeFilter = trim($_GET['type'] ?? '');       // '' | S | M | ... | contract | supplier | material
$curFilter  = trim($_GET['cur'] ?? '');        // '' | AFN | USD
$onlyOpen   = !empty($_GET['open']);
$sort       = $_GET['sort'] ?? 'code';         // code | name | balance

$isOtherSection = in_array($typeFilter, ['contract', 'supplier', 'material'], true);

// واحدهای پولی
$currencies = $pdo->query('SELECT id, code FROM currencies ORDER BY id')->fetchAll();
$curCodes = [];
foreach ($currencies as $c) { $curCodes[(int)$c['id']] = $c['code']; }

$types = $pdo->query('SELECT * FROM kahta_types ORDER BY id')->fetchAll();
$typeNames = [];
foreach ($types as $t) { $typeNames[$t['code']] = $t['name_fa']; }

// ---------------------------------------------------------------- کهاته‌ها
$kahtas = [];
if (!$isOtherSection) {
    $sql = "SELECT k.*, t.name_fa AS type_name, t.code AS type_code,
            COALESCE((SELECT SUM(a.amount) FROM kahta_advances a WHERE a.kahta_account_id = k.id AND a.currency_id = 1),0) AS adv_afn,
            COALESCE((SELECT SUM(a.amount) FROM kahta_advances a WHERE a.kahta_account_id = k.id AND a.currency_id = 2),0) AS adv_usd,
            COALESCE((SELECT SUM(e.amount) FROM expenses e WHERE e.kahta_account_id = k.id AND e.currency_id = 1 AND e.approval_status = 'approved'),0) AS exp_afn,
            COALESCE((SELECT SUM(e.amount) FROM expenses e WHERE e.kahta_account_id = k.id AND e.currency_id = 2 AND e.approval_status = 'approved'),0) AS exp_usd,
            (SELECT COUNT(*) FROM kahta_advances a2 WHERE a2.kahta_account_id = k.id) AS adv_count,
            (SELECT COUNT(*) FROM expenses e2 WHERE e2.kahta_account_id = k.id) AS exp_count
            FROM kahta_accounts k JOIN kahta_types t ON t.id = k.kahta_type_id
            WHERE k.project_id = :pid";
    $params = [':pid' => $projectId];
    if ($typeFilter !== '') { $sql .= " AND t.code = :tc"; $params[':tc'] = $typeFilter; }
    if ($search !== '') {
        $sql .= " AND (k.name LIKE :q OR k.code LIKE :q OR k.phone LIKE :q)";
        $params[':q'] = '%' . $search . '%';
    }
    $sql .= " ORDER BY t.code, k.code";
    $stmt = $pdo->prepare($sql);
    $stmt->execute($params);
    $kahtas = $stmt->fetchAll();

    // فیلتر «فقط باقی‌دارها» و واحد پولی + مرتب‌سازی
    $kahtas = array_values(array_filter($kahtas, static function ($k) use ($onlyOpen, $curFilter, $curCodes) {
        $balAfn = (float)$k['adv_afn'] - (float)$k['exp_afn'];
        $balUsd = (float)$k['adv_usd'] - (float)$k['exp_usd'];
        if ($curFilter === ($curCodes[1] ?? 'AFN') && round($balAfn, 2) == 0.0 && $onlyOpen) { return false; }
        if ($curFilter === ($curCodes[2] ?? 'USD') && round($balUsd, 2) == 0.0 && $onlyOpen) { return false; }
        if ($onlyOpen && $curFilter === '' && round($balAfn, 2) == 0.0 && round($balUsd, 2) == 0.0) { return false; }
        return true;
    }));
    usort($kahtas, static function ($a, $b) use ($sort) {
        if ($sort === 'name') { return strcoll($a['name'], $b['name']); }
        if ($sort === 'balance') {
            $ba = abs(((float)$a['adv_afn'] - (float)$a['exp_afn'])) + abs(((float)$a['adv_usd'] - (float)$a['exp_usd']));
            $bb = abs(((float)$b['adv_afn'] - (float)$b['exp_afn'])) + abs(((float)$b['adv_usd'] - (float)$b['exp_usd']));
            return $bb <=> $ba;
        }
        return strcmp($a['type_code'] . $a['code'], $b['type_code'] . $b['code']);
    });
}

// -------------------------------------------- سایر بخش‌ها (قرارداد/فروشنده/ماده)
$otherRows = [];
if ($isOtherSection) {
    $hasMaterials = schemaTableExists($pdo, 'materials') && schemaTableExists($pdo, 'material_purchases');

    if ($typeFilter === 'contract') {
        $q = "SELECT ct.id, ct.contract_no, ct.title, k.code AS kahta_code, k.name AS kahta_name, s.currency_id,
              SUM(CASE WHEN s.entry_type = 'work' THEN s.amount ELSE 0 END) AS charged,
              SUM(CASE WHEN s.entry_type = 'payment' THEN s.amount ELSE 0 END) AS paid
              FROM contractor_settlements s JOIN contracts ct ON ct.id = s.contract_id
              LEFT JOIN kahta_accounts k ON k.id = ct.kahta_account_id
              WHERE s.project_id = :pid
              GROUP BY ct.id, ct.contract_no, ct.title, k.code, k.name, s.currency_id
              ORDER BY ct.contract_no";
        $st = $pdo->prepare($q); $st->execute([':pid' => $projectId]);
        foreach ($st->fetchAll() as $r) {
            $otherRows[] = [
                'label' => 'قرارداد پیمانکاری',
                'code' => $r['contract_no'] ?: ('#' . $r['id']),
                'name' => ($r['kahta_name'] ? $r['kahta_name'] . ' — ' : '') . $r['title'],
                'extra' => $r['kahta_code'],
                'cur' => $curCodes[(int)$r['currency_id']] ?? '-',
                'charged' => (float)$r['charged'], 'paid' => (float)$r['paid'],
                'charged_label' => 'کارکرد', 'paid_label' => 'تادیه', 'meaning' => 'طلب او',
                'link' => BASE_URL . '/settlements/list.php?project_id=' . $projectId . '&contract_id=' . (int)$r['id'],
            ];
        }
    } elseif ($typeFilter === 'supplier' && $hasMaterials) {
        $q = "SELECT p.supplier_kahta_id, k.code AS kahta_code, k.name AS kahta_name, p.supplier_name, p.currency_id,
              SUM(p.total_amount) AS charged, SUM(p.paid_amount) AS paid
              FROM material_purchases p LEFT JOIN kahta_accounts k ON k.id = p.supplier_kahta_id
              WHERE p.project_id = :pid
              GROUP BY p.supplier_kahta_id, k.code, k.name, p.supplier_name, p.currency_id";
        $st = $pdo->prepare($q); $st->execute([':pid' => $projectId]);
        foreach ($st->fetchAll() as $r) {
            $otherRows[] = [
                'label' => 'تامین‌کننده مواد',
                'code' => $r['kahta_code'] ?: '',
                'name' => $r['kahta_name'] ?: ($r['supplier_name'] ?: 'فروشندهٔ نامشخص'),
                'extra' => '',
                'cur' => $curCodes[(int)$r['currency_id']] ?? '-',
                'charged' => (float)$r['charged'], 'paid' => (float)$r['paid'],
                'charged_label' => 'خرید مواد', 'paid_label' => 'پرداخت', 'meaning' => 'بدهی ما',
                'link' => BASE_URL . '/materials/purchases.php?project_id=' . $projectId . ($r['supplier_kahta_id'] ? '&supplier_kahta_id=' . (int)$r['supplier_kahta_id'] : ''),
            ];
        }
    } elseif ($typeFilter === 'material' && $hasMaterials) {
        $q = "SELECT m.id, m.name, m.unit, p.currency_id, SUM(p.total_amount) AS charged,
              SUM(p.paid_amount) AS paid, SUM(p.quantity) AS qty
              FROM material_purchases p JOIN materials m ON m.id = p.material_id
              WHERE p.project_id = :pid GROUP BY m.id, m.name, m.unit, p.currency_id ORDER BY m.name";
        $st = $pdo->prepare($q); $st->execute([':pid' => $projectId]);
        foreach ($st->fetchAll() as $r) {
            $otherRows[] = [
                'label' => 'ماده ساختمانی', 'code' => '', 'name' => $r['name'],
                'extra' => formatMoney($r['qty'], 2) . ' ' . $r['unit'],
                'cur' => $curCodes[(int)$r['currency_id']] ?? '-',
                'charged' => (float)$r['charged'], 'paid' => (float)$r['paid'],
                'charged_label' => 'خرید', 'paid_label' => 'پرداخت', 'meaning' => 'بدهی ما',
                'link' => BASE_URL . '/materials/view.php?id=' . (int)$r['id'] . '&project_id=' . $projectId,
            ];
        }
    }

    $otherRows = array_values(array_filter($otherRows, static function ($r) use ($search, $curFilter, $onlyOpen) {
        $bal = (float)$r['charged'] - (float)$r['paid'];
        if ($curFilter !== '' && $r['cur'] !== $curFilter) { return false; }
        if ($onlyOpen && round($bal, 2) == 0.0) { return false; }
        if ($search !== '' && mb_strpos(mb_strtolower($r['name'] . ' ' . $r['code'] . ' ' . $r['extra'], 'UTF-8'), mb_strtolower($search, 'UTF-8')) === false) { return false; }
        return true;
    }));
    usort($otherRows, static fn($a, $b) => abs((float)$b['charged'] - (float)$b['paid']) <=> abs((float)$a['charged'] - (float)$a['paid']));
}

// ------------------------------------------------------------------- جمع‌بندی
$sum = ['adv_afn' => 0.0, 'adv_usd' => 0.0, 'exp_afn' => 0.0, 'exp_usd' => 0.0, 'open' => 0];
foreach ($kahtas as $k) {
    $sum['adv_afn'] += (float)$k['adv_afn']; $sum['adv_usd'] += (float)$k['adv_usd'];
    $sum['exp_afn'] += (float)$k['exp_afn']; $sum['exp_usd'] += (float)$k['exp_usd'];
    if (round((float)$k['adv_afn'] - (float)$k['exp_afn'], 2) != 0.0 || round((float)$k['adv_usd'] - (float)$k['exp_usd'], 2) != 0.0) { $sum['open']++; }
}
$otherSum = ['charged' => [], 'paid' => [], 'open' => 0];
foreach ($otherRows as $r) {
    $otherSum['charged'][$r['cur']] = ($otherSum['charged'][$r['cur']] ?? 0) + (float)$r['charged'];
    $otherSum['paid'][$r['cur']]    = ($otherSum['paid'][$r['cur']] ?? 0) + (float)$r['paid'];
    if (round((float)$r['charged'] - (float)$r['paid'], 2) != 0.0) { $otherSum['open']++; }
}

$afn = $curCodes[1] ?? 'AFN';
$usd = $curCodes[2] ?? 'USD';
$hasFilter = $search !== '' || $typeFilter !== '' || $curFilter !== '' || $onlyOpen || $sort !== 'code';

include __DIR__ . '/../includes/header.php';
?>
<div class="card mb-3">
    <div class="card-body py-2">
        <form method="get" class="d-flex gap-2 align-items-end flex-wrap">
            <input type="hidden" name="project_id" value="<?= $projectId ?>">
            <div class="flex-grow-1" style="min-width:200px">
                <label class="form-label mb-1">جستجو (نام، کد، تلفن)</label>
                <input type="text" name="q" class="form-control form-control-sm" placeholder="مثلاً: احمد، S3، 0700..." value="<?= e($search) ?>">
            </div>
            <div>
                <label class="form-label mb-1">بخش</label>
                <select name="type" class="form-select form-select-sm" onchange="this.form.submit()" style="min-width:185px">
                    <option value="">همهٔ کهاته‌ها</option>
                    <?php foreach ($types as $t): ?>
                    <option value="<?= e($t['code']) ?>" <?= $typeFilter === $t['code'] ? 'selected' : '' ?>><?= e($t['code']) ?> - <?= e($t['name_fa']) ?></option>
                    <?php endforeach; ?>
                    <option value="contract" <?= $typeFilter === 'contract' ? 'selected' : '' ?>>— قراردادهای پیمانکاری</option>
                    <option value="supplier" <?= $typeFilter === 'supplier' ? 'selected' : '' ?>>— تامین‌کنندگان مواد</option>
                    <option value="material" <?= $typeFilter === 'material' ? 'selected' : '' ?>>— مواد ساختمانی</option>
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
                    <option value="code" <?= $sort === 'code' ? 'selected' : '' ?>>کد</option>
                    <option value="name" <?= $sort === 'name' ? 'selected' : '' ?>>نام</option>
                    <option value="balance" <?= $sort === 'balance' ? 'selected' : '' ?>>بزرگ‌ترین باقیمانده</option>
                </select>
            </div>
            <div class="form-check form-switch mb-2">
                <input class="form-check-input" type="checkbox" name="open" value="1" id="openOnly" <?= $onlyOpen ? 'checked' : '' ?> onchange="this.form.submit()">
                <label class="form-check-label" for="openOnly">فقط باقی‌دارها</label>
            </div>
            <div class="mb-2 d-flex gap-1">
                <button class="btn btn-sm btn-outline-secondary"><i class="fa-solid fa-magnifying-glass"></i> جستجو</button>
                <?php if ($hasFilter): ?>
                <a href="list.php?project_id=<?= $projectId ?>" class="btn btn-sm btn-outline-secondary">حذف فیلتر</a>
                <?php endif; ?>
            </div>
        </form>
    </div>
</div>

<?php if (!$isOtherSection): ?>
<div class="row g-2 mb-3">
    <div class="col-lg-2 col-md-4 col-6"><div class="stat-card bg-afn"><div class="stat-label">دریافتی (<?= e(currencyLabel($afn)) ?>)</div><div class="stat-value"><?= formatMoney($sum['adv_afn']) ?></div></div></div>
    <div class="col-lg-2 col-md-4 col-6"><div class="stat-card bg-expense"><div class="stat-label">مصرف مستند (<?= e(currencyLabel($afn)) ?>)</div><div class="stat-value"><?= formatMoney($sum['exp_afn']) ?></div></div></div>
    <div class="col-lg-2 col-md-4 col-6"><div class="stat-card bg-balance"><div class="stat-label">باقیمانده (<?= e(currencyLabel($afn)) ?>)</div><div class="stat-value"><?= formatMoney($sum['adv_afn'] - $sum['exp_afn']) ?></div></div></div>
    <div class="col-lg-2 col-md-4 col-6"><div class="stat-card bg-usd"><div class="stat-label">دریافتی (<?= e(currencyLabel($usd)) ?>)</div><div class="stat-value"><?= formatMoney($sum['adv_usd']) ?></div></div></div>
    <div class="col-lg-2 col-md-4 col-6"><div class="stat-card bg-usd"><div class="stat-label">باقیمانده (<?= e(currencyLabel($usd)) ?>)</div><div class="stat-value"><?= formatMoney($sum['adv_usd'] - $sum['exp_usd']) ?></div></div></div>
    <div class="col-lg-2 col-md-4 col-6"><div class="stat-card bg-neutral"><div class="stat-label">حساب‌های باقی‌دار</div><div class="stat-value"><?= (int)$sum['open'] ?> <small class="text-muted">از <?= count($kahtas) ?></small></div></div></div>
</div>

<div class="card">
    <div class="card-header d-flex justify-content-between align-items-center flex-wrap gap-2">
        <span>لیست کهاته‌ها (<?= count($kahtas) ?>) <small class="text-muted">— روی هر سطر کلیک کنید تا بیلانس آن را ببینید</small></span>
        <div class="d-flex gap-2">
            <?php if (canEditData($user)): ?>
            <a href="../advances/form.php?project_id=<?= $projectId ?>" class="btn btn-sm btn-outline-success"><i class="fa-solid fa-hand-holding-dollar"></i> پیش‌پرداخت جدید</a>
            <a href="form.php?project_id=<?= $projectId ?>" class="btn btn-sm btn-primary"><i class="fa-solid fa-plus"></i> کهاته جدید</a>
            <?php endif; ?>
        </div>
    </div>
    <div class="table-responsive">
        <table class="table table-hover mb-0 align-middle">
            <thead><tr>
                <th>کد</th><th>نوع</th><th>نام</th><th>تلفن</th>
                <th>باقیمانده (<?= e(currencyLabel($afn)) ?>)</th>
                <th>باقیمانده (<?= e(currencyLabel($usd)) ?>)</th>
                <th>وضعیت</th><th>عملیات</th>
            </tr></thead>
            <tbody>
            <?php if (empty($kahtas)): ?>
                <tr><td colspan="8" class="text-center text-muted py-3">کهاته‌ای با این فیلتر پیدا نشد</td></tr>
            <?php endif; ?>
            <?php foreach ($kahtas as $k):
                $balAfn = (float)$k['adv_afn'] - (float)$k['exp_afn'];
                $balUsd = (float)$k['adv_usd'] - (float)$k['exp_usd'];
                $open = round($balAfn, 2) != 0.0 || round($balUsd, 2) != 0.0;
            ?>
                <tr class="kahta-row" style="cursor:pointer"
                    data-id="<?= (int)$k['id'] ?>"
                    data-code="<?= e($k['code']) ?>"
                    data-name="<?= e($k['name']) ?>"
                    data-type="<?= e($k['type_name']) ?>"
                    data-phone="<?= e($k['phone'] ?? '') ?>"
                    data-notes="<?= e($k['notes'] ?? '') ?>"
                    data-adv-afn="<?= formatMoney($k['adv_afn']) ?>"
                    data-exp-afn="<?= formatMoney($k['exp_afn']) ?>"
                    data-bal-afn="<?= formatMoney($balAfn) ?>"
                    data-adv-usd="<?= formatMoney($k['adv_usd']) ?>"
                    data-exp-usd="<?= formatMoney($k['exp_usd']) ?>"
                    data-bal-usd="<?= formatMoney($balUsd) ?>"
                    data-counts="<?= (int)$k['adv_count'] ?> پیش‌پرداخت، <?= (int)$k['exp_count'] ?> مصرف"
                    data-url="view.php?id=<?= (int)$k['id'] ?>&project_id=<?= $projectId ?>">
                    <td><span class="badge bg-dark"><?= e($k['code']) ?></span></td>
                    <td><span class="badge bg-secondary"><?= e($k['type_name']) ?></span></td>
                    <td class="fw-semibold"><?= e($k['name']) ?></td>
                    <td><?= e($k['phone']) ?: '-' ?></td>
                    <td class="fw-bold <?= round($balAfn, 2) != 0.0 ? 'text-danger' : 'text-muted' ?>"><?= formatMoney($balAfn) ?></td>
                    <td class="fw-bold <?= round($balUsd, 2) != 0.0 ? 'text-danger' : 'text-muted' ?>"><?= formatMoney($balUsd) ?></td>
                    <td><?= $open ? '<span class="badge bg-danger">باقی‌دار</span>' : '<span class="badge bg-success">تسویه</span>' ?></td>
                    <td class="text-nowrap" onclick="event.stopPropagation()">
                        <a href="view.php?id=<?= (int)$k['id'] ?>&project_id=<?= $projectId ?>" class="btn btn-sm btn-outline-info" title="صورت‌حساب کامل"><i class="fa-solid fa-list"></i></a>
                        <?php if (canEditData($user)): ?>
                        <a href="form.php?id=<?= (int)$k['id'] ?>&project_id=<?= $projectId ?>" class="btn btn-sm btn-outline-primary" title="ویرایش"><i class="fa-solid fa-pen"></i></a>
                        <?php endif; ?>
                        <?php if (canDeleteData($user)): ?>
                        <form action="delete.php" method="post" class="d-inline">
                            <input type="hidden" name="csrf_token" value="<?= e(csrfToken()) ?>">
                            <input type="hidden" name="id" value="<?= (int)$k['id'] ?>">
                            <button type="submit" class="btn btn-sm btn-outline-danger" data-confirm="آیا از حذف این کهاته مطمئن هستید؟"><i class="fa-solid fa-trash"></i></button>
                        </form>
                        <?php endif; ?>
                    </td>
                </tr>
            <?php endforeach; ?>
            </tbody>
        </table>
    </div>
</div>

<!-- پاپ‌آپ بیلانس کهاته -->
<div class="modal fade" id="kahtaBalanceModal" tabindex="-1" aria-hidden="true">
  <div class="modal-dialog modal-dialog-centered">
    <div class="modal-content">
      <div class="modal-header py-2">
        <h6 class="modal-title mb-0"><i class="fa-solid fa-scale-balanced"></i> بیلانس کهاته</h6>
        <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="بستن"></button>
      </div>
      <div class="modal-body">
        <div class="d-flex align-items-center gap-2 mb-2 flex-wrap">
            <span class="badge bg-dark" id="kbCode"></span>
            <span class="badge bg-secondary" id="kbType"></span>
            <strong id="kbName"></strong>
            <span class="text-muted small" id="kbPhone"></span>
        </div>
        <div class="table-responsive">
        <table class="table table-sm table-bordered align-middle mb-2">
            <thead><tr><th>واحد پولی</th><th>دریافت‌کرده</th><th>مصرف مستند</th><th>باقیمانده نزد او</th></tr></thead>
            <tbody>
                <tr><td><?= e(currencyLabel($afn)) ?></td><td id="kbAdvAfn"></td><td id="kbExpAfn"></td><td class="fw-bold" id="kbBalAfn"></td></tr>
                <tr><td><?= e(currencyLabel($usd)) ?></td><td id="kbAdvUsd"></td><td id="kbExpUsd"></td><td class="fw-bold" id="kbBalUsd"></td></tr>
            </tbody>
        </table>
        </div>
        <div class="small text-muted" id="kbCounts"></div>
        <div class="small text-muted mt-1" id="kbNotes"></div>
      </div>
      <div class="modal-footer py-2">
        <a href="#" class="btn btn-sm btn-primary" id="kbOpen"><i class="fa-solid fa-list"></i> صورت‌حساب کامل</a>
        <button type="button" class="btn btn-sm btn-outline-secondary" data-bs-dismiss="modal">بستن</button>
      </div>
    </div>
  </div>
</div>
<script>
document.addEventListener('click', function (ev) {
    var tr = ev.target.closest('.kahta-row');
    if (!tr) return;
    var d = tr.dataset, g = function (id) { return document.getElementById(id); };
    g('kbCode').textContent = d.code;  g('kbType').textContent = d.type;
    g('kbName').textContent = d.name;  g('kbPhone').textContent = d.phone || '';
    g('kbAdvAfn').textContent = d.advAfn; g('kbExpAfn').textContent = d.expAfn; g('kbBalAfn').textContent = d.balAfn;
    g('kbAdvUsd').textContent = d.advUsd; g('kbExpUsd').textContent = d.expUsd; g('kbBalUsd').textContent = d.balUsd;
    g('kbCounts').textContent = d.counts;
    g('kbNotes').textContent = d.notes || '';
    g('kbOpen').setAttribute('href', d.url);
    new bootstrap.Modal(g('kahtaBalanceModal')).show();
});
</script>

<?php else: ?>
<div class="row g-2 mb-3">
    <?php foreach ($otherSum['charged'] as $cur => $val): ?>
    <div class="col-lg-3 col-6"><div class="stat-card bg-afn"><div class="stat-label"><?= e($otherRows[0]['charged_label'] ?? 'اضافه‌شده') ?> (<?= e(currencyLabel($cur)) ?>)</div><div class="stat-value"><?= formatMoney($val) ?></div></div></div>
    <div class="col-lg-3 col-6"><div class="stat-card bg-expense"><div class="stat-label">پرداخت‌شده (<?= e(currencyLabel($cur)) ?>)</div><div class="stat-value"><?= formatMoney($otherSum['paid'][$cur] ?? 0) ?></div></div></div>
    <div class="col-lg-3 col-6"><div class="stat-card bg-balance"><div class="stat-label">باقیمانده (<?= e(currencyLabel($cur)) ?>)</div><div class="stat-value"><?= formatMoney($val - ($otherSum['paid'][$cur] ?? 0)) ?></div></div></div>
    <?php endforeach; ?>
    <div class="col-lg-3 col-6"><div class="stat-card bg-neutral"><div class="stat-label">حساب‌های باقی‌دار</div><div class="stat-value"><?= (int)$otherSum['open'] ?> <small class="text-muted">از <?= count($otherRows) ?></small></div></div></div>
</div>

<div class="card">
    <div class="card-header">بیلانس بخش: <strong><?= e($otherRows[0]['label'] ?? ($typeFilter === 'contract' ? 'قراردادهای پیمانکاری' : ($typeFilter === 'supplier' ? 'تامین‌کنندگان مواد' : 'مواد ساختمانی'))) ?></strong> (<?= count($otherRows) ?> حساب)</div>
    <div class="table-responsive">
        <table class="table table-hover mb-0 align-middle">
            <thead><tr><th>#</th><th>کد</th><th>نام</th><th>واحد پولی</th><th>اضافه‌شده</th><th>پرداخت/تسویه</th><th>باقیمانده</th><th>وضعیت</th><th>مشاهده</th></tr></thead>
            <tbody>
            <?php if (empty($otherRows)): ?>
                <tr><td colspan="9" class="text-center text-muted py-3">در این بخش حسابی پیدا نشد</td></tr>
            <?php endif; ?>
            <?php foreach ($otherRows as $i => $r): $bal = (float)$r['charged'] - (float)$r['paid']; ?>
                <tr>
                    <td><?= $i + 1 ?></td>
                    <td><?= $r['code'] !== '' ? '<span class="badge bg-dark">' . e($r['code']) . '</span>' : '-' ?></td>
                    <td><?= e($r['name']) ?><?php if (!empty($r['extra'])): ?><div><small class="text-muted"><?= e($r['extra']) ?></small></div><?php endif; ?></td>
                    <td><?= e(currencyLabel($r['cur'])) ?></td>
                    <td><?= formatMoney($r['charged']) ?><div><small class="text-muted"><?= e($r['charged_label']) ?></small></div></td>
                    <td class="text-success"><?= formatMoney($r['paid']) ?><div><small class="text-muted"><?= e($r['paid_label']) ?></small></div></td>
                    <td class="fw-bold <?= round($bal, 2) != 0.0 ? 'text-danger' : '' ?>"><?= formatMoney($bal) ?><?php if (round($bal, 2) != 0.0): ?><div><small class="text-muted"><?= e($r['meaning']) ?></small></div><?php endif; ?></td>
                    <td><?= round($bal, 2) != 0.0 ? '<span class="badge bg-danger">باقی‌دار</span>' : '<span class="badge bg-success">تسویه</span>' ?></td>
                    <td><a href="<?= e($r['link']) ?>" class="btn btn-sm btn-outline-primary"><i class="fa-solid fa-arrow-left"></i> مشاهده</a></td>
                </tr>
            <?php endforeach; ?>
            </tbody>
        </table>
    </div>
</div>
<?php endif; ?>

<div class="card mt-3">
    <div class="card-body py-2">
        <ul class="mb-0 small text-muted">
            <li><strong>کهاته‌ها:</strong> دریافتی = پیش‌پرداخت‌های داده‌شده، مصرف مستند = مصارف <em>تائیدشده</em> به نام او، باقیمانده = پولی که هنوز نزد اوست.</li>
            <li><strong>قراردادها:</strong> کارکرد − تادیه = طلب پیمانکار از ما &nbsp;|&nbsp; <strong>تامین‌کنندگان و مواد:</strong> خرید − پرداخت = بدهی ما.</li>
        </ul>
    </div>
</div>
<?php include __DIR__ . '/../includes/footer.php'; ?>
