# Bonyaad Licence Manager — WPF

این پوشه منبع برنامهٔ دسکتاپ مدیر مجوز است. برنامه به Node.js، مرورگر، مخزن گیت یا `publisher.pem` runtime وابسته نیست.

## ساختار

- `Bonyaad.LicenceManager.Core/` — Ed25519، PEM، فرمت امضاشدهٔ licence و registry؛ مستقل از WPF.
- `Bonyaad.LicenceManager/` — رابط دسکتاپ WPF، RTL و فونت‌های Vazirmatn.
- `Bonyaad.LicenceManager.Core.Tests/` — self-test قابل اجرا بدون باز کردن پنجره.
- `assets/` — فونت‌های استاتیک Regular و Bold که در exe embed می‌شوند.

کلید خصوصی به‌صورت `signing-key.pem` (PKCS#8 Ed25519) کنار exe در `Bonyaad-License-Data/` نگه داشته می‌شود. این فایل راز است و نباید در گیت commit شود. `registry.json` نیز کنار همان فایل کلید است.

## build و آزمون روی ویندوز

```bat
dotnet restore Bonyaad.LicenceManager.Core.Tests\Bonyaad.LicenceManager.Core.Tests.csproj
dotnet run --project Bonyaad.LicenceManager.Core.Tests\Bonyaad.LicenceManager.Core.Tests.csproj -c Release
dotnet publish Bonyaad.LicenceManager\Bonyaad.LicenceManager.csproj -c Release -r win-x64 --self-contained true -p:PublishSingleFile=true -p:IncludeNativeLibrariesForSelfExtract=true -p:PublishReadyToRun=false -o dist
```

خروجی `dist\Bonyaad-License-Manager.exe` است. job `licence-wpf` در workflow دسکتاپ همین مراحل را روی `windows-latest` اجرا می‌کند.

تست‌های core شامل RFC 8032، تطبیق بایت‌بایت با توکن `node:crypto`، HMAC renewal و عملیات registry هستند. برای details عملیاتی به [راهنمای مجوز](../../docs/license.md) مراجعه کنید.
