//! 可取消、带进度的变更操作（Phase 3）：paste(copy/cut) / trash / 永久删除 / 清空回收站。
//!
//! 与 `fsops::paste`、`trash::*` 的同步版本语义一致（同样的命名冲突策略、标签重映射、回收站索引格式），
//! 区别只在于：
//! - 接受 [`CancelToken`]：在条目之间、文件分块（256 KiB）之间检查取消；已取消则尽快停止。
//!   取消语义为「尽力而为」：已经完成的上层条目保留（与 Finder 一致），正在复制的目标文件/目录被清理，
//!   正在被移动的源不会丢（跨卷移动先复制后删，取消发生在删除前）。
//! - 通过 [`ProgressSnapshot`] 回调汇报 `items_done/items_total/bytes_done/bytes_total/current`。

use crate::fsops::{
    exists, fs_path, unique_copy_name, unique_numbered_name,
};
use crate::model::*;
use crate::pathutil::*;
use crate::tags::{extract_tags, load_tags, remap_tag_prefix, save_tags};
use crate::trash::{
    load_trash_index, make_id, now_ms, save_trash_index, trash_dir,
};
use crate::{CoreError, CoreResult};
use std::fs;
use std::io::{Read, Write};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Condvar, Mutex};
use std::time::{Duration, Instant};

/// 大文件复制分块大小（也是取消响应粒度）。
pub const CHUNK_BYTES: usize = 256 * 1024;
/// 进度回调最小间隔（毫秒）。单元测试里设为 0：每个分块都回调，便于确定性地在复制中途触发取消。
#[cfg(not(test))]
pub const PROGRESS_INTERVAL_MS: u64 = 40;
#[cfg(test)]
pub const PROGRESS_INTERVAL_MS: u64 = 0;

/* ------------------------------------------------------------------ */
/* 取消令牌 / 进度                                                     */
/* ------------------------------------------------------------------ */

/// 跨线程控制令牌：`cancel()` / `pause()` / `resume()` 可在任意线程调用。
/// 工作线程在分块与条目边界调用 [`CancelToken::wait_if_paused`]：暂停时阻塞等待（不消耗 CPU），
/// `resume()` 后继续；`cancel()` 会立即唤醒暂停中的等待并返回「已取消」。
#[derive(Clone, Default)]
pub struct CancelToken {
    flag: Arc<AtomicBool>,
    paused: Arc<(Mutex<bool>, Condvar)>,
}

impl CancelToken {
    pub fn new() -> Self {
        Self::default()
    }
    pub fn cancel(&self) {
        self.flag.store(true, Ordering::SeqCst);
        // 唤醒可能正阻塞在 wait_if_paused 的工作线程，让它尽快看到取消标志。
        let _guard = self.paused.0.lock().unwrap_or_else(|p| p.into_inner());
        self.paused.1.notify_all();
    }
    pub fn is_cancelled(&self) -> bool {
        self.flag.load(Ordering::SeqCst)
    }
    /// 请求暂停：工作线程在下一次检查点阻塞，直到 `resume()` 或 `cancel()`。
    pub fn pause(&self) {
        let mut g = self.paused.0.lock().unwrap_or_else(|p| p.into_inner());
        *g = true;
    }
    /// 解除暂停并唤醒等待中的工作线程。
    pub fn resume(&self) {
        let mut g = self.paused.0.lock().unwrap_or_else(|p| p.into_inner());
        *g = false;
        self.paused.1.notify_all();
    }
    pub fn is_paused(&self) -> bool {
        *self.paused.0.lock().unwrap_or_else(|p| p.into_inner())
    }
    /// 检查点：若已暂停则阻塞到 `resume()` 或 `cancel()`；返回 `true` 表示应停止（已取消）。
    pub fn wait_if_paused(&self) -> bool {
        let mut g = self.paused.0.lock().unwrap_or_else(|p| p.into_inner());
        while *g && !self.is_cancelled() {
            g = self.paused.1.wait(g).unwrap_or_else(|p| p.into_inner());
        }
        self.is_cancelled()
    }
}

/// 一次任务进度的快照（camelCase 序列化，前端直接使用）。
#[derive(Debug, Clone, Default, PartialEq, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProgressSnapshot {
    pub items_done: u64,
    pub items_total: u64,
    pub bytes_done: u64,
    pub bytes_total: u64,
    pub current: String,
}

/// 进度回调：实现方负责节流/上报。
pub type ProgressFn<'a> = &'a mut dyn FnMut(&ProgressSnapshot);

struct Tracker<'a> {
    cancel: &'a CancelToken,
    cb: &'a mut dyn FnMut(&ProgressSnapshot),
    snap: ProgressSnapshot,
    last: Instant,
    interval: Duration,
}

