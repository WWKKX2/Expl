//! 记住并恢复主窗口的位置、大小与最大化状态。
//!
//! - 运行期间在 `Moved` / `Resized` 事件中记录“普通状态”窗口外框物理像素（最大化/最小化时不覆盖）；
//! - 窗口关闭前把最后一次普通状态 + 是否最大化写入 `~/.macfinder/window-state.json`；
//! - 下次启动时先校验记录的矩形是否与任意显示器有足够重叠，再恢复位置/尺寸/最大化，
//!   避免显示器拔掉或分辨率变化后窗口跑到屏幕外。

use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use tauri::{Monitor, PhysicalPosition, PhysicalSize, Runtime, WebviewWindow, Window};

/// `Window`（窗口事件回调）与 `WebviewWindow`（setup 中获取）都暴露相同的几何 API，
/// 用最小的转发 trait 让记忆逻辑只写一遍。
pub(crate) trait WindowOps {
    fn is_minimized_ops(&self) -> tauri::Result<bool>;
    fn is_maximized_ops(&self) -> tauri::Result<bool>;
    fn outer_position_ops(&self) -> tauri::Result<PhysicalPosition<i32>>;
    fn outer_size_ops(&self) -> tauri::Result<PhysicalSize<u32>>;
    fn inner_size_ops(&self) -> tauri::Result<PhysicalSize<u32>>;
    fn available_monitors_ops(&self) -> tauri::Result<Vec<Monitor>>;
    fn set_position_ops(&self, pos: PhysicalPosition<i32>) -> tauri::Result<()>;
    fn set_size_ops(&self, size: PhysicalSize<u32>) -> tauri::Result<()>;
    fn maximize_ops(&self) -> tauri::Result<()>;
}

impl WindowOps for Window {
    fn is_minimized_ops(&self) -> tauri::Result<bool> { self.is_minimized() }
    fn is_maximized_ops(&self) -> tauri::Result<bool> { self.is_maximized() }
    fn outer_position_ops(&self) -> tauri::Result<PhysicalPosition<i32>> { self.outer_position() }
    fn outer_size_ops(&self) -> tauri::Result<PhysicalSize<u32>> { self.outer_size() }
    fn inner_size_ops(&self) -> tauri::Result<PhysicalSize<u32>> { self.inner_size() }
    fn available_monitors_ops(&self) -> tauri::Result<Vec<Monitor>> { self.available_monitors() }
    fn set_position_ops(&self, pos: PhysicalPosition<i32>) -> tauri::Result<()> { self.set_position(pos) }
    fn set_size_ops(&self, size: PhysicalSize<u32>) -> tauri::Result<()> { self.set_size(size) }
    fn maximize_ops(&self) -> tauri::Result<()> { self.maximize() }
}

impl<R: Runtime> WindowOps for WebviewWindow<R> {
    fn is_minimized_ops(&self) -> tauri::Result<bool> { self.is_minimized() }
    fn is_maximized_ops(&self) -> tauri::Result<bool> { self.is_maximized() }
    fn outer_position_ops(&self) -> tauri::Result<PhysicalPosition<i32>> { self.outer_position() }
    fn outer_size_ops(&self) -> tauri::Result<PhysicalSize<u32>> { self.outer_size() }
    fn inner_size_ops(&self) -> tauri::Result<PhysicalSize<u32>> { self.inner_size() }
    fn available_monitors_ops(&self) -> tauri::Result<Vec<Monitor>> { self.available_monitors() }
    fn set_position_ops(&self, pos: PhysicalPosition<i32>) -> tauri::Result<()> { self.set_position(pos) }
    fn set_size_ops(&self, size: PhysicalSize<u32>) -> tauri::Result<()> { self.set_size(size) }
    fn maximize_ops(&self) -> tauri::Result<()> { self.maximize() }
}

const STATE_FILE: &str = "window-state.json";

#[derive(Debug, Clone, Serialize, Deserialize)]
struct SavedWindowState {
    x: i32,
    y: i32,
    width: u32,
    height: u32,
    maximized: bool,
}

#[derive(Debug, Clone)]
struct NormalBounds {
    x: i32,
    y: i32,
    width: u32,
    height: u32,
}

