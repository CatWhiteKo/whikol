use serde::Serialize;
mod updater;
mod credentials;
mod host_crash;
mod host_logs;
mod window_state;
mod autostart;
#[cfg(any(windows, target_os = "linux", target_os = "macos"))]
mod webview_crash;
use std::io::{BufRead, BufReader};
use std::sync::mpsc::{channel, Receiver};
use std::path::PathBuf;
use std::process::{Child, Command, ExitStatus, Stdio};
use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;
use std::io::Write;
use tauri::{
    menu::{Menu, MenuItem},
    tray::TrayIconBuilder,
    AppHandle, Manager, RunEvent, State,
};

const DEFAULT_ENGINE_PORT: u16 = 19831;

#[tauri::command]
fn export_host_logs(logs: State<'_, host_logs::HostLogs>) -> Result<String, String> {
    // 导出命令不接受文件路径；引擎已退出时仍可取得本机宿主诊断。
    logs.export().map_err(|_| "无法导出 Whikol 宿主日志".to_owned())
}

fn close_mode_path(app: &AppHandle) -> Result<PathBuf, String> {
    app.path().app_local_data_dir()
        .map(|dir| dir.join(profile_directory()).join("close-to-tray"))
        .map_err(|err| err.to_string())
}

#[tauri::command]
fn get_close_to_tray(app: AppHandle) -> Result<bool, String> {
    // 首次启动按窗口规范隐藏到托盘，其他读取错误交给设置界面显示。
    match std::fs::read_to_string(close_mode_path(&app)?) {
        Ok(value) => value.parse::<bool>().map_err(|err| err.to_string()),
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => Ok(true),
        Err(err) => Err(err.to_string()),
    }
}

#[tauri::command]
fn set_close_to_tray(app: AppHandle, enabled: bool) -> Result<(), String> {
    let path = close_mode_path(&app)?;
    let dir = path.parent().ok_or("窗口偏好目录不存在")?;
    std::fs::create_dir_all(dir).map_err(|err| err.to_string())?;
    // 原子替换让同时发生的关闭事件总能读到完整偏好。
    let mut file = tempfile::NamedTempFile::new_in(dir).map_err(|err| err.to_string())?;
    write!(file, "{enabled}").map_err(|err| err.to_string())?;
    file.persist(path).map_err(|err| err.to_string())?;
    Ok(())
}

fn profile_directory() -> &'static str {
    if std::env::var("WHIKOL_DEMO_MODE").as_deref() == Ok("1") { "prototype" } else { "data" }
}

struct EngineState {
    port: u16,
    child: Mutex<Option<EngineChild>>,
    exiting: AtomicBool,
}

struct EngineChild {
    process: Child,
    permission_token: String,
    replies: Receiver<(u64, bool)>,
    sequence: u64,
    logs: Option<host_logs::HostLogs>,
    exit_logged: bool,
    status_error_logged: bool,
    stop_source: &'static str,
}

#[derive(Serialize)]
struct EngineStatus {
    running: bool,
    port: u16,
    healthy: bool,
    startup_ui_ms: Option<u64>,
    startup_engine_ms: Option<u64>,
}

struct StartupTiming {
    started: std::time::Instant,
    first_frame_ms: std::sync::OnceLock<u64>,
    engine_ready_ms: std::sync::OnceLock<u64>,
}

#[tauri::command]
fn mark_first_ui_frame(timing: State<'_, StartupTiming>) {
    timing.first_frame_ms.get_or_init(|| {
        let elapsed = timing.started.elapsed().as_millis() as u64;
        eprintln!("Whikol startup_ui_ms={elapsed}");
        elapsed
    });
}

#[derive(serde::Deserialize)]
struct EngineHealth {
    status: String,
    storage: bool,
}

async fn is_engine_ready(port: u16) -> bool {
    // 健康检查只访问本机，不经代理或重定向；端口接通不代表数据库已经就绪。
    let Ok(client) = reqwest::Client::builder()
        .no_proxy()
        .redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_millis(500))
        .build() else { return false };
    let Ok(response) = client.get(format!("http://127.0.0.1:{port}/health")).send().await else {
        return false;
    };
    if !response.status().is_success() { return false; }
    let Ok(body) = response.bytes().await else { return false };
    serde_json::from_slice::<EngineHealth>(&body)
        .is_ok_and(|health| health.status == "ok" && health.storage)
}