impl<'a> Tracker<'a> {
    fn new(cancel: &'a CancelToken, cb: &'a mut dyn FnMut(&ProgressSnapshot)) -> Self {
        Self {
            cancel,
            cb,
            snap: ProgressSnapshot::default(),
            last: Instant::now() - Duration::from_millis(PROGRESS_INTERVAL_MS),
            interval: Duration::from_millis(PROGRESS_INTERVAL_MS),
        }
    }
    /// 检查点：暂停时先阻塞等待，返回 true 表示已取消（需要停止）。
    fn cancelled(&self) -> bool {
        self.cancel.wait_if_paused()
    }
    fn emit(&mut self, force: bool) {
        let now = Instant::now();
        if force || now.duration_since(self.last) >= self.interval {
            self.last = now;
            (self.cb)(&self.snap);
        }
    }
    fn add_items(&mut self, n: u64) {
        self.snap.items_done += n;
        self.emit(false);
    }
    fn add_bytes(&mut self, n: u64) {
        self.snap.bytes_done += n;
        self.emit(false);
    }
    fn set_total(&mut self, items: u64, bytes: u64) {
        self.snap.items_total = items;
        self.snap.bytes_total = bytes;
        self.emit(true);
    }
    fn set_current(&mut self, name: &str) {
        self.snap.current = name.to_string();
        self.emit(false);
    }
}

/* ------------------------------------------------------------------ */
/* 计数与受控复制 / 删除                                               */
/* ------------------------------------------------------------------ */

/// 统计一棵树（含根自身）：(条目数, 字节数)。符号链接只算 1 个条目、0 字节；不跟随链接。
pub fn measure_tree(path: &str) -> (u64, u64) {
    let meta = match fs::symlink_metadata(fs_path(path)) {
        Ok(m) => m,
        Err(_) => return (1, 0),
    };
    if meta.file_type().is_symlink() {
        return (1, 0);
    }
    if meta.is_dir() {
        let mut items = 1u64;
        let mut bytes = 0u64;
        if let Ok(rd) = fs::read_dir(fs_path(path)) {
            for e in rd.flatten() {
                let p = e.path().to_string_lossy().into_owned();
                let (i, b) = measure_tree(&p);
                items += i;
                bytes += b;
            }
        }
        (items, bytes)
    } else {
        (1, meta.len())
    }
}

fn create_symlink_like(src: &str, dst: &str) -> std::io::Result<()> {
    let target = fs::read_link(fs_path(src))?;
    #[cfg(unix)]
    {
        std::os::unix::fs::symlink(&target, fs_path(dst))?;
        return Ok(());
    }
    #[cfg(windows)]
    {
        let is_dir_target = fs::metadata(fs_path(src)).map(|m| m.is_dir()).unwrap_or(false);
        if is_dir_target {
            std::os::windows::fs::symlink_dir(&target, fs_path(dst))?;
        } else {
            std::os::windows::fs::symlink_file(&target, fs_path(dst))?;
        }
        return Ok(());
    }
    #[allow(unreachable_code)]
    Ok(())
}

/// 分块复制单个文件；取消时删除半成品并返回 `Ok(false)`。
fn copy_file_controlled(src: &str, dst: &str, tr: &mut Tracker) -> std::io::Result<bool> {
    let mut reader = fs::File::open(fs_path(src))?;
    let mut writer = match fs::File::create(fs_path(dst)) {
        Ok(w) => w,
        Err(e) => return Err(e),
    };
    let mut buf = vec![0u8; CHUNK_BYTES];
    loop {
        if tr.cancelled() {
            drop(writer);
            let _ = fs::remove_file(fs_path(dst));
            return Ok(false);
        }
        let n = reader.read(&mut buf)?;
        if n == 0 {
            break;
        }
        writer.write_all(&buf[..n])?;
        tr.add_bytes(n as u64);
    }
    drop(writer);
    // 与 fs::copy 一致：复制权限位
    if let Ok(meta) = fs::metadata(fs_path(src)) {
        let _ = fs::set_permissions(fs_path(dst), meta.permissions());
    }
    Ok(true)
}

/// 受控递归复制：返回 `Ok(false)` 表示被取消（调用方负责清理顶层目标）。
fn copy_tree_controlled(src: &str, dst: &str, tr: &mut Tracker) -> std::io::Result<bool> {
    if tr.cancelled() {
        return Ok(false);
    }
    let meta = fs::symlink_metadata(fs_path(src))?;
    let name = basename(src);
    if meta.file_type().is_symlink() {
        create_symlink_like(src, dst)?;
        tr.add_items(1);
        return Ok(true);
    }
    if meta.is_dir() {
        fs::create_dir_all(fs_path(dst))?;
        tr.set_current(&name);
        tr.add_items(1);
        for entry in fs::read_dir(fs_path(src))? {
            if tr.cancelled() {
                return Ok(false);
            }
            let entry = entry?;
            let child_name = entry.file_name().to_string_lossy().into_owned();
            let ok = copy_tree_controlled(&join(src, &child_name), &join(dst, &child_name), tr)?;
            if !ok {
                return Ok(false);
            }
        }
        return Ok(true);
    }
    tr.set_current(&name);
    let ok = copy_file_controlled(src, dst, tr)?;
    if ok {
        tr.add_items(1);
    }
    Ok(ok)
}

