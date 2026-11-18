#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::io::{Error, ErrorKind};
use tauri::{utils::config::WebviewUrl, webview::NewWindowResponse, WebviewWindowBuilder};

fn main() {
    tauri::Builder::default()
        .setup(|app| {
            let window = app.config().app.windows.first().ok_or_else(|| {
                Error::new(ErrorKind::InvalidInput, "A main window must be configured")
            })?;
            let builder = WebviewWindowBuilder::from_config(app.handle(), window)?;
            // The remote UI only uses HTTPS. It gets no shell, filesystem, or IPC permissions.
            match &window.url {
                WebviewUrl::External(url) if url.scheme() == "https" => {
                    let origin = url.origin();
                    builder
                        .on_navigation(move |next| next.origin() == origin)
                        .on_new_window(|_, _| NewWindowResponse::Deny)
                        .build()?;
                }
                WebviewUrl::App(_) => {
                    builder.on_new_window(|_, _| NewWindowResponse::Deny).build()?;
                }
                _ => return Err(Error::new(ErrorKind::InvalidInput, "HTTPS is required").into()),
            }
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("Could not start Bonyaad");
}
