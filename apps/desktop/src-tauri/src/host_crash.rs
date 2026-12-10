use serde::Deserialize;
use std::{
    fs,
    io::Write,
    path::PathBuf,
    sync::atomic::{AtomicBool, Ordering},
};

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Consent {
    mode: String,
    #[serde(rename = "destination")]
    _destination: Option<String>,
}

pub fn install(directory: PathBuf) {
    let writing = AtomicBool::new(false);
    std::panic::set_hook(Box::new(move |info| {
        // 默认 panic 输出可能带用户输入、原始路径和环境内容。此处仅给出固定错误提示。
        eprintln!("Whikol 宿主发生 panic");
        #[cfg(debug_assertions)]
        if let Some(location) = info.location() {
            // 开发诊断仅记录文件名与行列，保留对 panic 内容及完整路径的保护。
            let file = location.file().rsplit(['/', '\\']).next().unwrap_or("unknown");
            eprintln!("Whikol debug panic site={file}:{}:{}", location.line(), location.column());
        }
        if writing.swap(true, Ordering::AcqRel) {
            return;
        }
        let save = || -> Option<()> {
            // 每次 panic 重新读取同一偏好，设置中撤销后无需重启宿主。
            let raw = fs::read(directory.join("consent.json")).ok()?;
            let consent: Consent = serde_json::from_slice(&raw).ok()?;
            if !matches!(consent.mode.as_str(), "local" | "send") {
                return None;
            }
            let location = info.location().and_then(|location| {
                let file = location.file().rsplit(['/', '\\']).next()?;
                let module = match file {
                    "lib.rs" => "lib", "main.rs" => "main", "credentials.rs" => "credentials",
                    "updater.rs" => "updater", "host_crash.rs" => "host_crash", _ => return None,
                };
                Some(serde_json::json!({"module":module,"lineno":location.line(),"colno":location.column()}))
            });
            let report = serde_json::json!({
                "release": env!("CARGO_PKG_VERSION"),
                "contexts": { "os": { "name": std::env::consts::OS } },
                "stacktrace": { "frames": location.into_iter().collect::<Vec<_>>() }
            });
            let temporary = directory.join(format!(".host-{}.tmp", std::process::id()));
            let mut options = fs::OpenOptions::new();
            options.create_new(true).write(true);
            #[cfg(unix)]
            {
                use std::os::unix::fs::OpenOptionsExt;
                options.mode(0o600);
            }
            let mut file = options.open(&temporary).ok()?;
            file.write_all(&serde_json::to_vec(&report).ok()?).ok()?;
            drop(file);
            fs::rename(temporary, directory.join("latest-host.json")).ok()?;
            Some(())
        };
        save();
        writing.store(false, Ordering::Release);
    }));
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn panic_obeys_current_consent() {
        const CHILD: &str = "WHIKOL_PANIC_FIXTURE";
        if let Some(path) = std::env::var_os(CHILD) {
            install(path.into());
            panic!("private-fixture-marker");
        }
        let dir = std::env::temp_dir().join(format!(
            "whikol-panic-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        fs::create_dir(&dir).unwrap();
        let run = || {
            let result = std::process::Command::new(std::env::current_exe().unwrap())
                .args([
                    "--exact",
                    "host_crash::tests::panic_obeys_current_consent",
                    "--nocapture",
                ])
                .env(CHILD, &dir)
                .output()
                .unwrap();
            assert!(!result.status.success());
            assert!(!String::from_utf8_lossy(&result.stderr).contains("private-fixture-marker"));
        };
        let output = dir.join("latest-host.json");
        run();
        assert!(!output.exists());
        fs::write(dir.join("consent.json"), r#"{"mode":"local"}"#).unwrap();
        run();
        let saved = fs::read_to_string(&output).unwrap();
        assert!(
            saved.contains("host_crash")
                && !saved.contains("private-fixture-marker")
                && !saved.contains(".rs")
        );
        fs::write(dir.join("consent.json"), r#"{"mode":"off"}"#).unwrap();
        fs::write(&output, "preserved").unwrap();
        run();
        assert_eq!(fs::read_to_string(output).unwrap(), "preserved");
    }
}
