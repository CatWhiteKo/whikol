use std::{
    fs::{self, File, OpenOptions},
    io::{self, Write},
    path::{Path, PathBuf},
    sync::{Arc, Mutex},
    time::{SystemTime, UNIX_EPOCH},
};
use tracing::{
    field::{Field, Visit},
    span::{Attributes, Id, Record},
    Event, Metadata, Subscriber,
};

const DAY_MS: u64 = 86_400_000;
const MAX_BYTES: u64 = 10_000_000;

#[derive(Clone)]
pub struct HostLogs {
    dispatch: tracing::Dispatch,
    failure: Arc<Mutex<Option<io::ErrorKind>>>,
    writer: Arc<Mutex<Writer>>,
}

struct FileSubscriber {
    writer: Arc<Mutex<Writer>>,
    failure: Arc<Mutex<Option<io::ErrorKind>>>,
}

struct Active {
    file: File,
    path: PathBuf,
    opened: u64,
    bytes: u64,
}

struct Writer {
    directory: PathBuf,
    active: Option<Active>,
    max_bytes: u64,
    sequence: u64,
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64
}

fn log_timestamp(path: &Path) -> Option<u64> {
    let name = path.file_name()?.to_str()?;
    let parts: Vec<_> = name
        .strip_prefix("host-")?
        .strip_suffix(".jsonl")?
        .split('-')
        .collect();
    // 仅清理本模块创建的命名空间，避免误删用户日志或其他组件的文件。
    if parts.len() != 3
        || parts
            .iter()
            .any(|part| part.is_empty() || !part.bytes().all(|b| b.is_ascii_digit()))
    {
        return None;
    }
    parts[0].parse().ok()
}

impl Writer {
    fn prune(&mut self, now: u64) -> io::Result<()> {
        let mut files = Vec::new();
        for entry in fs::read_dir(&self.directory)? {
            let entry = entry?;
            if !entry.file_type()?.is_file() {
                continue;
            }
            let path = entry.path();
            if let Some(timestamp) = log_timestamp(&path) {
                files.push((timestamp, path));
            }
        }
        files.sort_by(|a, b| b.cmp(a));
        // 当前文件可能与另一次启动同毫秒生成；优先保留当前写入对象。
        if let Some(index) = files.iter().position(|(_, path)| {
            self.active
                .as_ref()
                .is_some_and(|active| active.path == *path)
        }) {
            let current = files.remove(index);
            files.insert(0, current);
        }
        for (index, (timestamp, path)) in files.into_iter().enumerate() {
            if index < 5 && now.saturating_sub(timestamp) < 7 * DAY_MS {
                continue;
            }
            if self
                .active
                .as_ref()
                .is_some_and(|active| active.path == path)
            {
                self.active = None;
            }
            fs::remove_file(path)?;
        }
        Ok(())
    }

    fn write(&mut self, event: serde_json::Value, now: u64) -> io::Result<()> {
        let mut line = serde_json::to_vec(&event)?;
        line.push(b'\n');
        self.prune(now)?;
        if self.active.as_ref().is_none_or(|active| {
            active.bytes + line.len() as u64 > self.max_bytes
                || now.saturating_sub(active.opened) >= DAY_MS
        }) {
            self.active = None;
            let mut options = OpenOptions::new();
            options.create_new(true).write(true);
            #[cfg(unix)]
            {
                use std::os::unix::fs::OpenOptionsExt;
                options.mode(0o600);
            }
            // create_new 保证同时启动的宿主不会截断彼此的文件。
            let (file, path) = loop {
                self.sequence += 1;
                let path = self.directory.join(format!(
                    "host-{now}-{}-{}.jsonl",
                    std::process::id(),
                    self.sequence
                ));
                match options.open(&path) {
                    Ok(file) => break (file, path),
                    Err(error) if error.kind() == io::ErrorKind::AlreadyExists => continue,
                    Err(error) => return Err(error),
                }
            };
            self.active = Some(Active {
                file,
                path,
                opened: now,
                bytes: 0,
            });
            self.prune(now)?;
        }
        let active = self
            .active
            .as_mut()
            .ok_or_else(|| io::Error::other("host log unavailable"))?;
        active.file.write_all(&line)?;
        active.file.flush()?;
        active.bytes += line.len() as u64;
        Ok(())
    }
}

