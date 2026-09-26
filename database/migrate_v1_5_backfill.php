<?php
/**
 * اسکریپت یک‌بار مصرف: ساخت خودکار کهاته برای مشتریان و کارمندان موجود که هنوز
 * به هیچ کهاته‌ای متصل نیستند (Backfill نسخه ۱.۵).
 *
 * نحوهٔ استفاده: پس از اجرای migrate_v1_5_auto_kahta.sql، با یک حساب super_admin
 * وارد سیستم شوید و این فایل را مستقیماً در مرورگر باز کنید، مثلاً:
 *   http://localhost/Construction-Company-System/database/migrate_v1_5_backfill.php
 * اجرای دوبارهٔ این اسکریپت بی‌خطر است (فقط رکوردهای بدون کهاته را پردازش می‌کند).
 * پس از اطمینان از اجرای موفق، برای امنیت بیشتر می‌توانید این فایل را حذف نمائید.
 */
require_once __DIR__ . '/../config/config.php';
require_once __DIR__ . '/../includes/auth.php';

$user = requireLogin();
if ($user['role_key'] !== 'super_admin') {
    http_response_code(403);
    die('این عملیات فقط توسط سوپر ادمین قابل اجراست.');
}

$pdo = getDb();

header('Content-Type: text/html; charset=utf-8');
echo '<!DOCTYPE html><html lang="fa" dir="rtl"><head><meta charset="utf-8"><title>Backfill کهاته - نسخه ۱.۵</title>';
echo '<style>body{font-family:Tahoma,Arial,sans-serif;padding:20px;background:#f2f4f7} .ok{color:#0a7a2f} .box{background:#fff;border:1px solid #ddd;border-radius:6px;padding:14px;margin-bottom:12px}</style></head><body>';
echo '<h2>نتیجهٔ Backfill خودکار کهاته (نسخه ۱.۵)</h2>';

$totalCustomers = 0;
$totalEmployees = 0;

// --- مشتریان بدون کهاته ---
$custStmt = $pdo->query("SELECT id, project_id, name, phone FROM customers WHERE kahta_account_id IS NULL");
$customersToFix = $custStmt->fetchAll();
echo '<div class="box"><strong>مشتریان بدون کهاته یافت‌شده: ' . count($customersToFix) . '</strong><ul>';
foreach ($customersToFix as $cu) {
    $kahtaId = createAutoKahtaAccount($pdo, (int)$cu['project_id'], 'U', $cu['name'], $cu['phone'] ?: null, 'ایجاد خودکار (Backfill) برای مشتری: ' . $cu['name']);
    if ($kahtaId) {
        $pdo->prepare('UPDATE customers SET kahta_account_id = :kid WHERE id = :id')->execute([':kid' => $kahtaId, ':id' => $cu['id']]);
        auditLog('create', 'kahta_accounts', $kahtaId, 'ایجاد خودکار (Backfill) کهاته برای مشتری: ' . $cu['name']);
        $totalCustomers++;
        echo '<li class="ok">مشتری «' . htmlspecialchars($cu['name']) . '» (پروژه #' . (int)$cu['project_id'] . ') — کهاتهٔ جدید ساخته شد.</li>';
    } else {
        echo '<li>مشتری «' . htmlspecialchars($cu['name']) . '» — ساخت کهاته ناموفق بود (نام خالی یا نوع کهاته یافت نشد).</li>';
    }
}
echo '</ul></div>';

// --- کارمندان بدون کهاته ---
$empStmt = $pdo->query("SELECT id, project_id, full_name, phone FROM employees WHERE kahta_account_id IS NULL");
$employeesToFix = $empStmt->fetchAll();
echo '<div class="box"><strong>کارمندان بدون کهاته یافت‌شده: ' . count($employeesToFix) . '</strong><ul>';
foreach ($employeesToFix as $em) {
    $kahtaId = createAutoKahtaAccount($pdo, (int)$em['project_id'], 'S', $em['full_name'], $em['phone'] ?: null, 'ایجاد خودکار (Backfill) برای کارمند: ' . $em['full_name']);
    if ($kahtaId) {
        $pdo->prepare('UPDATE employees SET kahta_account_id = :kid WHERE id = :id')->execute([':kid' => $kahtaId, ':id' => $em['id']]);
        auditLog('create', 'kahta_accounts', $kahtaId, 'ایجاد خودکار (Backfill) کهاته برای کارمند: ' . $em['full_name']);
        $totalEmployees++;
        echo '<li class="ok">کارمند «' . htmlspecialchars($em['full_name']) . '» (پروژه #' . (int)$em['project_id'] . ') — کهاتهٔ جدید ساخته شد.</li>';
    } else {
        echo '<li>کارمند «' . htmlspecialchars($em['full_name']) . '» — ساخت کهاته ناموفق بود (نام خالی یا نوع کهاته یافت نشد).</li>';
    }
}
echo '</ul></div>';

echo '<div class="box"><strong>خلاصه:</strong> ' . $totalCustomers . ' کهاتهٔ مشتری و ' . $totalEmployees . ' کهاتهٔ کارمند به‌طور خودکار ساخته و متصل شد.</div>';
echo '<p>برای امنیت بیشتر، اکنون می‌توانید این فایل (migrate_v1_5_backfill.php) را از سرور حذف نمائید.</p>';
echo '</body></html>';
