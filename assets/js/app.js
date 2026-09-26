// اسکریپت‌های عمومی رابط کاربری

// پنهان/نمایان کردن نوار کناری (ریبون طرف راست) در حالت دسکتاپ - وضعیت در مرورگر ذخیره می‌شود
function toggleSidebarCollapse() {
    document.body.classList.toggle('sidebar-collapsed');
    try {
        localStorage.setItem('ccs_sidebar_collapsed', document.body.classList.contains('sidebar-collapsed') ? '1' : '0');
    } catch (e) {}
}

document.addEventListener('DOMContentLoaded', function () {
    // تایید حذف
    document.querySelectorAll('[data-confirm]').forEach(function (el) {
        el.addEventListener('click', function (e) {
            if (!confirm(el.getAttribute('data-confirm'))) {
                e.preventDefault();
            }
        });
    });

    // فعال‌سازی خودکار tooltip های بوت‌استرپ
    var tooltips = document.querySelectorAll('[data-bs-toggle="tooltip"]');
    tooltips.forEach(function (el) { new bootstrap.Tooltip(el); });
});
