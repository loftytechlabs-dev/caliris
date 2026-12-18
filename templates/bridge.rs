use std::collections::HashMap;
use tauri::{AppHandle, Url, WebviewWindow};

type R = tauri_runtime_verso::VersoRuntime;

const BRIDGE_SCRIPT: &str = r#";(function () {
  if (window.mantis) return;
  const invoke = (cmd, args) => window.__TAURI__.core.invoke(cmd, args);
  window.mantis = Object.freeze({
    isMantis: true,
    app: Object.freeze({
      info: () => invoke('mantis_app_info'),
      quit: () => invoke('mantis_app_quit'),
    }),
    window: Object.freeze({
      setTitle: (title) => invoke('mantis_window_set_title', { title: String(title) }),
      minimize: () => invoke('mantis_window_minimize'),
      maximize: () => invoke('mantis_window_maximize'),
      unmaximize: () => invoke('mantis_window_unmaximize'),
      toggleMaximize: () => invoke('mantis_window_toggle_maximize'),
      close: () => invoke('mantis_window_close'),
      setFullscreen: (fullscreen) => invoke('mantis_window_set_fullscreen', { fullscreen: Boolean(fullscreen) }),
      startDragging: () => invoke('mantis_window_start_dragging'),
    }),
  });
})();"#;

#[tauri::command]
fn mantis_app_info(app: AppHandle<R>) -> HashMap<&'static str, String> {
    let pkg = app.package_info();
    let mut info = HashMap::new();
    info.insert("name", pkg.name.clone());
    info.insert("version", pkg.version.to_string());
    info.insert("platform", std::env::consts::OS.to_string());
    info.insert("arch", std::env::consts::ARCH.to_string());
    info
}

#[tauri::command]
fn mantis_app_quit(app: AppHandle<R>) {
    app.exit(0);
}

#[tauri::command]
fn mantis_window_set_title(window: WebviewWindow<R>, title: String) -> Result<(), String> {
    window.set_title(&title).map_err(|e| e.to_string())
}

#[tauri::command]
fn mantis_window_minimize(window: WebviewWindow<R>) -> Result<(), String> {
    window.minimize().map_err(|e| e.to_string())
}

#[tauri::command]
fn mantis_window_maximize(window: WebviewWindow<R>) -> Result<(), String> {
    window.maximize().map_err(|e| e.to_string())
}

#[tauri::command]
fn mantis_window_unmaximize(window: WebviewWindow<R>) -> Result<(), String> {
    window.unmaximize().map_err(|e| e.to_string())
}

#[tauri::command]
fn mantis_window_toggle_maximize(window: WebviewWindow<R>) -> Result<(), String> {
    let maximized = window.is_maximized().map_err(|e| e.to_string())?;
    if maximized {
        window.unmaximize().map_err(|e| e.to_string())
    } else {
        window.maximize().map_err(|e| e.to_string())
    }
}

#[tauri::command]
fn mantis_window_close(window: WebviewWindow<R>) -> Result<(), String> {
    window.close().map_err(|e| e.to_string())
}

#[tauri::command]
fn mantis_window_set_fullscreen(window: WebviewWindow<R>, fullscreen: bool) -> Result<(), String> {
    window.set_fullscreen(fullscreen).map_err(|e| e.to_string())
}

#[tauri::command]
fn mantis_window_start_dragging(window: WebviewWindow<R>) -> Result<(), String> {
    window.start_dragging().map_err(|e| e.to_string())
}

fn is_allowed_navigation(url: &Url, allowed_origins: &[&str]) -> bool {
    match url.scheme() {
        "tauri" | "about" | "data" | "blob" => return true,
        "http" | "https" => {}
        _ => return false,
    }
    if matches!(
        url.host_str(),
        Some("tauri.localhost" | "localhost" | "127.0.0.1" | "::1" | "[::1]")
    ) {
        return true;
    }
    allowed_origins.iter().any(|allowed| {
        Url::parse(allowed).is_ok_and(|target| {
            target.scheme() == url.scheme()
                && target.host_str() == url.host_str()
                && target.port_or_known_default() == url.port_or_known_default()
        })
    })
}

pub fn configure_devtools(default_port: Option<u16>) {
    let port = std::env::var("MANTIS_DEVTOOLS_PORT")
        .ok()
        .and_then(|v| v.parse::<u16>().ok())
        .or(default_port);
    if let Some(port) = port {
        tauri_runtime_verso::set_verso_devtools_port(port);
    }
}

#[cfg(target_os = "macos")]
fn hide_host_from_dock() {
    use std::ffi::{c_char, c_void};
    #[link(name = "objc")]
    unsafe extern "C" {
        fn objc_getClass(name: *const c_char) -> *mut c_void;
        fn sel_registerName(name: *const c_char) -> *mut c_void;
        fn objc_msgSend();
    }
    unsafe {
        let cls = objc_getClass(c"NSApplication".as_ptr());
        if cls.is_null() {
            return;
        }
        let shared_sel = sel_registerName(c"sharedApplication".as_ptr());
        let get_shared: unsafe extern "C" fn(*mut c_void, *mut c_void) -> *mut c_void =
            std::mem::transmute(objc_msgSend as *const c_void);
        let app = get_shared(cls, shared_sel);
        if !app.is_null() {
            let policy_sel = sel_registerName(c"setActivationPolicy:".as_ptr());
            let set_policy: unsafe extern "C" fn(*mut c_void, *mut c_void, isize) -> bool =
                std::mem::transmute(objc_msgSend as *const c_void);
            let _ = set_policy(app, policy_sel, 1);
        }
    }
}

pub fn builder(
    allowed_origins: &'static [&'static str],
    devtools_port: Option<u16>,
) -> tauri::Builder<tauri_runtime_verso::VersoRuntime> {
    configure_devtools(devtools_port);
    let guard = tauri::plugin::Builder::<R, ()>::new("mantis")
        .on_event(|_app, event| {
            if matches!(event, tauri::RunEvent::Ready) {
                #[cfg(target_os = "macos")]
                hide_host_from_dock();
            }
        })
        .js_init_script(BRIDGE_SCRIPT)
        .on_navigation(move |_webview, url| is_allowed_navigation(url, allowed_origins))
        .build();
    tauri_runtime_verso::builder()
        .plugin(guard)
        .invoke_handler(tauri::generate_handler![
            mantis_app_info,
            mantis_app_quit,
            mantis_window_set_title,
            mantis_window_minimize,
            mantis_window_maximize,
            mantis_window_unmaximize,
            mantis_window_toggle_maximize,
            mantis_window_close,
            mantis_window_set_fullscreen,
            mantis_window_start_dragging,
        ])
}
