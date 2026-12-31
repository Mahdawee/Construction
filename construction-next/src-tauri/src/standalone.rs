use std::{
    fs::{create_dir_all, OpenOptions, File},
    io::Write,
    io::{BufRead, BufReader, Error, ErrorKind, Read},
    os::windows::process::CommandExt,
    path::Path,
    process::{Child, Command, Stdio},
    sync::mpsc,
    thread,
    time::{Duration, Instant},
};
use tauri::{path::BaseDirectory, AppHandle, Manager, Url};

pub struct Backend(Child);
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

/// The name the operating system holds while this programme is running.
///
/// A mutex in the `Local\` namespace is per Windows session: two clerks signed in separately can
/// each run the app, and one clerk clicking the shortcut twice is told the window is already open.
const INSTANCE_MUTEX: &str = "Local\\BonyaadConstructionLocal";

/// True when another copy of this programme already holds the instance mutex.
///
/// The local installer keeps its books in one folder; a second copy would find the database locked
/// and report «سرویس داخلی برنامه بالا نیامد», which reads as a broken installation. Asking the
/// operating system first turns that into one quiet sentence.
pub fn already_running() -> bool {
    #[link(name = "kernel32")]
    extern "system" {
        fn CreateMutexW(
            attributes: *mut std::ffi::c_void,
            initial_owner: i32,
            name: *const u16,
        ) -> *mut std::ffi::c_void;
        fn GetLastError() -> u32;
    }
    const ERROR_ALREADY_EXISTS: u32 = 183;
    let name: Vec<u16> = INSTANCE_MUTEX
        .encode_utf16()
        .chain(std::iter::once(0))
        .collect();
    // SAFETY: `name` is a live NUL-terminated UTF-16 buffer for the call; attributes is NULL (the
    // default security) and the mutex is created unowned, because holding it only means «this
    // process exists» and a crash must not leave it locked.
    let handle = unsafe { CreateMutexW(std::ptr::null_mut(), 0, name.as_ptr()) };
    if handle.is_null() {
        // Could not create the mutex at all: never block a launch because of the guard.
        return false;
    }
    // SAFETY: GetLastError reports the outcome of the CreateMutexW call just made on this thread.
    let exists = unsafe { GetLastError() } == ERROR_ALREADY_EXISTS;
    if exists {
        // Closing our (non-owning) handle leaves the first process's mutex in place.
        #[link(name = "kernel32")]
        extern "system" {
            fn CloseHandle(handle: *mut std::ffi::c_void) -> i32;
        }
        unsafe {
            CloseHandle(handle);
        }
        return true;
    }
    // The handle is a plain pointer, so it is never closed by Rust: it stays open for the life of
    // the process and Windows releases the name when the process exits.
    false
}

fn missing(path: &Path, what: &str) -> String {
    format!(
        "فایل‌های برنامه کامل نصب نشده‌اند: {} ({}) پیدا نشد.\nنصب‌کننده را دوباره اجرا کنید و اگر تکرار شد بسته را دوباره بسازید.",
        path.display(),
        what
    )
}

/// Rust-side failures are recorded in the same log the Node service writes to.
fn record(path: &Path, message: &str) {
    if let Ok(mut file) = OpenOptions::new().create(true).append(true).open(path) {
        let _ = writeln!(file, "[launcher] {message}");
    }
}

/// The log is truncated per launch, so its tail is the reason this start failed.
fn log_tail(path: &Path, lines: usize) -> String {
    let mut text = String::new();
    let Ok(mut file) = File::open(path) else {
        return String::new();
    };
    if file.read_to_string(&mut text).is_err() {
        return String::new();
    }
    let tail: Vec<&str> = text
        .lines()
        .filter(|line| !line.trim().is_empty())
        .rev()
        .take(lines)
        .collect();
    tail.into_iter().rev().collect::<Vec<_>>().join("\n")
}

