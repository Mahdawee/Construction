<?php
/**
 * ---------------------------------------------------------------------------
 * حساب صرافی — بیلانس پروژه با شرکت صرافی (نسخه ۲.۳)
 * ---------------------------------------------------------------------------
 * صرافی «بانکِ» پروژه است. سه نوع گردش با صرافی داریم:
 *
 *   ۱) پولی که پروژه از صرافی می‌گیرد            → «رسیدات پول»  (از حساب صرافی کم می‌شود)
 *   ۲) پولی که پروژه به صرافی تسلیم می‌کند        → «عواید تسلیم به صرافی» (به حساب اضافه می‌شود)
 *   ۳) پول صورت‌حساب‌های (انوایس) دولت/کارفرما     → وقتی وصول شد به حساب صرافی اضافه می‌شود
 *
 *   بیلانس (برای هر واحد پولی جداگانه) =
 *        (تسلیمی به صرافی + وصولی انوایس‌ها) − (رسیدات گرفته‌شده از صرافی)
 *
 *   مثبت  → پول ما نزد صرافی باقی است.
 *   منفی  → ما بیشتر از صرافی گرفته‌ایم (به صرافی بدهکاریم / باید جبران شود).
 */
require_once __DIR__ . '/../config/config.php';
require_once __DIR__ . '/../includes/auth.php';
require_once __DIR__ . '/../includes/schema.php';

$user = requireLogin();
$pdo = getDb();
$projectId = requireCurrentProject($pdo, $user);
schemaRequireSchema($pdo, ['project_invoices'], ['revenue_to_sarafi' => ['sarafi_company_id'], 'money_receipts' => ['sarafi_company_id']], 'migrate_v2_3_sarafi.sql', 'حساب صرافی');
$pageTitle = 'حساب صرافی';

$from   = sanitizeDate($_GET['from'] ?? null);
$to     = sanitizeDate($_GET['to'] ?? null);
$search = trim($_GET['q'] ?? '');
$kind   = $_GET['kind'] ?? '';          // '' | receipt | revenue | invoice
$curOnly = trim($_GET['cur'] ?? '');

$curCodes = [];
foreach ($pdo->query('SELECT id, code FROM currencies ORDER BY id')->fetchAll() as $c) {
    $curCodes[(int)$c['id']] = $c['code'];
}

// صرافی طرف‌حساب این پروژه
$sf = $pdo->prepare("SELECT s.* FROM projects p LEFT JOIN sarafi_companies s ON s.id = p.sarafi_company_id WHERE p.id = :pid");
$sf->execute([':pid' => $projectId]);
$sarafi = $sf->fetch();

// ------------------------------------------------------------------ گردش‌ها
$rows = [];

