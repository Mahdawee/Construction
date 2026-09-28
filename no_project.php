<?php
require_once __DIR__ . '/config/config.php';
require_once __DIR__ . '/includes/auth.php';
$pageTitle = 'پروژه‌ای یافت نشد';
$__u = currentUser();
$__isAdmin = $__u && $__u['role_key'] === 'super_admin';
include __DIR__ . '/includes/header.php';
?>
<div class="text-center py-5">
    <i class="fa-solid fa-diagram-project text-warning" style="font-size:60px"></i>
    <h3 class="mt-3">هنوز هیچ پروژه‌ای در سیستم ثبت نشده است</h3>
    <?php if ($__isAdmin): ?>
        <p class="text-muted">برای شروع کار، اول یک پروژه بسازید؛ بعد از آن همهٔ بخش‌ها فعال می‌شوند.</p>
        <a href="<?= BASE_URL ?>/projects/form.php" class="btn btn-primary"><i class="fa-solid fa-plus"></i> ساخت پروژه جدید</a>
        <a href="<?= BASE_URL ?>/index.php" class="btn btn-outline-secondary"><i class="fa-solid fa-gauge"></i> رفتن به داشبورد</a>
    <?php else: ?>
        <p class="text-muted">تا وقتی مدیر سیستم یک پروژه نسازد، این بخش‌ها قابل استفاده نیستند. اگر پروژه‌ها ساخته شده‌اند ولی شما آن‌ها را نمی‌بینید، از مدیر سیستم بخواهید در فرم کاربر دسترسی شما به پروژه‌ها را بررسی کند.</p>
        <a href="<?= BASE_URL ?>/index.php" class="btn btn-outline-secondary"><i class="fa-solid fa-gauge"></i> رفتن به داشبورد</a>
    <?php endif; ?>
</div>
<?php include __DIR__ . '/includes/footer.php'; ?>
