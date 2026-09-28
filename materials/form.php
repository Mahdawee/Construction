<?php
/**
 * افزودن/ویرایش یک ماده ساختمانی در کاتالوگ
 */
require_once __DIR__ . '/../config/config.php';
require_once __DIR__ . '/../includes/auth.php';

$user = requireLogin();
$pdo = getDb();
$projectId = requireCurrentProject($pdo, $user);
require_once __DIR__ . '/../includes/schema.php';
schemaRequireTables($pdo, ['materials', 'material_purchases'], 'migrate_v2_2_materials.sql', 'مواد ساختمانی');
if (!canEditData($user)) { http_response_code(403); include __DIR__ . '/../403.php'; exit; }

$id = isset($_GET['id']) ? (int)$_GET['id'] : null;
$m = ['name' => '', 'unit' => '', 'category' => '', 'default_price' => '', 'currency_id' => 1, 'notes' => '', 'is_active' => 1];
if ($id) {
    $stmt = $pdo->prepare('SELECT * FROM materials WHERE id = :id AND project_id = :pid');
    $stmt->execute([':id' => $id, ':pid' => $projectId]);
    $m = $stmt->fetch();
    if (!$m) { flash('danger', 'ماده یافت نشد.'); redirect('list.php?project_id=' . $projectId); }
}
$pageTitle = $id ? 'ویرایش ماده ساختمانی' : 'ماده ساختمانی جدید';
$errors = [];
$currencies = $pdo->query('SELECT * FROM currencies ORDER BY id')->fetchAll();

$catStmt = $pdo->prepare("SELECT DISTINCT category FROM materials WHERE project_id = :pid AND category IS NOT NULL AND category <> '' ORDER BY category");
$catStmt->execute([':pid' => $projectId]);
$categories = $catStmt->fetchAll(PDO::FETCH_COLUMN);

