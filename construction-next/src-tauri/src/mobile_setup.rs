//! The phone app's first-run screen: «which server does this phone belong to?».
//!
//! The Windows installer is built for one office with the server address baked in
//! (`CONSTRUCTION_URL`). An APK is handed to clerks' phones and cannot carry a fixed address: the
//! same APK is installed in different offices, so the server is entered on the device.
//!
//! The APK therefore ships a small local page (`mobile-static/`, named by
//! `tauri.android.conf.json` as `frontendDist`). When the app opens and no address has been saved
//! yet, the webview stays on that page. The page collects the HTTPS root and calls
//! `save_server_url`, which validates it, stores it in the app's config folder, allows its origin
//! and navigates the window to it. On the next launch the saved address is read straight from disk
//! and the window opens on the office's server — the setup page is never shown again.
//!
//! Navigation stays pinned: the webview may only visit the bundled setup page's own origin and the
//! origin of the address the clerk saved. Because an APK can be built with no server address at
//! all, the Android build no longer needs `CONSTRUCTION_URL`.

use std::path::PathBuf;
use std::sync::{Arc, Mutex};

use tauri::{AppHandle, Manager, Url};

/// The file inside the app's config folder that holds the chosen address.
const ADDRESS_FILE: &str = "server-url.txt";

/// The origins the webview may visit: the bundled setup page, plus the saved server (if any).
pub(crate) type Allowed = Arc<Mutex<Vec<Url>>>;

/// Tauri serves the bundled page over its custom protocol; on Android that is
/// `http://tauri.localhost`.
pub(crate) fn local_origin() -> Url {
    Url::parse("http://tauri.localhost/").expect("the local origin is a valid URL")
}

fn address_path(app: &AppHandle) -> tauri::Result<PathBuf> {
    Ok(app.path().app_config_dir()?.join(ADDRESS_FILE))
}

/// Reads the saved server address, if one was written and still passes the rules below.
pub(crate) fn saved_address(app: &AppHandle) -> Option<Url> {
    let text = std::fs::read_to_string(address_path(app).ok()?).ok()?;
    normalize(&text).ok()
}

/// Accepts only an HTTPS root with no path, query, fragment or credentials — the same rule the
/// Windows shared build applies to `CONSTRUCTION_URL`.
///
/// The error text is shown to the clerk on the setup page, so it is written in Persian.
pub(crate) fn normalize(input: &str) -> Result<Url, String> {
    let trimmed = input.trim();
    if trimmed.is_empty() {
        return Err("آدرس سرور را وارد کنید.".to_string());
    }
    // A clerk typing «construction.example.com» is not wrong; only the «https://» prefix is missing.
    let candidate = if trimmed.contains("://") {
        trimmed.to_string()
    } else {
        format!("https://{trimmed}")
    };
    let url = Url::parse(&candidate)
        .map_err(|_| "آدرس درست نیست. نمونهٔ درست: https://construction.example.com".to_string())?;
    if url.scheme() != "https" {
        return Err("آدرس باید با https:// شروع شود.".to_string());
    }
    if !url.username().is_empty() || url.password().is_some() {
        return Err("آدرس نباید نام کاربری یا رمز داشته باشد.".to_string());
    }
    if url.query().is_some() || url.fragment().is_some() {
        return Err("آدرس نباید «?» یا «#» داشته باشد.".to_string());
    }
    if url.path() != "/" {
        return Err("آدرس باید فقط ریشهٔ دامنه باشد، بدون مسیر.".to_string());
    }
    let host = url
        .host_str()
        .ok_or_else(|| "آدرس نام میزبان ندارد.".to_string())?;
    // A hostname with no dot («https://server») is a typo, never a public HTTPS address.
    if !host.contains('.') {
        return Err(
            "نام میزبان کامل نیست. نمونهٔ درست: https://construction.example.com".to_string(),
        );
    }
    Ok(url)
}

/// What the setup page reads to show the saved address again.
pub(crate) fn read_saved(app: &AppHandle) -> Option<String> {
    saved_address(app).map(|url| url.to_string())
}

/// Validates and stores the address and widens the navigation pin to it. The caller navigates.
pub(crate) fn store(app: &AppHandle, input: &str) -> Result<Url, String> {
    let parsed = normalize(input)?;
    let path = address_path(app).map_err(|e| format!("ذخیرهٔ آدرس ممکن نشد: {e}"))?;
    if let Some(folder) = path.parent() {
        std::fs::create_dir_all(folder).map_err(|e| format!("ذخیرهٔ آدرس ممکن نشد: {e}"))?;
    }
    std::fs::write(&path, format!("{}\n", parsed.as_str()))
        .map_err(|e| format!("ذخیرهٔ آدرس ممکن نشد: {e}"))?;
    // Allow the newly saved origin before navigating, or the pin would block the very address the
    // clerk just chose.
    if let Some(allowed) = app.try_state::<Allowed>() {
        if let Ok(mut list) = allowed.lock() {
            list.clear();
            list.push(local_origin());
            list.push(parsed.clone());
        }
    }
    Ok(parsed)
}

/// True when `next` is the bundled setup page or the saved server — the pin for the phone window.
pub(crate) fn allows(allowed: &Allowed, next: &Url) -> bool {
    allowed
        .lock()
        .map(|list| list.iter().any(|base| base.origin() == next.origin()))
        .unwrap_or(false)
}

/// Decides where the phone window opens and what its pin allows.
///
/// Returns the URL to load (`None` keeps the bundled setup page) and the origins to pin to.
pub(crate) fn start(app: &AppHandle) -> (Option<Url>, Allowed) {
    let saved = saved_address(app);
    let mut origins = vec![local_origin()];
    // A build made with `--config frontendDist=…` names the office's server directly; its origin
    // must be allowed too, or the pin would block the very page the window opens on.
    if let Some(tauri::utils::config::FrontendDist::Url(url)) = &app.config().build.frontend_dist {
        origins.push(url.clone());
    }
    if let Some(url) = &saved {
        origins.push(url.clone());
    }
    (saved, Arc::new(Mutex::new(origins)))
}
