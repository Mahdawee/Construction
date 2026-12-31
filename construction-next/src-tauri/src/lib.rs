//! The Bonyaad shell: the desktop app and the phone app are one programme.
//!
//! It opens a single window on the office's own HTTPS server — or, for the local Windows fork, on
//! a Node service started beside it — pins every navigation to that window's own origin, and
//! refuses a pop-up. The same code runs on Android: Tauri's generated activity links this library
//! through the `mobile_entry_point` macro, and there the window builder attaches to the activity's
//! own webview instead of opening a desktop window (Tauri's mobile runtime claims the running
//! activity for the first window built). The origin pin is passed to that webview as well (wry's
//! Android navigation override); refusing a pop-up is a desktop-only builder call and the phone
//! relies on its own activity there.
//!
//! The desktop binary lives in `main.rs` and calls [`run`].

use std::io::{Error, ErrorKind};
#[cfg(not(mobile))]
use tauri::utils::config::FrontendDist;
use tauri::utils::config::WebviewUrl;
#[cfg(desktop)]
use tauri::webview::NewWindowResponse;
// `manage`/`try_state` are used by the phone's setup state and by the local Windows backend.
#[cfg(any(mobile, all(feature = "local-installation", windows)))]
use tauri::Manager;
use tauri::WebviewWindowBuilder;

#[cfg(all(feature = "local-installation", not(windows)))]
compile_error!("The local installer builds only on Windows.");
#[cfg(all(feature = "local-installation", windows))]
mod standalone;
#[cfg(mobile)]
mod mobile_setup;

/// The phone's setup page asks which server this phone belongs to. Both commands live here in the
/// crate root so `generate_handler!` resolves them without a module prefix; `mobile_setup` holds the
/// rules, the file and the navigation pin. They exist only on the phone: the Windows app never
/// shows the setup page and has no business letting a page pick a server.
#[cfg(mobile)]
#[tauri::command]
fn current_server_url(app: tauri::AppHandle) -> Option<String> {
    mobile_setup::read_saved(&app)
}

#[cfg(mobile)]
#[tauri::command]
fn save_server_url(app: tauri::AppHandle, url: String) -> Result<String, String> {
    let parsed = mobile_setup::store(&app, &url)?;
    let window = app
        .get_webview_window("main")
        .ok_or_else(|| "پنجرهٔ برنامه در دسترس نیست.".to_string())?;
    window
        .navigate(parsed.clone())
        .map_err(|e| format!("اتصال به سرور ممکن نشد: {e}"))?;
    Ok(parsed.to_string())
}