if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    verifyCsrf();
    $name     = trim($_POST['name'] ?? '');
    $unit     = trim($_POST['unit'] ?? '');
    $category = trim($_POST['category'] ?? '');
    $priceRaw = trim(str_replace(',', '', $_POST['default_price'] ?? ''));
    $price    = $priceRaw === '' ? null : (float)$priceRaw;
    $currencyId = (int)($_POST['currency_id'] ?? 1) ?: null;
    $notes    = trim($_POST['notes'] ?? '');
    $isActive = isset($_POST['is_active']) ? 1 : 0;

    if ($name === '') { $errors[] = 'نام ماده الزامی است.'; }
    if ($price !== null && $price < 0) { $errors[] = 'نرخ پیش‌فرض نمی‌تواند منفی باشد.'; }

    // نام تکراری در همین پروژه مجاز نیست (جدول هم کلید یکتا دارد)
    if ($name !== '') {
        $dupStmt = $pdo->prepare('SELECT id FROM materials WHERE project_id = :pid AND name = :n AND id <> :id');
        $dupStmt->execute([':pid' => $projectId, ':n' => $name, ':id' => (int)$id]);
        if ($dupStmt->fetchColumn()) { $errors[] = 'ماده‌ای با همین نام قبلاً ثبت شده است.'; }
    }

    if (empty($errors)) {
        if ($id) {
            $stmt = $pdo->prepare('UPDATE materials SET name=:n, unit=:u, category=:c, default_price=:p, currency_id=:cur, notes=:notes, is_active=:act
                                   WHERE id=:id AND project_id=:pid');
            $stmt->execute([':n'=>$name, ':u'=>$unit ?: null, ':c'=>$category ?: null, ':p'=>$price, ':cur'=>$currencyId,
                            ':notes'=>$notes ?: null, ':act'=>$isActive, ':id'=>$id, ':pid'=>$projectId]);
            auditLog('update', 'materials', $id, 'ویرایش ماده ساختمانی: ' . $name);
            flash('success', 'ماده ساختمانی ویرایش شد.');
        } else {
            $stmt = $pdo->prepare('INSERT INTO materials (project_id, name, unit, category, default_price, currency_id, notes, is_active, created_by)
                                   VALUES (:pid,:n,:u,:c,:p,:cur,:notes,:act,:cb)');
            $stmt->execute([':pid'=>$projectId, ':n'=>$name, ':u'=>$unit ?: null, ':c'=>$category ?: null, ':p'=>$price,
                            ':cur'=>$currencyId, ':notes'=>$notes ?: null, ':act'=>$isActive, ':cb'=>$user['id']]);
            $newId = (int)$pdo->lastInsertId();
            auditLog('create', 'materials', $newId, 'ثبت ماده ساختمانی جدید: ' . $name);
            flash('success', 'ماده ساختمانی جدید ثبت شد.');
        }
        redirect('list.php?project_id=' . $projectId);
    }
    $m = ['name'=>$name, 'unit'=>$unit, 'category'=>$category, 'default_price'=>$priceRaw,
          'currency_id'=>$currencyId, 'notes'=>$notes, 'is_active'=>$isActive];
}

include __DIR__ . '/../includes/header.php';
?>
<div class="card" style="max-width:680px">
    <div class="card-header"><?= e($pageTitle) ?></div>
    <div class="card-body">
        <?php foreach ($errors as $err): ?><div class="alert alert-danger py-2"><?= e($err) ?></div><?php endforeach; ?>
        <form method="post">
            <input type="hidden" name="csrf_token" value="<?= e(csrfToken()) ?>">
            <div class="row">
                <div class="col-md-6 mb-3">
                    <label class="form-label required">نام ماده</label>
                    <input type="text" name="name" class="form-control" required value="<?= e($m['name']) ?>" placeholder="مثال: سمنت، سیخ گول، کرش، ریگ">
                </div>
                <div class="col-md-3 mb-3">
                    <label class="form-label">واحد</label>
                    <input type="text" name="unit" class="form-control" value="<?= e($m['unit']) ?>" placeholder="بوجی / کیلو / موټر" list="unitList">
                    <datalist id="unitList">
                        <option value="بوجی"><option value="کیلو"><option value="تن"><option value="موټر">
                        <option value="متر مکعب"><option value="متر"><option value="دانه"><option value="لیتر">
                    </datalist>
                </div>
                <div class="col-md-3 mb-3">
                    <label class="form-label">دسته</label>
                    <input type="text" name="category" class="form-control" value="<?= e($m['category']) ?>" list="catList" placeholder="مصالح ساختمانی">
                    <datalist id="catList">
                        <?php foreach ($categories as $cat): ?><option value="<?= e($cat) ?>"><?php endforeach; ?>
                    </datalist>
                </div>
            </div>
            <div class="row">
                <div class="col-md-6 mb-3">
                    <label class="form-label">نرخ پیش‌فرض هر واحد</label>
                    <input type="number" step="0.01" min="0" name="default_price" class="form-control" value="<?= e((string)$m['default_price']) ?>">
                    <small class="text-muted">فقط برای پیشنهاد خودکار در فرم خرید استفاده می‌شود.</small>
                </div>
                <div class="col-md-6 mb-3">
                    <label class="form-label">واحد پولی</label>
                    <select name="currency_id" class="form-select">
                        <?php foreach ($currencies as $c): ?>
                        <option value="<?= (int)$c['id'] ?>" <?= (int)$m['currency_id'] === (int)$c['id'] ? 'selected' : '' ?>><?= e($c['name_fa']) ?></option>
                        <?php endforeach; ?>
                    </select>
                </div>
            </div>
            <div class="mb-3">
                <label class="form-label">ملاحظات</label>
                <textarea name="notes" class="form-control" rows="2"><?= e($m['notes']) ?></textarea>
            </div>
            <div class="form-check mb-3">
                <input type="checkbox" name="is_active" id="is_active" class="form-check-input" <?= $m['is_active'] ? 'checked' : '' ?>>
                <label class="form-check-label" for="is_active">فعال</label>
            </div>
            <button type="submit" class="btn btn-primary"><i class="fa-solid fa-save"></i> ذخیره</button>
            <a href="list.php?project_id=<?= $projectId ?>" class="btn btn-secondary">انصراف</a>
        </form>
    </div>
</div>
<?php include __DIR__ . '/../includes/footer.php'; ?>
