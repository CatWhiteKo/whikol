use super::{spawn_engine, stop_engine, EngineState};
use serde::Serialize;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;
use tauri::{AppHandle, Manager};
use tauri_plugin_updater::{Update, UpdaterExt};

const FEED: &str = "https://github.com/CatWhiteKo/whikol-agent/releases/latest/download/latest.json";
static INSTALLING: AtomicBool = AtomicBool::new(false);
#[path = "update_delta.rs"]
mod delta;

#[derive(Serialize)]
pub(crate) struct Release {
    version: String,
    body: Option<String>,
}

async fn check(app: &AppHandle) -> Result<Option<Update>, String> {
    if cfg!(debug_assertions) {
        return Err("开发版不支持安装更新，请使用发布版。".into());
    }
    let public_key = option_env!("WHIKOL_UPDATER_PUBLIC_KEY")
        .map(str::trim)
        .filter(|key| !key.is_empty())
        .ok_or("此构建未配置更新签名公钥。")?;
    let handle = app.clone();
    let updater = app.updater_builder()
        .pubkey(public_key)
        .timeout(Duration::from_secs(120))
        .endpoints(vec![FEED.parse().map_err(|_| "更新源地址无效")?])
        .map_err(|error| error.to_string())?
        .on_before_exit(move || {
            // Windows 安装器直接结束进程，因此需要在交给安装器前单独停止本应用的引擎。
            if let Err(error) = stop_engine(&handle.state::<EngineState>()) {
                eprintln!("安装前未能回收引擎：{error}");
            }
        })
        .build()
        .map_err(|error| error.to_string())?;
    updater.check().await.map_err(|error| error.to_string())
}

#[tauri::command]
pub(crate) async fn updater_check(app: AppHandle) -> Result<Option<Release>, String> {
    Ok(check(&app).await?.map(|update| Release {
        version: update.version,
        body: update.body,
    }))
}

struct InstallGuard;
impl Drop for InstallGuard {
    fn drop(&mut self) {
        INSTALLING.store(false, Ordering::Release);
    }
}

#[tauri::command]
pub(crate) async fn updater_install(app: AppHandle, version: String) -> Result<(), String> {
    INSTALLING.compare_exchange(false, true, Ordering::AcqRel, Ordering::Acquire)
        .map_err(|_| "更新已在安装。")?;
    let _guard = InstallGuard;
    let update = check(&app).await?.ok_or("当前没有可安装的更新。")?;
    if update.version != version {
        return Err("可用版本已变化，请重新检查并确认。".into());
    }
    // download 在返回字节前验证签名，下载或验签失败时引擎仍继续服务。
    let cached = app.path().app_cache_dir().ok().map(|dir| dir.join("updater-base.bin"));
    let candidate = match &cached {
        Some(path) => delta::download(&update, path).await,
        None => None,
    };
    let bytes = match candidate {
        Some(bytes) => bytes,
        None => delta::download_full(&update).await?,
    };
    if let Some(path) = cached {
        if delta::cache(&path, &bytes).is_err() { eprintln!("无法缓存下次差分更新的基准安装包"); }
    }
    let state = app.state::<EngineState>();
    let had_child = state.child.lock().map_err(|_| "无法读取引擎状态")?.is_some();
    if let Err(error) = update.install(bytes) {
        // Windows 已执行退出回调但安装器启动失败时，仅恢复原先由本进程托管的引擎。
        if had_child {
            if let Ok(mut guard) = state.child.lock() {
                if guard.is_none() { *guard = spawn_engine(&app, state.port); }
            }
        }
        return Err(error.to_string());
    }
    stop_engine(&state)?;
    app.restart()
}
