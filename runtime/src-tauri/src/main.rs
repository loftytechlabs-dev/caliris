use percent_encoding::percent_decode_str;
use serde::Deserialize;
use std::fs;
use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::path::{Component, Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tauri::Manager;

#[derive(Deserialize)]
struct Manifest {
    name: String,
    mode: String,
}

fn main() {
    let backend: Arc<Mutex<Option<Child>>> = Arc::new(Mutex::new(None));
    let backend_for_setup = backend.clone();
    let ready_port: Arc<Mutex<Option<u16>>> = Arc::new(Mutex::new(None));
    let port_for_setup = ready_port.clone();
    let switched = Arc::new(AtomicBool::new(false));
    let app = tauri_runtime_verso::builder()
        .on_page_load(move |webview, payload| {
            eprintln!("Mantis page load: {:?} {}", payload.event(), payload.url());
            if payload.event() != tauri::webview::PageLoadEvent::Finished {
                return;
            }
            let port = *ready_port.lock().unwrap();
            let Some(port) = port else { return };
            if switched.swap(true, Ordering::SeqCst) {
                return;
            }
            let webview = webview.clone();
            std::thread::spawn(move || {
                for _ in 0..100 {
                    if TcpStream::connect(("127.0.0.1", port)).is_ok() {
                        let url = format!("http://127.0.0.1:{port}/").parse().unwrap();
                        eprintln!("Mantis navigation result: {:?}", webview.navigate(url));
                        return;
                    }
                    std::thread::sleep(Duration::from_millis(200));
                }
                let _ =
                    webview.eval("document.body.textContent = 'Mantis could not start this app.'");
            });
        })
        .setup(move |app| {
            let resources = app.path().resource_dir()?;
            let manifest: Manifest =
                serde_json::from_slice(&fs::read(resources.join("mantis.json"))?)?;
            let window = app
                .get_webview_window("main")
                .ok_or("main window missing")?;
            window.set_title(&manifest.name)?;

            let listener = TcpListener::bind("127.0.0.1:0")?;
            let port = listener.local_addr()?.port();
            if manifest.mode == "static" {
                let web = resources.join("web");
                std::thread::spawn(move || serve_static(listener, web));
            } else if manifest.mode == "backend" {
                drop(listener);
                let executable = std::env::current_exe()?.with_file_name(if cfg!(windows) {
                    "mantis-backend.exe"
                } else {
                    "mantis-backend"
                });
                let child = Command::new(executable)
                    .current_dir(resources.join("mantis-assets"))
                    .env("HOST", "127.0.0.1")
                    .env("PORT", port.to_string())
                    .stdout(Stdio::null())
                    .stderr(Stdio::null())
                    .spawn()?;
                *backend_for_setup.lock().unwrap() = Some(child);
            } else {
                return Err(format!("unsupported Mantis mode: {}", manifest.mode).into());
            }

            *port_for_setup.lock().unwrap() = Some(port);
            std::thread::spawn(move || {
                std::thread::sleep(Duration::from_secs(2));
                eprintln!(
                    "Mantis eval result: {:?}",
                    window.eval(&format!(
                        "window.location.replace('http://127.0.0.1:{port}/')"
                    ))
                );
            });
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("build Mantis runtime");

    app.run(move |_, event| {
        if let tauri::RunEvent::Exit = event {
            if let Some(mut child) = backend.lock().unwrap().take() {
                let _ = child.kill();
                let _ = child.wait();
            }
        }
    });
}

fn serve_static(listener: TcpListener, root: PathBuf) {
    let port = match listener.local_addr() {
        Ok(address) => address.port(),
        Err(_) => return,
    };
    for connection in listener.incoming() {
        if let Ok(mut stream) = connection {
            let _ = respond(&mut stream, &root, port);
        }
    }
}

fn respond(stream: &mut TcpStream, root: &Path, port: u16) -> std::io::Result<()> {
    stream.set_read_timeout(Some(Duration::from_secs(5)))?;
    let mut request = [0u8; 8192];
    let bytes = stream.read(&mut request)?;
    let first = String::from_utf8_lossy(&request[..bytes]);
    let request_line = first.lines().next().unwrap_or("");
    let mut parts = request_line.split_whitespace();
    let method = parts.next().unwrap_or("");
    let raw_path = parts.next().unwrap_or("/").split('?').next().unwrap_or("/");
    let expected_host = format!("127.0.0.1:{port}");
    let host = first.lines().skip(1).find_map(|line| {
        line.split_once(':')
            .and_then(|(name, value)| name.eq_ignore_ascii_case("host").then_some(value.trim()))
    });
    if host != Some(expected_host.as_str()) {
        return send(stream, 403, "text/plain", b"Forbidden", method == "HEAD");
    }
    if method != "GET" && method != "HEAD" {
        return send(
            stream,
            405,
            "text/plain",
            b"Method not allowed",
            method == "HEAD",
        );
    }
    let decoded = percent_decode_str(raw_path).decode_utf8_lossy();
    let relative = decoded.trim_start_matches('/');
    let path = Path::new(relative);
    if relative.contains('\\')
        || relative.chars().any(char::is_control)
        || (path
            .components()
            .any(|component| !matches!(component, Component::Normal(_)))
            && !relative.is_empty())
    {
        return send(stream, 400, "text/plain", b"Bad request", method == "HEAD");
    }
    let mut target = root.join(path);
    if relative.is_empty() || target.is_dir() {
        target = target.join("index.html");
    }
    if !target.is_file() && Path::new(relative).extension().is_none() {
        target = root.join("index.html");
    }
    if !target.is_file() {
        return send(stream, 404, "text/plain", b"Not found", method == "HEAD");
    }
    let body = fs::read(&target)?;
    send(stream, 200, content_type(&target), &body, method == "HEAD")
}

fn content_type(path: &Path) -> &'static str {
    match path.extension().and_then(|ext| ext.to_str()).unwrap_or("") {
        "html" => "text/html; charset=utf-8",
        "css" => "text/css; charset=utf-8",
        "js" | "mjs" => "text/javascript; charset=utf-8",
        "json" | "webmanifest" => "application/json; charset=utf-8",
        "svg" => "image/svg+xml",
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "ico" => "image/x-icon",
        "wasm" => "application/wasm",
        "woff" => "font/woff",
        "woff2" => "font/woff2",
        "txt" => "text/plain; charset=utf-8",
        _ => "application/octet-stream",
    }
}

fn send(
    stream: &mut TcpStream,
    status: u16,
    mime: &str,
    body: &[u8],
    head: bool,
) -> std::io::Result<()> {
    let reason = match status {
        200 => "OK",
        400 => "Bad Request",
        403 => "Forbidden",
        404 => "Not Found",
        405 => "Method Not Allowed",
        _ => "Error",
    };
    write!(
        stream,
        "HTTP/1.1 {status} {reason}\r\nContent-Type: {mime}\r\nContent-Length: {}\r\nX-Content-Type-Options: nosniff\r\nReferrer-Policy: no-referrer\r\nConnection: close\r\n\r\n",
        body.len()
    )?;
    if !head {
        stream.write_all(body)?;
    }
    Ok(())
}
