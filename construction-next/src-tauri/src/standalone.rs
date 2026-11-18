use std::{
    fs::{create_dir_all, File},
    io::{BufRead, BufReader, Error, ErrorKind},
    os::windows::process::CommandExt,
    process::{Child, Command, Stdio},
    sync::mpsc,
    thread,
    time::{Duration, Instant},
};
use tauri::{path::BaseDirectory, AppHandle, Manager, Url};

pub struct Backend(Child);
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

impl Backend {
    pub fn start(app: &AppHandle) -> Result<(Backend, Url), Box<dyn std::error::Error>> {
        let resource = app.path().resolve("standalone", BaseDirectory::Resource)?;
        let data = app.path().app_local_data_dir()?;
        create_dir_all(&data)?;
        let log = data.join("backend-error.log");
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
        for variable in ["SystemRoot", "WINDIR", "SystemDrive", "TEMP", "TMP", "USERPROFILE", "LOCALAPPDATA", "APPDATA", "ProgramData"] {
            if let Some(value) = std::env::var_os(variable) {
                command.env(variable, value);
            }
        }
        let mut backend = Backend(command.spawn()?);
        let stdout = backend.0.stdout.take().ok_or_else(|| Error::other("Missing backend pipe"))?;
        let (send, recv) = mpsc::channel();
        thread::spawn(move || {
            let mut line = String::new();
            let result = BufReader::new(stdout).read_line(&mut line).map(|_| line);
            let _ = send.send(result);
        });
        let diagnostic = || Error::new(ErrorKind::Other, format!("Local service was not ready. See {}", log.display()));
        let line = recv.recv_timeout(Duration::from_secs(90)).map_err(|_| diagnostic())?.map_err(|_| diagnostic())?;
        let fields: Vec<&str> = line.split_ascii_whitespace().collect();
        if fields.len() != 3 || fields[0] != "BONYAAD_READY" {
            return Err(diagnostic().into());
        }
        let mut url = Url::parse(fields[1]).map_err(|_| diagnostic())?;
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
            return Err(diagnostic().into());
        }
        url.set_fragment(Some(&format!("desktop={token}")));
        Ok((backend, url))
    }
}

impl Drop for Backend {
    fn drop(&mut self) {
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
