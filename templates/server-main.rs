mod bridge;

use std::io::Write;
use std::net::{TcpListener, TcpStream};
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tauri::Manager;

const ALLOWED_ORIGINS: &[&str] = &[/*MANTIS_ALLOWED_ORIGINS*/];
const DEVTOOLS_PORT: Option<u16> = /*MANTIS_DEVTOOLS_PORT*/;

fn main() {
    let server: Arc<Mutex<Option<Child>>> = Arc::new(Mutex::new(None));
    let server_stdin: Arc<Mutex<Option<ChildStdin>>> = Arc::new(Mutex::new(None));
    let server_for_setup = server.clone();
    let server_for_poll = server.clone();
    let stdin_for_setup = server_stdin.clone();
    let app = bridge::builder(ALLOWED_ORIGINS, DEVTOOLS_PORT)
        .setup(move |app| {
            let listener = TcpListener::bind("127.0.0.1:0")?;
            let port = listener.local_addr()?.port();
            drop(listener);

            let executable = std::env::current_exe()?.with_file_name(if cfg!(windows) {
                "mantis-backend.exe"
            } else {
                "mantis-backend"
            });
            let assets = app.path().resource_dir()?.join("mantis-assets");
            let mut child = Command::new(executable)
                .current_dir(assets)
                .env("HOST", "127.0.0.1")
                .env("PORT", port.to_string())
                .env("MANTIS_WATCH_STDIN", "1")
                .stdin(Stdio::piped())
                .stdout(Stdio::null())
                .stderr(Stdio::inherit())
                .spawn()?;
            *stdin_for_setup.lock().unwrap() = child.stdin.take();
            *server_for_setup.lock().unwrap() = Some(child);

            let window = app.get_webview_window("main").ok_or("main window missing")?;
            std::thread::spawn(move || {
                for _ in 0..100 {
                    if let Ok(mut guard) = server_for_poll.lock() {
                        if let Some(child) = guard.as_mut() {
                            if let Ok(Some(_)) = child.try_wait() {
                                let _ = window.eval("document.body.textContent = 'Mantis web server exited before opening a port.'");
                                return;
                            }
                        }
                    }
                    if TcpStream::connect(("127.0.0.1", port)).is_ok() {
                        let url = format!("http://127.0.0.1:{port}/").parse().unwrap();
                        let _ = window.navigate(url);
                        return;
                    }
                    std::thread::sleep(Duration::from_millis(200));
                }
                let _ = window.eval("document.body.textContent = 'Mantis could not start the web server. Check that it reads the PORT environment variable.'");
            });
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("build Mantis app");
    app.run(move |_, event| {
        if let tauri::RunEvent::Exit = event {
            if let Some(mut stdin) = server_stdin.lock().unwrap().take() {
                let _ = stdin.flush();
            }
            if let Some(mut child) = server.lock().unwrap().take() {
                let _ = child.kill();
                let _ = child.wait();
            }
        }
    });
}