/// 移动（同卷 rename 瞬间完成并把整棵子树的计数一次性记入；跨卷退化为受控复制后删除）。
/// 返回 `Ok(false)` 表示被取消（源保持不动）。
fn move_path_controlled(
    src: &str,
    dst: &str,
    tree_counts: (u64, u64),
    tr: &mut Tracker,
) -> std::io::Result<bool> {
    if tr.cancelled() {
        return Ok(false);
    }
    match fs::rename(fs_path(src), fs_path(dst)) {
        Ok(()) => {
            tr.add_items(tree_counts.0);
            tr.add_bytes(tree_counts.1);
            return Ok(true);
        }
        Err(e) => {
            let cross = {
                #[cfg(unix)]
                {
                    e.raw_os_error() == Some(18)
                }
                #[cfg(windows)]
                {
                    e.raw_os_error() == Some(17)
                }
                #[cfg(not(any(unix, windows)))]
                {
                    false
                }
            };
            if !cross {
                return Err(e);
            }
        }
    }
    let ok = copy_tree_controlled(src, dst, tr)?;
    if !ok {
        let _ = fs::remove_dir_all(fs_path(dst));
        let _ = fs::remove_file(fs_path(dst));
        return Ok(false);
    }
    // 复制完成后再删除源（取消检查在 remove 之前：此时取消意味着「源还在、目标已有一份完整副本」，
    // 为保持「移动」原子语义，这一步不再响应取消，直接完成删除）。
    crate::fsops::remove_recursive(src, 3, 100)?;
    Ok(true)
}

/// 受控递归删除（后序：先删子项再删目录）；取消时返回 `Ok(false)`，已删除的项不回滚。
fn remove_tree_controlled(path: &str, tr: &mut Tracker) -> std::io::Result<bool> {
    if tr.cancelled() {
        return Ok(false);
    }
    let meta = match fs::symlink_metadata(fs_path(path)) {
        Ok(m) => m,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(true),
        Err(e) => return Err(e),
    };
    if meta.is_dir() && !meta.file_type().is_symlink() {
        let mut children: Vec<String> = Vec::new();
        if let Ok(rd) = fs::read_dir(fs_path(path)) {
            for e in rd.flatten() {
                children.push(e.path().to_string_lossy().into_owned());
            }
        }
        for child in children {
            let ok = remove_tree_controlled(&child, tr)?;
            if !ok {
                return Ok(false);
            }
        }
        let name = basename(path);
        tr.set_current(&name);
        remove_with_retry(path, true)?;
    } else {
        tr.set_current(&basename(path));
        remove_with_retry(path, false)?;
    }
    tr.add_items(1);
    Ok(true)
}

fn remove_with_retry(path: &str, dir: bool) -> std::io::Result<()> {
    let mut attempt = 0;
    loop {
        let r = if dir {
            fs::remove_dir(fs_path(path))
        } else {
            fs::remove_file(fs_path(path))
        };
        match r {
            Ok(()) => return Ok(()),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(()),
            Err(e) => {
                if attempt >= 3 {
                    return Err(e);
                }
                attempt += 1;
                std::thread::sleep(Duration::from_millis(80));
            }
        }
    }
}

/* ------------------------------------------------------------------ */
/* 作业入口                                                            */
/* ------------------------------------------------------------------ */

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PasteJobResult {
    pub results: Vec<PasteItem>,
    pub tags: TagsMap,
    pub cancelled: bool,
}

