//! 文件系统操作：目录列表、条目描述、搜索、文件夹统计、文本预览，
//! 以及 mkdir / rename / duplicate / paste / move-back 变更。
//! 逻辑逐函数对照 `server.js`，错误文案保持一致。

use crate::classify::{classify, hidden_name};
use crate::model::*;
use crate::pathutil::*;
use crate::tags::{load_tags, remap_tag_prefix, save_tags};
use crate::{CoreError, CoreResult};
use std::fs::{self, Metadata};
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::time::{Instant, SystemTime, UNIX_EPOCH};

/* ------------------------------------------------------------------ */
/* 基础工具                                                            */
/* ------------------------------------------------------------------ */

/// 访问磁盘时使用的路径（Windows 超长路径自动加 `\\?\` 前缀）。
pub fn fs_path(p: &str) -> PathBuf {
    #[cfg(windows)]
    {
        if p.len() > 230 && !p.starts_with(r"\\?\") {
            return PathBuf::from(format!(r"\\?\{}", p));
        }
    }
    PathBuf::from(p)
}

fn to_ms(t: SystemTime) -> f64 {
    match t.duration_since(UNIX_EPOCH) {
        Ok(d) => d.as_millis() as f64,
        Err(_) => 0.0,
    }
}

/// 等价 JS `exists(p)`（跟随符号链接，坏链接视为不存在）。
pub fn exists(p: &str) -> bool {
    fs::metadata(fs_path(p)).is_ok()
}

/// 对照 `buildItem`。
pub fn build_item(full_path: &str, name: &str, meta: &Metadata, is_directory: bool) -> Item {
    let info = classify(name, is_directory);
    let mtime = meta.modified().map(to_ms).unwrap_or(0.0);
    let btime = meta.created().map(to_ms).unwrap_or(mtime);
    Item {
        name: name.to_string(),
        path: full_path.to_string(),
        is_directory,
        is_symlink: false,
        size: if is_directory { 0 } else { meta.len() },
        mtime,
        btime,
        ext: info.ext,
        kind: info.kind,
        category: info.category.to_string(),
        hidden: hidden_name(name),
        is_image: info.category == "image",
        is_text: info.category == "text",
        is_pdf: info.category == "pdf",
        is_audio: info.category == "audio",
        is_video: info.category == "video",
        original_path: None,
        deleted_at: None,
        trash_id: None,
        search_base: None,
        special: None,
    }
}

/// 对照 `describePath(fullPath, overrideName)`：lstat 取属性，符号链接解引用后再 buildItem。
pub fn describe_path(full_path: &str, override_name: Option<&str>) -> CoreResult<Item> {
    let name = match override_name {
        Some(n) if !n.is_empty() => n.to_string(),
        _ => {
            let b = basename(full_path);
            if b.is_empty() {
                full_path.to_string()
            } else {
                b
            }
        }
    };
    let lst = match fs::symlink_metadata(fs_path(full_path)) {
        Ok(m) => m,
        Err(e) => {
            return Err(match e.kind() {
                std::io::ErrorKind::NotFound => {
                    CoreError::new(format!("“{}” can’t be found.", name))
                }
                std::io::ErrorKind::PermissionDenied => {
                    CoreError::new(format!("You don’t have permission to access “{}”.", name))
                }
                _ => CoreError::new(e.to_string()),
            });
        }
    };
    let mut st_meta = lst.clone();
    let is_symlink = lst.file_type().is_symlink();
    if is_symlink {
        // 解引用失败（坏链接）时退化为 lstat 的信息，与 server.js 一致
        if let Ok(t) = fs::metadata(fs_path(full_path)) {
            st_meta = t;
        }
    }
    let is_dir = st_meta.is_dir();
    let mut item = build_item(full_path, &name, &st_meta, is_dir);
    item.is_symlink = is_symlink;
    Ok(item)
}

/// 对照 `attachSpecial`：目录路径命中已知文件夹时打上 `special` 标记。
pub fn attach_special(mut item: Item, sys: &SystemInfo) -> Item {
    if !item.is_directory {
        return item;
    }
    let sf = &sys.special_folders;
    let pairs: [(&str, &Option<String>); 8] = [
        ("home", &sf.home),
        ("desktop", &sf.desktop),
        ("documents", &sf.documents),
        ("downloads", &sf.downloads),
        ("pictures", &sf.pictures),
        ("music", &sf.music),
        ("videos", &sf.videos),
        ("applications", &sf.applications),
    ];
    for (k, v) in pairs {
        if let Some(p) = v {
            if same_path(&item.path, p) {
                item.special = Some(k.to_string());
                break;
            }
        }
    }
    item
}

