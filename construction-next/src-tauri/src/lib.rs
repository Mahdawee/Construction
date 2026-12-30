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
use tauri::utils::config::{FrontendDist, WebviewUrl};
#[cfg(desktop)]
use tauri::webview::NewWindowResponse;
// `manage` and `try_state` live on this trait, and only the local Windows feature calls them.
#[cfg(all(feature = "local-installation", windows))]
use tauri::Manager;
use tauri::WebviewWindowBuilder;

#[cfg(all(feature = "local-installation", not(windows)))]
compile_error!("The local installer builds only on Windows.");
#[cfg(all(feature = "local-installation", windows))]
mod standalone;

fn launch() -> tauri::Result<()> {
    let app = tauri::Builder::default()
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
                // The origin the window is born on — `http://127.0.0.1:<port>` for the local fork
                // and the office's `https://…` server for the shared desktop and phone clients.
                #[cfg(not(all(feature = "local-installation", windows)))]
                let _ = &mut window;
                let origin = match &window.url {
                    #[cfg(all(feature = "local-installation", windows))]
                    WebviewUrl::External(url)
                        if url.scheme() == "http" && url.host_str() == Some("127.0.0.1") =>
                    {
                        url.origin()
                    }
                    WebviewUrl::External(url) if url.scheme() == "https" => url.origin(),
                    // The phone's configuration names the office's server as `frontendDist` and
                    // leaves the window on the app's own page (`index.html`); that page is served by
                    // the same server, so its origin is the one to pin.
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
                        return Err(
                            Error::new(ErrorKind::InvalidInput, "Invalid application origin").into(),
                        );
                    }
                };
                let builder = WebviewWindowBuilder::from_config(app.handle(), &window)?
                    .on_navigation(move |next| next.origin() == origin);
                #[cfg(desktop)]
                let builder = builder.on_new_window(|_, _| NewWindowResponse::Deny);
                builder.build()?;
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
