<?php
/**
 * این صفحه از نسخه ۲.۳ در بخش «کهاته‌ها و بیلانس‌ها» ادغام شده است.
 * برای اینکه لینک‌ها و بوکمارک‌های قدیمی خراب نشوند، درخواست با همان فیلترها
 * به صفحهٔ تازه هدایت می‌شود.
 */
require_once __DIR__ . '/../config/config.php';
require_once __DIR__ . '/../includes/auth.php';

$user = requireLogin();
$pdo = getDb();
$projectId = requireCurrentProject($pdo, $user);

$params = ['project_id' => $projectId];
// نوع قدیمی «kahta:S» به «S» تبدیل می‌شود
$type = trim($_GET['type'] ?? '');
if (strpos($type, 'kahta:') === 0) { $type = substr($type, 6); }
if ($type !== '')                    { $params['type'] = $type; }
if (trim($_GET['q'] ?? '') !== '')   { $params['q']    = trim($_GET['q']); }
if (trim($_GET['cur'] ?? '') !== '') { $params['cur']  = trim($_GET['cur']); }
if (!empty($_GET['open']))           { $params['open'] = 1; }

redirect(BASE_URL . '/kahta/list.php?' . http_build_query($params));
