#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::io::{Error, ErrorKind};
#[cfg(feature = "local-installation")]
use tauri::Manager;
use tauri::{utils::config::WebviewUrl, webview::NewWindowResponse, WebviewWindowBuilder};

#[cfg(all(feature = "local-installation", not(windows)))]
compile_error!("The local installer builds only on Windows.");
#[cfg(all(feature = "local-installation", windows))]
mod standalone;

fn run() -> tauri::Result<()> {
    let app = tauri::Builder::default()
        .setup(|app| {
            let mut window = app.config().app.windows.first().cloned().ok_or_else(|| {
                Error::new(ErrorKind::InvalidInput, "A main window must be configured")
            })?;
            #[cfg(all(feature = "local-installation", windows))]
            let backend = {
                let (backend, url) = standalone::Backend::start(app.handle())?;
                window.url = WebviewUrl::External(url);
                backend
            };
            #[cfg(not(feature = "local-installation"))]
            let _ = &mut window;
            let origin = match &window.url {
                #[cfg(all(feature = "local-installation", windows))]
                WebviewUrl::External(url)
                    if url.scheme() == "http" && url.host_str() == Some("127.0.0.1") => url.origin(),
                #[cfg(not(feature = "local-installation"))]
                WebviewUrl::External(url) if url.scheme() == "https" => url.origin(),
                _ => {
                    return Err(Error::new(ErrorKind::InvalidInput, "Invalid application origin").into());
                }
            };
            WebviewWindowBuilder::from_config(app.handle(), &window)?
                .on_navigation(move |next| next.origin() == origin)
                .on_new_window(|_, _| NewWindowResponse::Deny)
                .build()?;
            #[cfg(all(feature = "local-installation", windows))]
            app.manage(std::sync::Mutex::new(Some(backend)));
            Ok(())
        })
        .build(tauri::generate_context!())?;
    app.run(|_handle, _event| {
        #[cfg(all(feature = "local-installation", windows))]
        if matches!(_event, tauri::RunEvent::Exit) {
            if let Some(state) = _handle.try_state::<std::sync::Mutex<Option<standalone::Backend>>>() {
                if let Ok(mut backend) = state.lock() {
                    drop(backend.take()); // stdin EOF lets Node close PGlite and flush licence state.
                }
            }
        }
    });
    Ok(())
}

fn main() {
    if let Err(err) = run() {
        #[cfg(windows)]
        show_error(&err.to_string());
        #[cfg(not(windows))]
        eprintln!("Could not start Bonyaad: {err}");
        std::process::exit(1);
    }
}

#[cfg(windows)]
fn show_error(info: &str) {
    #[link(name = "user32")]
    extern "system" {
        fn MessageBoxW(window: *mut std::ffi::c_void, text: *const u16, caption: *const u16, kind: u32) -> i32;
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
