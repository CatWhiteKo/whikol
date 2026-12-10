use serde::Serialize;
use std::sync::Mutex;
use tauri::{AppHandle, Manager};

pub const ENTRY_NAME: &str = "com.whikol.agent";

#[derive(Default)]
pub struct AutostartState(Mutex<()>);

#[derive(Serialize, Debug, PartialEq)]
pub struct AutostartStatus {
    available: bool,
    enabled: Option<bool>,
}

#[derive(Clone, Copy, Debug, PartialEq)]
enum AutostartError {
    Unavailable,
    Read,
    Write,
    Verify,
    Path,
    State,
}

impl AutostartError {
    fn message(self) -> String {
        // 平台错误可能携带用户目录；IPC 与日志都只使用固定类别。
        let message = match self {
            Self::Unavailable => "演示模式不提供开机启动设置。",
            Self::Read => "无法读取开机启动设置。",
            Self::Write => "无法更改开机启动设置。",
            Self::Verify => "系统未确认开机启动设置已生效。",
            Self::Path => "无法确定应用的启动路径。",
            Self::State => "开机启动设置暂不可用。",
        };
        eprintln!("Whikol autostart failure={self:?}");
        message.to_owned()
    }
}

trait Backend {
    fn is_enabled(&self) -> Result<bool, AutostartError>;
    fn set_enabled(&self, enabled: bool) -> Result<(), AutostartError>;
}

fn query(backend: &impl Backend, available: bool) -> Result<AutostartStatus, AutostartError> {
    if !available {
        return Ok(AutostartStatus {
            available: false,
            enabled: None,
        });
    }
    Ok(AutostartStatus {
        available: true,
        enabled: Some(backend.is_enabled()?),
    })
}

fn change(
    backend: &impl Backend,
    available: bool,
    enabled: bool,
) -> Result<AutostartStatus, AutostartError> {
    // 只在用户点击设置开关后调用；查询、初始化和演示模式都不能创建/删除系统启动项。
    if !available {
        return Err(AutostartError::Unavailable);
    }
    backend.set_enabled(enabled)?;
    let actual = backend.is_enabled()?;
    if actual != enabled {
        return Err(AutostartError::Verify);
    }
    Ok(AutostartStatus {
        available: true,
        enabled: Some(actual),
    })
}

#[cfg(windows)]
mod platform {
    use super::{AutostartError, Backend, ENTRY_NAME};
    use std::{ffi::OsString, io, os::windows::ffi::OsStrExt, path::Path};
    use winreg::{
        enums::{HKEY_CURRENT_USER, KEY_READ, KEY_SET_VALUE},
        RegKey,
    };

    const RUN_KEY: &str = r"Software\Microsoft\Windows\CurrentVersion\Run";

    pub struct NativeBackend {
        command: OsString,
    }

    fn command_for(path: &Path) -> Result<OsString, AutostartError> {
        if !path.is_absolute()
            || path
                .as_os_str()
                .encode_wide()
                .any(|unit| unit == 0 || unit == 34)
        {
            return Err(AutostartError::Path);
        }
        // 安装目录包含空格。只注册带引号的宿主可执行文件，不经 shell、不丢失 UTF-16。
        let mut command = OsString::from("\"");
        command.push(path.as_os_str());
        command.push("\"");
        Ok(command)
    }

    impl NativeBackend {
        pub fn new() -> Result<Self, AutostartError> {
            Ok(Self {
                command: command_for(&std::env::current_exe().map_err(|_| AutostartError::Path)?)?,
            })
        }
    }

    impl Backend for NativeBackend {
        fn is_enabled(&self) -> Result<bool, AutostartError> {
            let root = RegKey::predef(HKEY_CURRENT_USER);
            let key = match root.open_subkey_with_flags(RUN_KEY, KEY_READ) {
                Ok(key) => key,
                Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(false),
                Err(_) => return Err(AutostartError::Read),
            };
            match key.get_value::<OsString, _>(ENTRY_NAME) {
                // 查询当前应用对应的准确命令，不自动修复或迁移其他路径的注册项。
                Ok(command) => Ok(command == self.command),
                Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(false),
                Err(_) => Err(AutostartError::Read),
            }
        }

        fn set_enabled(&self, enabled: bool) -> Result<(), AutostartError> {
            let root = RegKey::predef(HKEY_CURRENT_USER);
            if enabled {
                let (key, _) = root
                    .create_subkey_with_flags(RUN_KEY, KEY_SET_VALUE)
                    .map_err(|_| AutostartError::Write)?;
                key.set_value(ENTRY_NAME, &self.command)
                    .map_err(|_| AutostartError::Write)
            } else {
                let key = match root.open_subkey_with_flags(RUN_KEY, KEY_SET_VALUE) {
                    Ok(key) => key,
                    Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(()),
                    Err(_) => return Err(AutostartError::Write),
                };
                // 仅删除本应用固定值名，绝不枚举清理其他程序、全局键或系统批准状态。
                match key.delete_value(ENTRY_NAME) {
                    Ok(()) => Ok(()),
                    Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(()),
                    Err(_) => Err(AutostartError::Write),
                }
            }
        }
    }

    #[cfg(test)]
    mod tests {
        use super::*;
        use std::os::windows::ffi::OsStringExt;

