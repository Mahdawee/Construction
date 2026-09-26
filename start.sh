#!/usr/bin/env bash
# ---------------------------------------------------------------------------
#  اجرای سیستم روی یک پورت (لینوکس / مک)  -  Run the system on a port
# ---------------------------------------------------------------------------
#  استفاده:
#      ./start.sh            → اجرا روی پورت 8080
#      ./start.sh 9000       → اجرا روی پورت 9000
#
#  سپس در یک ترمینال دیگر برای اشتراک‌گذاری با دوستان:
#      ngrok http 8080
# ---------------------------------------------------------------------------
set -u

DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PORT="${1:-8080}"

PHP_BIN="${PHP_BIN:-php}"
if ! command -v "$PHP_BIN" >/dev/null 2>&1; then
    echo "خطا: دستور php پیدا نشد. لطفاً PHP 8 را نصب کنید یا مسیر آن را در متغیر PHP_BIN بدهید."
    echo "Error: php not found. Install PHP 8 or set PHP_BIN=/path/to/php"
    exit 1
fi

# بررسی افزونه‌های لازم
"$PHP_BIN" -r 'exit((int)!(extension_loaded("pdo_mysql") && extension_loaded("mbstring")));' || {
    echo "خطا: افزونه‌های pdo_mysql و mbstring باید در PHP فعال باشند."
    exit 1
}

# چند درخواست هم‌زمان (برای اینکه چند نفر هم‌زمان بتوانند کار کنند)
export PHP_CLI_SERVER_WORKERS="${PHP_CLI_SERVER_WORKERS:-8}"

# نشانی شبکهٔ داخلی برای دسترسی از موبایل/کامپیوترهای دیگر همان شبکه
LAN_IP="$(hostname -I 2>/dev/null | awk '{print $1}')"
[ -z "${LAN_IP:-}" ] && LAN_IP="$(ipconfig getifaddr en0 2>/dev/null || echo '')"

echo "==============================================================="
echo " سیستم مدیریت مالی پروژه‌های ساختمانی"
echo "---------------------------------------------------------------"
echo " روی این کامپیوتر:      http://localhost:${PORT}"
[ -n "${LAN_IP:-}" ] && echo " در شبکهٔ داخلی (وای‌فای): http://${LAN_IP}:${PORT}"
echo " اشتراک‌گذاری با ngrok:  ngrok http ${PORT}"
echo "---------------------------------------------------------------"
echo " برای توقف سرور:  Ctrl + C"
echo "==============================================================="

exec "$PHP_BIN" -S "0.0.0.0:${PORT}" -t "$DIR" "$DIR/router.php"
