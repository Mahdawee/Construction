<?php
/**
 * صفحهٔ راهنمای به‌روزرسانی دیتابیس
 * وقتی نمایش داده می‌شود که جدول‌های یک بخش جدید وجود نداشته باشند و برنامه هم
 * (به‌دلیل نداشتن دسترسی CREATE) نتوانسته باشد آن‌ها را بسازد.
 * متغیرها از includes/schema.php می‌آیند.
 */
if (!defined('APP_NAME')) {
    require_once __DIR__ . '/../config/config.php';
    require_once __DIR__ . '/../includes/auth.php';
    requireLogin();
}

$__status  = $GLOBALS['__schema_error'] ?? ['missing' => [], 'error' => ''];
$__file    = $GLOBALS['__schema_file'] ?? 'migrate_v2_2_materials.sql';
$__section = $GLOBALS['__schema_section'] ?? '';
$pageTitle = 'به‌روزرسانی دیتابیس لازم است';

include __DIR__ . '/../includes/header.php';
?>
<div class="card" style="max-width:900px">
    <div class="card-header bg-warning-subtle">
        <i class="fa-solid fa-database"></i> به‌روزرسانی دیتابیس لازم است
        <?= $__section ? ' — ' . e($__section) : '' ?>
    </div>
    <div class="card-body">
        <p>
            فایل‌های نسخهٔ جدید برنامه نصب شده‌اند، اما جدول‌های زیر هنوز در دیتابیس شما وجود ندارند
            و برنامه هم نتوانست آن‌ها را به‌طور خودکار بسازد:
        </p>
        <ul>
            <?php foreach (($__status['missing'] ?? []) as $__t): ?>
            <li><code><?= e($__t) ?></code></li>
            <?php endforeach; ?>
        </ul>

        <?php if (!empty($__status['error'])): ?>
        <div class="alert alert-danger py-2">
            <strong>پیام دیتابیس:</strong> <span dir="ltr"><?= e($__status['error']) ?></span>
        </div>
        <?php endif; ?>

        <hr>
        <h6 class="fw-bold">روش رفع (یک‌بار برای همیشه):</h6>
        <ol class="mb-3">
            <li>در مرورگر به آدرس <code dir="ltr">http://localhost/phpmyadmin</code> بروید.</li>
            <li>از ستون چپ دیتابیس <code dir="ltr"><?= e(defined('DB_NAME') ? DB_NAME : 'construction_company_system') ?></code> را انتخاب کنید.</li>
            <li>روی زبانهٔ <strong>Import</strong> (وارد کردن) کلیک کنید.</li>
            <li>فایل زیر را انتخاب و دکمهٔ <strong>Go</strong> را بزنید:
                <div class="mt-1"><code dir="ltr">Construction-Company-System/database/<?= e($__file) ?></code></div>
            </li>
            <li>سپس همین صفحه را دوباره باز کنید.</li>
        </ol>
        <p class="text-muted small mb-3">
            این فایل هیچ داده یا جدول موجودی را حذف یا تغییر نمی‌دهد و اجرای دوبارهٔ آن بی‌خطر است.
        </p>

        <a href="<?= BASE_URL ?>/index.php" class="btn btn-secondary"><i class="fa-solid fa-house"></i> بازگشت به داشبورد</a>
        <a href="" class="btn btn-primary"><i class="fa-solid fa-rotate"></i> تلاش دوباره</a>
    </div>
</div>
<?php include __DIR__ . '/../includes/footer.php'; ?>