        #[test]
        fn startup_command_quotes_spaces_and_preserves_utf16_without_registry_writes() {
            let path = Path::new(r"C:\Program Files\Whikol Agent\whikol-agent.exe");
            assert_eq!(
                command_for(path).unwrap(),
                OsString::from(format!("\"{}\"", path.display()))
            );
            let mut units: Vec<_> = r"C:\Whikol ".encode_utf16().collect();
            units.push(0xd800);
            units.extend(r"\agent.exe".encode_utf16());
            let path = OsString::from_wide(&units);
            let actual: Vec<_> = command_for(Path::new(&path))
                .unwrap()
                .encode_wide()
                .collect();
            assert_eq!(&actual[1..actual.len() - 1], units.as_slice());
            assert_eq!((actual[0], actual[actual.len() - 1]), (34, 34));
            assert!(command_for(Path::new("relative.exe")).is_err());
            assert!(command_for(Path::new(r#"C:\bad\"path.exe"#)).is_err());
        }
    }
}

#[cfg(any(target_os = "macos", target_os = "linux"))]
mod platform {
    use super::{AppHandle, AutostartError, Backend};
    use tauri_plugin_autostart::ManagerExt;

    pub struct NativeBackend<'a> {
        app: &'a AppHandle,
    }

    impl<'a> NativeBackend<'a> {
        pub fn new(app: &'a AppHandle) -> Self {
            Self { app }
        }
    }

    impl Backend for NativeBackend<'_> {
        fn is_enabled(&self) -> Result<bool, AutostartError> {
            self.app
                .autolaunch()
                .is_enabled()
                .map_err(|_| AutostartError::Read)
        }

        fn set_enabled(&self, enabled: bool) -> Result<(), AutostartError> {
            let manager = self.app.autolaunch();
            if enabled {
                manager.enable()
            } else {
                manager.disable()
            }
            .map_err(|_| AutostartError::Write)
        }
    }
}

fn execute(app: &AppHandle, enabled: Option<bool>) -> Result<AutostartStatus, AutostartError> {
    let available = std::env::var("WHIKOL_DEMO_MODE").as_deref() != Ok("1");
    if !available {
        return if enabled.is_some() {
            Err(AutostartError::Unavailable)
        } else {
            Ok(AutostartStatus {
                available: false,
                enabled: None,
            })
        };
    }
    let state = app.state::<AutostartState>();
    let _guard = state.0.lock().map_err(|_| AutostartError::State)?;
    #[cfg(windows)]
    let backend = platform::NativeBackend::new()?;
    #[cfg(any(target_os = "macos", target_os = "linux"))]
    let backend = platform::NativeBackend::new(app);
    match enabled {
        Some(enabled) => change(&backend, true, enabled),
        None => query(&backend, true),
    }
}

#[tauri::command]
pub async fn get_autostart(app: AppHandle) -> Result<AutostartStatus, String> {
    tauri::async_runtime::spawn_blocking(move || {
        execute(&app, None).map_err(AutostartError::message)
    })
    .await
    .map_err(|_| AutostartError::State.message())?
}

#[tauri::command]
pub async fn set_autostart(app: AppHandle, enabled: bool) -> Result<AutostartStatus, String> {
    tauri::async_runtime::spawn_blocking(move || {
        execute(&app, Some(enabled)).map_err(AutostartError::message)
    })
    .await
    .map_err(|_| AutostartError::State.message())?
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::Cell;

    #[derive(Default)]
    struct Fixture {
        enabled: Cell<bool>,
        reads: Cell<u32>,
        writes: Cell<u32>,
        fail_read: bool,
        fail_write: bool,
        ignore_write: bool,
    }

    impl Backend for Fixture {
        fn is_enabled(&self) -> Result<bool, AutostartError> {
            self.reads.set(self.reads.get() + 1);
            if self.fail_read {
                Err(AutostartError::Read)
            } else {
                Ok(self.enabled.get())
            }
        }
        fn set_enabled(&self, enabled: bool) -> Result<(), AutostartError> {
            self.writes.set(self.writes.get() + 1);
            if self.fail_write {
                return Err(AutostartError::Write);
            }
            if !self.ignore_write {
                self.enabled.set(enabled);
            }
            Ok(())
        }
    }

    #[test]
    fn query_defaults_to_disabled_without_writes_and_demo_never_uses_backend() {
        let backend = Fixture::default();
        assert_eq!(query(&backend, true).unwrap().enabled, Some(false));
        assert_eq!(backend.writes.get(), 0);
        assert_eq!(
            query(&backend, false).unwrap(),
            AutostartStatus {
                available: false,
                enabled: None
            }
        );
        assert_eq!(
            change(&backend, false, true),
            Err(AutostartError::Unavailable)
        );
        assert_eq!((backend.reads.get(), backend.writes.get()), (1, 0));
    }

    #[test]
    fn changes_read_back_and_failures_do_not_claim_success() {
        let backend = Fixture::default();
        assert_eq!(change(&backend, true, true).unwrap().enabled, Some(true));
        assert_eq!(change(&backend, true, false).unwrap().enabled, Some(false));
        assert_eq!((backend.reads.get(), backend.writes.get()), (2, 2));
        assert_eq!(
            query(
                &Fixture {
                    fail_read: true,
                    ..Fixture::default()
                },
                true
            ),
            Err(AutostartError::Read)
        );
        assert_eq!(
            change(
                &Fixture {
                    fail_write: true,
                    ..Fixture::default()
                },
                true,
                true
            ),
            Err(AutostartError::Write)
        );
        assert_eq!(
            change(
                &Fixture {
                    ignore_write: true,
                    ..Fixture::default()
                },
                true,
                true
            ),
            Err(AutostartError::Verify)
        );
    }
}