fn launch() -> tauri::Result<()> {
    // The phone's two setup commands are registered only there; the desktop app registers none.
    #[cfg(mobile)]
    let builder = tauri::Builder::default().invoke_handler(tauri::generate_handler![
        current_server_url,
        save_server_url
    ]);
    #[cfg(not(mobile))]
    let builder = tauri::Builder::default();
    let app = builder
        .setup(|app| {
            // The shell builds its one window itself: that is what lets it point the window at a
            // local service and pin it to one origin. On Android the same builder claims the
            // activity's own webview (the window config's `create:false` keeps Tauri's own startup
            // from building a second one).
            {
                let mut window = app.config().app.windows.first().cloned().ok_or_else(|| {
                    Error::new(ErrorKind::InvalidInput, "A main window must be configured")
                })?;
                // The local Windows fork: the window points at the service this launcher starts.
                #[cfg(all(feature = "local-installation", windows))]
                let backend = {
                    let (backend, url) = standalone::Backend::start(app.handle())?;
                    window.url = WebviewUrl::External(url);
                    backend
                };
                // The phone: the window opens on the saved server, or on the bundled setup page
                // when no address has been entered yet. The pin then allows the setup page's own
                // origin plus the saved server, so a clerk can change the address without the pin
                // rejecting it.
                #[cfg(mobile)]
                let phone_pin = {
                    let (saved, allowed) = mobile_setup::start(app.handle());
                    if let Some(url) = saved {
                        window.url = WebviewUrl::External(url);
                    }
                    let pin = allowed.clone();
                    app.manage(allowed);
                    pin
                };
                // The origin the window is born on — `http://127.0.0.1:<port>` for the local fork
                // and the office's `https://…` server for the shared desktop client.
                #[cfg(not(mobile))]
                let origin = {
                    #[cfg(not(all(feature = "local-installation", windows)))]
                    let _ = &mut window;
                    match &window.url {
                        #[cfg(all(feature = "local-installation", windows))]
                        WebviewUrl::External(url)
                            if url.scheme() == "http" && url.host_str() == Some("127.0.0.1") =>
                        {
                            url.origin()
                        }
                        WebviewUrl::External(url) if url.scheme() == "https" => url.origin(),
                        // The desktop app's configuration names the office's server as
                        // `frontendDist`; the window's own URL is the same server, so its origin is
                        // the one to pin.
                        WebviewUrl::App(_) => match &app.config().build.frontend_dist {
                            Some(FrontendDist::Url(url)) if url.scheme() == "https" => url.origin(),
                            _ => {
                                return Err(Error::new(
                                    ErrorKind::InvalidInput,
                                    "Invalid application origin",
                                )
                                .into());
                            }
                        },
                        _ => {
                            return Err(Error::new(
                                ErrorKind::InvalidInput,
                                "Invalid application origin",
                            )
                            .into());
                        }
                    }
                };
                let builder = WebviewWindowBuilder::from_config(app.handle(), &window)?;
                #[cfg(mobile)]
                let builder = builder.on_navigation(move |next| mobile_setup::allows(&phone_pin, next));
                #[cfg(not(mobile))]
                let builder = builder.on_navigation(move |next| next.origin() == origin);
                #[cfg(desktop)]
                let builder = builder.on_new_window(|_, _| NewWindowResponse::Deny);
                let window = builder.build()?;
                // The taskbar reads the window's own icon. Tauri sets one, but on Windows a window
                // built from a config with no icon of its own inherited the generic application icon
                // in the taskbar and the Alt-Tab list while the shortcut and the executable showed
                // the mark. Reading the executable's icon resource — the one the installer already
                // puts in the .ico — and answering `WM_SETICON` with it makes the running window
                // wear the same mark as the file it was started from.
                #[cfg(windows)]
                {
                    let _ = &window;
                    if let Ok(raw) = window.hwnd() {
                        let hwnd = raw.0 as isize;
                        let _ = window.run_on_main_thread(move || set_icon(hwnd));
                    }
                }
                #[cfg(not(windows))]
                let _ = window;
                #[cfg(all(feature = "local-installation", windows))]
                app.manage(std::sync::Mutex::new(Some(backend)));
            }
            Ok(())
        })
        .build(tauri::generate_context!())?;
    app.run(|_handle, _event| {
        #[cfg(all(feature = "local-installation", windows))]
        if matches!(_event, tauri::RunEvent::Exit) {
            if let Some(state) =
                _handle.try_state::<std::sync::Mutex<Option<standalone::Backend>>>()
            {
                if let Ok(mut backend) = state.lock() {
                    drop(backend.take()); // stdin EOF lets Node close PGlite and flush licence state.
                }
            }
        }
    });
    Ok(())
}

/// The programme's one entry point: `main.rs` calls it on the desktop, and on Android the macro
/// generates the `start_app` symbol the generated activity loads.
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    if let Err(err) = launch() {
        #[cfg(windows)]
        show_error(&err.to_string());
        #[cfg(not(windows))]
        eprintln!("Could not start Bonyaad: {err}");
        #[cfg(desktop)]
        std::process::exit(1);
    }
}


