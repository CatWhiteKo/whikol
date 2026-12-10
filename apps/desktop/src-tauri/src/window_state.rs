use serde::{Deserialize, Serialize};
use std::{fs, io::Write, path::PathBuf, sync::Mutex};
use tauri::{LogicalSize, PhysicalPosition, WebviewWindow, WindowEvent};

#[derive(Clone, Copy, Debug)]
pub enum WindowStateError {
    Read,
    Decode,
    Displays,
    Restore,
    Observe,
    Save,
    State,
}

impl WindowStateError {
    pub fn code(self) -> &'static str {
        match self {
            Self::Read => "read_failed",
            Self::Decode => "decode_failed",
            Self::Displays => "display_query_failed",
            Self::Restore => "restore_failed",
            Self::Observe => "observe_failed",
            Self::Save => "save_failed",
            Self::State => "state_unavailable",
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Placement {
    x: i32,
    y: i32,
    width: f64,
    height: f64,
}

impl Placement {
    fn valid(self) -> bool {
        // 尺寸保留逻辑像素，跨 DPI 恢复时不把旧屏幕的物理尺寸当作新屏幕尺寸。
        self.width.is_finite()
            && self.height.is_finite()
            && self.width > 0.0
            && self.height > 0.0
            && self.width <= f64::from(i32::MAX)
            && self.height <= f64::from(i32::MAX)
    }
}

#[derive(Clone, Copy)]
struct Display {
    x: i32,
    y: i32,
    width: u32,
    height: u32,
    scale: f64,
}

impl Display {
    fn from_monitor(monitor: &tauri::Monitor) -> Self {
        let area = monitor.work_area();
        Self {
            x: area.position.x,
            y: area.position.y,
            width: area.size.width,
            height: area.size.height,
            scale: monitor.scale_factor(),
        }
    }

    fn valid(self) -> bool {
        self.width > 0 && self.height > 0 && self.scale.is_finite() && self.scale > 0.0
    }

    fn titlebar_visible(self, placement: Placement) -> bool {
        let left = f64::from(placement.x);
        let top = f64::from(placement.y);
        let right = left + placement.width * self.scale;
        let screen_left = f64::from(self.x);
        let screen_top = f64::from(self.y);
        // 负坐标可以属于左侧或上方显示器；只排除无法操作标题栏的离屏位置。
        right.min(screen_left + f64::from(self.width)) - left.max(screen_left)
            >= (64.0 * self.scale).min(f64::from(self.width))
            && top >= screen_top
            && top + 16.0 * self.scale <= screen_top + f64::from(self.height)
    }
}

fn normalized(
    placement: Placement,
    displays: &[Display],
    preferred: usize,
) -> Option<(Placement, Display)> {
    if !placement.valid() || displays.is_empty() || displays.iter().any(|display| !display.valid())
    {
        return None;
    }
    let display = displays
        .iter()
        .copied()
        .find(|display| display.titlebar_visible(placement))
        .or_else(|| displays.get(preferred).copied())?;
    let width = placement
        .width
        .min(f64::from(display.width) / display.scale);
    let height = placement
        .height
        .min(f64::from(display.height) / display.scale);
    let rightmost =
        i64::from(display.x) + i64::from(display.width) - (width * display.scale).ceil() as i64;
    let bottommost =
        i64::from(display.y) + i64::from(display.height) - (height * display.scale).ceil() as i64;
    Some((
        Placement {
            x: i64::from(placement.x)
                .clamp(i64::from(display.x), rightmost.max(i64::from(display.x)))
                as i32,
            y: i64::from(placement.y)
                .clamp(i64::from(display.y), bottommost.max(i64::from(display.y)))
                as i32,
            width,
            height,
        },
        display,
    ))
}

fn load(path: &PathBuf) -> Result<Option<Placement>, WindowStateError> {
    let bytes = match fs::read(path) {
        Ok(bytes) => bytes,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(_) => return Err(WindowStateError::Read),
    };
    let saved: Placement = serde_json::from_slice(&bytes).map_err(|_| WindowStateError::Decode)?;
    if !saved.valid() {
        return Err(WindowStateError::Decode);
    }
    Ok(Some(saved))
}

fn save(path: &PathBuf, placement: Placement) -> Result<(), WindowStateError> {
    if !placement.valid() {
        return Err(WindowStateError::Save);
    }
    let directory = path.parent().ok_or(WindowStateError::Save)?;
    fs::create_dir_all(directory).map_err(|_| WindowStateError::Save)?;
    // 同目录原子替换使关闭事件与下次启动只会读到完整 JSON。
    let mut file =
        tempfile::NamedTempFile::new_in(directory).map_err(|_| WindowStateError::Save)?;
    serde_json::to_writer(&mut file, &placement).map_err(|_| WindowStateError::Save)?;
    file.flush().map_err(|_| WindowStateError::Save)?;
    file.persist(path).map_err(|_| WindowStateError::Save)?;
    Ok(())
}

fn normal_placement(window: &WebviewWindow) -> Result<Option<Placement>, WindowStateError> {
    // 最小化的 -32000 坐标和最大化/全屏的显示器尺寸都不能覆盖最后的正常窗体。
    if window
        .is_minimized()
        .map_err(|_| WindowStateError::Observe)?
        || window
            .is_maximized()
            .map_err(|_| WindowStateError::Observe)?
        || window
            .is_fullscreen()
            .map_err(|_| WindowStateError::Observe)?
    {
        return Ok(None);
    }
    let position = window
        .outer_position()
        .map_err(|_| WindowStateError::Observe)?;
    let size = window.inner_size().map_err(|_| WindowStateError::Observe)?;
    let scale = window
        .scale_factor()
        .map_err(|_| WindowStateError::Observe)?;
    if !scale.is_finite() || scale <= 0.0 {
        return Err(WindowStateError::Observe);
    }
    let placement = Placement {
        x: position.x,
        y: position.y,
        width: f64::from(size.width) / scale,
        height: f64::from(size.height) / scale,
    };
    let displays = window
        .available_monitors()
        .map_err(|_| WindowStateError::Displays)?;
    if placement.valid()
        && displays
            .iter()
            .map(Display::from_monitor)
            .any(|display| display.titlebar_visible(placement))
    {
        Ok(Some(placement))
    } else {
        Ok(None)
    }
}

fn restore(window: &WebviewWindow, placement: Placement) -> Result<(), WindowStateError> {
    let monitors = window
        .available_monitors()
        .map_err(|_| WindowStateError::Displays)?;
    let displays: Vec<_> = monitors.iter().map(Display::from_monitor).collect();
    let current = window
        .current_monitor()
        .map_err(|_| WindowStateError::Displays)?;
    let preferred = current
        .as_ref()
        .and_then(|monitor| {
            monitors.iter().position(|item| {
                item.position() == monitor.position() && item.size() == monitor.size()
            })
        })
        .unwrap_or(0);
    let (placement, display) =
        normalized(placement, &displays, preferred).ok_or(WindowStateError::Displays)?;
    window
        .set_position(PhysicalPosition::new(placement.x, placement.y))
        .map_err(|_| WindowStateError::Restore)?;
    window
        .set_size(LogicalSize::new(placement.width, placement.height))
        .map_err(|_| WindowStateError::Restore)?;
    // 原生边框和窗口最小尺寸由平台决定，再用实际外框校正，避免标题栏落到屏幕之外。
    let outer = window.outer_size().map_err(|_| WindowStateError::Restore)?;
    let max_x = (i64::from(display.x) + i64::from(display.width) - i64::from(outer.width))
        .max(i64::from(display.x));
    let max_y = (i64::from(display.y) + i64::from(display.height) - i64::from(outer.height))
        .max(i64::from(display.y));
    window
        .set_position(PhysicalPosition::new(
            i64::from(placement.x).clamp(i64::from(display.x), max_x) as i32,
            i64::from(placement.y).clamp(i64::from(display.y), max_y) as i32,
        ))
        .map_err(|_| WindowStateError::Restore)
}

pub fn install(
    window: &WebviewWindow,
    path: PathBuf,
    on_error: impl Fn(WindowStateError) + Send + Sync + 'static,
) -> Result<(), WindowStateError> {
    let restored =
        load(&path).and_then(|saved| saved.map(|saved| restore(window, saved)).transpose());
    let initial = normal_placement(window);
    let latest = Mutex::new(initial.as_ref().ok().copied().flatten());
    let observed = window.clone();
    window.on_window_event(move |event| {
        if !matches!(
            event,
            WindowEvent::Moved(_)
                | WindowEvent::Resized(_)
                | WindowEvent::CloseRequested { .. }
                | WindowEvent::Focused(false)
        ) {
            return;
        }
        let update = || -> Result<(), WindowStateError> {
            let mut latest = latest.lock().map_err(|_| WindowStateError::State)?;
            if let Some(current) = normal_placement(&observed)? {
                *latest = Some(current);
            }
            // 拖动/缩放只更新内存；失焦或关闭时落盘，避免每像素文件 IO 阻塞 UI。
            if matches!(
                event,
                WindowEvent::CloseRequested { .. } | WindowEvent::Focused(false)
            ) {
                if let Some(placement) = *latest {
                    save(&path, placement)?;
                }
            }
            Ok(())
        };
        if let Err(error) = update() {
            on_error(error);
        }
    });
    // 损坏偏好不能静默回退；监听仍保留，让用户调整后的正常几何可以覆盖坏文件。
    restored?;
    initial?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    const PRIMARY: Display = Display {
        x: 0,
        y: 0,
        width: 1920,
        height: 1080,
        scale: 1.0,
    };
    const LEFT: Display = Display {
        x: -1920,
        y: 0,
        width: 1920,
        height: 1080,
        scale: 1.0,
    };

    #[test]
    fn geometry_preserves_negative_monitor_and_recovers_removed_monitor() {
        let saved = Placement {
            x: -1800,
            y: 80,
            width: 1200.0,
            height: 800.0,
        };
        assert_eq!(normalized(saved, &[PRIMARY, LEFT], 0).unwrap().0, saved);
        let restored = normalized(saved, &[PRIMARY], 0).unwrap().0;
        assert_eq!(restored.x, 0);
        assert_eq!(restored.y, 80);
        assert_eq!(restored.width, 1200.0);
        assert!(!PRIMARY.titlebar_visible(Placement {
            x: -32000,
            y: -32000,
            ..saved
        }));
    }

    #[test]
    fn geometry_limits_oversize_and_rejects_invalid_dimensions() {
        let saved = Placement {
            x: 1500,
            y: 900,
            width: 4000.0,
            height: 3000.0,
        };
        let restored = normalized(saved, &[PRIMARY], 0).unwrap().0;
        assert_eq!(
            restored,
            Placement {
                x: 0,
                y: 0,
                width: 1920.0,
                height: 1080.0
            }
        );
        assert!(normalized(
            Placement {
                width: 0.0,
                ..saved
            },
            &[PRIMARY],
            0
        )
        .is_none());
        assert!(normalized(
            Placement {
                height: f64::NAN,
                ..saved
            },
            &[PRIMARY],
            0
        )
        .is_none());
        assert!(normalized(saved, &[], 0).is_none());
    }

    #[test]
    fn persistence_replaces_complete_state_and_reports_corruption() {
        let directory = std::env::temp_dir().join(format!(
            "whikol-window-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        let path = directory.join("window-state.json");
        assert!(load(&path).unwrap().is_none());
        let first = Placement {
            x: -1600,
            y: 100,
            width: 1000.0,
            height: 700.0,
        };
        save(&path, first).unwrap();
        assert_eq!(load(&path).unwrap(), Some(first));
        let next = Placement {
            width: 1100.0,
            ..first
        };
        save(&path, next).unwrap();
        assert_eq!(load(&path).unwrap(), Some(next));
        fs::write(&path, b"{\"width\":0}").unwrap();
        assert!(matches!(load(&path), Err(WindowStateError::Decode)));
        assert_eq!(fs::read_dir(directory).unwrap().count(), 1);
    }
}