/* ------------------------------------------------------------------ */
/* 目录列表                                                            */
/* ------------------------------------------------------------------ */

/// 对照 `listDirectory(dir)`。`usage` 为 (free, total)，由平台层 statvfs/GetDiskFreeSpaceEx 提供。
pub fn list_directory(dir: &str, sys: &SystemInfo, usage: (u64, u64)) -> CoreResult<Listing> {
    let dir_name = {
        let b = basename(dir);
        if b.is_empty() {
            dir.to_string()
        } else {
            b
        }
    };
    let st = match fs::metadata(fs_path(dir)) {
        Ok(m) => m,
        Err(e) => {
            return Err(match e.kind() {
                std::io::ErrorKind::NotFound => {
                    CoreError::new(format!("The folder “{}” can’t be found.", dir_name))
                }
                std::io::ErrorKind::PermissionDenied => {
                    CoreError::new(format!("You don’t have permission to open “{}”.", dir_name))
                }
                _ => CoreError::new(e.to_string()),
            });
        }
    };
    if !st.is_dir() {
        return Err(CoreError::new(format!("“{}” is not a folder.", dir_name)));
    }
    let rd = match fs::read_dir(fs_path(dir)) {
        Ok(r) => r,
        Err(e) => {
            return Err(match e.kind() {
                std::io::ErrorKind::PermissionDenied => {
                    CoreError::new(format!("You don’t have permission to open “{}”.", dir_name))
                }
                _ => CoreError::new(e.to_string()),
            });
        }
    };
    let mut items: Vec<Item> = Vec::new();
    for entry in rd.flatten() {
        let name = entry.file_name().to_string_lossy().into_owned();
        let full = join(dir, &name);
        let lst = match fs::symlink_metadata(fs_path(&full)) {
            Ok(m) => m,
            Err(_) => continue,
        };
        let mut is_symlink = false;
        let mut target_meta = lst.clone();
        if target_meta.file_type().is_symlink() {
            is_symlink = true;
            if let Ok(t) = fs::metadata(fs_path(&full)) {
                target_meta = t;
            }
        }
        let is_dir = target_meta.is_dir();
        let mut item = build_item(&full, &name, &target_meta, is_dir);
        item.is_symlink = is_symlink;
        items.push(attach_special(item, sys));
    }

    let root = root_of(dir);
    let is_drive_root = is_root(dir);
    let drive = sys.drives.iter().find(|d| same_path(&d.path, dir));
    let free = if usage.0 > 0 {
        usage.0
    } else {
        drive.map(|d| d.free).unwrap_or(0)
    };
    let total = if usage.1 > 0 {
        usage.1
    } else {
        drive.map(|d| d.total).unwrap_or(0)
    };
    let name = if is_drive_root {
        match drive {
            Some(d) => d.name.clone(),
            None => basename(dir),
        }
    } else {
        basename(dir)
    };
    Ok(Listing {
        path: dir.to_string(),
        parent: if is_drive_root { None } else { Some(dirname(dir)) },
        name,
        is_drive_root,
        drive_id: drive.map(|d| d.id.clone()),
        items,
        free,
        total,
        root,
    })
}

/* ------------------------------------------------------------------ */
/* 描述单个条目                                                        */
/* ------------------------------------------------------------------ */

pub fn item_with_stats(path: &str, want_size: bool, sys: &SystemInfo) -> CoreResult<ItemResponse> {
    let item = attach_special(describe_path(path, None)?, sys);
    let folder_stats = if item.is_directory && want_size {
        Some(folder_size(path, 2500))
    } else {
        None
    };
    Ok(ItemResponse { item, folder_stats })
}

/* ------------------------------------------------------------------ */
/* 搜索                                                                */
/* ------------------------------------------------------------------ */