fn running_engine_pid(state: &EngineState) -> Option<u32> {
    let mut slot = state.child.lock().ok()?;
    let child = slot.as_mut()?;
    if !matches!(poll_engine(child), Ok(None)) { return None; }
    Some(child.process.id())
}

fn record_engine_exit(child: &mut EngineChild, status: ExitStatus) {
    // 状态查询、后台观察及退出回收共享此标记，实际退出码只能记录一次。
    if !child.exit_logged {
        if let Some(logs) = &child.logs {
            logs.record("engine-exited", child.stop_source, child.process.id(), status.code());
        }
        child.exit_logged = true;
    }
}

fn poll_engine(child: &mut EngineChild) -> std::io::Result<Option<ExitStatus>> {
    let result = child.process.try_wait();
    match &result {
        Ok(Some(status)) => record_engine_exit(child, *status),
        Err(_) if !child.status_error_logged => {
            if let Some(logs) = &child.logs {
                logs.record("engine-status-failed", child.stop_source, child.process.id(), None);
            }
            child.status_error_logged = true;
        }
        _ => {},
    }
    result
}

fn monitor_engine(app: AppHandle) {
    // 即使窗口隐藏且 UI 不再查询状态，仍持续观察边车；不自动重启以免掩盖原始故障。
    std::thread::spawn(move || {
        let state = app.state::<EngineState>();
        watch_engine(&state);
    });
}

fn watch_engine(state: &EngineState) {
    let mut last_prune = std::time::Instant::now();
    while !state.exiting.load(Ordering::Acquire) {
        match state.child.lock() {
            Ok(mut slot) => if let Some(child) = slot.as_mut() {
                let _ = poll_engine(child);
                if last_prune.elapsed() >= Duration::from_secs(60) {
                    // 隐藏到托盘后可能长时间没有事件，仍按七天期限清理宿主自身日志。
                    if let Some(logs) = &child.logs {
                        if logs.prune().is_err() { eprintln!("无法轮转 Whikol 宿主日志"); }
                    }
                    last_prune = std::time::Instant::now();
                }
            },
            Err(_) => { eprintln!("无法观察 Whikol 引擎状态"); return; },
        }
        std::thread::sleep(Duration::from_millis(250));
    }
}

fn measure_engine_startup(app: AppHandle, initial_pid: u32) {
    // 独立于 WebView 启动计时，且只记录本次启动的子进程，避免把之后的重启算进去。
    std::thread::spawn(move || {
        let state = app.state::<EngineState>();
        let timing = app.state::<StartupTiming>();
        while timing.started.elapsed() < Duration::from_secs(10) {
            if state.exiting.load(Ordering::Acquire) || running_engine_pid(&state) != Some(initial_pid) { return; }
            if tauri::async_runtime::block_on(is_engine_ready(state.port)) {
                if running_engine_pid(&state) == Some(initial_pid) {
                    let elapsed = timing.started.elapsed().as_millis() as u64;
                    if timing.engine_ready_ms.set(elapsed).is_ok() {
                        eprintln!("Whikol startup_engine_ms={elapsed}");
                    }
                }
                return;
            }
            std::thread::sleep(Duration::from_millis(50));
        }
    });
}

fn resolve_engine_runtime(app: &AppHandle) -> Result<(PathBuf, PathBuf), Box<dyn std::error::Error>> {
    // 开发时使用工作区编译产物。安装包始终在自己的资源目录定位 Node 和入口。
    #[cfg(debug_assertions)]
    let (node, entry) = {
        let _ = app;
        let entry = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../../packages/engine/dist/bin.js");
        (PathBuf::from("node"), entry)
    };
    #[cfg(not(debug_assertions))]
    let (node, entry) = {
        let runtime = app.path().resource_dir()?.join("runtime");
        let node = runtime.join(if cfg!(windows) { "node.exe" } else { "node" });
        if !node.is_file() {
            return Err(format!("找不到随包 Node：{}", node.display()).into());
        }
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            if node.metadata()?.permissions().mode() & 0o111 == 0 {
                return Err(format!("随包 Node 缺少执行权限：{}", node.display()).into());
            }
        }
        (node, runtime.join("engine/bin.js"))
    };
    if !entry.is_file() {
        return Err(format!("找不到引擎入口：{}", entry.display()).into());
    }
    Ok((node, entry))
}
fn spawn_engine(app: &AppHandle, port: u16) -> Option<EngineChild> {
    let result = start_engine(app, port, "startup");
    if let Err(error) = &result {
        app.state::<host_logs::HostLogs>().record("engine-start-failed", "startup", std::process::id(), None);
        eprintln!("无法启动 Whikol 引擎：{error}");
    }
    result.ok()
}