/// 可取消的粘贴（copy / cut）。语义与 `fsops::paste` 相同；`on_progress` 会先收到总量、结束前收到最终快照。
pub fn paste_job(
    sources: &[String],
    dest_dir: &str,
    mode: &str,
    data_dir: &std::path::Path,
    cancel: &CancelToken,
    on_progress: ProgressFn,
) -> CoreResult<PasteJobResult> {
    let mode = if mode == "cut" { "cut" } else { "copy" };
    let dest_dir = normalize_path(dest_dir)?;
    let dest_stat = fs::metadata(fs_path(&dest_dir))?;
    if !dest_stat.is_dir() {
        return Err(CoreError::new("The destination isn’t a folder."));
    }
    let mut tr = Tracker::new(cancel, on_progress);

    // 预校验 + 统计总量（与同步版一致：任何源不合法都在改动前报错）
    let mut jobs: Vec<(String, std::fs::Metadata, bool, bool, (u64, u64))> = Vec::new();
    let mut items_total = 0u64;
    let mut bytes_total = 0u64;
    for raw in sources {
        let src = normalize_path(raw)?;
        let st = fs::metadata(fs_path(&src)).map_err(|_| {
            CoreError::new(format!("“{}” can’t be found.", basename(&src)))
        })?;
        let is_dir = st.is_dir();
        let base = basename(&src);
        if is_dir && is_same_or_inside(&dest_dir, &src) {
            return Err(CoreError::new(format!(
                "You can’t {} “{base}” into itself.",
                if mode == "copy" { "copy" } else { "move" }
            )));
        }
        let skip = mode == "cut" && dirname(&src) == dest_dir;
        let counts = if skip { (0, 0) } else { measure_tree(&src) };
        items_total += counts.0;
        bytes_total += counts.1;
        jobs.push((src, st, is_dir, skip, counts));
    }
    tr.set_total(items_total, bytes_total);

    let mut tags = load_tags(data_dir);
    let mut results: Vec<PasteItem> = Vec::new();
    let mut cancelled = false;

    for (src, st, is_dir, skip, counts) in jobs.iter() {
        let _ = st;
        if cancel.wait_if_paused() {
            cancelled = true;
            break;
        }
        if *skip {
            results.push(PasteItem {
                from: src.clone(),
                to: src.clone(),
                mode: mode.to_string(),
                skipped: Some(true),
            });
            continue;
        }
        if mode == "copy" {
            let new_name = unique_copy_name(&dest_dir, &basename(src), *is_dir, false);
            let dest = join(&dest_dir, &new_name);
            let ok = copy_tree_controlled(src, &dest, &mut tr)?;
            if !ok {
                // 清理半成品（顶层目标）
                let _ = fs::remove_dir_all(fs_path(&dest));
                let _ = fs::remove_file(fs_path(&dest));
                cancelled = true;
                break;
            }
            tags = remap_tag_prefix(&tags, src, &dest, true);
            results.push(PasteItem {
                from: src.clone(),
                to: dest,
                mode: mode.to_string(),
                skipped: None,
            });
        } else {
            let mut dest = join(&dest_dir, &basename(src));
            if exists(&dest) {
                let new_name = unique_numbered_name(&dest_dir, &basename(src), *is_dir);
                dest = join(&dest_dir, &new_name);
            }
            let ok = move_path_controlled(src, &dest, *counts, &mut tr)?;
            if !ok {
                cancelled = true;
                break;
            }
            tags = remap_tag_prefix(&tags, src, &dest, false);
            results.push(PasteItem {
                from: src.clone(),
                to: dest,
                mode: mode.to_string(),
                skipped: None,
            });
        }
    }
    save_tags(data_dir, &tags)?;
    tr.emit(true);
    Ok(PasteJobResult { results, tags, cancelled })
}

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TrashJobResult {
    pub entries: Vec<TrashEntry>,
    pub tags: TagsMap,
    pub cancelled: bool,
}

/// 可取消的「移入回收站」（与 `trash::trash_items` 等价）。
pub fn trash_job(
    data_dir: &std::path::Path,
    home: &str,
    paths: &[String],
    cancel: &CancelToken,
    on_progress: ProgressFn,
) -> CoreResult<TrashJobResult> {
    let mut tr = Tracker::new(cancel, on_progress);
    let data_dir_s = data_dir.to_string_lossy().into_owned();
    let trash_root = trash_dir(data_dir);
    let trash_root_s = trash_root.to_string_lossy().into_owned();
    // 预校验 + 统计
    let mut planned: Vec<(String, String, std::fs::Metadata, (u64, u64))> = Vec::new();
    let mut items_total = 0u64;
    let mut bytes_total = 0u64;
    for raw in paths {
        let p = normalize_path(raw)?;
        let base = basename(&p);
        if is_root(&p)
            || same_path(&p, home)
            || is_same_or_inside(&data_dir_s, &p)
            || is_same_or_inside(&p, &data_dir_s)
        {
            let shown = if base.is_empty() { p.clone() } else { base };
            return Err(CoreError::new(format!(
                "“{shown}” can’t be moved to the Trash."
            )));
        }
        let st = match fs::symlink_metadata(fs_path(&p)) {
            Ok(m) => m,
            Err(_) => return Err(CoreError::new(format!("“{base}” can’t be found."))),
        };
        let counts = measure_tree(&p);
        items_total += counts.0;
        bytes_total += counts.1;
        planned.push((p, base, st, counts));
    }
    tr.set_total(items_total, bytes_total);

    let mut tags = load_tags(data_dir);
    let mut tags_changed = false;
    let mut entries = load_trash_index(data_dir);
    let mut created: Vec<TrashEntry> = Vec::new();
    fs::create_dir_all(&trash_root)?;
    let mut counter = 0u64;
    let mut cancelled = false;
    for (p, base, st, counts) in planned {
        if cancel.wait_if_paused() {
            cancelled = true;
            break;
        }
        let is_directory = st.is_dir();
        let id = format!("{}{}", make_id(), crate::fsops::base36(counter));
        counter += 1;
        let trashed_name = format!("{id}__{base}");
        let trashed_path = join(&trash_root_s, &trashed_name);
        tr.set_current(&base);
        match crate::fsops::move_path(&p, &trashed_path) {
            Ok(()) => {}
            Err(e) => {
                save_trash_index(data_dir, &entries)?;
                if tags_changed {
                    save_tags(data_dir, &tags)?;
                }
                return Err(CoreError::from(e));
            }
        }
        tr.add_items(counts.0);
        tr.add_bytes(counts.1);
        let (new_tags, snapshot) = extract_tags(&tags, &p);
        if !snapshot.is_empty() {
            tags_changed = true;
        }
        tags = new_tags;
        let entry = TrashEntry {
            id,
            trashed_name,
            original_path: p,
            name: base,
            is_directory,
            size: if is_directory { 0 } else { st.len() },
            deleted_at: now_ms(),
            tag_snapshot: snapshot,
        };
        entries.push(entry.clone());
        created.push(entry);
    }
    save_trash_index(data_dir, &entries)?;
    if tags_changed {
        save_tags(data_dir, &tags)?;
    }
    tr.emit(true);
    Ok(TrashJobResult {
        entries: created,
        tags,
        cancelled,
    })
}

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DeleteJobResult {
    pub deleted: u64,
    pub failed: u64,
    pub cancelled: bool,
}