/// Puts the executable's own icon on the window the taskbar draws.
///
/// `LoadImageW` with `IDI_APPLICATION` (`32512`) and the small/large metric asks Windows for this
/// executable's icon resource at the size the taskbar and Alt-Tab need; `WM_SETICON` then tells the
/// window to wear it. Both handles are owned by the window after the call, which is why they are
/// not destroyed here. Runs on the main thread because `WM_SETICON` belongs to the window's own
/// thread. Any failure is silent: a window without the mark is a cosmetic miss and never a reason
/// to stop the programme.
/// Puts the executable's own icon on the window the taskbar draws.
///
/// `LoadImageW` with `MAKINTRESOURCE(32512)` asks Windows for this executable's icon resource at the
/// size the taskbar and Alt-Tab need; `WM_SETICON` then tells the window to wear it. Both handles
/// belong to the window after the call, which is why they are not destroyed here. It runs on the
/// main thread because `WM_SETICON` belongs to the window's own thread. Any failure is silent: a
/// window without the mark is a cosmetic miss, never a reason to stop the programme.
#[cfg(windows)]
fn set_icon(hwnd: isize) {
    #[link(name = "user32")]
    extern "system" {
        fn LoadImageW(
            instance: *mut std::ffi::c_void,
            name: *const u16,
            kind: u32,
            width: i32,
            height: i32,
            flags: u32,
        ) -> *mut std::ffi::c_void;
        fn SendMessageW(
            hwnd: *mut std::ffi::c_void,
            message: u32,
            wparam: usize,
            lparam: isize,
        ) -> isize;
        fn GetSystemMetrics(index: i32) -> i32;
    }
    const WM_SETICON: u32 = 0x0080;
    const ICON_SMALL: usize = 0;
    const ICON_BIG: usize = 1;
    const IMAGE_ICON: u32 = 1;
    const SM_CXICON: i32 = 11;
    const SM_CYICON: i32 = 12;
    const SM_CXSMICON: i32 = 49;
    const SM_CYSMICON: i32 = 50;
    // `MAKEINTRESOURCEW(32512)` — the application icon of the running executable.
    let name = 32512u32 as usize as *const u16;
    // SAFETY: the pointers are a pseudo-resource name and handles the API itself returns; nothing is
    // dereferenced in Rust, and the window handle was obtained from Tauri before the thread jump.
    unsafe {
        let big = LoadImageW(
            std::ptr::null_mut(),
            name,
            IMAGE_ICON,
            GetSystemMetrics(SM_CXICON),
            GetSystemMetrics(SM_CYICON),
            0,
        );
        if !big.is_null() {
            SendMessageW(hwnd as *mut std::ffi::c_void, WM_SETICON, ICON_BIG, big as isize);
        }
        let small = LoadImageW(
            std::ptr::null_mut(),
            name,
            IMAGE_ICON,
            GetSystemMetrics(SM_CXSMICON),
            GetSystemMetrics(SM_CYSMICON),
            0,
        );
        if !small.is_null() {
            SendMessageW(hwnd as *mut std::ffi::c_void, WM_SETICON, ICON_SMALL, small as isize);
        }
    }
}

#[cfg(windows)]
fn show_error(info: &str) {
    #[link(name = "user32")]
    extern "system" {
        fn MessageBoxW(
            window: *mut std::ffi::c_void,
            text: *const u16,
            caption: *const u16,
            kind: u32,
        ) -> i32;
    }
    let wide = |s: &str| s.encode_utf16().chain(std::iter::once(0)).collect::<Vec<_>>();
    let title = wide("بنیاد / Bonyaad");
    // Keep the dialog readable; the full message with the log path is written to the log file.
    let shown: String = info.chars().take(1400).collect();
    let text = wide(&format!("بنیاد باز نشد.\n\n{shown}"));
    // SAFETY: text and caption are live NUL-terminated UTF-16 buffers for the duration of the call.
    unsafe {
        MessageBoxW(std::ptr::null_mut(), text.as_ptr(), title.as_ptr(), 0x10);
    }
}