#[derive(Debug, Default, Clone)]
struct Tracker {
    normal: Option<NormalBounds>,
    /// 最近一次普通状态事件的位置/尺寸（来自事件 payload，避免回调里再查询窗口失败）。
    last_pos: Option<(i32, i32)>,
    last_size: Option<(u32, u32)>,
    maximized: bool,
}

#[derive(Clone, Default)]
pub struct WindowTracker {
    inner: Arc<Mutex<Tracker>>,
}

impl WindowTracker {
    pub fn new() -> Self {
        Self::default()
    }

    fn path(data_dir: &Path) -> PathBuf {
        data_dir.join(STATE_FILE)
    }

    fn load(data_dir: &Path) -> Option<SavedWindowState> {
        let text = fs::read_to_string(Self::path(data_dir)).ok()?;
        serde_json::from_str::<SavedWindowState>(&text).ok()
    }

    /// 从当前窗口抓取普通状态外框（最大化/最小化不动普通边界，只更新最大化标记）。
    pub fn capture<W: WindowOps>(&self, window: &W) {
        if window.is_minimized_ops().unwrap_or(false) {
            return;
        }
        let maximized = window.is_maximized_ops().unwrap_or(false);
        let mut tr = self.inner.lock().unwrap_or_else(|p| p.into_inner());
        tr.maximized = maximized;
        if maximized {
            return;
        }
        let (Ok(pos), Ok(size)) = (window.outer_position_ops(), window.outer_size_ops()) else { return };
        if size.width < 200 || size.height < 150 {
            return;
        }
        tr.last_pos = Some((pos.x, pos.y));
        tr.last_size = Some((size.width, size.height));
        tr.normal = Some(NormalBounds {
            x: pos.x,
            y: pos.y,
            width: size.width,
            height: size.height,
        });
    }

    /// `Moved` 事件直接带回位置，避免在事件回调里再次查询窗口。
    pub fn on_moved<W: WindowOps>(&self, window: &W, pos: PhysicalPosition<i32>) {
        if window.is_minimized_ops().unwrap_or(false) {
            return;
        }
        let maximized = window.is_maximized_ops().unwrap_or(false);
        let mut tr = self.inner.lock().unwrap_or_else(|p| p.into_inner());
        tr.maximized = maximized;
        if maximized {
            return;
        }
        tr.last_pos = Some((pos.x, pos.y));
        let size = match tr.last_size {
            Some((w, h)) if w >= 200 && h >= 150 => Some((w, h)),
            _ => window.outer_size_ops().ok().map(|s| (s.width, s.height)),
        };
        if let Some((width, height)) = size {
            if width >= 200 && height >= 150 {
                tr.last_size = Some((width, height));
                tr.normal = Some(NormalBounds { x: pos.x, y: pos.y, width, height });
            }
        }
    }

    /// `Resized` 事件直接带回尺寸；最大/最小化时不覆盖普通边界。
    pub fn on_resized<W: WindowOps>(&self, window: &W, size: PhysicalSize<u32>) {
        if window.is_minimized_ops().unwrap_or(false) {
            return;
        }
        let maximized = window.is_maximized_ops().unwrap_or(false);
        let mut tr = self.inner.lock().unwrap_or_else(|p| p.into_inner());
        tr.maximized = maximized;
        if maximized || size.width < 200 || size.height < 150 {
            return;
        }
        tr.last_size = Some((size.width, size.height));
        let pos = match tr.last_pos {
            Some(p) => Some(p),
            None => window.outer_position_ops().ok().map(|p| (p.x, p.y)),
        };
        if let Some((x, y)) = pos {
            tr.last_pos = Some((x, y));
            tr.normal = Some(NormalBounds { x, y, width: size.width, height: size.height });
        }
    }