fn natural_cmp(a: &str, b: &str) -> std::cmp::Ordering {
    let (ab, bb) = (a.as_bytes(), b.as_bytes());
    let (mut i, mut j) = (0usize, 0usize);
    while i < ab.len() && j < bb.len() {
        let ca = ab[i];
        let cb = bb[j];
        if ca.is_ascii_digit() && cb.is_ascii_digit() {
            let si = i;
            let sj = j;
            while i < ab.len() && ab[i].is_ascii_digit() {
                i += 1;
            }
            while j < bb.len() && bb[j].is_ascii_digit() {
                j += 1;
            }
            let na: u128 = a[si..i].parse().unwrap_or(0);
            let nb: u128 = b[sj..j].parse().unwrap_or(0);
            if na != nb {
                return na.cmp(&nb);
            }
        } else {
            if ca != cb {
                return ca.cmp(&cb);
            }
            i += 1;
            j += 1;
        }
    }
    (ab.len() - i).cmp(&(bb.len() - j))
}

/// 对照 `searchFiles(base, query, includeHidden)`：BFS、3.5 秒预算、最多 9000 项 / 9 层 / 200 结果。
pub fn search_files(base: &str, query: &str, include_hidden: bool) -> SearchResult {
    let q = query.to_lowercase();
    let mut results: Vec<Item> = Vec::new();
    let mut queue: std::collections::VecDeque<(String, u32)> = std::collections::VecDeque::new();
    queue.push_back((base.to_string(), 0));
    const SKIP_DIRS: [&str; 6] = [
        "$recycle.bin",
        "system volume information",
        "node_modules",
        ".git",
        ".macfinder",
        "appdata",
    ];
    let deadline = Instant::now() + std::time::Duration::from_millis(3500);
    const MAX_VISITED: usize = 9000;
    const MAX_DEPTH: u32 = 9;
    const LIMIT: usize = 200;
    let mut visited = 0usize;
    let mut truncated = false;

    'outer: while let Some((dir, depth)) = queue.pop_front() {
        if Instant::now() > deadline || visited > MAX_VISITED || results.len() >= LIMIT {
            truncated = true;
            break;
        }
        let rd = match fs::read_dir(fs_path(&dir)) {
            Ok(r) => r,
            Err(_) => continue,
        };
        let entries: Vec<(String, fs::FileType)> = rd
            .flatten()
            .filter_map(|e| {
                let ft = e.file_type().ok()?;
                Some((e.file_name().to_string_lossy().into_owned(), ft))
            })
            .collect();
        for (name, ft) in entries {
            visited += 1;
            if visited > MAX_VISITED {
                truncated = true;
                break 'outer;
            }
            let is_dir = ft.is_dir();
            let is_symlink = ft.is_symlink();
            let lower = name.to_lowercase();
            let is_hidden = hidden_name(&name);
            if is_dir && !is_symlink && depth < MAX_DEPTH && !SKIP_DIRS.contains(&lower.as_str()) {
                queue.push_back((join(&dir, &name), depth + 1));
            }
            if is_hidden && !include_hidden {
                continue;
            }
            if !lower.contains(&q) {
                continue;
            }
            let full = join(&dir, &name);
            let lst = match fs::symlink_metadata(fs_path(&full)) {
                Ok(m) => m,
                Err(_) => continue,
            };
            let target = if lst.file_type().is_symlink() {
                fs::metadata(fs_path(&full)).unwrap_or(lst)
            } else {
                lst
            };
            let target_dir = target.is_dir();
            let mut item = build_item(&full, &name, &target, target_dir);
            item.is_symlink = is_symlink;
            item.search_base = Some(base.to_string());
            results.push(item);
            if results.len() >= LIMIT {
                truncated = true;
                break 'outer;
            }
        }
    }

    results.sort_by(|a, b| {
        let an = a.name.to_lowercase();
        let bn = b.name.to_lowercase();
        let ap = if an.starts_with(&q) { 0 } else { 1 };
        let bp = if bn.starts_with(&q) { 0 } else { 1 };
        ap.cmp(&bp).then_with(|| natural_cmp(&an, &bn))
    });
    SearchResult {
        items: results,
        truncated,
        base: base.to_string(),
        query: query.to_string(),
    }
}

/* ------------------------------------------------------------------ */
/* 文件夹统计                                                          */
/* ------------------------------------------------------------------ */

