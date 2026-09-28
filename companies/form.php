<?php
require_once __DIR__ . '/../config/config.php';
require_once __DIR__ . '/../includes/auth.php';
require_once __DIR__ . '/../includes/upload.php';

$user = requireRole(['super_admin']);
$pdo = getDb();

$id = isset($_GET['id']) ? (int)$_GET['id'] : null;
$company = ['name' => '', 'address' => '', 'phone' => '', 'is_active' => 1, 'logo_path' => null];
if ($id) {
    $stmt = $pdo->prepare('SELECT * FROM companies WHERE id = :id');
    $stmt->execute([':id' => $id]);
    $company = $stmt->fetch();
    if (!$company) { flash('danger', 'شرکت یافت نشد.'); redirect('list.php'); }
} else {
    // این سیستم فقط یک شرکت را پشتیبانی می‌کند؛ در صورت وجود شرکت، امکان ایجاد شرکت دوم وجود ندارد
    $existingId = (int)($pdo->query('SELECT id FROM companies ORDER BY id LIMIT 1')->fetchColumn() ?: 0);
    if ($existingId) {
        redirect('form.php?id=' . $existingId);
    }
}
$pageTitle = 'مشخصات شرکت';
$isNew = !$id;
$errors = [];

if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    verifyCsrf();
    $name = trim($_POST['name'] ?? '');
    $address = trim($_POST['address'] ?? '');
    $phone = trim($_POST['phone'] ?? '');
    $isActive = isset($_POST['is_active']) ? 1 : 0;

    if ($name === '') { $errors[] = 'نام شرکت الزامی است.'; }

    // برای شرکت جدید، ابتدا باید رکورد ساخته شود تا id آن برای پوشه لوگو در دسترس باشد
    if ($isNew && empty($errors) && !$id) {
        $stmt = $pdo->prepare('INSERT INTO companies (name, address, phone, is_active) VALUES (:name,:address,:phone,:active)');
        $stmt->execute([':name' => $name, ':address' => $address, ':phone' => $phone, ':active' => $isActive]);
        $id = (int)$pdo->lastInsertId();
    }

    $newLogo = null;
    if (empty($errors) && $id) {
        try {
            $newLogo = handleLogoUpload('logo', $id);
        } catch (RuntimeException $e) {
            $errors[] = $e->getMessage();
        }
    }

    if (empty($errors)) {
        $logoPath = $company['logo_path'] ?? null;
        if ($newLogo) {
            deleteLogoFile($logoPath);
            $logoPath = $newLogo['path'];
        } elseif (!empty($_POST['remove_logo'])) {
            deleteLogoFile($logoPath);
            $logoPath = null;
        }

        $stmt = $pdo->prepare('UPDATE companies SET name=:name, address=:address, phone=:phone, is_active=:active, logo_path=:logo WHERE id=:id');
        $stmt->execute([':name' => $name, ':address' => $address, ':phone' => $phone, ':active' => $isActive, ':logo' => $logoPath, ':id' => $id]);

        if ($isNew) {
            auditLog('create', 'companies', $id, "ایجاد شرکت جدید: $name");
            flash('success', 'شرکت جدید با موفقیت ایجاد شد.');
        } else {
            auditLog('update', 'companies', $id, "ویرایش شرکت: $name");
            flash('success', 'شرکت با موفقیت ویرایش شد.');
        }
        redirect('list.php');
    }
    $company = compact('name', 'address', 'phone') + ['is_active' => $isActive, 'logo_path' => $company['logo_path'] ?? null];
}

include __DIR__ . '/../includes/header.php';
?>
<div class="card" style="max-width:640px">
    <div class="card-header"><?= e($pageTitle) ?></div>
    <div class="card-body">
        <?php foreach ($errors as $err): ?><div class="alert alert-danger py-2"><?= e($err) ?></div><?php endforeach; ?>
        <form method="post" enctype="multipart/form-data">
            <input type="hidden" name="csrf_token" value="<?= e(csrfToken()) ?>">
            <div class="mb-3">
                <label class="form-label required">نام شرکت</label>
                <input type="text" name="name" class="form-control" required value="<?= e($company['name']) ?>">
            </div>
            <div class="mb-3">
                <label class="form-label">آدرس</label>
                <input type="text" name="address" class="form-control" value="<?= e($company['address']) ?>">
            </div>
            <div class="mb-3">
                <label class="form-label">تلفن</label>
                <input type="text" name="phone" class="form-control" value="<?= e($company['phone']) ?>">
            </div>
            <div class="mb-3">
                <label class="form-label">لوگوی شرکت</label>
                <?php if (!empty($company['logo_path'])): ?>
                <div class="mb-2 d-flex align-items-center gap-2">
                    <img src="<?= BASE_URL ?>/company_logos/<?= e($company['logo_path']) ?>" alt="لوگو" style="max-height:70px;max-width:160px;object-fit:contain;border:1px solid #dee2e6;border-radius:6px;padding:4px;background:#fff">
                    <div class="form-check">
                        <input type="checkbox" name="remove_logo" value="1" class="form-check-input" id="rmlogo">
                        <label class="form-check-label" for="rmlogo">حذف لوگوی فعلی</label>
                    </div>
                </div>
                <?php endif; ?>
                <input type="file" name="logo" accept=".jpg,.jpeg,.png,.gif" class="form-control">
                <small class="text-muted">فرمت‌های مجاز: JPG, PNG, GIF - حداکثر ۲ مگابایت. این لوگو در نوار کناری، لیست شرکت‌ها و اسناد چاپی (رسید/بل/راپور) نمایش داده می‌شود.</small>
            </div>
            <div class="form-check mb-3">
                <input type="checkbox" name="is_active" id="is_active" class="form-check-input" <?= $company['is_active'] ? 'checked' : '' ?>>
                <label class="form-check-label" for="is_active">فعال</label>
            </div>
            <button type="submit" class="btn btn-primary"><i class="fa-solid fa-save"></i> ذخیره</button>
            <?php /* این سیستم تک‌شرکتی است و list.php دوباره به همین فرم برمی‌گردد؛ پس انصراف به داشبورد می‌رود */ ?>
            <a href="<?= BASE_URL ?>/index.php" class="btn btn-secondary">انصراف</a>
        </form>
    </div>
</div>
<?php include __DIR__ . '/../includes/footer.php'; ?>