fn start_engine(app: &AppHandle, port: u16, source: &'static str) -> Result<EngineChild, Box<dyn std::error::Error>> {
    let (node, entry) = resolve_engine_runtime(app)?;
    // 演示会话需要跨启动保留，但不能载入日常会话、插件设置或记忆。
    let mode_dir = profile_directory();
    let data_dir = app.path().app_local_data_dir()?.join(mode_dir);
    std::fs::create_dir_all(&data_dir)?;
    let mut cmd = Command::new(node);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        // 桌面边车只通过私有管道交互，不应创建可被用户关闭的独立控制台窗口。
        const CREATE_NO_WINDOW: u32 = 0x08000000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    // 每次启动独立引擎都生成新令牌，仅子进程与拥有该子进程的桌面宿主共享。
    let mut random = [0u8; 32];
    getrandom::fill(&mut random).map_err(|error| std::io::Error::other(error.to_string()))?;
    let permission_token: String = random.iter().map(|byte| format!("{byte:02x}")).collect();
    cmd.arg(entry)
        .env("WHIKOL_TOOL_PERMISSION_TOKEN", &permission_token)
        .current_dir(&data_dir)
        .env("WHIKOL_DB_PATH", data_dir.join("whikol.db"))
        .env("WHIKOL_ENGINE_PORT", port.to_string())
        .env("WHIKOL_DESKTOP_PIPE", "1")
        .env("WHIKOL_APP_VERSION", env!("CARGO_PKG_VERSION"))
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::inherit());
    if mode_dir == "prototype" {
        cmd.env("WHIKOL_MEMORY_DB_PATH", data_dir.join("whikol-vec.db"));
    }
    let mut process = cmd.spawn()?;
    let logs = app.state::<host_logs::HostLogs>().inner().clone();
    logs.record("engine-started", source, process.id(), None);
    let stdout = process.stdout.take().ok_or("无法打开引擎输出管道")?;
    let (sender, replies) = channel();
    std::thread::spawn(move || {
        for line in BufReader::new(stdout).lines().map_while(Result::ok) {
            if let Some(reply) = line.strip_prefix("WHIKOL_CREDENTIAL ") {
                if let Some((id, result)) = reply.split_once(' ') {
                    if let Ok(id) = id.parse() { let _ = sender.send((id, result == "OK")); }
                }
            } else {
                println!("{line}");
            }
        }
    });
    Ok(EngineChild { process, permission_token, replies, sequence: 0, logs: Some(logs), exit_logged: false, status_error_logged: false, stop_source: "unexpected" })
}

#[tauri::command]
fn tool_permission_token(state: State<'_, EngineState>) -> Result<String, String> {
    let mut guard = state.child.lock().map_err(|_| "引擎状态不可用")?;
    let child = guard.as_mut().ok_or("引擎未启动")?;
    if poll_engine(child).map_err(|_| "无法确认引擎状态")?.is_some() {
        return Err("引擎已退出".into());
    }
    Ok(child.permission_token.clone())
}

fn reap_engine(child: &mut EngineChild, source: &'static str) -> std::io::Result<()> {
    // 已经退出的子进程必须保留 unexpected 来源，不能被随后发生的重启或退出覆盖。
    if poll_engine(child)?.is_some() { return Ok(()); }
    child.stop_source = source;
    if let Some(logs) = &child.logs { logs.record("engine-stop-requested", source, child.process.id(), None); }
    // Windows 的 Child::kill 不会触发 Node 的清理逻辑，先关闭控制管道。
    drop(child.process.stdin.take());
    let deadline = std::time::Instant::now() + Duration::from_secs(2);
    while std::time::Instant::now() < deadline {
        match poll_engine(child)? {
            Some(_) => return Ok(()),
            None => std::thread::sleep(Duration::from_millis(25)),
        }
    }
    // 进程可能恰好在超时与 kill 之间退出，最终以能否回收为准。
    if let Some(logs) = &child.logs { logs.record("engine-force-stop", source, child.process.id(), None); }
    if let Err(error) = child.process.kill() {
        if poll_engine(child)?.is_none() { return Err(error); }
    }
    let status = child.process.wait()?;
    record_engine_exit(child, status);
    Ok(())
}