impl Backend {
    pub fn start(app: &AppHandle) -> Result<(Backend, Url), Box<dyn std::error::Error>> {
        let resource = app.path().resolve("standalone", BaseDirectory::Resource)?;
        let data = app.path().app_local_data_dir()?;
        create_dir_all(&data)?;
        let log = data.join("backend-error.log");
        // Report a broken installation before spawning anything, with the file name that is missing.
        for (relative, what) in [
            (resource.join("runtime").join("node.exe"), "موتور اجرای Node.js"),
            (resource.join("server").join("standalone.ts"), "سرویس محلی"),
            (resource.join("node_modules").join("tsx"), "ابزار اجرای TypeScript"),
            (resource.join("publisher.pem"), "کلید عمومی مجوز"),
            (resource.join("dist").join("index.html"), "صفحه‌های برنامه"),
        ] {
            if !relative.exists() {
                let text = missing(&relative, what);
                record(&log, &text);
                return Err(text.into());
            }
        }
        let mut command = Command::new(resource.join("runtime").join("node.exe"));
        command
            .current_dir(&resource)
            .args(["--import", "tsx", "server/standalone.ts"])
            .arg(&data)
            .creation_flags(CREATE_NO_WINDOW)
            .env_clear()
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(File::create(&log)?);
        for variable in [
            "SystemRoot",
            "WINDIR",
            "SystemDrive",
            "TEMP",
            "TMP",
            "USERPROFILE",
            "LOCALAPPDATA",
            "APPDATA",
            "ProgramData",
            "USERNAME",
            "COMPUTERNAME",
        ] {
            if let Some(value) = std::env::var_os(variable) {
                command.env(variable, value);
            }
        }
        // Node and its native helpers resolve system DLLs through PATH; without it some machines
        // fail before the first line. Only the Windows system folders are added back.
        let system_root = std::env::var("SystemRoot").unwrap_or_else(|_| "C:\\Windows".into());
        command.env(
            "PATH",
            format!("{0}\\system32;{0};{0}\\System32\\Wbem", system_root),
        );
        let mut backend = Backend(command.spawn().map_err(|e| {
            let text = format!(
                "اجرای موتور داخلی برنامه ممکن نشد ({}).\nمسیر: {}",
                e,
                resource.join("runtime").join("node.exe").display()
            );
            record(&log, &text);
            Error::new(ErrorKind::Other, text)
        })?);
        let stdout = backend
            .0
            .stdout
            .take()
            .ok_or_else(|| Error::other("Missing backend pipe"))?;
        let (send, recv) = mpsc::channel();
        thread::spawn(move || {
            let mut line = String::new();
            let result = BufReader::new(stdout).read_line(&mut line).map(|_| line);
            let _ = send.send(result);
        });
        let diagnostic = |detail: &str| {
            let tail = log_tail(&log, 12);
            record(&log, &format!("start failed: {detail}"));
            Error::new(
                ErrorKind::Other,
                format!(
                    "{}\n\nسرویس محلی: {}\n{}\n\nفایل گزارش:\n{}\n\n{}",
                    "سرویس داخلی برنامه بالا نیامد، بنابراین پنجره باز نشد.",
                    detail,
                    if tail.is_empty() {
                        "گزارش خطایی ثبت نشد.".to_string()
                    } else {
                        format!("آخرین خطاها:\n{}", tail)
                    },
                    log.display(),
                    "اگر برنامه از قبل باز است آن را کاملاً ببندید (Task Manager) و دوباره باز کنید."
                ),
            )
        };
        // First start creates the database and can take a while on a slow disk.
        let line = recv
            .recv_timeout(Duration::from_secs(120))
            .map_err(|_| {
                if let Ok(Some(status)) = backend.0.try_wait() {
                    diagnostic(&format!("پروسه با کد {} بسته شد.", status.code().unwrap_or(-1)))
                } else {
                    diagnostic("پاسخی در ۱۲۰ ثانیه دریافت نشد.")
                }
            })?
            .map_err(|_| diagnostic("خروجی سرویس محلی خوانده نشد."))?;
        let fields: Vec<&str> = line.split_ascii_whitespace().collect();
        if fields.len() != 3 || fields[0] != "BONYAAD_READY" {
            return Err(diagnostic(&format!(
                "پاسخ نامعتبر: {}",
                if line.trim().is_empty() {
                    "(خالی)"
                } else {
                    line.trim()
                }
            ))
            .into());
        }
        let mut url = Url::parse(fields[1])
            .map_err(|_| diagnostic(&format!("آدرس نامعتبر: {}", fields[1])))?;
        let token = fields[2];
        if url.scheme() != "http"
            || url.host_str() != Some("127.0.0.1")
            || url.port().filter(|p| *p >= 1024).is_none()
            || url.path() != "/"
            || !url.username().is_empty() || url.password().is_some()
            || url.query().is_some() || url.fragment().is_some()
            || token.len() != 43
            || !token.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'-' || c == b'_')
        {
            return Err(diagnostic(&format!("آدرس یا توکن نامعتبر: {}", fields[1])).into());
        }
        url.set_fragment(Some(&format!("desktop={token}")));
        Ok((backend, url))
    }
}

impl Drop for Backend {
    fn drop(&mut self) {
        // stdin EOF lets Node close PGlite and flush licence state.
        drop(self.0.stdin.take());
        let deadline = Instant::now() + Duration::from_secs(8);
        while Instant::now() < deadline {
            match self.0.try_wait() {
                Ok(Some(_)) => return,
                Ok(None) => thread::sleep(Duration::from_millis(50)),
                Err(_) => break,
            }
        }
        let _ = self.0.kill();
        let _ = self.0.wait();
    }
}
