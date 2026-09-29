<?php
/**
 * سربرگ مشترک تمام صفحات (باید بعد از require شدن auth.php و پس از requireLogin() فراخوانی شود)
 * متغیر اختیاری $pageTitle قبل از include تعریف شود.
 */
$__user = currentUser();
$__pdo = getDb();
$__projects = $__user ? accessibleProjects($__pdo, $__user) : [];
$__currentProjectId = $__user ? getCurrentProjectId($__pdo, $__user) : null;
$pageTitle = $pageTitle ?? APP_NAME;

// لوگوی شرکت مرتبط با پروژه جاری (یا شرکت کاربر در صورت نبود پروژه انتخاب‌شده) برای نمایش در نوار کناری
$__companyLogo = null;
if ($__currentProjectId) {
    $__logoStmt = $__pdo->prepare('SELECT c.logo_path FROM projects p JOIN companies c ON c.id = p.company_id WHERE p.id = :pid');
    $__logoStmt->execute([':pid' => $__currentProjectId]);
    $__companyLogo = $__logoStmt->fetchColumn() ?: null;
} elseif ($__user && !empty($__user['company_id'])) {
    $__logoStmt = $__pdo->prepare('SELECT logo_path FROM companies WHERE id = :cid');
    $__logoStmt->execute([':cid' => $__user['company_id']]);
    $__companyLogo = $__logoStmt->fetchColumn() ?: null;
}

// هشدار: پروژهٔ جاری تکمیل یا معلق است ولی هنوز رکورد تازه پذیرفته می‌شود
$projectStatusWarning = null;
if ($__currentProjectId) {
    $__st = $__pdo->prepare('SELECT status, name FROM projects WHERE id = :pid');
    $__st->execute([':pid' => $__currentProjectId]);
    $__row = $__st->fetch();
    if ($__row && in_array($__row['status'], ['completed', 'suspended'], true)) {
        $projectStatusWarning = 'پروژهٔ «' . $__row['name'] . '» '
            . ($__row['status'] === 'completed' ? 'تکمیل‌شده' : 'معلق')
            . ' است؛ ثبت رکورد تازه در آن معمولاً لازم نیست.';
    }
}