/// 对照 `folderSize(dir, budgetMs)`：带时间预算的递归累加。
pub fn folder_size(dir: &str, budget_ms: u64) -> FolderStats {
    let deadline = Instant::now() + std::time::Duration::from_millis(budget_ms);
    let mut total: u64 = 0;
    let mut files: u64 = 0;
    let mut folders: u64 = 0;
    let mut partial = false;
    let mut stack: Vec<String> = vec![dir.to_string()];
    while let Some(cur) = stack.pop() {
        if Instant::now() > deadline {
            partial = true;
            break;
        }
        let rd = match fs::read_dir(fs_path(&cur)) {
            Ok(r) => r,
            Err(_) => continue,
        };
        for entry in rd.flatten() {
            let name = entry.file_name().to_string_lossy().into_owned();
            let full = join(&cur, &name);
            let lst = match fs::symlink_metadata(fs_path(&full)) {
                Ok(m) => m,
                Err(_) => continue,
            };
            if lst.file_type().is_symlink() {
                continue;
            }
            if lst.is_dir() {
                folders += 1;
                stack.push(full);
            } else {
                files += 1;
                total += lst.len();
            }
        }
    }
    FolderStats {
        size: total,
        files,
        folders,
        partial,
    }
}

/* ------------------------------------------------------------------ */
/* 唯一命名                                                            */
/* ------------------------------------------------------------------ */

fn ext_with_dot(name: &str) -> String {
    // 等价 JS path.extname(name)：带点后缀；隐藏文件名（.xxx）无后缀。
    let bytes = name.as_bytes();
    let mut dot: Option<usize> = None;
    for (i, b) in bytes.iter().enumerate() {
        if *b == b'.' && i > 0 {
            dot = Some(i);
        }
    }
    match dot {
        Some(i) => name[i..].to_string(),
        None => String::new(),
    }
}

fn split_base(name: &str, is_dir: bool) -> (String, String) {
    let ext = if is_dir { String::new() } else { ext_with_dot(name) };
    let base = if ext.is_empty() {
        name.to_string()
    } else {
        name[..name.len() - ext.len()].to_string()
    };
    (base, ext)
}

/// 对照 `uniqueNumberedName`：`name`、`name 2`、`name 3`…
pub fn unique_numbered_name(dir: &str, name: &str, is_dir: bool) -> String {
    if !exists(&join(dir, name)) {
        return name.to_string();
    }
    let (base, ext) = split_base(name, is_dir);
    let mut n = 2;
    loop {
        let candidate = format!("{base} {n}{ext}");
        if !exists(&join(dir, &candidate)) {
            return candidate;
        }
        n += 1;
    }
}

/// 对照 `uniqueCopyName`：`name copy`、`name copy 2`…
pub fn unique_copy_name(dir: &str, name: &str, is_dir: bool, always_copy: bool) -> String {
    let (base, ext) = split_base(name, is_dir);
    if !always_copy && !exists(&join(dir, name)) {
        return name.to_string();
    }
    let mut candidate = format!("{base} copy{ext}");
    let mut n = 2;
    while exists(&join(dir, &candidate)) {
        candidate = format!("{base} copy {n}{ext}");
        n += 1;
    }
    candidate
}

/* ------------------------------------------------------------------ */
/* 复制 / 移动 / 删除                                                  */
/* ------------------------------------------------------------------ */

/// 递归复制（目录、文件、符号链接）。
pub fn copy_recursive(src: &str, dst: &str) -> std::io::Result<()> {
    let meta = fs::symlink_metadata(fs_path(src))?;
    if meta.file_type().is_symlink() {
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
        return Ok(());
    }
    if meta.is_dir() {
        fs::create_dir_all(fs_path(dst))?;
        for entry in fs::read_dir(fs_path(src))? {
            let entry = entry?;
            let name = entry.file_name().to_string_lossy().into_owned();
            copy_recursive(&join(src, &name), &join(dst, &name))?;
        }
        return Ok(());
    }
    fs::copy(fs_path(src), fs_path(dst))?;
    Ok(())
}

/// 带重试的删除（Windows 上刚移入的文件可能被杀软/索引器短暂占用）。
pub fn remove_recursive(path: &str, retries: u32, delay_ms: u64) -> std::io::Result<()> {
    let mut attempt = 0;
    loop {
        let result = (|| -> std::io::Result<()> {
            let meta = match fs::symlink_metadata(fs_path(path)) {
                Ok(m) => m,
                Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(()),
                Err(e) => return Err(e),
            };
            if meta.is_dir() && !meta.file_type().is_symlink() {
                fs::remove_dir_all(fs_path(path))
            } else {
                fs::remove_file(fs_path(path))
            }
        })();
        match result {
            Ok(()) => return Ok(()),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(()),
            Err(e) => {
                if attempt >= retries {
                    return Err(e);
                }
                attempt += 1;
                std::thread::sleep(std::time::Duration::from_millis(delay_ms));
            }
        }
    }
}