// ۱) رسیدات: پول از صرافی به پروژه (خروج از حساب صرافی)
$q = $pdo->prepare("SELECT r.id, r.receipt_date AS dt, r.receipt_no, r.details, r.sender, r.receiver,
    r.transfer_no, r.amount_project AS amount, c.code AS cur
    FROM money_receipts r LEFT JOIN currencies c ON c.id = r.currency_id
    WHERE r.project_id = :pid ORDER BY r.receipt_date, r.id");
$q->execute([':pid' => $projectId]);
foreach ($q->fetchAll() as $r) {
    $rows[] = [
        'kind' => 'receipt', 'kind_label' => 'رسید (از صرافی)', 'badge' => 'danger',
        'dt' => $r['dt'], 'ref' => $r['receipt_no'] ?: ('#' . (int)$r['id']),
        'desc' => trim(($r['details'] ?: 'دریافت پول') . ($r['sender'] ? ' — فرستنده: ' . $r['sender'] : '') . ($r['transfer_no'] ? ' — حواله: ' . $r['transfer_no'] : '')),
        'in' => 0.0, 'out' => (float)$r['amount'], 'cur' => $r['cur'] ?? '-',
        'link' => BASE_URL . '/receipts/form.php?id=' . (int)$r['id'] . '&project_id=' . $projectId,
    ];
}

// ۲) عواید تسلیم‌شده به صرافی (ورود به حساب صرافی)
$q = $pdo->prepare("SELECT v.id, v.entry_date AS dt, v.entry_no, v.details, v.submitter, v.receiver,
    v.amount, c.code AS cur FROM revenue_to_sarafi v LEFT JOIN currencies c ON c.id = v.currency_id
    WHERE v.project_id = :pid ORDER BY v.entry_date, v.id");
$q->execute([':pid' => $projectId]);
foreach ($q->fetchAll() as $r) {
    $rows[] = [
        'kind' => 'revenue', 'kind_label' => 'تسلیمی به صرافی', 'badge' => 'success',
        'dt' => $r['dt'], 'ref' => $r['entry_no'] ?: ('#' . (int)$r['id']),
        'desc' => trim(($r['details'] ?: 'تسلیم پول به صرافی') . ($r['submitter'] ? ' — تسلیم‌کننده: ' . $r['submitter'] : '')),
        'in' => (float)$r['amount'], 'out' => 0.0, 'cur' => $r['cur'] ?? '-',
        'link' => BASE_URL . '/revenue/form.php?id=' . (int)$r['id'] . '&project_id=' . $projectId,
    ];
}

// ۳) وصولی صورت‌حساب‌های دولت (ورود به حساب صرافی)
$q = $pdo->prepare("SELECT i.id, COALESCE(i.collected_date, i.invoice_date) AS dt, i.invoice_no, i.title,
    i.payer, i.collected_amount, c.code AS cur FROM project_invoices i
    LEFT JOIN currencies c ON c.id = i.currency_id
    WHERE i.project_id = :pid AND i.collected_amount > 0 ORDER BY dt, i.id");
$q->execute([':pid' => $projectId]);
foreach ($q->fetchAll() as $r) {
    $rows[] = [
        'kind' => 'invoice', 'kind_label' => 'وصولی انوایس', 'badge' => 'primary',
        'dt' => $r['dt'], 'ref' => $r['invoice_no'] ?: ('#' . (int)$r['id']),
        'desc' => trim('وصول صورت‌حساب: ' . ($r['title'] ?: '-') . ($r['payer'] ? ' — پرداخت‌کننده: ' . $r['payer'] : '')),
        'in' => (float)$r['collected_amount'], 'out' => 0.0, 'cur' => $r['cur'] ?? '-',
        'link' => BASE_URL . '/sarafi/invoice_form.php?id=' . (int)$r['id'] . '&project_id=' . $projectId,
    ];
}

usort($rows, static fn($a, $b) => [$a['dt'], $a['kind']] <=> [$b['dt'], $b['kind']]);

// گروه‌بندی بر اساس ارز + باقیماندهٔ لحظه‌ای
$byCur = [];
foreach ($rows as $row) {
    $cur = $row['cur'];
    if (!isset($byCur[$cur])) { $byCur[$cur] = ['rows' => [], 'in' => 0.0, 'out' => 0.0]; }
    $byCur[$cur]['in']  += $row['in'];
    $byCur[$cur]['out'] += $row['out'];
    $row['running'] = $byCur[$cur]['in'] - $byCur[$cur]['out'];
    $byCur[$cur]['rows'][] = $row;
}

$applyFilter = static function (array $list) use ($from, $to, $search, $kind) {
    return array_values(array_filter($list, static function ($r) use ($from, $to, $search, $kind) {
        if ($from && $r['dt'] < $from) { return false; }
        if ($to   && $r['dt'] > $to)   { return false; }
        if ($kind !== '' && $r['kind'] !== $kind) { return false; }
        if ($search !== '' && mb_strpos(mb_strtolower($r['desc'] . ' ' . $r['ref'] . ' ' . $r['dt'], 'UTF-8'), mb_strtolower($search, 'UTF-8')) === false) { return false; }
        return true;
    }));
};

// خلاصهٔ انوایس‌ها (وصول‌نشده)
$invSum = $pdo->prepare("SELECT c.code AS cur, SUM(i.amount) AS total, SUM(i.collected_amount) AS collected
    FROM project_invoices i LEFT JOIN currencies c ON c.id = i.currency_id
    WHERE i.project_id = :pid GROUP BY c.code");
$invSum->execute([':pid' => $projectId]);
$invoiceTotals = $invSum->fetchAll();

// ----------------------------------------- معادل افغانی کل (تقریبی، با آخرین نرخ ثبت‌شده)
$rateStmt = $pdo->prepare("SELECT exchange_rate, receipt_date FROM money_receipts
    WHERE project_id = :pid AND exchange_rate IS NOT NULL AND exchange_rate > 0
    ORDER BY receipt_date DESC, id DESC LIMIT 1");
$rateStmt->execute([':pid' => $projectId]);
$rateRow = $rateStmt->fetch();
$usdRate = $rateRow ? (float)$rateRow['exchange_rate'] : 0.0;
$rateDate = $rateRow['receipt_date'] ?? null;

$afnCode = $curCodes[1] ?? 'AFN';
$usdCode = $curCodes[2] ?? 'USD';
$totalEquivalent = null;
if ($usdRate > 0) {
    $totalEquivalent = 0.0;
    foreach ($byCur as $cur => $g) {
        $bal = $g['in'] - $g['out'];
        $totalEquivalent += ($cur === $usdCode) ? $bal * $usdRate : $bal;
    }
}

$hasFilter = $from || $to || $search !== '' || $kind !== '' || $curOnly !== '';
include __DIR__ . '/../includes/header.php';
?>
<div class="d-flex justify-content-between align-items-center mb-3 flex-wrap gap-2">
    <div>
        <span class="badge bg-dark"><i class="fa-solid fa-money-bill-transfer"></i> صرافی طرف‌حساب</span>
        <strong><?= e($sarafi['name'] ?? 'تعیین نشده') ?></strong>
        <?php if (!empty($sarafi['phone'])): ?><span class="text-muted small"> | <?= e($sarafi['phone']) ?></span><?php endif; ?>
    </div>
    <div class="d-flex gap-2 flex-wrap">
        <a href="invoices.php?project_id=<?= $projectId ?>" class="btn btn-sm btn-outline-primary"><i class="fa-solid fa-file-invoice"></i> صورت‌حساب‌های دولت</a>
        <a href="../revenue/list.php?project_id=<?= $projectId ?>" class="btn btn-sm btn-outline-secondary"><i class="fa-solid fa-vault"></i> فهرست تسلیمی‌ها</a>
        <a href="../receipts/list.php?project_id=<?= $projectId ?>" class="btn btn-sm btn-outline-secondary"><i class="fa-solid fa-money-bill-transfer"></i> فهرست رسیدات</a>
        <?php if (canEditData($user)): ?>
        <a href="../receipts/form.php?project_id=<?= $projectId ?>" class="btn btn-sm btn-outline-danger"><i class="fa-solid fa-arrow-down"></i> رسید جدید (دریافت)</a>
        <a href="../revenue/form.php?project_id=<?= $projectId ?>" class="btn btn-sm btn-outline-success"><i class="fa-solid fa-arrow-up"></i> تسلیمی جدید</a>
        <?php endif; ?>
    </div>
</div>

<div class="row g-2 mb-3">
    <?php if (empty($byCur)): ?>
        <div class="col-12"><div class="alert alert-light border py-2 small mb-0">هنوز هیچ گردشی با صرافی ثبت نشده است.</div></div>
    <?php endif; ?>
    <?php foreach ($byCur as $cur => $g): $bal = $g['in'] - $g['out']; ?>
    <div class="col-lg-3 col-md-4 col-6"><div class="stat-card bg-afn"><div class="stat-label">تسلیمی + وصولی (<?= e(currencyLabel($cur)) ?>)</div><div class="stat-value"><?= formatMoney($g['in']) ?></div><div class="stat-sub">وارد حساب صرافی</div></div></div>
    <div class="col-lg-3 col-md-4 col-6"><div class="stat-card bg-expense"><div class="stat-label">رسیدات گرفته‌شده (<?= e(currencyLabel($cur)) ?>)</div><div class="stat-value"><?= formatMoney($g['out']) ?></div><div class="stat-sub">از صرافی به پروژه</div></div></div>
    <div class="col-lg-3 col-md-4 col-6"><div class="stat-card bg-balance"><div class="stat-label">بیلانس با صرافی (<?= e(currencyLabel($cur)) ?>)</div><div class="stat-value"><?= formatMoney($bal) ?></div>
        <div class="stat-sub"><?= $bal > 0 ? 'پول ما نزد صرافی' : ($bal < 0 ? 'ما به صرافی بدهکاریم' : 'تسویه') ?></div></div></div>
    <?php endforeach; ?>
    <?php if ($totalEquivalent !== null): ?>
    <div class="col-lg-3 col-md-4 col-6"><div class="stat-card bg-neutral"><div class="stat-label">بیلانس کل (معادل <?= e(currencyLabel($afnCode)) ?>)</div><div class="stat-value"><?= formatMoney($totalEquivalent) ?></div>
        <div class="stat-sub">نرخ <?= formatMoney($usdRate, 2) ?> از رسید <?= e($rateDate) ?> — تقریبی</div></div></div>
    <?php endif; ?>
    <?php foreach ($invoiceTotals as $it): $remain = (float)$it['total'] - (float)$it['collected']; if ($remain <= 0) continue; ?>
    <div class="col-lg-3 col-md-4 col-6"><div class="stat-card bg-neutral"><div class="stat-label">انوایس وصول‌نشده (<?= e(currencyLabel($it['cur'])) ?>)</div><div class="stat-value"><?= formatMoney($remain) ?></div><div class="stat-sub">طلب ما از کارفرما</div></div></div>
    <?php endforeach; ?>
</div>

<div class="card mb-3">
    <div class="card-body py-2">
        <form method="get" class="d-flex gap-2 align-items-end flex-wrap">
            <input type="hidden" name="project_id" value="<?= $projectId ?>">
            <div class="flex-grow-1" style="min-width:180px">
                <label class="form-label mb-1">جستجو</label>
                <input type="text" name="q" class="form-control form-control-sm" value="<?= e($search) ?>" placeholder="شرح، نمبر حواله، نمبر رسید ...">
            </div>
            <div><label class="form-label mb-1">از تاریخ</label><input type="date" name="from" class="form-control form-control-sm" value="<?= e($from) ?>"></div>
            <div><label class="form-label mb-1">تا تاریخ</label><input type="date" name="to" class="form-control form-control-sm" value="<?= e($to) ?>"></div>
            <div>
                <label class="form-label mb-1">نوع گردش</label>
                <select name="kind" class="form-select form-select-sm" onchange="this.form.submit()">
                    <option value="">همه</option>
                    <option value="receipt" <?= $kind === 'receipt' ? 'selected' : '' ?>>رسیدات (از صرافی)</option>
                    <option value="revenue" <?= $kind === 'revenue' ? 'selected' : '' ?>>تسلیمی به صرافی</option>
                    <option value="invoice" <?= $kind === 'invoice' ? 'selected' : '' ?>>وصولی انوایس</option>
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
                <?php if ($hasFilter): ?><a href="statement.php?project_id=<?= $projectId ?>" class="btn btn-sm btn-outline-secondary">حذف فیلتر</a><?php endif; ?>
            </div>
        </form>
    </div>
</div>

<?php foreach ($byCur as $cur => $g): if ($curOnly !== '' && $curOnly !== $cur) { continue; } $list = $applyFilter($g['rows']); ?>
<div class="card mb-3">
    <div class="card-header d-flex justify-content-between align-items-center flex-wrap gap-2">
        <span><i class="fa-solid fa-book"></i> گردش حساب صرافی — <strong><?= e(currencyLabel($cur)) ?></strong> (<?= count($list) ?> رکورد)</span>
        <span class="small">بیلانس نهایی: <strong class="<?= ($g['in'] - $g['out']) < 0 ? 'text-danger' : 'text-success' ?>"><?= formatMoney($g['in'] - $g['out']) ?></strong></span>
    </div>
    <div class="table-responsive">
        <table class="table table-sm table-hover mb-0 align-middle">
            <thead><tr>
                <th>#</th><th>تاریخ</th><th>شمسی</th><th>نوع</th><th>شرح</th><th>نمبر</th>
                <th class="text-success">به صرافی (+)</th><th class="text-danger">از صرافی (−)</th><th>بیلانس</th><th></th>
            </tr></thead>
            <tbody>
            <?php if (empty($list)): ?><tr><td colspan="10" class="text-center text-muted py-3">رکوردی پیدا نشد</td></tr><?php endif; ?>
            <?php foreach ($list as $i => $r): ?>
                <tr>
                    <td><?= $i + 1 ?></td>
                    <td class="text-nowrap"><?= e($r['dt']) ?></td>
                    <td class="text-nowrap"><?= toJalali($r['dt']) ?></td>
                    <td><span class="badge bg-<?= e($r['badge']) ?>"><?= e($r['kind_label']) ?></span></td>
                    <td><?= e(mb_strimwidth($r['desc'], 0, 70, '…')) ?></td>
                    <td><small><?= e($r['ref']) ?></small></td>
                    <td class="text-success"><?= $r['in'] > 0 ? formatMoney($r['in']) : '' ?></td>
                    <td class="text-danger"><?= $r['out'] > 0 ? formatMoney($r['out']) : '' ?></td>
                    <td class="fw-bold"><?= formatMoney($r['running']) ?></td>
                    <td><?php if (canEditData($user)): ?><a href="<?= e($r['link']) ?>" class="btn btn-sm btn-outline-primary py-0"><i class="fa-solid fa-pen"></i></a><?php endif; ?></td>
                </tr>
            <?php endforeach; ?>
            </tbody>
            <tfoot class="table-light"><tr class="fw-bold">
                <td colspan="6">جمع کل</td>
                <td class="text-success"><?= formatMoney($g['in']) ?></td>
                <td class="text-danger"><?= formatMoney($g['out']) ?></td>
                <td colspan="2"><?= formatMoney($g['in'] - $g['out']) ?></td>
            </tr></tfoot>
        </table>
    </div>
</div>
<?php endforeach; ?>

<div class="card">
    <div class="card-body py-2">
        <ul class="mb-0 small text-muted">
            <li><strong>به صرافی (+):</strong> پولی که پروژه به صرافی تسلیم کرده + پول صورت‌حساب‌های دولت که به صرافی واریز شده.</li>
            <li><strong>از صرافی (−):</strong> رسیداتی که پروژه از صرافی گرفته است.</li>
            <li><strong>بیلانس مثبت</strong> = پول ما نزد صرافی مانده &nbsp;|&nbsp; <strong>بیلانس منفی</strong> = بیشتر از صرافی گرفته‌ایم و باید جبران شود.</li>
            <li><strong>بیلانس کل (معادل افغانی):</strong> جمع همهٔ ارزها با آخرین «نرخ تبدیل» ثبت‌شده در رسیدات محاسبه می‌شود و فقط برای نمای کلی است؛ ملاک دقیق، بیلانس هر ارز به‌صورت جداگانه است.</li>
        </ul>
    </div>
</div>
<?php include __DIR__ . '/../includes/footer.php'; ?>