fn stop_engine(state: &EngineState) -> Result<(), String> {
    let mut guard = state.child.lock().map_err(|_| "引擎状态不可用".to_owned())?;
    clear_engine(&mut guard, "host-exit")
}

fn clear_engine(slot: &mut Option<EngineChild>, source: &'static str) -> Result<(), String> {
    if let Some(child) = slot.as_mut() {
        reap_engine(child, source).map_err(|error| error.to_string())?;
    }
    *slot = None;
    Ok(())
}

fn replace_engine(state: &EngineState, start: impl FnOnce() -> Result<EngineChild, String>) -> Result<(), String> {
    // 停止和替换共用同一把锁，停止失败时仍可用原句柄回收进程。
    let mut slot = state.child.lock().map_err(|_| "引擎状态不可用".to_owned())?;
    if state.exiting.load(Ordering::Acquire) { return Err("应用正在退出".into()); }
    clear_engine(&mut slot, "restart")?;
    if state.exiting.load(Ordering::Acquire) { return Err("应用正在退出".into()); }
    *slot = Some(start()?);
    Ok(())
}

#[cfg(test)]
mod sidecar_tests {
    use super::*;
    use std::sync::Barrier;

    fn start_fixture() -> Result<EngineChild, String> {
        // 保持 stdin 打开直到宿主回收，模拟真实引擎的退出协议。
        let process = Command::new("node")
            .args(["-e", "process.stdin.resume()"])
            .stdin(Stdio::piped())
            .spawn()
            .map_err(|error| error.to_string())?;
        Ok(EngineChild { process, permission_token: String::new(), replies: channel().1, sequence: 0, logs: None, exit_logged: false, status_error_logged: false, stop_source: "unexpected" })
    }

    #[test]
    fn concurrent_replacements_and_exit_reap_children() {
        let state = EngineState {
            port: 0,
            child: Mutex::new(Some(start_fixture().unwrap())),
            exiting: AtomicBool::new(false),
        };
        let barrier = Barrier::new(2);
        // 两个线程同时请求替换；用启动顺序和实际子进程 PID 验证最终只登记最后一个进程。
        let started = Mutex::new(Vec::new());
        std::thread::scope(|scope| {
            for _ in 0..2 {
                scope.spawn(|| {
                    barrier.wait();
                    replace_engine(&state, || {
                        let child = start_fixture()?;
                        started.lock().unwrap().push(child.process.id());
                        Ok(child)
                    }).unwrap();
                });
            }
        });
        let current = state.child.lock().unwrap().as_ref().unwrap().process.id();
        assert_eq!(started.into_inner().unwrap().last(), Some(&current));
        state.exiting.store(true, Ordering::Release);
        stop_engine(&state).unwrap();
        assert!(state.child.lock().unwrap().is_none());
        assert!(replace_engine(&state, || panic!("退出后不能启动边车")).is_err());
    }

