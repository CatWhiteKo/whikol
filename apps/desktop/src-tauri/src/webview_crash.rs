use std::{fs, io::Write, path::Path};

// 运行时名称来自编译目标，避免把页面提供的内容写入诊断报告。
const WEBVIEW_RUNTIME: &str = if cfg!(target_os = "linux") {
    "webkitgtk"
} else if cfg!(target_os = "macos") {
    "wkwebview"
} else {
    "webview2"
};

/// 由宿主记录原生渲染进程事件，避免依赖已经失效的 JavaScript 上下文。
pub(crate) fn capture(directory: &Path, kind: &str) -> std::io::Result<()> {
    // 每次重新读取授权，保证用户撤销后无需重启窗口。
    let consent = match fs::read(directory.join("consent.json")) {
        Ok(raw) => serde_json::from_slice::<serde_json::Value>(&raw).ok(),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => None,
        Err(error) => return Err(error),
    };
    if !matches!(consent.as_ref().and_then(|value| value.get("mode")).and_then(|mode| mode.as_str()), Some("local" | "send")) {
        return Ok(());
    }
    // 固定事件类别不含页面地址、DOM、用户输入或进程转储；与宿主 panic 一样仅保存在本机。
    let report = serde_json::json!({
        "release": env!("CARGO_PKG_VERSION"),
        "contexts": { "os": { "name": std::env::consts::OS } },
        "webview": { "runtime": WEBVIEW_RUNTIME, "kind": kind }
    });
    let mut temporary = tempfile::NamedTempFile::new_in(directory)?;
    temporary.write_all(&serde_json::to_vec(&report)?)?;
    temporary.persist(directory.join("latest-webview.json")).map_err(|error| error.error)?;
    Ok(())
}

#[cfg(target_os = "linux")]
pub fn install(window: &tauri::WebviewWindow, directory: std::path::PathBuf) -> tauri::Result<()> {
    use webkit2gtk::{WebProcessTerminationReason, WebViewExt};
    window.with_webview(move |platform| {
        // WebKitGTK 信号由原生 WebView 持有，渲染进程退出时不依赖 JavaScript 上下文。
        platform.inner().connect_web_process_terminated(move |_, reason| {
            // 非穷举枚举只映射到固定类别；不记录原始原因数值、URL 或进程转储。
            let category = match reason {
                WebProcessTerminationReason::Crashed => "renderer-crashed",
                WebProcessTerminationReason::ExceededMemoryLimit => "renderer-memory-limit",
                WebProcessTerminationReason::TerminatedByApi => "renderer-terminated-by-api",
                _ => "renderer-terminated",
            };
            if capture(&directory, category).is_err() {
                eprintln!("无法保存 WebView 原生诊断");
            }
        });
    })
}

#[cfg(windows)]
pub fn install(window: &tauri::WebviewWindow, directory: std::path::PathBuf) -> tauri::Result<()> {
    use webview2_com::{ProcessFailedEventHandler, Microsoft::Web::WebView2::Win32::*};
    window.with_webview(move |platform| {
        // COM 注册必须在 WebView 所属线程完成；WebView2 持有事件处理器直到窗口释放。
        let core = unsafe { platform.controller().CoreWebView2().expect("无法取得 WebView2") };
        let handler = ProcessFailedEventHandler::create(Box::new(move |_, args| {
            if let Some(args) = args {
                let mut kind = COREWEBVIEW2_PROCESS_FAILED_KIND::default();
                unsafe { args.ProcessFailedKind(&mut kind)?; }
                let category = match kind {
                    COREWEBVIEW2_PROCESS_FAILED_KIND_BROWSER_PROCESS_EXITED => "browser-exited",
                    COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_EXITED => "renderer-exited",
                    COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_UNRESPONSIVE => "renderer-unresponsive",
                    COREWEBVIEW2_PROCESS_FAILED_KIND_FRAME_RENDER_PROCESS_EXITED => "frame-renderer-exited",
                    COREWEBVIEW2_PROCESS_FAILED_KIND_GPU_PROCESS_EXITED => "gpu-exited",
                    _ => "other-process-exited",
                };
                if capture(&directory, category).is_err() {
                    eprintln!("无法保存 WebView 原生诊断");
                }
            }
            Ok(())
        }));
        let mut token = 0;
        unsafe { core.add_ProcessFailed(&handler, &mut token).expect("无法注册 WebView2 诊断"); }
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn native_report_respects_consent_and_revocation() {
        // 保留测试目录供失败时排查，不在此测试内执行删除操作。
        let directory = std::env::temp_dir().join(format!("whikol-webview-diagnostics-{}-{}", std::process::id(),
            std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos()));
        fs::create_dir(&directory).unwrap();
        let report = directory.join("latest-webview.json");
        capture(&directory, "renderer-exited").unwrap();
        assert!(!report.exists());
        fs::write(directory.join("consent.json"), r#"{"mode":"off"}"#).unwrap();
        capture(&directory, "renderer-exited").unwrap();
        assert!(!report.exists());
        fs::write(directory.join("consent.json"), r#"{"mode":"local"}"#).unwrap();
        capture(&directory, "renderer-exited").unwrap();
        let saved: serde_json::Value = serde_json::from_slice(&fs::read(&report).unwrap()).unwrap();
        // 完整字段断言防止以后意外混入地址、调用栈文本或原生错误详情。
        assert_eq!(saved, serde_json::json!({
            "release": env!("CARGO_PKG_VERSION"), "contexts": { "os": { "name": std::env::consts::OS } },
            "webview": { "runtime": WEBVIEW_RUNTIME, "kind": "renderer-exited" }
        }));
        fs::write(directory.join("consent.json"), r#"{"mode":"send","destination":"https://private.invalid/"}"#).unwrap();
        capture(&directory, "gpu-exited").unwrap();
        let local = fs::read_to_string(&report).unwrap();
        assert!(!local.contains("private.invalid"));
        assert!(local.contains("gpu-exited"));
        fs::write(directory.join("consent.json"), r#"{"mode":"off"}"#).unwrap();
        capture(&directory, "renderer-exited").unwrap();
        assert_eq!(fs::read_to_string(&report).unwrap(), local);
        fs::write(directory.join("consent.json"), "broken").unwrap();
        capture(&directory, "renderer-exited").unwrap();
        assert_eq!(fs::read_to_string(&report).unwrap(), local);
    }
}
