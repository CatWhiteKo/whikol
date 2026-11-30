use serde::Serialize;
mod updater;
use std::net::{SocketAddr, TcpStream};
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::sync::Mutex;
use std::time::Duration;
use tauri::{
    menu::{Menu, MenuItem},
    tray::TrayIconBuilder,
    AppHandle, Manager, RunEvent, State,
};

const DEFAULT_ENGINE_PORT: u16 = 19831;

struct EngineState {
    port: u16,
    child: Mutex<Option<Child>>,
}

#[derive(Serialize)]
struct EngineStatus {
    running: bool,
    port: u16,
    healthy: bool,
}

fn is_port_open(port: u16) -> bool {
    let addr = SocketAddr::from(([127, 0, 0, 1], port));
    TcpStream::connect_timeout(&addr, Duration::from_millis(200)).is_ok()
}

fn resolve_engine_entry(app: &AppHandle) -> Option<PathBuf> {
    if let Ok(resource_dir) = app.path().resource_dir() {
        let bundled = resource_dir.join("engine").join("bin.js");
        if bundled.exists() {
            return Some(bundled);
        }
    }

    // Fallback to workspace engine dist during development
    let dev_path = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("..")
        .join("..")
        .join("..")
        .join("packages")
        .join("engine")
        .join("dist")
        .join("bin.js");

    if dev_path.exists() {
        Some(dev_path)
    } else {
        None
    }
}

fn spawn_engine(app: &AppHandle, port: u16) -> Option<Child> {
    let entry = resolve_engine_entry(app)?;
    let db_path = app
        .path()
        .app_local_data_dir()
        .ok()
        .map(|d| d.join("data").join("whikol.db"));

    let mut cmd = Command::new("node");
    cmd.arg(entry)
        .env("WHIKOL_ENGINE_PORT", port.to_string())
        .stdout(Stdio::inherit())
        .stderr(Stdio::inherit());

    if let Some(db) = db_path {
        cmd.env("WHIKOL_DB_PATH", db);
    }

    cmd.spawn().ok()
}

fn stop_engine(state: &EngineState) {
    if let Ok(mut guard) = state.child.lock() {
        if let Some(mut child) = guard.take() {
            let _ = child.kill();
            let _ = child.wait();
        }
    }
}

#[tauri::command]
fn get_engine_status(state: State<'_, EngineState>) -> EngineStatus {
    let running = state
        .child
        .lock()
        .map(|mut g| g.as_mut().map(|c| c.try_wait().ok().flatten().is_none()).unwrap_or(false))
        .unwrap_or(false);

    EngineStatus {
        running,
        port: state.port,
        healthy: is_port_open(state.port),
    }
}

#[tauri::command]
fn restart_engine(app: AppHandle, state: State<'_, EngineState>) -> EngineStatus {
    stop_engine(&state);
    if let Ok(mut guard) = state.child.lock() {
        *guard = spawn_engine(&app, state.port);
    }
    get_engine_status(state)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.show();
                let _ = window.set_focus();
            }
        }))
        .manage(EngineState {
            port: DEFAULT_ENGINE_PORT,
            child: Mutex::new(None),
        })
        .setup(|app| {
            let salt_path = app
                .path()
                .app_local_data_dir()
                .map(|d| d.join("stronghold.salt"))?;
            if let Some(parent) = salt_path.parent() {
                let _ = std::fs::create_dir_all(parent);
            }
            app.handle().plugin(
                tauri_plugin_stronghold::Builder::with_argon2(&salt_path).build(),
            )?;

            let state = app.state::<EngineState>();
            if let Ok(mut guard) = state.child.lock() {
                *guard = spawn_engine(app.handle(), state.port);
            }

            let show_item = MenuItem::with_id(app, "show", "Show Whikol Agent", true, None::<&str>)?;
            let quit_item = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&show_item, &quit_item])?;

            TrayIconBuilder::new()
                .menu(&menu)
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "show" => {
                        if let Some(win) = app.get_webview_window("main") {
                            let _ = win.show();
                            let _ = win.set_focus();
                        }
                    }
                    "quit" => {
                        app.exit(0);
                    }
                    _ => {}
                })
                .build(app)?;

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![get_engine_status, restart_engine, updater::updater_check, updater::updater_install])
        .build(tauri::generate_context!())
        .expect("error while building tauri application");

    app.run(|app_handle, event| {
        if let RunEvent::Exit = event {
            let state = app_handle.state::<EngineState>();
            stop_engine(&state);
        }
    });
}