/// 对照 `movePath`：先 rename，跨卷（EXDEV / ERROR_NOT_SAME_DEVICE）退化为复制后删除。
pub fn move_path(src: &str, dst: &str) -> std::io::Result<()> {
    match fs::rename(fs_path(src), fs_path(dst)) {
        Ok(()) => Ok(()),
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
            copy_recursive(src, dst)?;
            remove_recursive(src, 3, 100)?;
            Ok(())
        }
    }
}

/* ------------------------------------------------------------------ */
/* 文本预览                                                            */
/* ------------------------------------------------------------------ */

/// 对照 `serveText`：读取开头最多 `max` 字节（默认 256 KiB，钳制在 1 KiB–512 KiB），识别 UTF-16LE BOM。
pub fn read_text(path: &str, max: Option<u64>) -> CoreResult<TextResponse> {
    let st = match fs::metadata(fs_path(path)) {
        Ok(m) => m,
        Err(e) => {
            return Err(match e.kind() {
                std::io::ErrorKind::NotFound => CoreError::new("The file can’t be found."),
                std::io::ErrorKind::PermissionDenied => {
                    CoreError::new("You don’t have permission to read this file.")
                }
                _ => CoreError::new(e.to_string()),
            });
        }
    };
    if st.is_dir() {
        return Err(CoreError::new("Folders can’t be read as text."));
    }
    let requested = max.filter(|v| *v > 0).unwrap_or(256 * 1024);
    let cap = requested.clamp(1024, 512 * 1024);
    let length = st.len().min(cap);
    let mut f = fs::File::open(fs_path(path))?;
    let mut buf = vec![0u8; length as usize];
    if length > 0 {
        f.seek(SeekFrom::Start(0))?;
        f.read_exact(&mut buf).map_err(|e| CoreError::new(e.to_string()))?;
    }
    let text = if buf.len() >= 2 && buf[0] == 0xff && buf[1] == 0xfe {
        let units: Vec<u16> = buf[2..]
            .chunks_exact(2)
            .map(|c| u16::from_le_bytes([c[0], c[1]]))
            .collect();
        String::from_utf16_lossy(&units)
    } else {
        let s = String::from_utf8_lossy(&buf).into_owned();
        s.strip_prefix('\u{FEFF}').unwrap_or(&s).to_string()
    };
    Ok(TextResponse {
        text,
        truncated: st.len() > length,
        size: st.len(),
    })
}

/* ------------------------------------------------------------------ */
/* 变更操作                                                            */
/* ------------------------------------------------------------------ */

/// 对照 `/api/mkdir`。
pub fn mkdir(parent: &str, name: Option<&str>) -> CoreResult<MkdirResult> {
    let parent = normalize_path(parent)?;
    let st = fs::metadata(fs_path(&parent)).map_err(|e| match e.kind() {
        std::io::ErrorKind::NotFound => CoreError::new("The item can’t be found. It may have been moved or deleted."),
        _ => CoreError::from(e),
    })?;
    if !st.is_dir() {
        return Err(CoreError::new("The destination isn’t a folder."));
    }
    let name = match name {
        Some(raw) if !raw.is_empty() => {
            let n = validate_name(raw)?;
            if exists(&join(&parent, &n)) {
                return Err(CoreError::new(format!(
                    "The name “{n}” is already taken. Please choose a different name."
                )));
            }
            n
        }
        _ => {
            let mut n = "untitled folder".to_string();
            let mut i = 2;
            while exists(&join(&parent, &n)) {
                n = format!("untitled folder {i}");
                i += 1;
            }
            n
        }
    };
    let target = join(&parent, &name);
    fs::create_dir(fs_path(&target))?;
    Ok(MkdirResult { path: target, name })
}

