<?php
/**
 * این سیستم برای یک شرکت (با چندین پروژه) طراحی شده است، بنابراین به‌جای فهرست شرکت‌ها
 * کاربر مستقیماً به صفحه «مشخصات شرکت» (فرم ویرایش تنها شرکت موجود) هدایت می‌شود.
 * در صورت نبود هیچ شرکتی (نصب کاملاً جدید)، به فرم ایجاد شرکت هدایت می‌شود.
 */
require_once __DIR__ . '/../config/config.php';
require_once __DIR__ . '/../includes/auth.php';

$user = requireRole(['super_admin']);
$pdo = getDb();

$companyId = (int)($pdo->query('SELECT id FROM companies ORDER BY id LIMIT 1')->fetchColumn() ?: 0);

if ($companyId) {
    redirect('form.php?id=' . $companyId);
} else {
    redirect('form.php');
}