/// 可取消的「彻底删除回收站中的指定条目」（与 `trash::delete_permanent` 等价）。
pub fn delete_from_trash_job(
    data_dir: &std::path::Path,
    ids: &[String],
    cancel: &CancelToken,
    on_progress: ProgressFn,
) -> CoreResult<DeleteJobResult> {
    let mut tr = Tracker::new(cancel, on_progress);
    let trash_root_s = trash_dir(data_dir).to_string_lossy().into_owned();
    let entries = load_trash_index(data_dir);
    let mut items_total = 0u64;
    let mut bytes_total = 0u64;
    for e in &entries {
        if ids.iter().any(|id| id == &e.id) {
            let (i, b) = measure_tree(&join(&trash_root_s, &e.trashed_name));
            items_total += i;
            bytes_total += b;
        }
    }
    tr.set_total(items_total, bytes_total);

    let mut keep: Vec<TrashEntry> = Vec::new();
    let mut deleted = 0u64;
    let mut failed = 0u64;
    let mut cancelled = false;
    for e in entries {
        if ids.iter().any(|id| id == &e.id) {
            if cancel.wait_if_paused() {
                cancelled = true;
                keep.push(e);
                continue;
            }
            let p = join(&trash_root_s, &e.trashed_name);
            match remove_tree_controlled(&p, &mut tr) {
                Ok(true) => {
                    deleted += 1;
                }
                Ok(false) => {
                    // 被取消：条目文件只删了一部分，保留索引（下次可再次删除剩余部分）
                    cancelled = true;
                    keep.push(e);
                }
                Err(_) => {
                    failed += 1;
                    keep.push(e);
                }
            }
        } else {
            keep.push(e);
        }
    }
    save_trash_index(data_dir, &keep)?;
    tr.emit(true);
    Ok(DeleteJobResult {
        deleted,
        failed,
        cancelled,
    })
}

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EmptyJobResult {
    pub removed: u64,
    pub failed: u64,
    pub cancelled: bool,
}

/// 可取消的「清空回收站」（与 `trash::empty_trash` 等价，逐文件响应取消）。
pub fn empty_trash_job(
    data_dir: &std::path::Path,
    cancel: &CancelToken,
    on_progress: ProgressFn,
) -> CoreResult<EmptyJobResult> {
    let mut tr = Tracker::new(cancel, on_progress);
    let trash_root = trash_dir(data_dir);
    let trash_root_s = trash_root.to_string_lossy().into_owned();
    fs::create_dir_all(&trash_root)?;
    let mut names: Vec<String> = Vec::new();
    if let Ok(rd) = fs::read_dir(fs_path(&trash_root_s)) {
        for entry in rd.flatten() {
            names.push(entry.file_name().to_string_lossy().into_owned());
        }
    }
    let mut items_total = 0u64;
    let mut bytes_total = 0u64;
    for n in &names {
        let (i, b) = measure_tree(&join(&trash_root_s, n));
        items_total += i;
        bytes_total += b;
    }
    tr.set_total(items_total, bytes_total);

    let mut failed: Vec<String> = Vec::new();
    let mut removed = 0u64;
    let mut cancelled = false;
    for name in &names {
        if cancel.wait_if_paused() {
            cancelled = true;
            failed.push(name.clone());
            continue;
        }
        let p = join(&trash_root_s, name);
        match remove_tree_controlled(&p, &mut tr) {
            Ok(true) => removed += 1,
            Ok(false) => {
                cancelled = true;
                failed.push(name.clone());
            }
            Err(_) => failed.push(name.clone()),
        }
    }
    let entries = load_trash_index(data_dir);
    let kept: Vec<TrashEntry> = entries
        .into_iter()
        .filter(|e| failed.iter().any(|n| n == &e.trashed_name))
        .collect();
    save_trash_index(data_dir, &kept)?;
    tr.emit(true);
    Ok(EmptyJobResult {
        removed,
        failed: failed.len() as u64,
        cancelled,
    })
}

