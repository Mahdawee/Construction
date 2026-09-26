// اسکریپت‌های عمومی رابط کاربری
// (پشتیبانی از موبایل/تبلت: باز و بسته شدن درست نوار کناری، بستن با لمس بیرون، ESC و کشیدن انگشت)

var CCS_MOBILE_QUERY = '(max-width: 991.98px)';

/** آیا چیدمان فعلی موبایل/تبلت است؟ */
function ccsIsMobileLayout() {
    return window.matchMedia(CCS_MOBILE_QUERY).matches;
}

function ccsSidebar() { return document.getElementById('sidebar'); }
function ccsSidebarButton() { return document.getElementById('sidebarMobileBtn'); }

/** باز کردن نوار کناری در موبایل */
function openSidebar() {
    var sidebar = ccsSidebar();
    if (!sidebar) { return; }
    document.body.classList.add('sidebar-open');
    sidebar.classList.add('show'); // سازگاری با نسخه‌های قبلی
    var btn = ccsSidebarButton();
    if (btn) { btn.setAttribute('aria-expanded', 'true'); }
}

/** بستن نوار کناری در موبایل */
function closeSidebar() {
    var sidebar = ccsSidebar();
    if (!sidebar) { return; }
    document.body.classList.remove('sidebar-open');
    sidebar.classList.remove('show');
    var btn = ccsSidebarButton();
    if (btn) { btn.setAttribute('aria-expanded', 'false'); }
}

/** باز/بسته کردن نوار کناری در موبایل (دکمهٔ ☰ در نوار بالا) */
function toggleSidebarMobile() {
    if (document.body.classList.contains('sidebar-open')) {
        closeSidebar();
    } else {
        openSidebar();
    }
}

/** پنهان/نمایان کردن نوار کناری (ریبون طرف راست) در حالت دسکتاپ - وضعیت در مرورگر ذخیره می‌شود */
function toggleSidebarCollapse() {
    document.body.classList.toggle('sidebar-collapsed');
    try {
        localStorage.setItem('ccs_sidebar_collapsed', document.body.classList.contains('sidebar-collapsed') ? '1' : '0');
    } catch (e) {}
}

document.addEventListener('DOMContentLoaded', function () {
    var sidebar = ccsSidebar();
    var backdrop = document.getElementById('sidebarBackdrop');
    var toggleBtn = ccsSidebarButton();

    // ---- ۱) بستن نوار کناری با کلیک/لمس روی پردهٔ پشت آن ----
    if (backdrop) {
        backdrop.addEventListener('click', closeSidebar);
        backdrop.addEventListener('touchstart', function (e) {
            closeSidebar();
        }, { passive: true });
    }

    // ---- ۲) بستن با کلیک/لمس در هر نقطهٔ بیرون از نوار کناری ----
    document.addEventListener('pointerdown', function (e) {
        if (!document.body.classList.contains('sidebar-open')) { return; }
        if (!sidebar) { return; }
        if (sidebar.contains(e.target)) { return; }
        if (toggleBtn && (toggleBtn === e.target || toggleBtn.contains(e.target))) { return; }
        closeSidebar();
    }, true);

    // ---- ۳) بستن با کلید Escape ----
    document.addEventListener('keydown', function (e) {
        if ((e.key === 'Escape' || e.key === 'Esc') && document.body.classList.contains('sidebar-open')) {
            closeSidebar();
            if (toggleBtn) { toggleBtn.focus(); }
        }
    });

    // ---- ۴) بستن پس از انتخاب یکی از لینک‌های منو ----
    if (sidebar) {
        sidebar.querySelectorAll('a.nav-link').forEach(function (link) {
            link.addEventListener('click', function () {
                if (ccsIsMobileLayout()) { closeSidebar(); }
            });
        });

        // ---- ۵) بستن با کشیدن انگشت به سمت لبهٔ صفحه ----
        var touchStartX = null;
        var touchStartY = null;
        sidebar.addEventListener('touchstart', function (e) {
            if (!e.touches || e.touches.length !== 1) { return; }
            touchStartX = e.touches[0].clientX;
            touchStartY = e.touches[0].clientY;
        }, { passive: true });
        sidebar.addEventListener('touchend', function (e) {
            if (touchStartX === null || !e.changedTouches || !e.changedTouches.length) { return; }
            var dx = e.changedTouches[0].clientX - touchStartX;
            var dy = e.changedTouches[0].clientY - touchStartY;
            var rtl = (document.documentElement.getAttribute('dir') || 'rtl') !== 'ltr';
            if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy)) {
                if ((rtl && dx > 0) || (!rtl && dx < 0)) { closeSidebar(); }
            }
            touchStartX = null;
            touchStartY = null;
        }, { passive: true });
    }

    // ---- ۶) هنگام بزرگ شدن صفحه (چرخاندن موبایل یا دسکتاپ) حالت باز پاک شود ----
    var mq = window.matchMedia(CCS_MOBILE_QUERY);
    var onChange = function (ev) {
        if (!ev.matches) { closeSidebar(); }
    };
    if (mq.addEventListener) {
        mq.addEventListener('change', onChange);
    } else if (mq.addListener) {
        mq.addListener(onChange);
    }
    window.addEventListener('orientationchange', function () {
        if (!ccsIsMobileLayout()) { closeSidebar(); }
    });

    // ---- ۷) تایید حذف ----
    document.querySelectorAll('[data-confirm]').forEach(function (el) {
        el.addEventListener('click', function (e) {
            if (!confirm(el.getAttribute('data-confirm'))) {
                e.preventDefault();
            }
        });
    });

    // ---- ۸) فعال‌سازی خودکار tooltip های بوت‌استرپ ----
    var tooltips = document.querySelectorAll('[data-bs-toggle="tooltip"]');
    tooltips.forEach(function (el) {
        if (window.bootstrap && bootstrap.Tooltip) { new bootstrap.Tooltip(el); }
    });

    // ---- ۹) هر جدولی که داخل قاب اسکرول‌شونده نباشد، در موبایل از صفحه بیرون نزند ----
    document.querySelectorAll('table.table').forEach(function (table) {
        if (!table.closest('.table-responsive')) {
            var wrapper = document.createElement('div');
            wrapper.className = 'table-responsive';
            table.parentNode.insertBefore(wrapper, table);
            wrapper.appendChild(table);
        }
    });
});
