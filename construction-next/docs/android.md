# ساخت اپ اندروید

اپ اندروید همان پوستهٔ Rust و همان رابط وب ویندوز است، با یک تفاوت: پنجره به‌جای سرویس محلی یا
یک پنجرهٔ دسکتاپ، **وب‌ویو خودِ اکتیویتی اندروید** است. برنامه هیچ داده‌ای روی گوشی نگه نمی‌دارد؛
تنها به همان سرور HTTPS شرکت وصل می‌شود و ناوبری را به همان origin می‌بندد
(`src-tauri/src/lib.rs`).

## چه چیزی در مخزن است و چه چیزی نه

- **در مخزن:** `src-tauri/src/lib.rs` (هر دو پلتفرم)، `src-tauri/src/main.rs` (فقط دسکتاپ)،
  `src-tauri/Cargo.toml` با `[lib]` (staticlib/cdylib/rlib) و
  `.github/workflows/android.yml`.
- **در مخزن نیست:** `src-tauri/gen/` (پروژهٔ تولیدشدهٔ Gradle)، `src-tauri/target/` و هر
  کلید/رمز. هر بار CI پروژه را از نو می‌سازد.

## آدرس سرور

اپ باید بداند به کدام سرور وصل شود. `tauri.conf.json` عمداً آدرسی ندارد؛ همان‌طور که بستهٔ
ویندوزی سرور مشترک آدرس را از `CONSTRUCTION_URL` می‌گیرد، Android هم از همان متغیر می‌گیرد و
آن را به شکل `build.frontendDist` به CLI می‌دهد:

```sh
CONSTRUCTION_URL=https://construction.example.com
npx tauri android build --apk --split-per-abi --ci \
  --config "{\"build\":{\"frontendDist\":\"$CONSTRUCTION_URL\"}}"
```

آدرس باید HTTPS، در ریشهٔ دامنه و بدون query یا نام کاربری باشد. در GitHub یک **Variable**
(یا Secret) به نام `CONSTRUCTION_URL` در Settings → Secrets and variables → Actions تنظیم کنید.
بدون آن، کار CI پیش از ساخت با پیام روشن رد می‌شود.

## پیش‌نیازها (همان چیزی که CI نصب می‌کند)

| ابزار                       | نسخه                                                     |
| --------------------------- | -------------------------------------------------------- |
| Rust                        | stable، با چهار هدف اندروید (`aarch64-linux-android`، `armv7-linux-androideabi`، `i686-linux-android`، `x86_64-linux-android`) |
| JDK                         | **۲۵** — Gradle wrapper قالب ۹.۶ است و JDK بالاتر از ۲۵ را نمی‌پذیرد |
| Android SDK                 | `platform-tools`، یک platform برای API 37، `build-tools` هم‌نسخه |
| Android NDK                 | `29.0.13846066` (`NDK_HOME` باید به همان پوشه اشاره کند)  |
| Node.js                     | ۲۲.۱۲ یا بالاتر                                           |

دو نکتهٔ ریز که ساخت را بی‌دلیل می‌شکنند:

1. **نام پلتفرم API 37** با نسخه‌های قبلی فرق دارد: `platforms;android-37.0` (با `.0`). نام را
   از `sdkmanager --list` بخوانید، نه از حافظه — کار CI همین کار را می‌کند.
2. اگر `NDK_HOME` تنظیم نشود، CLI آخرین پوشهٔ زیر `$ANDROID_HOME/ndk` را برمی‌دارد (مرتب‌سازی
   رشته‌ای)؛ پس وقتی چند NDK نصب است، `NDK_HOME` را صریح بدهید.

## ساخت روی ماشین خودتان

```sh
cd construction-next
npm ci
npx tauri android init --ci --skip-targets-install
npx tauri android build --apk --split-per-abi --target aarch64 --target x86_64 --ci \
  --config '{"build":{"frontendDist":"https://construction.example.com"}}'
```

خروجی‌ها (پوشهٔ `gen/` در Git نیست):

```
src-tauri/gen/android/app/build/outputs/apk/aarch64/release/app-aarch64-release.apk
src-tauri/gen/android/app/build/outputs/apk/x86_64/release/app-x86_64-release.apk
```