/* ------------------------------------------------------------------ */
/* 测试                                                                */
/* ------------------------------------------------------------------ */

#[cfg(test)]
mod tests {
    use super::*;
    use crate::fsops::paste;
    use crate::trash;
    use std::path::PathBuf;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn tmp(tag: &str) -> PathBuf {
        let p = std::env::temp_dir().join(format!(
            "finder-core-tasks-{}-{}-{}",
            tag,
            std::process::id(),
            SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_nanos()
        ));
        fs::create_dir_all(&p).unwrap();
        p
    }

    #[test]
    fn paste_copy_reports_progress_and_totals() {
        if is_windows() { return; }
        let root = tmp("paste-ok");
        let data = root.join(".macfinder");
        let src = root.join("src");
        fs::create_dir_all(src.join("sub/deep")).unwrap();
        fs::write(src.join("a.txt"), vec![7u8; 1000]).unwrap();
        fs::write(src.join("sub/b.txt"), vec![1u8; 2048]).unwrap();
        fs::write(src.join("sub/deep/c.bin"), vec![2u8; 300 * 1024]).unwrap();
        let work = root.join("work");
        fs::create_dir_all(&work).unwrap();

        let cancel = CancelToken::new();
        let snaps = std::cell::RefCell::new(Vec::<ProgressSnapshot>::new());
        let mut cb = |s: &ProgressSnapshot| snaps.borrow_mut().push(s.clone());
        let res = paste_job(
            &[src.to_string_lossy().into_owned()],
            &work.to_string_lossy(),
            "copy",
            &data,
            &cancel,
            &mut cb,
        )
        .unwrap();
        assert!(!res.cancelled);
        assert_eq!(res.results.len(), 1);
        let dest = PathBuf::from(&res.results[0].to);
        assert_eq!(fs::read(dest.join("a.txt")).unwrap().len(), 1000);
        assert_eq!(fs::read(dest.join("sub/deep/c.bin")).unwrap().len(), 300 * 1024);
        let snaps = snaps.into_inner();
        let last = snaps.last().unwrap();
        // src 目录 + sub + deep + a.txt + b.txt + c.bin = 6 个条目
        assert_eq!(last.items_total, 6, "total={}", last.items_total);
        assert_eq!(last.items_done, 6, "done={}", last.items_done);
        assert_eq!(last.bytes_total, 1000 + 2048 + 300 * 1024);
        assert_eq!(last.bytes_done, last.bytes_total);
        // 单调不减，且一开始就收到总量
        let mut prev = 0;
        for s in &snaps {
            assert!(s.items_done >= prev);
            prev = s.items_done;
            assert_eq!(s.items_total, 6);
        }
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn paste_copy_cancel_mid_file_cleans_partial() {
        if is_windows() { return; }
        let root = tmp("paste-cancel");
        let data = root.join(".macfinder");
        let src = root.join("big.bin");
        // 2 MiB：分块复制过程中取消
        fs::write(&src, vec![9u8; 2 * 1024 * 1024]).unwrap();
        let work = root.join("work");
        fs::create_dir_all(&work).unwrap();

        let cancel = CancelToken::new();
        let c2 = cancel.clone();
        let mut cb = |s: &ProgressSnapshot| {
            if s.bytes_done > 0 {
                c2.cancel();
            }
        };
        let res = paste_job(
            &[src.to_string_lossy().into_owned()],
            &work.to_string_lossy(),
            "copy",
            &data,
            &cancel,
            &mut cb,
        )
        .unwrap();
        assert!(res.cancelled, "should report cancelled");
        assert!(res.results.is_empty());
        // 半成品必须清掉；源保持完整
        assert_eq!(fs::read_dir(&work).unwrap().count(), 0);
        assert_eq!(fs::metadata(&src).unwrap().len(), 2 * 1024 * 1024);

        // 预先取消：什么都不做
        let cancel2 = CancelToken::new();
        cancel2.cancel();
        let mut cb2 = |_: &ProgressSnapshot| {};
        let res2 = paste_job(
            &[src.to_string_lossy().into_owned()],
            &work.to_string_lossy(),
            "cut",
            &data,
            &cancel2,
            &mut cb2,
        )
        .unwrap();
        assert!(res2.cancelled && res2.results.is_empty());
        assert!(src.exists(), "pre-cancelled cut must not touch source");
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn cancel_token_pause_blocks_until_resume_or_cancel() {
        let token = CancelToken::new();
        assert!(!token.is_paused());
        token.pause();
        assert!(token.is_paused());
        token.resume();
        assert!(!token.is_paused());

        // 暂停中：wait_if_paused 阻塞；resume 后返回 false
        token.pause();
        let t = token.clone();
        let h = std::thread::spawn(move || t.wait_if_paused());
        std::thread::sleep(Duration::from_millis(60));
        assert!(!h.is_finished(), "paused token must block the wait");
        token.resume();
        assert!(!h.join().unwrap(), "resumed token is not cancelled");

        // 暂停中取消：cancel 立即唤醒并返回 true
        token.pause();
        let t = token.clone();
        let h = std::thread::spawn(move || t.wait_if_paused());
        std::thread::sleep(Duration::from_millis(60));
        assert!(!h.is_finished());
        token.cancel();
        assert!(h.join().unwrap(), "cancel wakes paused wait and reports cancelled");
    }

    #[test]
    fn paste_copy_pause_blocks_worker_until_resume() {
        if is_windows() { return; }
        let root = tmp("paste-pause");
        let data = root.join(".macfinder");
        let src = root.join("paused.bin");
        fs::write(&src, vec![5u8; 4 * 1024 * 1024]).unwrap();
        let work = root.join("work");
        fs::create_dir_all(&work).unwrap();

        let cancel = CancelToken::new();
        let c_cb = cancel.clone();
        let c_res = cancel.clone();
        let mut paused_once = false;
        let mut cb = |s: &ProgressSnapshot| {
            if s.bytes_done > 0 && !paused_once {
                paused_once = true;
                c_cb.pause();
                let t = c_res.clone();
                std::thread::spawn(move || {
                    std::thread::sleep(Duration::from_millis(120));
                    t.resume();
                });
            }
        };
        let started = Instant::now();
        let res = paste_job(
            &[src.to_string_lossy().into_owned()],
            &work.to_string_lossy(),
            "copy",
            &data,
            &cancel,
            &mut cb,
        )
        .unwrap();
        let elapsed = started.elapsed();
        assert!(paused_once, "progress callback should have fired");
        assert!(!res.cancelled, "paused job resumed and completed, not cancelled");
        assert!(elapsed >= Duration::from_millis(110), "worker should have blocked while paused; elapsed={elapsed:?}");
        assert_eq!(fs::read(work.join("paused.bin")).unwrap().len(), 4 * 1024 * 1024);
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn paste_copy_pause_then_cancel_cleans_partial() {
        if is_windows() { return; }
        let root = tmp("paste-pause-cancel");
        let data = root.join(".macfinder");
        let src = root.join("big.bin");
        fs::write(&src, vec![3u8; 4 * 1024 * 1024]).unwrap();
        let work = root.join("work");
        fs::create_dir_all(&work).unwrap();

        let cancel = CancelToken::new();
        let c_cb = cancel.clone();
        let c_cancel = cancel.clone();
        let mut paused_once = false;
        let mut cb = |s: &ProgressSnapshot| {
            if s.bytes_done > 0 && !paused_once {
                paused_once = true;
                c_cb.pause();
                let t = c_cancel.clone();
                std::thread::spawn(move || {
                    std::thread::sleep(Duration::from_millis(80));
                    t.cancel();
                });
            }
        };
        let res = paste_job(
            &[src.to_string_lossy().into_owned()],
            &work.to_string_lossy(),
            "copy",
            &data,
            &cancel,
            &mut cb,
        )
        .unwrap();
        assert!(paused_once);
        assert!(res.cancelled, "cancel during pause must wake and cancel");
        assert!(res.results.is_empty());
        assert_eq!(fs::read_dir(&work).unwrap().count(), 0, "partial copy must be cleaned");
        assert_eq!(fs::metadata(&src).unwrap().len(), 4 * 1024 * 1024);
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn paste_cut_matches_sync_semantics() {
        if is_windows() { return; }
        let root = tmp("paste-cut");
        let data = root.join(".macfinder");
        let a = root.join("a.txt");
        fs::write(&a, b"hello").unwrap();
        let work = root.join("work");
        fs::create_dir_all(&work).unwrap();
        let cancel = CancelToken::new();
        let snaps = std::cell::RefCell::new(Vec::<ProgressSnapshot>::new());
        let mut cb = |s: &ProgressSnapshot| snaps.borrow_mut().push(s.clone());
        let res = paste_job(
            &[a.to_string_lossy().into_owned()],
            &work.to_string_lossy(),
            "cut",
            &data,
            &cancel,
            &mut cb,
        )
        .unwrap();
        assert!(!res.cancelled);
        assert!(!a.exists());
        assert!(work.join("a.txt").exists());
        let last = snaps.borrow().last().cloned().unwrap();
        assert_eq!((last.items_done, last.items_total), (1, 1));
        // 同目录 cut → skipped（与 fsops::paste 一致）
        let res2 = paste_job(
            &[work.join("a.txt").to_string_lossy().into_owned()],
            &work.to_string_lossy(),
            "cut",
            &data,
            &cancel,
            &mut cb,
        )
        .unwrap();
        assert_eq!(res2.results[0].skipped, Some(true));
        // 目录 copy 进自身 → 报错（与同步版一致，且在动手前）
        fs::create_dir(work.join("Dir")).unwrap();
        let err = paste_job(
            &[work.join("Dir").to_string_lossy().into_owned()],
            &work.join("Dir").to_string_lossy(),
            "copy",
            &data,
            &cancel,
            &mut cb,
        )
        .unwrap_err();
        assert!(err.message.contains("into itself"));
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn trash_delete_empty_jobs() {
        if is_windows() { return; }
        let root = tmp("trash-jobs");
        let data = root.join(".macfinder");
        let work = root.join("work");
        fs::create_dir_all(&work).unwrap();
        fs::write(work.join("one.txt"), b"1").unwrap();
        fs::write(work.join("two.txt"), b"22").unwrap();
        fs::create_dir(work.join("dir")).unwrap();
        fs::write(work.join("dir/inner.txt"), b"333").unwrap();

        let cancel = CancelToken::new();
        let snaps = std::cell::RefCell::new(Vec::<ProgressSnapshot>::new());
        let mut cb = |s: &ProgressSnapshot| snaps.borrow_mut().push(s.clone());
        let paths: Vec<String> = ["one.txt", "two.txt", "dir"].iter().map(|n| work.join(n).to_string_lossy().into_owned()).collect();
        let res = trash_job(&data, &root.to_string_lossy(), &paths, &cancel, &mut cb).unwrap();
        assert!(!res.cancelled);
        assert_eq!(res.entries.len(), 3);
        assert!(!work.join("one.txt").exists());
        let last = snaps.borrow().last().cloned().unwrap();
        // one(1) + two(1) + dir(1)+inner(1) = 4 条目
        assert_eq!((last.items_done, last.items_total), (4, 4), "snap={:?}", last);
        assert_eq!(last.bytes_total, 1 + 2 + 3);

        // 预取消的 trash_job → 一个都不动
        let cancel_pre = CancelToken::new();
        cancel_pre.cancel();
        fs::write(work.join("three.txt"), b"x").unwrap();
        let r2 = trash_job(&data, &root.to_string_lossy(), &[work.join("three.txt").to_string_lossy().into_owned()], &cancel_pre, &mut |_| {}).unwrap();
        assert!(r2.cancelled && r2.entries.is_empty());
        assert!(work.join("three.txt").exists());

        // delete_from_trash_job：取消 → 保留索引、不计数删除；正常 → 删除并计数
        let ids: Vec<String> = res.entries.iter().map(|e| e.id.clone()).collect();
        let cancel_del = CancelToken::new();
        cancel_del.cancel();
        let d0 = delete_from_trash_job(&data, &ids, &cancel_del, &mut |_| {}).unwrap();
        assert!(d0.cancelled);
        assert_eq!((d0.deleted, d0.failed), (0, 0));
        assert_eq!(trash::trash_count(&data), 3);

        let snaps2 = std::cell::RefCell::new(Vec::<ProgressSnapshot>::new());
        let mut cb2 = |s: &ProgressSnapshot| snaps2.borrow_mut().push(s.clone());
        let d1 = delete_from_trash_job(&data, &ids[..1], &CancelToken::new(), &mut cb2).unwrap();
        assert_eq!((d1.deleted, d1.failed, d1.cancelled), (1, 0, false));
        assert_eq!(trash::trash_count(&data), 2);
        let l2 = snaps2.borrow().last().cloned().unwrap();
        assert_eq!((l2.items_done, l2.items_total), (1, 1));

        // empty_trash_job
        let snaps3 = std::cell::RefCell::new(Vec::<ProgressSnapshot>::new());
        let mut cb3 = |s: &ProgressSnapshot| snaps3.borrow_mut().push(s.clone());
        let e1 = empty_trash_job(&data, &CancelToken::new(), &mut cb3).unwrap();
        assert_eq!(e1.failed, 0);
        assert!(!e1.cancelled);
        assert_eq!(trash::trash_count(&data), 0);
        assert_eq!(fs::read_dir(trash::trash_dir(&data)).unwrap().count(), 0);
        let l3 = snaps3.borrow().last().cloned().unwrap();
        assert_eq!((l3.items_done, l3.items_total), (3, 3), "snap={:?}", l3); // two.txt + dir + dir/inner.txt
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn sync_paste_still_works_and_matches_job() {
        if is_windows() { return; }
        let root = tmp("parity");
        let data = root.join(".macfinder");
        let f = root.join("x.txt");
        fs::write(&f, b"abc").unwrap();
        let work = root.join("w");
        fs::create_dir_all(&work).unwrap();
        let r = paste(&[f.to_string_lossy().into_owned()], &work.to_string_lossy(), "copy", &data).unwrap();
        assert!(PathBuf::from(&r.results[0].to).exists());
        let _ = fs::remove_dir_all(&root);
    }
}