#[derive(Default)]
struct Fields {
    event: Option<&'static str>,
    source: Option<&'static str>,
    pid: Option<u64>,
    code: Option<i64>,
}

impl Visit for Fields {
    // 不接受 Debug 序列化，第三方错误对象或路径即使误传也不会落盘。
    fn record_debug(&mut self, _: &Field, _: &dyn std::fmt::Debug) {}
    fn record_str(&mut self, field: &Field, value: &str) {
        match field.name() {
            "event" => {
                self.event = match value {
                    "host-started" => Some("host-started"),
                    "host-ready" => Some("host-ready"),
                    "host-exiting" => Some("host-exiting"),
                    "engine-started" => Some("engine-started"),
                    "engine-exited" => Some("engine-exited"),
                    "engine-stop-requested" => Some("engine-stop-requested"),
                    "engine-force-stop" => Some("engine-force-stop"),
                    "engine-status-failed" => Some("engine-status-failed"),
                    "engine-start-failed" => Some("engine-start-failed"),
                    "window-state-failed" => Some("window-state-failed"),
                    _ => None,
                }
            }
            "source" => {
                self.source = match value {
                    "startup" => Some("startup"),
                    "unexpected" => Some("unexpected"),
                    "restart" => Some("restart"),
                    "host-exit" => Some("host-exit"),
                "read_failed" => Some("read_failed"),
                "decode_failed" => Some("decode_failed"),
                "display_query_failed" => Some("display_query_failed"),
                "restore_failed" => Some("restore_failed"),
                "observe_failed" => Some("observe_failed"),
                "save_failed" => Some("save_failed"),
                "state_unavailable" => Some("state_unavailable"),
                    _ => None,
                }
            }
            _ => {}
        }
    }
    fn record_u64(&mut self, field: &Field, value: u64) {
        if field.name() == "pid" {
            self.pid = Some(value);
        }
    }
    fn record_i64(&mut self, field: &Field, value: i64) {
        if field.name() == "code" {
            self.code = Some(value);
        }
    }
}

impl Subscriber for FileSubscriber {
    fn enabled(&self, metadata: &Metadata<'_>) -> bool {
        metadata.target() == "whikol_host"
    }
    fn new_span(&self, _: &Attributes<'_>) -> Id {
        Id::from_u64(1)
    }
    fn record(&self, _: &Id, _: &Record<'_>) {}
    fn record_follows_from(&self, _: &Id, _: &Id) {}
    fn enter(&self, _: &Id) {}
    fn exit(&self, _: &Id) {}
    fn event(&self, event: &Event<'_>) {
        let mut fields = Fields::default();
        event.record(&mut fields);
        let Some(name) = fields.event else {
            return;
        };
        let now = now_ms();
        let mut value =
            serde_json::json!({ "time": now, "event": name, "release": env!("CARGO_PKG_VERSION") });
        if let Some(source) = fields.source {
            value["source"] = source.into();
        }
        if let Some(pid) = fields.pid {
            value["pid"] = pid.into();
        }
        if let Some(code) = fields.code {
            value["code"] = code.into();
        }
        // 故障诊断不能把日志写入失败再次递归送入同一个 Subscriber。
        let result = self
            .writer
            .lock()
            .map_err(|_| io::Error::other("host log state unavailable"))
            .and_then(|mut writer| writer.write(value, now));
        if let Err(error) = result {
            if let Ok(mut failure) = self.failure.lock() {
                *failure = Some(error.kind());
            }
            eprintln!("无法写入 Whikol 宿主日志");
        }
    }
}

impl HostLogs {
    pub fn new(directory: PathBuf) -> io::Result<Self> {
        fs::create_dir_all(&directory)?;
        let mut writer = Writer {
            directory,
            active: None,
            max_bytes: MAX_BYTES,
            sequence: 0,
        };
        writer.prune(now_ms())?;
        let failure = Arc::new(Mutex::new(None));
        let writer = Arc::new(Mutex::new(writer));
        let logs = Self {
            dispatch: tracing::Dispatch::new(FileSubscriber {
                writer: writer.clone(),
                failure: failure.clone(),
            }),
            failure,
            writer,
        };
        // 初始化时实际写一行，权限/磁盘问题必须在启动阶段显式返回。
        logs.record("host-started", "startup", std::process::id(), None);
        if logs
            .failure
            .lock()
            .map_err(|_| io::Error::other("host log state unavailable"))?
            .is_some()
        {
            return Err(io::Error::other("无法初始化 Whikol 宿主日志"));
        }
        Ok(logs)
    }

