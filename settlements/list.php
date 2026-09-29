<?php
require_once __DIR__ . '/../config/config.php';
require_once __DIR__ . '/../includes/auth.php';

$user = requireLogin();
$pdo = getDb();
$projectId = requireCurrentProject($pdo, $user);
$pageTitle = 'تسویه‌حساب قراردادی‌ها';

// فقط قراردادهای طرف کهاته (پیمانکار/فروشنده) حساب جاری دارند
$contractsStmt = $pdo->prepare("SELECT ct.id, ct.contract_no, ct.title, k.code AS kahta_code, k.name AS kahta_name
    FROM contracts ct LEFT JOIN kahta_accounts k ON k.id = ct.kahta_account_id
    WHERE ct.project_id = :pid AND ct.party_type = 'kahta' ORDER BY ct.contract_no, ct.title");
$contractsStmt->execute([':pid' => $projectId]);
$contracts = $contractsStmt->fetchAll();

$contractId = (int)($_GET['contract_id'] ?? 0);
$month = $_GET['month'] ?? '';
if ($month !== '' && !preg_match('/^\d{4}-\d{2}$/', $month)) { $month = ''; }

$where = ['s.project_id = :pid'];
$params = [':pid' => $projectId];
if ($contractId) { $where[] = 's.contract_id = :cid'; $params[':cid'] = $contractId; }
if ($month !== '') { $where[] = "DATE_FORMAT(s.entry_date, '%Y-%m') = :mon"; $params[':mon'] = $month; }

$stmt = $pdo->prepare("SELECT s.*, ct.contract_no, ct.title, k.code AS kahta_code, k.name AS kahta_name, c.code AS cur_code
    FROM contractor_settlements s
    JOIN contracts ct ON ct.id = s.contract_id
    LEFT JOIN kahta_accounts k ON k.id = ct.kahta_account_id
    LEFT JOIN currencies c ON c.id = s.currency_id
    WHERE " . implode(' AND ', $where) . ' ORDER BY s.entry_date ASC, s.id ASC');
$stmt->execute($params);
$entries = $stmt->fetchAll();

// باقیمانده جاری (به تفکیک قرارداد + واحد پولی) — ترتیب زمانی
$running = [];
foreach ($entries as &$e) {
    $key = $e['contract_id'] . '|' . $e['currency_id'];
    $running[$key] = ($running[$key] ?? 0) + ($e['entry_type'] === 'work' ? (float)$e['amount'] : -(float)$e['amount']);
    $e['running_balance'] = $running[$key];
}
unset($e);

// جمع‌بندی کلی (جدا برای هر واحد پولی)
$totals = [];
foreach ($entries as $e) {
    $code = $e['cur_code'] ?: '-';
    if (!isset($totals[$code])) { $totals[$code] = ['work' => 0, 'payment' => 0]; }
    $totals[$code][$e['entry_type']] += (float)$e['amount'];
}

$typeLabels = ['work' => ['کارکرد', 'primary'], 'payment' => ['تادیه', 'success']];

include __DIR__ . '/../includes/header.php';
?>
<div class="card mb-3">
    <div class="card-body py-2">
        <form method="get" class="d-flex gap-2 align-items-end flex-wrap">
            <input type="hidden" name="project_id" value="<?= $projectId ?>">
            <div>
                <label class="form-label mb-1">قرارداد (پیمانکار/فروشنده)</label>
                <select name="contract_id" class="form-select form-select-sm" onchange="this.form.submit()" style="min-width:220px">
                    <option value="0">همه قراردادها</option>
                    <?php foreach ($contracts as $c): ?>
                    <option value="<?= (int)$c['id'] ?>" <?= $contractId === (int)$c['id'] ? 'selected' : '' ?>>
                        <?= e($c['contract_no'] ?: $c['id']) ?> - <?= e($c['title']) ?>
                    </option>
                    <?php endforeach; ?>
                </select>
            </div>
            <div>
                <label class="form-label mb-1">ماه</label>
                <input type="month" name="month" class="form-control form-control-sm" value="<?= e($month) ?>" onchange="this.form.submit()">
            </div>
            <?php if ($month !== '' || $contractId): ?>
            <a href="list.php?project_id=<?= $projectId ?>" class="btn btn-sm btn-outline-secondary">حذف فیلتر</a>
            <?php endif; ?>
        </form>
    </div>
</div>

<?php if (!empty($totals)): ?>
<div class="row g-2 mb-3">
    <?php foreach ($totals as $code => $t): ?>
    <div class="col-md-4 col-6"><div class="stat-card py-2">
        <div class="stat-label">باقی (<?= e(currencyLabel($code === '-' ? null : $code)) ?>)</div>
        <div class="stat-value fw-bold"><?= formatMoney($t['work'] - $t['payment']) ?></div>
        <div class="small text-muted">کارکرد: <?= formatMoney($t['work']) ?> | تادیه: <?= formatMoney($t['payment']) ?></div>
    </div></div>
    <?php endforeach; ?>
</div>
<?php endif; ?>

<div class="card">
    <div class="card-header d-flex justify-content-between align-items-center flex-wrap gap-2">
        <span>دفتر حساب جاری (کارکرد − تادیه = باقی)</span>
        <div class="d-flex gap-2">
            <a href="<?= BASE_URL ?>/export/export.php?module=settlements&project_id=<?= $projectId ?>&contract_id=<?= $contractId ?>&month=<?= e($month) ?>" class="btn btn-sm btn-success"><i class="fa-solid fa-file-excel"></i> اکسل</a>
            <?php if ($contractId): ?>
            <a href="statement.php?contract_id=<?= $contractId ?>&project_id=<?= $projectId ?>&month=<?= e($month) ?>&print=1" target="_blank" class="btn btn-sm btn-outline-secondary"><i class="fa-solid fa-print"></i> صورت‌حساب</a>
            <?php endif; ?>
            <?php if (canEditData($user)): ?>
            <a href="<?= BASE_URL ?>/contracts/list.php?project_id=<?= $projectId ?>" class="btn btn-sm btn-outline-secondary"><i class="fa-solid fa-arrow-right"></i> بازگشت به قراردادها</a>
            <a href="form.php?project_id=<?= $projectId ?>&contract_id=<?= $contractId ?>" class="btn btn-sm btn-primary"><i class="fa-solid fa-plus"></i> ثبت جدید</a>
            <?php endif; ?>
        </div>
    </div>
    <div class="table-responsive">
        <table class="table table-hover mb-0">
            <thead><tr><th>#</th><th>تاریخ</th><th>قرارداد</th><th>نوع</th><th>شرح</th><th>مقدار × نرخ</th><th>مبلغ</th><th>باقی‌مانده</th><th>عملیات</th></tr></thead>
            <tbody>
            <?php if (empty($entries)): ?>
                <tr><td colspan="9" class="text-center text-muted py-3">رکوردی ثبت نشده است</td></tr>
            <?php endif; ?>
            <?php foreach ($entries as $e): [$tLabel, $tColor] = $typeLabels[$e['entry_type']] ?? ['-', 'secondary']; ?>
                <tr>
                    <td><?= (int)$e['id'] ?></td>
                    <td><?= e($e['entry_date']) ?></td>
                    <td><?= e($e['contract_no'] ?: $e['contract_id']) ?> - <?= e(mb_strimwidth($e['title'] ?? '', 0, 25, '...')) ?></td>
                    <td><span class="badge bg-<?= $tColor ?>"><?= $tLabel ?></span></td>
                    <td><?= e($e['description'] ?: '-') ?></td>
                    <td><?= $e['work_qty'] !== null ? formatMoney($e['work_qty']) . ' ' . e($e['work_unit'] ?? '') . ' × ' . formatMoney($e['unit_price']) : '-' ?></td>
                    <td class="fw-bold"><?= formatMoney($e['amount']) ?> <?= currencyLabel($e['cur_code']) ?></td>
                    <td class="fw-bold"><?= formatMoney($e['running_balance']) ?></td>
                    <td class="text-nowrap">
                        <?php if (canEditData($user)): ?>
                        <a href="form.php?id=<?= (int)$e['id'] ?>&project_id=<?= $projectId ?>" class="btn btn-sm btn-outline-primary"><i class="fa-solid fa-pen"></i></a>
                        <?php endif; ?>
                        <?php if (canDeleteData($user)): ?>
                        <form action="delete.php" method="post" class="d-inline">
                            <input type="hidden" name="csrf_token" value="<?= e(csrfToken()) ?>">
                            <input type="hidden" name="id" value="<?= (int)$e['id'] ?>">
                            <button type="submit" class="btn btn-sm btn-outline-danger" data-confirm="آیا از حذف این رکورد مطمئن هستید؟"><i class="fa-solid fa-trash"></i></button>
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
