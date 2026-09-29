<?php
require_once __DIR__ . '/../config/config.php';
require_once __DIR__ . '/../includes/auth.php';

$user = requireLogin();
$pdo = getDb();
$projectId = requireCurrentProject($pdo, $user);
if (!canEditData($user)) { http_response_code(403); include __DIR__ . '/../403.php'; exit; }

$id = isset($_GET['id']) ? (int)$_GET['id'] : null;
$presetMachine = (int)($_GET['machinery_id'] ?? 0);

$machStmt = $pdo->prepare('SELECT id, name, plate_or_serial_no FROM machinery WHERE project_id = :pid ORDER BY name');
$machStmt->execute([':pid' => $projectId]);
$machines = $machStmt->fetchAll();
if (empty($machines)) { flash('danger', 'اول باید یک ماشین ثبت کنید.'); redirect('list.php?project_id=' . $projectId); }

$l = ['machinery_id' => $presetMachine ?: $machines[0]['id'], 'log_date' => date('Y-m-d'),
    'driver_name' => '', 'destination' => '', 'time_out' => '', 'time_in' => '',
    'km_out' => '', 'km_in' => '', 'work_hours' => '', 'fuel_added' => '', 'fuel_used' => '', 'remarks' => ''];
if ($id) {
    $stmt = $pdo->prepare('SELECT * FROM machinery_logs WHERE id = :id AND project_id = :pid');
    $stmt->execute([':id' => $id, ':pid' => $projectId]);
    $l = $stmt->fetch();
    if (!$l) { flash('danger', 'رکورد یافت نشد.'); redirect('logbook.php?project_id=' . $projectId); }
    foreach (['time_out', 'time_in'] as $tf) { if ($l[$tf]) { $l[$tf] = substr($l[$tf], 0, 5); } }
}
$pageTitle = $id ? 'ویرایش ثبت لاگ‌بوک' : 'ثبت جدید لاگ‌بوک';
$errors = [];

if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    verifyCsrf();
    $machineryId = (int)($_POST['machinery_id'] ?? 0);
    $logDate = sanitizeDate($_POST['log_date'] ?? null);
    $driver = trim($_POST['driver_name'] ?? '');
    $destination = trim($_POST['destination'] ?? '');
    $timeOut = trim($_POST['time_out'] ?? '');
    $timeIn = trim($_POST['time_in'] ?? '');
    $num = static function ($k) {
        $v = trim($_POST[$k] ?? '');
        return $v === '' ? null : (float)str_replace(',', '', $v);
    };
    $kmOut = $num('km_out'); $kmIn = $num('km_in');
    $hours = $num('work_hours'); $fuelAdded = $num('fuel_added'); $fuelUsed = $num('fuel_used');
    $remarks = trim($_POST['remarks'] ?? '');

    $validMachine = false;
    foreach ($machines as $m) { if ((int)$m['id'] === $machineryId) { $validMachine = true; break; } }
    if (!$validMachine) { $errors[] = 'ماشین معتبر انتخاب کنید.'; }
    if (!$logDate) { $errors[] = 'تاریخ الزامی و باید معتبر باشد.'; }
    if ($kmOut !== null && $kmIn !== null && $kmIn < $kmOut) {
        $errors[] = 'کیلومتر هنگام ورود نمی‌تواند از کیلومتر هنگام خروج کمتر باشد.';
    }
    if (($timeOut !== '' && !preg_match('/^\d{2}:\d{2}$/', $timeOut)) || ($timeIn !== '' && !preg_match('/^\d{2}:\d{2}$/', $timeIn))) {
        $errors[] = 'قالب ساعت باید HH:MM باشد.';
    }
    foreach (['km_out' => $kmOut, 'km_in' => $kmIn, 'work_hours' => $hours, 'fuel_added' => $fuelAdded, 'fuel_used' => $fuelUsed] as $fv) {
        if ($fv !== null && $fv < 0) { $errors[] = 'مقادیر عددی نمی‌توانند منفی باشند.'; break; }
    }

    if (empty($errors)) {
        $data = [':mid'=>$machineryId, ':dt'=>$logDate, ':drv'=>$driver ?: null, ':dst'=>$destination ?: null,
            ':to'=>($timeOut !== '' ? $timeOut : null), ':ti'=>($timeIn !== '' ? $timeIn : null),
            ':ko'=>$kmOut, ':ki'=>$kmIn, ':hr'=>$hours, ':fa'=>$fuelAdded, ':fu'=>$fuelUsed,
            ':rem'=>$remarks ?: null, ':pid'=>$projectId];
        if ($id) {
            $data[':id'] = $id;
            $pdo->prepare('UPDATE machinery_logs SET machinery_id=:mid, log_date=:dt, driver_name=:drv,
                destination=:dst, time_out=:to, time_in=:ti, km_out=:ko, km_in=:ki, work_hours=:hr,
                fuel_added=:fa, fuel_used=:fu, remarks=:rem WHERE id=:id AND project_id=:pid')->execute($data);
            auditLog('update', 'machinery_logs', $id, 'ویرایش ثبت لاگ‌بوک ماشین');
            flash('success', 'رکورد ویرایش شد.');
        } else {
            $data[':cb'] = $user['id'];
            $pdo->prepare('INSERT INTO machinery_logs (project_id, machinery_id, log_date, driver_name, destination,
                time_out, time_in, km_out, km_in, work_hours, fuel_added, fuel_used, remarks, created_by)
                VALUES (:pid,:mid,:dt,:drv,:dst,:to,:ti,:ko,:ki,:hr,:fa,:fu,:rem,:cb)')->execute($data);
            auditLog('create', 'machinery_logs', (int)$pdo->lastInsertId(), 'ثبت جدید لاگ‌بوک ماشین');
            flash('success', 'رکورد جدید ثبت شد.');
        }
        redirect('logbook.php?project_id=' . $projectId . '&machinery_id=' . $machineryId);
    }
    $l = ['machinery_id'=>$machineryId, 'log_date'=>$logDate, 'driver_name'=>$driver, 'destination'=>$destination,
        'time_out'=>$timeOut, 'time_in'=>$timeIn, 'km_out'=>$_POST['km_out'], 'km_in'=>$_POST['km_in'],
        'work_hours'=>$_POST['work_hours'], 'fuel_added'=>$_POST['fuel_added'], 'fuel_used'=>$_POST['fuel_used'], 'remarks'=>$remarks];
}