/// 对照 `/api/rename`。
pub fn rename(path: &str, new_name: &str, data_dir: &Path) -> CoreResult<RenameResult> {
    let src = normalize_path(path)?;
    if is_root(&src) {
        return Err(CoreError::new("This item can’t be renamed."));
    }
    let name = validate_name(new_name)?;
    let dir = dirname(&src);
    let target = join(&dir, &name);
    if target == src {
        return Ok(RenameResult {
            path: src,
            name,
            tags: load_tags(data_dir),
        });
    }
    let same_ci = is_windows() && key(&target) == key(&src);
    if !same_ci && exists(&target) {
        return Err(CoreError::new(format!(
            "The name “{name}” is already taken. Please choose a different name."
        )));
    }
    if let Err(err) = fs::rename(fs_path(&src), fs_path(&target)) {
        if same_ci {
            let temp = join(&dir, &format!(".rename-{}", now_base36()));
            fs::rename(fs_path(&src), fs_path(&temp))?;
            fs::rename(fs_path(&temp), fs_path(&target))?;
        } else {
            return Err(CoreError::from(err));
        }
    }
    let before = load_tags(data_dir);
    let tags = remap_tag_prefix(&before, &src, &target, false);
    save_tags(data_dir, &tags)?;
    let tags = load_tags(data_dir);
    Ok(RenameResult {
        path: target,
        name,
        tags,
    })
}

/// 对照 `/api/duplicate`。
pub fn duplicate(paths: &[String], data_dir: &Path) -> CoreResult<DuplicateResult> {
    let mut tags = load_tags(data_dir);
    let mut results = Vec::new();
    for raw in paths {
        let src = normalize_path(raw)?;
        let st = fs::metadata(fs_path(&src)).map_err(|_| {
            CoreError::new(format!("“{}” can’t be found.", basename(&src)))
        })?;
        let is_dir = st.is_dir();
        let dir = dirname(&src);
        let new_name = unique_copy_name(&dir, &basename(&src), is_dir, true);
        let dest = join(&dir, &new_name);
        copy_recursive(&src, &dest)?;
        tags = remap_tag_prefix(&tags, &src, &dest, true);
        results.push(MovePair {
            from: src,
            to: dest,
        });
    }
    save_tags(data_dir, &tags)?;
    Ok(DuplicateResult { results, tags })
}

/// 对照 `/api/paste`（copy / cut）。
pub fn paste(
    sources: &[String],
    dest_dir: &str,
    mode: &str,
    data_dir: &Path,
) -> CoreResult<PasteResult> {
    let mode = if mode == "cut" { "cut" } else { "copy" };
    let dest_dir = normalize_path(dest_dir)?;
    let dest_stat = fs::metadata(fs_path(&dest_dir))?;
    if !dest_stat.is_dir() {
        return Err(CoreError::new("The destination isn’t a folder."));
    }
    let mut tags = load_tags(data_dir);
    let mut results: Vec<PasteItem> = Vec::new();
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
        if mode == "cut" && dirname(&src) == dest_dir {
            results.push(PasteItem {
                from: src.clone(),
                to: src,
                mode: mode.to_string(),
                skipped: Some(true),
            });
            continue;
        }
        if mode == "copy" {
            let new_name = unique_copy_name(&dest_dir, &base, is_dir, false);
            let dest = join(&dest_dir, &new_name);
            copy_recursive(&src, &dest)?;
            tags = remap_tag_prefix(&tags, &src, &dest, true);
            results.push(PasteItem {
                from: src,
                to: dest,
                mode: mode.to_string(),
                skipped: None,
            });
        } else {
            let mut dest = join(&dest_dir, &base);
            if exists(&dest) {
                let new_name = unique_numbered_name(&dest_dir, &base, is_dir);
                dest = join(&dest_dir, &new_name);
            }
            move_path(&src, &dest)?;
            tags = remap_tag_prefix(&tags, &src, &dest, false);
            results.push(PasteItem {
                from: src,
                to: dest,
                mode: mode.to_string(),
                skipped: None,
            });
        }
    }
    save_tags(data_dir, &tags)?;
    Ok(PasteResult { results, tags })
}

#[derive(Debug, Clone, serde::Deserialize)]
pub struct MoveBackPair {
    pub from: String,
    pub to: String,
}

/// 对照 `/api/move-back`：撤销剪切粘贴（把已剪走的条目挪回原处，重名自动编号）。
pub fn move_back(pairs: &[MoveBackPair], data_dir: &Path) -> CoreResult<MoveBackResult> {
    let mut tags = load_tags(data_dir);
    let mut results = Vec::new();
    for pair in pairs {
        let from = normalize_path(&pair.from)?;
        let wanted = normalize_path(&pair.to)?;
        if !exists(&from) {
            continue;
        }
        let dir = dirname(&wanted);
        if !exists(&dir) {
            continue;
        }
        let st = match fs::metadata(fs_path(&from)) {
            Ok(m) => m,
            Err(_) => continue,
        };
        let name = unique_numbered_name(&dir, &basename(&wanted), st.is_dir());
        let dest = join(&dir, &name);
        move_path(&from, &dest)?;
        tags = remap_tag_prefix(&tags, &from, &dest, false);
        results.push(MovePair { from, to: dest });
    }
    save_tags(data_dir, &tags)?;
    Ok(MoveBackResult { results, tags })
}

