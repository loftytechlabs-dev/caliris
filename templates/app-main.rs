mod bridge;

const ALLOWED_ORIGINS: &[&str] = &[/*MANTIS_ALLOWED_ORIGINS*/];
const DEVTOOLS_PORT: Option<u16> = /*MANTIS_DEVTOOLS_PORT*/;

fn main() {
    bridge::builder(ALLOWED_ORIGINS, DEVTOOLS_PORT)
        .run(tauri::generate_context!())
        .expect("run Mantis app");
}