    #[test]
    fn background_monitor_records_actual_exit_once_and_preserves_source() {
        let directory = tempfile::tempdir().unwrap();
        let logs = host_logs::HostLogs::new(directory.path().into()).unwrap();
        let process = Command::new("node").args(["-e", "process.exit(23)"])
            .stdin(Stdio::piped()).spawn().unwrap();
        let state = std::sync::Arc::new(EngineState {
            port: 0, exiting: AtomicBool::new(false),
            child: Mutex::new(Some(EngineChild { process, permission_token: "private-fixture-marker".into(),
                replies: channel().1, sequence: 0, logs: Some(logs.clone()), exit_logged: false,
                status_error_logged: false, stop_source: "unexpected" })),
        });
        let observed = state.clone();
        let monitor = std::thread::spawn(move || watch_engine(&observed));
        // 不调用 UI 状态函数；以落盘事实证明后台观察确实执行。
        let read = || std::fs::read_dir(directory.path()).unwrap()
            .map(|entry| std::fs::read_to_string(entry.unwrap().path()).unwrap()).collect::<String>();
        let deadline = std::time::Instant::now() + Duration::from_secs(5);
        while !read().contains("engine-exited") && std::time::Instant::now() < deadline {
            std::thread::sleep(Duration::from_millis(10));
        }
        state.exiting.store(true, Ordering::Release);
        monitor.join().unwrap();
        // 对同一进程重复查询、随后重启清理，不能重复记录或篡改 unexpected 来源。
        let mut slot = state.child.lock().unwrap();
        assert!(poll_engine(slot.as_mut().unwrap()).unwrap().is_some());
        clear_engine(&mut slot, "restart").unwrap();
        let text = read();
        assert!(!text.contains("private-fixture-marker"));
        let exited = text.lines().filter_map(|line| serde_json::from_str::<serde_json::Value>(line).ok())
            .filter(|event| event["event"] == "engine-exited").collect::<Vec<_>>();
        assert_eq!(exited.len(), 1);
        assert_eq!(exited[0]["code"], 23);
        assert_eq!(exited[0]["source"], "unexpected");

        let mut graceful = start_fixture().unwrap();
        graceful.logs = Some(logs);
        reap_engine(&mut graceful, "host-exit").unwrap();
        let graceful_event = read().lines().filter_map(|line| serde_json::from_str::<serde_json::Value>(line).ok())
            .find(|event| event["event"] == "engine-exited" && event["source"] == "host-exit").unwrap();
        assert_eq!(graceful_event["code"], 0);
    }
}

#[tauri::command]
async fn get_engine_status(state: State<'_, EngineState>, timing: State<'_, StartupTiming>) -> Result<EngineStatus, String> {
    let running = running_engine_pid(&state).is_some();

    Ok(EngineStatus {
        running,
        port: state.port,
        healthy: running && is_engine_ready(state.port).await,
        startup_ui_ms: timing.first_frame_ms.get().copied(),
        startup_engine_ms: timing.engine_ready_ms.get().copied(),
    })
}