    /// 关闭前调用：刷新当前外框并写入磁盘。
    pub fn save_on_close<W: WindowOps>(&self, window: &W, data_dir: &Path) {
        self.capture(window);
        let mut tr = self.inner.lock().unwrap_or_else(|p| p.into_inner()).clone();
        if tr.normal.is_none() {
            if let (Some((x, y)), Some((width, height))) = (tr.last_pos, tr.last_size) {
                if width >= 200 && height >= 150 {
                    tr.normal = Some(NormalBounds { x, y, width, height });
                }
            }
        }
        let Some(bounds) = tr.normal.clone() else {
            // 没有被记录到普通尺寸时，至少保留磁盘上已有的状态。
            return;
        };
        let saved = SavedWindowState {
            x: bounds.x,
            y: bounds.y,
            width: bounds.width,
            height: bounds.height,
            maximized: tr.maximized,
        };
        if let Err(err) = fs::create_dir_all(data_dir) {
            eprintln!("[expl] can't create data dir for window state: {err}");
            return;
        }
        match serde_json::to_string_pretty(&saved) {
            Ok(text) => {
                if let Err(err) = fs::write(Self::path(data_dir), text) {
                    eprintln!("[expl] failed to write window state: {err}");
                }
            }
            Err(err) => eprintln!("[expl] failed to serialize window state: {err}"),
        }
    }

    /// 启动时恢复；若窗口矩形与所有显示器重叠不足则忽略（保持默认居中）。
    pub fn restore<W: WindowOps>(&self, window: &W, data_dir: &Path) {
        let Some(saved) = Self::load(data_dir) else { return };
        if saved.width < 300 || saved.height < 200 {
            return;
        }
        let monitors = window.available_monitors_ops().unwrap_or_default();
        if !monitors.is_empty() && !rect_visible_on_monitors(&monitors, saved.x, saved.y, saved.width, saved.height) {
            return;
        }
        let pos = PhysicalPosition::new(saved.x, saved.y);
        // Tauri 的 `set_size` 设置的是内尺寸（内容区），保存的是外框尺寸；
        // 先量出当前外框与内区的差值（无边框窗口仍可能有 DWM 阴影边），再扣掉它。
        let frame = window.outer_size_ops().ok().zip(window.inner_size_ops().ok());
        let (extra_w, extra_h) = frame
            .map(|(o, i)| (o.width.saturating_sub(i.width), o.height.saturating_sub(i.height)))
            .unwrap_or((0, 0));
        let size = PhysicalSize::new(
            saved.width.saturating_sub(extra_w).max(1),
            saved.height.saturating_sub(extra_h).max(1),
        );
        if window.set_position_ops(pos).is_err() {
            return;
        }
        let _ = window.set_size_ops(size);
        {
            let mut tr = self.inner.lock().unwrap_or_else(|p| p.into_inner());
            tr.normal = Some(NormalBounds { x: saved.x, y: saved.y, width: saved.width, height: saved.height });
            tr.last_pos = Some((saved.x, saved.y));
            tr.last_size = Some((saved.width, saved.height));
            tr.maximized = saved.maximized;
        }
        if saved.maximized {
            let _ = window.maximize_ops();
        }
    }
}

fn rect_overlap_enough(x: i32, y: i32, w: u32, h: u32, mx: i32, my: i32, mw: u32, mh: u32) -> bool {
    let right = x as i64 + w as i64;
    let bottom = y as i64 + h as i64;
    let mr = mx as i64 + mw as i64;
    let mb = my as i64 + mh as i64;
    let overlap_w = right.min(mr) - (x as i64).max(mx as i64);
    let overlap_h = bottom.min(mb) - (y as i64).max(my as i64);
    // 至少露出 140×90 的窗口区域，避免只露一条边无法拖回。
    overlap_w >= 140 && overlap_h >= 90
}

fn rect_visible_on_monitors(monitors: &[tauri::Monitor], x: i32, y: i32, w: u32, h: u32) -> bool {
    monitors.iter().any(|m| {
        let mp = m.position();
        let ms = m.size();
        rect_overlap_enough(x, y, w, h, mp.x, mp.y, ms.width, ms.height)
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn overlap_check_handles_offscreen_and_secondary_monitor() {
        // 主屏 0..1920 / 0..1080
        assert!(rect_overlap_enough(100, 80, 1200, 800, 0, 0, 1920, 1080));
        // 完全在右侧屏幕外
        assert!(!rect_overlap_enough(2500, 80, 1200, 800, 0, 0, 1920, 1080));
        // 只露出 100px 宽，不够拖回
        assert!(!rect_overlap_enough(1820, 80, 1200, 800, 0, 0, 1920, 1080));
        // 副屏在左侧负坐标（如 -1920..0）
        assert!(rect_overlap_enough(-1700, 120, 1200, 800, -1920, 0, 1920, 1080));
    }
}
