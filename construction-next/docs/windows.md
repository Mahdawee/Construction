# ساخت بستهٔ نصب ویندوز (NSIS)

نسخهٔ ویندوز یک کلاینت سبکِ Tauri/WebView2 است و به همان سرور HTTPS شرکت وصل می‌شود. این نصب‌کننده **جایگزین راه‌اندازی سرور نیست** و داده را در یک دیتابیس ناهماهنگِ محلی نگه نمی‌دارد. اگر اینترنت عمومی ندارید ولی شبکهٔ داخلی دارید، یک سرور در LAN با گواهی مورد اعتماد دستگاه‌ها کافی است.

### پیش‌نیاز روی ماشین ساخت ویندوز

- Windows 10/11 و **Node.js 22.12+**.
- [Rust با ابزار MSVC](https://www.rust-lang.org/tools/install)، [Visual Studio Build Tools](https://visualstudio.microsoft.com/visual-cpp-build-tools/) با «Desktop development with C++» و Windows SDK.
- Microsoft Edge WebView2 Runtime (NSIS نیز در صورت نبودن آن این Runtime را نصب می‌کند).
- یک آدرس معتبر HTTPS در ریشهٔ دامنه برای بنیاد. آدرس در زمان ساخت در کلاینت ثبت می‌شود؛ هیچ رمز یا اطلاعات اتصال PostgreSQL داخل بسته قرار نمی‌گیرد.

از PowerShell، در `construction-next/`:

```powershell
rustup target add x86_64-pc-windows-msvc
npm ci
$env:CONSTRUCTION_URL = 'https://construction.example.com'  # آدرس واقعی سرور شرکت
npm run desktop:build
```

خروجی مورد انتظار: `src-tauri/target/x86_64-pc-windows-msvc/release/bundle/nsis/*-setup.exe`. برای ARM64، target مربوط (`aarch64-pc-windows-msvc`) و ابزارهای C++ ARM64 را نصب کنید و `npm run desktop:build -- --arm64` بزنید. استفادهٔ اختیاری از `--offline-webview` نصب‌کنندهٔ Runtime را در بسته می‌گذارد و حجم بزرگ‌تر می‌شود؛ **اپ همچنان برای کار به شبکهٔ سرور نیاز دارد**.

`npm run desktop:build -- --check` با همان متغیر `CONSTRUCTION_URL` تنظیمات را بدون کامپایل چاپ می‌کند. دسترسی native به فایل، shell یا فرمان سفارشی از صفحهٔ سرور داده نشده است؛ کلاینت فقط به همان origin معتبر ناوبری می‌کند. در نسخهٔ منتشرشده، بسته را با گواهی سازمان امضا کنید و از کاربر نخواهید کنترل‌های امنیتی ویندوز را غیرفعال کند.

### قبل از توزیع

1. روی Windows x64/ARM64 مقصد فایل را بسازید و `Cargo.lock` به‌دست‌آمده از نسخهٔ اعتبارسنجی‌شده را برای ساخت‌های بازتولیدپذیر ثبت کنید.
2. نصب روی ویندوز تمیز، بازشدن دامنه با گواهی معتبر، ورود/خروج، تغییر پروژه، بازشدن فایل XLSX، ضمیمه و چاپ/PDF در WebView2 را امتحان کنید. برای چاپ، مرورگر همان دامنه نیز قابل استفاده است.
3. به‌روزرسانی کلاینت، نصب/حذف و نصب Runtime در دستگاهی که WebView2 ندارد را بررسی کنید. هویت بسته (`identifier`) و نام محصول همان نصب را برای upgrade ثابت نگه دارید.

در محیط Linux فعلی فقط تنظیمات بسته با schema خود Tauri و ترکیب آدرس HTTPS بررسی شده‌اند؛ نصب‌کنندهٔ نهایی ساخته، امضا یا روی ویندوز اجرا نشده است.