$roleLabels = [
    'super_admin' => 'سوپر ادمین',
    'project_manager' => 'مدیر پروژه',
    'accountant' => 'محاسب',
    'viewer' => 'ناظر',
];
$currentRoute = basename($_SERVER['SCRIPT_NAME']);
$currentDir = basename(dirname($_SERVER['SCRIPT_NAME']));
function navActive(string $dir, string $wantDir): string
{
    return $dir === $wantDir ? 'active' : '';
}
?>
<!DOCTYPE html>
<html lang="<?= e(currentLang()) ?>" dir="<?= e(langDir()) ?>">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover">
<title><?= e($pageTitle) ?> | <?= e(APP_NAME) ?></title>
<link rel="stylesheet" href="<?= i18nBootstrapCss() ?>">
<link rel="stylesheet" href="<?= BASE_URL ?>/assets/vendor/fontawesome/css/all.min.css">
<link rel="stylesheet" href="<?= BASE_URL ?>/assets/css/fonts.css?v=<?= e(APP_VERSION) ?>">
<link rel="stylesheet" href="<?= BASE_URL ?>/assets/css/style.css?v=<?= e(APP_VERSION) ?>">
</head>
<body>
<script>
// اعمال فوری وضعیت پنهان/نمایان بودن نوار کناری (پیش از رسم صفحه) تا از چشمک زدن جلوگیری شود
(function () {
    try {
        if (localStorage.getItem('ccs_sidebar_collapsed') === '1') {
            document.body.classList.add('sidebar-collapsed');
        }
    } catch (e) {}
})();
</script>
<div class="app-wrapper">
    <?php if ($__user): ?>
    <aside class="sidebar" id="sidebar">
        <div class="brand">
            <?php if ($__companyLogo): ?>
            <img src="<?= BASE_URL ?>/company_logos/<?= e($__companyLogo) ?>" alt="لوگو" style="height:28px;max-width:110px;object-fit:contain;vertical-align:middle;margin-left:6px;border-radius:3px;background:#fff">
            <?php else: ?>
            <i class="fa-solid fa-building"></i>
            <?php endif; ?>
            <?= e(APP_NAME) ?>
        </div>
        <nav class="nav flex-column py-2">
            <a class="nav-link <?= $currentRoute === 'index.php' ? 'active' : '' ?>" href="<?= BASE_URL ?>/index.php"><i class="fa-solid fa-gauge"></i> داشبورد</a>

            <?php if (canManageCompanies($__user)): ?>
            <div class="nav-section-title">مدیریت سیستم</div>
            <a class="nav-link <?= navActive($currentDir,'companies') ?>" href="<?= BASE_URL ?>/companies/list.php"><i class="fa-solid fa-city"></i> مشخصات شرکت</a>
            <?php endif; ?>

            <?php if (canManageProjects($__user)): ?>
            <a class="nav-link <?= navActive($currentDir,'projects') ?>" href="<?= BASE_URL ?>/projects/list.php"><i class="fa-solid fa-diagram-project"></i> پروژه‌ها</a>
            <?php endif; ?>

            <?php if (canManageUsers($__user)): ?>
            <a class="nav-link <?= navActive($currentDir,'users') ?>" href="<?= BASE_URL ?>/users/list.php"><i class="fa-solid fa-users-gear"></i> کاربران</a>
            <?php endif; ?>

            <?php if (!empty($__projects)): ?>
            <div class="nav-section-title">پروژه جاری</div>
            <a class="nav-link <?= navActive($currentDir,'kahta') ?>" href="<?= BASE_URL ?>/kahta/list.php"><i class="fa-solid fa-people-group"></i> کهاته‌ها و بیلانس‌ها</a>
            <a class="nav-link <?= navActive($currentDir,'receipts') ?>" href="<?= BASE_URL ?>/receipts/list.php"><i class="fa-solid fa-money-bill-transfer"></i> رسیدات پول</a>
            <a class="nav-link <?= navActive($currentDir,'expenses') ?>" href="<?= BASE_URL ?>/expenses/list.php"><i class="fa-solid fa-file-invoice-dollar"></i> مصارف</a>
            <a class="nav-link <?= navActive($currentDir,'advances') ?>" href="<?= BASE_URL ?>/advances/list.php"><i class="fa-solid fa-hand-holding-dollar"></i> پیش‌پرداخت‌ها</a>
            <a class="nav-link <?= (navActive($currentDir,'sarafi') ?: navActive($currentDir,'revenue')) ?>" href="<?= BASE_URL ?>/sarafi/statement.php"><i class="fa-solid fa-building-columns"></i> حساب صرافی</a>
            <a class="nav-link <?= navActive($currentDir,'reports') ?>" href="<?= BASE_URL ?>/reports/project_report.php"><i class="fa-solid fa-chart-column"></i> راپور پروژه</a>

            <div class="nav-section-title">مدیریت پروژه</div>
            <a class="nav-link <?= navActive($currentDir,'customers') ?>" href="<?= BASE_URL ?>/customers/list.php"><i class="fa-solid fa-address-book"></i> مشتریان</a>
            <a class="nav-link <?= (navActive($currentDir,'contracts') ?: navActive($currentDir,'settlements')) ?>" href="<?= BASE_URL ?>/contracts/list.php"><i class="fa-solid fa-file-signature"></i> قراردادها و تسویه</a>
            <a class="nav-link <?= $currentDir === 'machinery' && $currentRoute !== 'logbook.php' ? 'active' : '' ?>" href="<?= BASE_URL ?>/machinery/list.php"><i class="fa-solid fa-truck"></i> ماشین‌آلات</a>
            <a class="nav-link <?= $currentDir === 'machinery' && $currentRoute === 'logbook.php' ? 'active' : '' ?>" href="<?= BASE_URL ?>/machinery/logbook.php"><i class="fa-solid fa-book"></i> لاگ‌بوک ماشین‌آلات</a>
            <a class="nav-link <?= $currentDir === 'materials' && $currentRoute !== 'purchases.php' ? 'active' : '' ?>" href="<?= BASE_URL ?>/materials/list.php"><i class="fa-solid fa-cubes"></i> مواد ساختمانی</a>
            <a class="nav-link <?= $currentDir === 'materials' && $currentRoute === 'purchases.php' ? 'active' : '' ?>" href="<?= BASE_URL ?>/materials/purchases.php"><i class="fa-solid fa-truck-ramp-box"></i> خرید مواد</a>
            <a class="nav-link <?= navActive($currentDir,'employees') ?>" href="<?= BASE_URL ?>/employees/list.php"><i class="fa-solid fa-users-line"></i> منابع بشری</a>
            <a class="nav-link <?= navActive($currentDir,'attendance') ?>" href="<?= BASE_URL ?>/attendance/daily.php"><i class="fa-solid fa-calendar-check"></i> حاضری روزانه</a>
            <a class="nav-link <?= navActive($currentDir,'payroll') ?>" href="<?= BASE_URL ?>/payroll/list.php"><i class="fa-solid fa-sack-dollar"></i> معاشات کارمندان</a>
            <a class="nav-link <?= navActive($currentDir,'leaves') ?>" href="<?= BASE_URL ?>/leaves/list.php"><i class="fa-solid fa-plane-departure"></i> مرخصی‌ها</a>
            <?php endif; ?>

            <?php if (canManageCategories($__user)): ?>
            <div class="nav-section-title">تنظیمات</div>
            <a class="nav-link <?= $currentDir === 'settings' && $currentRoute === 'categories.php' ? 'active' : '' ?>" href="<?= BASE_URL ?>/settings/categories.php"><i class="fa-solid fa-sliders"></i> کتگوری‌های مصرف</a>
            <?php endif; ?>
            <?php if (canManageProjects($__user)): ?>
            <a class="nav-link <?= $currentDir === 'settings' && $currentRoute === 'sarafi.php' ? 'active' : '' ?>" href="<?= BASE_URL ?>/settings/sarafi.php"><i class="fa-solid fa-money-bill-wave"></i> شرکت‌های صرافی</a>
            <?php endif; ?>
            <?php if ($__user['role_key'] === 'super_admin'): ?>
            <a class="nav-link <?= navActive($currentDir,'audit') ?>" href="<?= BASE_URL ?>/audit/list.php"><i class="fa-solid fa-clock-rotate-left"></i> ثبت فعالیت‌ها</a>
            <a class="nav-link <?= $currentDir === 'settings' && $currentRoute === 'period_lock.php' ? 'active' : '' ?>" href="<?= BASE_URL ?>/settings/period_lock.php"><i class="fa-solid fa-lock"></i> قفل دورهٔ مالی</a>
            <a class="nav-link <?= $currentDir === 'settings' && $currentRoute === 'backup.php' ? 'active' : '' ?>" href="<?= BASE_URL ?>/settings/backup.php"><i class="fa-solid fa-download"></i> پشتیبان‌گیری</a>
            <a class="nav-link <?= $currentDir === 'settings' && $currentRoute === 'sample_data.php' ? 'active' : '' ?>" href="<?= BASE_URL ?>/settings/sample_data.php"><i class="fa-solid fa-flask"></i> دیتای نمونه (آزمایشی)</a>
            <?php endif; ?>
        </nav>
    </aside>
    <!-- پرده پشت نوار کناری در موبایل: با کلیک/لمس روی آن نوار کناری بسته می‌شود -->
    <div class="sidebar-backdrop no-print" id="sidebarBackdrop" tabindex="-1" aria-hidden="true"></div>
    <?php endif; ?>

    <div class="main-content">
        <?php if ($__user): ?>
        <div class="topbar">
            <div class="d-flex align-items-center gap-2 topbar-start">
                <button type="button" class="btn btn-sm btn-outline-secondary d-lg-none no-print" id="sidebarMobileBtn"
                        aria-controls="sidebar" aria-expanded="false" aria-label="نمایش/پنهان کردن منو"
                        title="نمایش/پنهان کردن منو" onclick="toggleSidebarMobile()"><i class="fa-solid fa-bars"></i></button>
                <button type="button" class="btn btn-sm btn-outline-secondary d-none d-lg-inline-block no-print" id="sidebarToggleBtn" title="پنهان/نمایان کردن نوار کناری" onclick="toggleSidebarCollapse()"><i class="fa-solid fa-bars"></i></button>
                <h5 class="mb-0 page-title"><?= e($pageTitle) ?></h5>
            </div>
            <div class="d-flex align-items-center gap-2 no-print topbar-end">
                <?php if (!empty($__projects)): ?>
                <form method="get" class="d-flex align-items-center gap-1 project-picker">
                    <?php foreach ($_GET as $k => $v) { if ($k !== 'project_id' && !is_array($v)) echo '<input type="hidden" name="'.e($k).'" value="'.e($v).'">'; } ?>
                    <select name="project_id" class="form-select form-select-sm" onchange="this.form.submit()" aria-label="انتخاب پروژه جاری">
                        <?php foreach ($__projects as $__p): ?>
                        <option value="<?= (int)$__p['id'] ?>" <?= (int)$__p['id'] === (int)$__currentProjectId ? 'selected' : '' ?>>
                            <?= e($__p['company_name']) ?> - <?= e($__p['name']) ?>
                        </option>
                        <?php endforeach; ?>
                    </select>
                </form>
                <?php endif; ?>
                <?= i18nLanguageSwitcher() ?>
                <div class="dropdown user-menu">
                    <button class="btn btn-sm btn-light dropdown-toggle" type="button" data-bs-toggle="dropdown">
                        <i class="fa-solid fa-user-circle"></i> <span class="user-name"><?= e($__user['full_name']) ?></span>
                        <span class="badge bg-secondary badge-role"><?= e($roleLabels[$__user['role_key']] ?? $__user['role_key']) ?></span>
                    </button>
                    <ul class="dropdown-menu dropdown-menu-end">
                        <li><a class="dropdown-item" href="<?= BASE_URL ?>/profile.php"><i class="fa-solid fa-id-badge"></i> مشخصات من</a></li>
                        <li><hr class="dropdown-divider"></li>
                        <li><a class="dropdown-item text-danger" href="<?= BASE_URL ?>/logout.php"><i class="fa-solid fa-right-from-bracket"></i> خروج</a></li>
                    </ul>
                </div>
            </div>
        </div>
        <?php endif; ?>
        <div class="page-body">
            <?php if (!empty($projectStatusWarning)): ?>
            <div class="alert alert-warning py-2 no-print" role="alert">
                <i class="fa-solid fa-triangle-exclamation"></i> <?= e($projectStatusWarning) ?>
            </div>
            <?php endif; ?>
            <?php foreach (getFlashes() as $f): ?>
            <div class="alert alert-<?= e($f['type']) ?> alert-dismissible fade show no-print" role="alert">
                <?= e($f['message']) ?>
                <button type="button" class="btn-close" data-bs-dismiss="alert"></button>
            </div>
            <?php endforeach; ?>