#[tauri::command]
async fn restart_engine(app: AppHandle, state: State<'_, EngineState>, timing: State<'_, StartupTiming>) -> Result<EngineStatus, String> {
    // 退出等待涉及阻塞式进程 API，不能占用异步运行时线程。
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<EngineState>();
        replace_engine(&state, || {
            let result = start_engine(&app, state.port, "restart");
            if result.is_err() {
                app.state::<host_logs::HostLogs>().record("engine-start-failed", "restart", std::process::id(), None);
            }
            result.map_err(|err| err.to_string())
        })
    }).await.map_err(|err| err.to_string())??;
    get_engine_status(state, timing).await
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let started = std::time::Instant::now();
    // 更新插件共享 reqwest 的 rustls-no-provider 特性；在任何客户端构建前注册同一个后端。
    let _ = rustls::crypto::ring::default_provider().install_default();
    let builder = tauri::Builder::default();
    // 注册能力不创建启动项；正常模式的用户点击设置开关后才调用 enable/disable。
    #[cfg(any(target_os = "macos", target_os = "linux"))]
    let builder = builder.plugin(tauri_plugin_autostart::Builder::new().app_name(autostart::ENTRY_NAME).build());
    // macOS 使用 Tauri 自带的原生终止钩子，避免替换 WKNavigationDelegate 干扰导航。
    #[cfg(target_os = "macos")]
    let builder = builder.on_web_content_process_terminate(|webview| {
        let saved = webview.app_handle().path().app_local_data_dir().map_err(|_| ())
            .and_then(|directory| webview_crash::capture(
                &directory.join(profile_directory()).join("diagnostics"),
                "renderer-terminated",
            ).map_err(|_| ()));
        // 失败提示不包含运行时路径或原生异常详情。
        if saved.is_err() {
            eprintln!("无法保存 WebView 原生诊断");
        }
    });
    let app = builder
        .manage(autostart::AutostartState::default())
        .manage(StartupTiming { started, first_frame_ms: std::sync::OnceLock::new(), engine_ready_ms: std::sync::OnceLock::new() })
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
            exiting: AtomicBool::new(false),
        })
        .setup(|app| {
            let logs = host_logs::HostLogs::new(app.path().app_local_data_dir()?.join(profile_directory()).join("logs"))?;
            app.manage(logs);
            if let Some(window) = app.get_webview_window("main") {
                let logs = app.state::<host_logs::HostLogs>().inner().clone();
                let event_logs = logs.clone();
                if let Err(error) = window_state::install(
                    &window,
                    app.path().app_local_data_dir()?.join(profile_directory()).join("window-state.json"),
                    move |error| event_logs.record("window-state-failed", error.code(), std::process::id(), None),
                ) {
                    logs.record("window-state-failed", error.code(), std::process::id(), None);
                }
            }
            host_crash::install(app.path().app_local_data_dir()?.join(profile_directory()).join("diagnostics"));
            #[cfg(any(windows, target_os = "linux"))]
            if let Some(window) = app.get_webview_window("main") {
                webview_crash::install(&window, app.path().app_local_data_dir()?.join(profile_directory()).join("diagnostics"))?;
            }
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
                if let Some(child) = guard.as_ref() {
                    measure_engine_startup(app.handle().clone(), child.process.id());
                }
            }
            monitor_engine(app.handle().clone());

            let show_item = MenuItem::with_id(app, "show", "Show Whikol Agent", true, None::<&str>)?;
            let quit_item = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&show_item, &quit_item])?;

            let mut tray = TrayIconBuilder::new();
            if let Some(icon) = app.default_window_icon() {
                tray = tray.icon(icon.clone());
            }
            tray
                .menu(&menu)
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "show" => {
                        if let Some(win) = app.get_webview_window("main") {
                            let _ = win.show();
                            let _ = win.unminimize();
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
        .on_page_load(|webview, payload| {
            // 只记录主窗口加载阶段，避免把页面 URL 写入日志。
            #[cfg(debug_assertions)]
            if webview.label() == "main" {
                eprintln!("Whikol startup_webview={:?}", payload.event());
            }
            #[cfg(not(debug_assertions))]
            let _ = (webview, payload);
        })
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                if window.label() == "main" {
                    match get_close_to_tray(window.app_handle().clone()) {
                        Ok(false) => window.app_handle().exit(0),
                        Ok(true) => match window.hide() {
                            Ok(()) => api.prevent_close(),
                            Err(err) => eprintln!("隐藏主窗口失败：{err}"),
                        },
                        Err(err) => eprintln!("读取窗口偏好失败：{err}"),
                    }
                }
            }
        })
        .invoke_handler(tauri::generate_handler![autostart::get_autostart, autostart::set_autostart, export_host_logs, get_close_to_tray, set_close_to_tray, mark_first_ui_frame, get_engine_status, restart_engine, tool_permission_token, credentials::apply_provider_credentials, updater::updater_check, updater::updater_install])
        .build(tauri::generate_context!())
        .unwrap_or_else(|error| {
            // 开发版需要区分窗口或托盘初始化失败与边车故障，发布版仍由脱敏 panic 钩子处理。
            #[cfg(debug_assertions)]
            eprintln!("Whikol setup failed: {error}");
            #[cfg(not(debug_assertions))]
            let _ = error;
            panic!("无法初始化 Whikol 桌面宿主");
        });

    app.run(|app_handle, event| {
        // 用 Ready 区分宿主 setup 尚未返回与前端尚未完成绘制。
        #[cfg(debug_assertions)]
        if let RunEvent::Ready = &event {
            eprintln!("Whikol startup_host_ready");
        }
        if let RunEvent::Ready = &event {
            app_handle.state::<host_logs::HostLogs>().record("host-ready", "startup", std::process::id(), None);
        }
        if let RunEvent::Exit = event {
            app_handle.state::<host_logs::HostLogs>().record("host-exiting", "host-exit", std::process::id(), None);
            let state = app_handle.state::<EngineState>();
            // 在等待锁前宣布退出，排队的重启就不会再启动新引擎。
            state.exiting.store(true, Ordering::Release);
            if let Err(error) = stop_engine(&state) {
                eprintln!("退出时未能回收引擎：{error}");
            }
        }
    });
}
