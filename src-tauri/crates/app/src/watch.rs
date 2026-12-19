//! 目录文件监听（Phase 2）。
//!
//! 用 `notify` 监听前端当前展示的**单个目录**（非递归：Windows `ReadDirectoryChangesW`、
//! Linux inotify、macOS FSEvents）。事件先进入去抖线程：从收到第一个事件起，每当
//! `QUIET_MS` 内没有新事件才发一次 Tauri 事件 [`WATCH_EVENT`]，把一次保存 / 一次复制
//! 产生的连串事件合并成一次刷新通知。
//!
//! 生命周期：`AppState.watcher` 持有 [`WatchHandle`]；切换到别的目录或 `path = null` 时旧句柄
//! 被丢弃 → `RecommendedWatcher` 析构 → 回调闭包里的发送端断开 → 去抖线程退出。

use notify::{EventKind, RecommendedWatcher, RecursiveMode, Watcher};
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{self, RecvTimeoutError};
use std::sync::Arc;
use std::time::Duration;
use tauri::{AppHandle, Emitter};

/// 推给前端的事件名（payload：`{ "path": "<被监听目录>" }`）。
pub const WATCH_EVENT: &str = "finder-fs-changed";
/// 静默期：最后一个事件之后再等这么久才通知前端。
pub const QUIET_MS: u64 = 180;

/// 一个正在生效的目录监听。
pub struct WatchHandle {
    pub path: String,
    stop: Arc<AtomicBool>,
    /// 必须持有：只要这个 watcher 活着监听就用效；`Drop::drop` 先置 `stop`，随后字段析构
    /// 关闭底层监听（Windows 的 ReadDirectoryChangesW 句柄 / Linux 的 inotify 描述符）。
    #[allow(dead_code)]
    watcher: RecommendedWatcher,
}

impl Drop for WatchHandle {
    fn drop(&mut self) {
        // 先置停止位（去抖线程在 recv_timeout 返回后会自查），随后 `watcher` 字段析构会断开通道。
        self.stop.store(true, Ordering::Relaxed);
    }
}

/// 开始监听 `dir`（必须是已规范化的绝对路径）。
pub fn watch_dir(app: AppHandle, dir: String) -> Result<WatchHandle, String> {
    let (tx, rx) = mpsc::channel::<()>();
    let mut watcher = notify::recommended_watcher(move |res: Result<notify::Event, notify::Error>| {
        if let Ok(ev) = res {
            // 只读访问（打开文件、读取属性等）不算变更；其余 Create/Modify/Remove/Any 都触发刷新
            if matches!(ev.kind, EventKind::Access(_)) {
                return;
            }
            let _ = tx.send(());
        }
    })
    .map_err(|e| format!("Can’t watch “{dir}”: {e}"))?;
    watcher
        .watch(Path::new(&dir), RecursiveMode::NonRecursive)
        .map_err(|e| format!("Can’t watch “{dir}”: {e}"))?;

    let stop = Arc::new(AtomicBool::new(false));
    let stop_thread = stop.clone();
    let emit_path = dir.clone();
    std::thread::Builder::new()
        .name("finder-watch".into())
        .spawn(move || loop {
            // 第一条事件（通道断开说明 watcher 已析构）
            match rx.recv() {
                Ok(()) => {}
                Err(_) => return,
            }
            // 去抖：持续吞并 QUIET_MS 内的后续事件，直到安静下来
            loop {
                if stop_thread.load(Ordering::Relaxed) {
                    return;
                }
                match rx.recv_timeout(Duration::from_millis(QUIET_MS)) {
                    Ok(()) => continue,
                    Err(RecvTimeoutError::Timeout) => break,
                    Err(RecvTimeoutError::Disconnected) => return,
                }
            }
            if stop_thread.load(Ordering::Relaxed) {
                return;
            }
            let _ = app.emit(WATCH_EVENT, serde_json::json!({ "path": emit_path }));
        })
        .map_err(|e| format!("Can’t start watcher thread: {e}"))?;

    Ok(WatchHandle {
        path: dir,
        stop,
        watcher,
    })
}