    pub fn prune(&self) -> io::Result<()> {
        self.writer
            .lock()
            .map_err(|_| io::Error::other("host log state unavailable"))?
            .prune(now_ms())
    }

    pub fn export(&self) -> io::Result<String> {
        let mut writer = self
            .writer
            .lock()
            .map_err(|_| io::Error::other("host log state unavailable"))?;
        writer.prune(now_ms())?;
        let mut files = Vec::new();
        for entry in fs::read_dir(&writer.directory)? {
            let entry = entry?;
            if !entry.file_type()?.is_file() {
                continue;
            }
            let path = entry.path();
            if let Some(timestamp) = log_timestamp(&path) {
                files.push((timestamp, path));
            }
        }
        // 导出与写入持有同一把锁，避免轮转删除正在读取的文件或读到半行。
        files.sort();
        files
            .into_iter()
            .try_fold(String::new(), |mut output, (_, path)| {
                output.push_str(&fs::read_to_string(path)?);
                Ok(output)
            })
    }

    pub fn record(&self, event: &'static str, source: &'static str, pid: u32, code: Option<i32>) {
        tracing::dispatcher::with_default(&self.dispatch, || {
            if let Some(code) = code {
                tracing::info!(target: "whikol_host", event, source, pid = u64::from(pid), code = i64::from(code));
            } else {
                tracing::info!(target: "whikol_host", event, source, pid = u64::from(pid));
            }
        });
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn records_are_allowlisted_and_files_rotate() {
        let directory = tempfile::tempdir().unwrap();
        let logs = HostLogs::new(directory.path().into()).unwrap();
        logs.record("engine-exited", "unexpected", 42, Some(23));
        tracing::dispatcher::with_default(&logs.dispatch, || {
            tracing::info!(target: "whikol_host", event = "engine-exited", source = "private-fixture", path = "secret-fixture", error = ?"private-fixture", pid = 7_u64);
            tracing::info!(target: "whikol_host", event = "private-fixture");
        });
        fs::write(directory.path().join("private-note.log"), "private-fixture").unwrap();
        let text = logs.export().unwrap();
        assert!(!text.contains("fixture"));
        let entries = text
            .lines()
            .map(|line| serde_json::from_str::<serde_json::Value>(line).unwrap())
            .collect::<Vec<_>>();
        assert_eq!(entries.len(), 3);
        assert_eq!(entries[1]["code"], 23);
        assert_eq!(entries[1]["pid"], 42);
        assert!(entries[2].get("source").is_none());

        let rotation = tempfile::tempdir().unwrap();
        fs::write(rotation.path().join("note.log"), "keep").unwrap();
        let mut writer = Writer {
            directory: rotation.path().into(),
            active: None,
            max_bytes: 64,
            sequence: 0,
        };
        let now = now_ms();
        for index in 0..20 {
            writer
                .write(
                    serde_json::json!({"event":"engine-exited","index":index}),
                    now + index,
                )
                .unwrap();
        }
        let files = fs::read_dir(rotation.path())
            .unwrap()
            .map(|e| e.unwrap().path())
            .filter(|p| log_timestamp(p).is_some())
            .collect::<Vec<_>>();
        assert_eq!(files.len(), 5);
        assert!(files.iter().all(|p| fs::metadata(p).unwrap().len() <= 64));
        writer.prune(now + 7 * DAY_MS + 20).unwrap();
        assert_eq!(fs::read_dir(rotation.path()).unwrap().count(), 1);
        assert_eq!(
            fs::read_to_string(rotation.path().join("note.log")).unwrap(),
            "keep"
        );
    }
}