بدون `--split-per-abi` یک APK «universal» ساخته می‌شود
(`.../apk/universal/release/app-universal-release.apk`). اگر QEMU/ARM درگیر نباشد،
`x86_64` را حذف کنید تا وقت ساخت کم شود.

> `--target` را در CLI می‌توان چند بار داد؛ فهرست ABIها در `--split-per-abi` باید دست‌کم یکی
> باشد. `init` فقط پروژه را می‌سازد و با `--skip-targets-install` به `rustup` دست نمی‌زند.

## امضا (Signing)

قالب ۲.۱۲.۵ در `app/build.gradle.kts` هیچ `signingConfigs` ندارد، پس بیلد `release` بدون تنظیم
اضافه یا «unsigned» می‌ماند یا با کلید debug. کار CI همین را حل می‌کند: اگر Secretها باشند،
keystore از Base64 باز می‌شود و یک بلوک `signingConfigs` + `signingConfig` به فایل **تولیدشدهٔ**
`gen/android/app/build.gradle.kts` اضافه می‌شود؛ اگر نباشند، یک keystore موقت debug ساخته می‌شود
تا خروجی روی گوشی نصب شود (با هشدار در خلاصهٔ کار).

| Secret                     | معنی                                          |
| -------------------------- | --------------------------------------------- |
| `ANDROID_KEYSTORE_BASE64`  | فایل `.jks`/`.keystore` به Base64             |
| `ANDROID_KEYSTORE_PASSWORD`| رمز keystore                                  |
| `ANDROID_KEY_ALIAS`        | نام کلید (پیش‌فرض `release`)                  |
| `ANDROID_KEY_PASSWORD`     | رمز کلید (پیش‌فرض همان رمز keystore)          |

ساخت keystore تازه (یک بار، برای همیشه نگه دارید — کلید عوض شود، ارتقای نصب ممکن نیست):

```sh
keytool -genkeypair -keystore bonyaad-release.jks -alias bonyaad \
  -keyalg RSA -keysize 2048 -validity 10000
base64 -w0 bonyaad-release.jks > bonyaad-release.jks.b64   # محتوا را در Secret بگذارید
```

کلید و رمزها هرگز در مخزن یا در `gen/` کامیت نمی‌شوند؛ `gen/android/.gitignore` هم
`key.properties` و `keystore.properties` را نادیده می‌گیرد.

## نسخهٔ اپ

نسخه از `package.json`/`tauri.conf.json` خوانده و در `gen/android/app/tauri.properties` نوشته
می‌شود. `versionCode` به‌طور پیش‌فرض `major*1000000 + minor*1000 + patch` است؛ نسخهٔ `0.0.0`
پذیرفته نمی‌شود.

## CI

`.github/workflows/android.yml` روی `ubuntu-latest`:

1. بررسی `CONSTRUCTION_URL`.
2. Node 22، JDK 25 (temurin)، Rust با چهار هدف اندروید، کش Cargo.
3. نصب SDK/NDK با `sdkmanager` (نام پلتفرم API 37 از `--list` خوانده می‌شود) و تنظیم
   `NDK_HOME`.
4. `npm ci`.
5. `npx tauri android init --ci --skip-targets-install`.
6. آماده‌سازی امضا (بخش بالا).
7. `npx tauri android build --apk --split-per-abi --target aarch64 --target x86_64`.
8. جمع‌کردن APKها و بارگذاری به نام `bonyaad-construction-android`.

## بررسی در این محیط

در محیطی که این کار در آن نوشته شد نه `cargo`/`rustc` بود و نه Android SDK؛ پس **هیچ‌کدام از
کارهای CI و دستورهای بالا واقعاً اجرا نشده‌اند**. چیزهایی که بررسی شدند:

- `src-tauri/src/lib.rs` و `main.rs` فقط با خواندن کد و مقایسه با منبع Tauri v2.12.5 (نه با
  کامپایل) نوشته شدند؛
- فایل‌های `ci.yml`، `desktop.yml` و `android.yml` با تجزیه‌گر YAML خوانده شدند؛
- وصلهٔ `app/build.gradle.kts` روی همان قالب واقعی ۲.۱۲.۵ در یک پوشهٔ موقت اجرا شد و
  خروجی‌اش درست بود.

پس اولین اجرای این کارها باید با دقت نگاه شود؛ اگر جایی قالب یا نسخهٔ ابزار عوض شده باشد،
خروجی خطا می‌گوید کجا.