fn now_base36() -> String {
    let ms = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0);
    base36(ms)
}

pub(crate) fn base36(mut n: u64) -> String {
    if n == 0 {
        return "0".to_string();
    }
    const DIGITS: &[u8] = b"0123456789abcdefghijklmnopqrstuvwxyz";
    let mut out = Vec::new();
    while n > 0 {
        out.push(DIGITS[(n % 36) as usize]);
        n /= 36;
    }
    out.reverse();
    String::from_utf8(out).unwrap()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tmp(tag: &str) -> std::path::PathBuf {
        let p = std::env::temp_dir().join(format!(
            "finder-core-fs-{}-{}-{}",
            tag,
            std::process::id(),
            SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_nanos()
        ));
        fs::create_dir_all(&p).unwrap();
        p
    }

    fn sys_for(root: &str) -> SystemInfo {
        SystemInfo {
            platform: "linux".into(),
            sep: "/".into(),
            home: root.into(),
            username: "u".into(),
            hostname: "h".into(),
            node: None,
            runtime: None,
            favorites: vec![],
            special_folders: SpecialFolders { home: Some(root.to_string()), ..Default::default() },
            drives: vec![Drive { id: "/".into(), path: "/".into(), name: "Computer".into(), volume_name: "".into(), is_system: true, free: 1, total: 2, drive_type: 3 }],
            trash_count: 0,
        }
    }

    #[test]
    fn list_and_describe() {
        if is_windows() { return; }
        let root = tmp("list");
        fs::write(root.join("a.txt"), b"hello").unwrap();
        fs::create_dir(root.join("sub")).unwrap();
        fs::write(root.join(".hidden"), b"x").unwrap();
        let dir = root.to_string_lossy().into_owned();
        let listed = list_directory(&dir, &sys_for(&dir), (100, 200)).unwrap();
        assert_eq!(listed.items.len(), 3);
        let a = listed.items.iter().find(|i| i.name == "a.txt").unwrap();
        assert_eq!(a.kind, "Plain text");
        assert!(a.is_text);
        assert_eq!(a.size, 5);
        assert!(!a.hidden);
        let h = listed.items.iter().find(|i| i.name == ".hidden").unwrap();
        assert!(h.hidden);
        let sub = listed.items.iter().find(|i| i.name == "sub").unwrap();
        assert!(sub.is_directory);
        assert_eq!(sub.size, 0);
        assert_eq!(listed.free, 100);
        assert!(!listed.is_drive_root);
        let expect_parent = dirname(&dir);
        assert_eq!(listed.parent.as_deref(), Some(expect_parent.as_str()));
        let d = describe_path(&root.join("sub").to_string_lossy(), None).unwrap();
        assert!(d.is_directory);
        assert_eq!(d.name, "sub");
        let missing = describe_path(&root.join("nope.txt").to_string_lossy(), None).unwrap_err();
        assert_eq!(missing.message, "“nope.txt” can’t be found.");
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn search_and_size() {
        if is_windows() { return; }
        let root = tmp("search");
        fs::create_dir_all(root.join("sub/deep")).unwrap();
        fs::write(root.join("Report.txt"), b"12345").unwrap();
        fs::write(root.join("sub/report2.md"), b"123").unwrap();
        fs::write(root.join("sub/deep/other.txt"), b"1").unwrap();
        fs::write(root.join(".report-hidden"), b"1").unwrap();
        let base = root.to_string_lossy().into_owned();
        let res = search_files(&base, "report", false);
        assert_eq!(res.items.len(), 2);
        assert_eq!(res.items[0].name, "Report.txt"); // 前缀匹配优先
        assert_eq!(res.items[1].name, "report2.md");
        assert_eq!(res.items[0].search_base.as_deref(), Some(base.as_str()));
        let res_h = search_files(&base, "report", true);
        assert_eq!(res_h.items.len(), 3);
        let stats = folder_size(&base, 5000);
        assert_eq!(stats.files, 4);
        assert_eq!(stats.folders, 2);
        assert_eq!(stats.size, 10);
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn text_preview_variants() {
        if is_windows() { return; }
        let root = tmp("text");
        let p = root.join("a.txt");
        fs::write(&p, "\u{FEFF}hello world".as_bytes()).unwrap();
        let r = read_text(&p.to_string_lossy(), Some(1400)).unwrap();
        assert_eq!(r.text, "hello world");
        assert!(!r.truncated);
        // UTF-16LE BOM
        let p2 = root.join("u16.txt");
        let mut bytes = vec![0xFF, 0xFE];
        for u in "hi你".encode_utf16() { bytes.extend_from_slice(&u.to_le_bytes()); }
        fs::write(&p2, &bytes).unwrap();
        let r2 = read_text(&p2.to_string_lossy(), None).unwrap();
        assert_eq!(r2.text, "hi你");
        let d = read_text(&root.to_string_lossy(), None).unwrap_err();
        assert_eq!(d.message, "Folders can’t be read as text.");
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn mkdir_rename_duplicate_paste_moveback() {
        if is_windows() { return; }
        let root = tmp("ops");
        let work = root.join("work");
        let data = root.join(".macfinder");
        fs::create_dir_all(&work).unwrap();
        let work_s = work.to_string_lossy().into_owned();

        let made = mkdir(&work_s, None).unwrap();
        assert_eq!(made.name, "untitled folder");
        let made2 = mkdir(&work_s, None).unwrap();
        assert_eq!(made2.name, "untitled folder 2");
        let named = mkdir(&work_s, Some("Docs")).unwrap();
        assert_eq!(named.name, "Docs");
        assert_eq!(mkdir(&work_s, Some("Docs")).unwrap_err().message, "The name “Docs” is already taken. Please choose a different name.");

        fs::write(work.join("Docs/a.txt"), b"aaa").unwrap();
        // 标签跟随重命名
        crate::tags::set_tags(&data, &[work.join("Docs/a.txt").to_string_lossy().into_owned()], "blue", true).unwrap();
        let r = rename(&work.join("Docs").to_string_lossy(), "Docs2", &data).unwrap();
        assert_eq!(r.name, "Docs2");
        assert!(work.join("Docs2/a.txt").exists());
        assert!(r.tags.contains_key(&work.join("Docs2/a.txt").to_string_lossy().into_owned()));

        // duplicate → "a copy.txt"
        let dup = duplicate(&[work.join("Docs2/a.txt").to_string_lossy().into_owned()], &data).unwrap();
        assert_eq!(basename(&dup.results[0].to), "a copy.txt");
        let dup2 = duplicate(&[work.join("Docs2/a.txt").to_string_lossy().into_owned()], &data).unwrap();
        assert_eq!(basename(&dup2.results[0].to), "a copy 2.txt");

        // copy paste 到另一目录：保留原名；再次粘贴 → "a copy.txt"
        let dest = mkdir(&work_s, Some("Dest")).unwrap();
        let src_a = work.join("Docs2/a.txt").to_string_lossy().into_owned();
        let p1 = paste(&[src_a.clone()], &dest.path, "copy", &data).unwrap();
        assert_eq!(basename(&p1.results[0].to), "a.txt");
        let p2 = paste(&[src_a.clone()], &dest.path, "copy", &data).unwrap();
        assert_eq!(basename(&p2.results[0].to), "a copy.txt");
        // 目录粘贴进自身 → 报错
        fs::create_dir(work.join("Docs2/sub")).unwrap();
        let into_self = paste(&[work.join("Docs2").to_string_lossy().into_owned()], &work.join("Docs2/sub").to_string_lossy(), "copy", &data).unwrap_err();
        assert!(into_self.message.contains("into itself"), "{}", into_self.message);

        // cut paste + move-back
        let p3 = paste(&[src_a.clone()], &dest.path, "cut", &data).unwrap();
        assert!(!work.join("Docs2/a.txt").exists());
        let moved_to = p3.results[0].to.clone();
        assert_eq!(moved_to, work.join("Dest/a 2.txt").to_string_lossy());
        let mb = move_back(&[MoveBackPair { from: moved_to.clone(), to: src_a.clone() }], &data).unwrap();
        assert_eq!(mb.results.len(), 1);
        assert!(work.join("Docs2/a.txt").exists());
        assert!(!work.join("Dest/a 2.txt").exists());

        let _ = fs::remove_dir_all(&root);
    }
}