include __DIR__ . '/../includes/header.php';
?>
<div class="card" style="max-width:720px">
    <div class="card-header"><?= e($pageTitle) ?></div>
    <div class="card-body">
        <?php foreach ($errors as $err): ?><div class="alert alert-danger py-2"><?= e($err) ?></div><?php endforeach; ?>
        <form method="post">
            <input type="hidden" name="csrf_token" value="<?= e(csrfToken()) ?>">
            <div class="row">
                <div class="col-md-6 mb-3">
                    <label class="form-label required">ماشین</label>
                    <select name="machinery_id" class="form-select" required>
                        <?php foreach ($machines as $m): ?>
                        <option value="<?= (int)$m['id'] ?>" <?= (int)$l['machinery_id'] === (int)$m['id'] ? 'selected' : '' ?>>
                            <?= e($m['name']) ?><?= $m['plate_or_serial_no'] ? ' (' . e($m['plate_or_serial_no']) . ')' : '' ?>
                        </option>
                        <?php endforeach; ?>
                    </select>
                </div>
                <div class="col-md-6 mb-3">
                    <label class="form-label required">تاریخ</label>
                    <input type="date" name="log_date" class="form-control" required value="<?= e($l['log_date']) ?>">
                </div>
            </div>
            <div class="row">
                <div class="col-md-6 mb-3">
                    <label class="form-label">نام دریور / مسئول</label>
                    <input type="text" name="driver_name" class="form-control" value="<?= e($l['driver_name'] ?? '') ?>" maxlength="150">
                </div>
                <div class="col-md-6 mb-3">
                    <label class="form-label">مقصد و هدف سفر/کار</label>
                    <input type="text" name="destination" class="form-control" value="<?= e($l['destination'] ?? '') ?>" maxlength="255">
                </div>
            </div>
            <div class="row">
                <div class="col-md-3 mb-3">
                    <label class="form-label">ساعت خروج</label>
                    <input type="time" name="time_out" class="form-control" value="<?= e($l['time_out'] ?? '') ?>">
                </div>
                <div class="col-md-3 mb-3">
                    <label class="form-label">ساعت ورود</label>
                    <input type="time" name="time_in" class="form-control" value="<?= e($l['time_in'] ?? '') ?>">
                </div>
                <div class="col-md-3 mb-3">
                    <label class="form-label">کیلومتر خروجی</label>
                    <input type="number" step="0.01" min="0" name="km_out" class="form-control" value="<?= e((string)($l['km_out'] ?? '')) ?>">
                </div>
                <div class="col-md-3 mb-3">
                    <label class="form-label">کیلومتر ورودی</label>
                    <input type="number" step="0.01" min="0" name="km_in" class="form-control" value="<?= e((string)($l['km_in'] ?? '')) ?>">
                </div>
            </div>
            <div class="row">
                <div class="col-md-4 mb-3">
                    <label class="form-label">ساعت کار</label>
                    <input type="number" step="0.01" min="0" name="work_hours" class="form-control" value="<?= e((string)($l['work_hours'] ?? '')) ?>">
                </div>
                <div class="col-md-4 mb-3">
                    <label class="form-label">تیل افزوده‌شده (لیتر)</label>
                    <input type="number" step="0.01" min="0" name="fuel_added" class="form-control" value="<?= e((string)($l['fuel_added'] ?? '')) ?>">
                </div>
                <div class="col-md-4 mb-3">
                    <label class="form-label">تیل مصرف‌شده (لیتر)</label>
                    <input type="number" step="0.01" min="0" name="fuel_used" class="form-control" value="<?= e((string)($l['fuel_used'] ?? '')) ?>">
                </div>
            </div>
            <div class="mb-3">
                <label class="form-label">ملاحظات / امضا</label>
                <textarea name="remarks" class="form-control" rows="2"><?= e($l['remarks'] ?? '') ?></textarea>
            </div>
            <button type="submit" class="btn btn-primary"><i class="fa-solid fa-save"></i> ذخیره</button>
            <a href="logbook.php?project_id=<?= $projectId ?>" class="btn btn-secondary">انصراف</a>
        </form>
    </div>
</div>
<?php include __DIR__ . '/../includes/footer.php'; ?>
