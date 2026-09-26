<?php
require_once __DIR__ . '/../config/config.php';
require_once __DIR__ . '/../includes/auth.php';

$user = requireLogin();
$pdo = getDb();
$projectId = requireCurrentProject($pdo, $user);
$pageTitle = 'لاگ‌بوک ماشین‌آلات (تیل و سفر)';

$machStmt = $pdo->prepare('SELECT id, name, machine_type, plate_or_serial_no FROM machinery WHERE project_id = :pid ORDER BY name');
$machStmt->execute([':pid' => $projectId]);
$machines = $machStmt->fetchAll();

$machineryId = (int)($_GET['machinery_id'] ?? 0);
$month = $_GET['month'] ?? '';
if ($month !== '' && !preg_match('/^\d{4}-\d{2}$/', $month)) { $month = ''; }

$where = ['l.project_id = :pid'];
$params = [':pid' => $projectId];
if ($machineryId) { $where[] = 'l.machinery_id = :mid'; $params[':mid'] = $machineryId; }
if ($month !== '') { $where[] = "DATE_FORMAT(l.log_date, '%Y-%m') = :mon"; $params[':mon'] = $month; }

$stmt = $pdo->prepare("SELECT l.*, m.name AS machine_name, m.plate_or_serial_no
    FROM machinery_logs l JOIN machinery m ON m.id = l.machinery_id
    WHERE " . implode(' AND ', $where) . ' ORDER BY l.log_date DESC, l.id DESC LIMIT 200');
$stmt->execute($params);
$logs = $stmt->fetchAll();

// جمع‌بندی تیل و کارکرد همین فیلتر
$sumStmt = $pdo->prepare("SELECT COALESCE(SUM(l.fuel_added),0) AS fuel_added, COALESCE(SUM(l.fuel_used),0) AS fuel_used,
        COALESCE(SUM(l.work_hours),0) AS hours, COUNT(*) AS trips
    FROM machinery_logs l WHERE " . implode(' AND ', $where));
$sumStmt->execute($params);
$summary = $sumStmt->fetch();

include __DIR__ . '/../includes/header.php';
?>
<div class="card mb-3">
    <div class="card-body py-2">
        <form method="get" class="d-flex gap-2 align-items-end flex-wrap">
            <input type="hidden" name="project_id" value="<?= $projectId ?>">
            <div>
                <label class="form-label mb-1">ماشین</label>
                <select name="machinery_id" class="form-select form-select-sm" onchange="this.form.submit()" style="min-width:200px">
                    <option value="0">همه ماشین‌ها</option>
                    <?php foreach ($machines as $m): ?>
                    <option value="<?= (int)$m['id'] ?>" <?= $machineryId === (int)$m['id'] ? 'selected' : '' ?>>
                        <?= e($m['name']) ?><?= $m['plate_or_serial_no'] ? ' (' . e($m['plate_or_serial_no']) . ')' : '' ?>
                    </option>
                    <?php endforeach; ?>
                </select>
            </div>
            <div>
                <label class="form-label mb-1">ماه</label>
                <input type="month" name="month" class="form-control form-control-sm" value="<?= e($month) ?>" onchange="this.form.submit()">
            </div>
            <?php if ($month !== '' || $machineryId): ?>
            <a href="logbook.php?project_id=<?= $projectId ?>" class="btn btn-sm btn-outline-secondary">حذف فیلتر</a>
            <?php endif; ?>
        </form>
    </div>
</div>

<div class="row g-2 mb-3">
    <div class="col-md-3 col-6"><div class="stat-card py-2"><div class="stat-label">تیل افزوده‌شده (لیتر)</div><div class="stat-value"><?= formatMoney($summary['fuel_added']) ?></div></div></div>
    <div class="col-md-3 col-6"><div class="stat-card py-2 bg-expense"><div class="stat-label">تیل مصرف‌شده (لیتر)</div><div class="stat-value"><?= formatMoney($summary['fuel_used']) ?></div></div></div>
    <div class="col-md-3 col-6"><div class="stat-card py-2"><div class="stat-label">ساعت کار</div><div class="stat-value"><?= formatMoney($summary['hours']) ?></div></div></div>
    <div class="col-md-3 col-6"><div class="stat-card py-2"><div class="stat-label">تعداد سفر/ثبت</div><div class="stat-value"><?= (int)$summary['trips'] ?></div></div></div>
</div>

<div class="card">
    <div class="card-header d-flex justify-content-between align-items-center flex-wrap gap-2">
        <span>ثبت‌های روزانه (آخرین ۲۰۰ مورد)</span>
        <div class="d-flex gap-2">
            <a href="<?= BASE_URL ?>/export/export.php?module=machinery_log&project_id=<?= $projectId ?>&machinery_id=<?= $machineryId ?>&month=<?= e($month) ?>" class="btn btn-sm btn-success"><i class="fa-solid fa-file-excel"></i> اکسل</a>
            <?php if ($machineryId && $month !== ''): ?>
            <a href="fuel_report.php?machinery_id=<?= $machineryId ?>&project_id=<?= $projectId ?>&month=<?= e($month) ?>" target="_blank" class="btn btn-sm btn-outline-secondary"><i class="fa-solid fa-print"></i> راپور ماهانه</a>
            <?php endif; ?>
            <?php if (canEditData($user)): ?>
            <a href="logform.php?project_id=<?= $projectId ?>&machinery_id=<?= $machineryId ?>" class="btn btn-sm btn-primary"><i class="fa-solid fa-plus"></i> ثبت جدید</a>
            <?php endif; ?>
        </div>
    </div>
    <div class="table-responsive">
        <table class="table table-hover mb-0">
            <thead><tr><th>#</th><th>تاریخ</th><th>ماشین</th><th>دریور</th><th>مقصد/هدف</th><th>خروج/ورود</th><th>کیلومتر</th><th>ساعت کار</th><th>تیل + / −</th><th>عملیات</th></tr></thead>
            <tbody>
            <?php if (empty($logs)): ?>
                <tr><td colspan="10" class="text-center text-muted py-3">رکوردی ثبت نشده است</td></tr>
            <?php endif; ?>
            <?php foreach ($logs as $l): ?>
                <tr>
                    <td><?= (int)$l['id'] ?></td>
                    <td><?= e($l['log_date']) ?></td>
                    <td><?= e($l['machine_name']) ?></td>
                    <td><?= e($l['driver_name'] ?: '-') ?></td>
                    <td><?= e(mb_strimwidth($l['destination'] ?? '', 0, 30, '...') ?: '-') ?></td>
                    <td><?= $l['time_out'] ? e(substr($l['time_out'], 0, 5)) : '-' ?> / <?= $l['time_in'] ? e(substr($l['time_in'], 0, 5)) : '-' ?></td>
                    <td><?= $l['km_out'] !== null ? formatMoney($l['km_out']) : '-' ?> ← <?= $l['km_in'] !== null ? formatMoney($l['km_in']) : '-' ?></td>
                    <td><?= $l['work_hours'] !== null ? formatMoney($l['work_hours']) : '-' ?></td>
                    <td><span class="text-success">+<?= $l['fuel_added'] !== null ? formatMoney($l['fuel_added']) : '-' ?></span> / <span class="text-danger">−<?= $l['fuel_used'] !== null ? formatMoney($l['fuel_used']) : '-' ?></span></td>
                    <td class="text-nowrap">
                        <?php if (canEditData($user)): ?>
                        <a href="logform.php?id=<?= (int)$l['id'] ?>&project_id=<?= $projectId ?>" class="btn btn-sm btn-outline-primary"><i class="fa-solid fa-pen"></i></a>
                        <?php endif; ?>
                        <?php if (canDeleteData($user)): ?>
                        <form action="logdelete.php" method="post" class="d-inline">
                            <input type="hidden" name="csrf_token" value="<?= e(csrfToken()) ?>">
                            <input type="hidden" name="id" value="<?= (int)$l['id'] ?>">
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
