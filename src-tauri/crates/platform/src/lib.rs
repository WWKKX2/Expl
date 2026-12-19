//! finder-platform：平台相关实现（Windows / Linux / macOS）。
//!
//! - Windows（`cfg(windows)`，见 `win.rs`）：KnownFolder 特殊文件夹、逻辑驱动器（类型/卷标/容量，
//!   `GetLogicalDrives` + `GetDriveTypeW` + `GetVolumeInformationW` + `GetDiskFreeSpaceExW`）、
//!   `explorer.exe` 打开/定位。
//! - Unix：`HOME` + 子目录候选、`statvfs` 容量、`xdg-open` / `open`。
//!
//! Linux 云主机上 Windows 分支只做 `cargo check --target x86_64-pc-windows-msvc` 类型检查，
//! 运行时行为需 Windows 真机复验。

use finder_core::model::{Drive, Favorite, SpecialFolders, SystemInfo};
use finder_core::pathutil::{basename, dirname, normalize_path, same_path};
use serde::Serialize;
use std::path::{Path, PathBuf};

#[cfg(windows)]
mod win;
#[cfg(windows)]
mod win_shell;

/// Windows 默认文件管理器接管状态（前端 Settings 页面展示用）。
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ShellOverrideStatus {
    pub supported: bool,
    pub enabled: bool,
    pub exe_path: Option<String>,
    pub note: Option<String>,
}

/// 查询当前用户的默认文件管理器接管状态（非 Windows 返回 supported=false）。
#[cfg(windows)]
pub fn shell_override_status(data_dir: &Path) -> Result<ShellOverrideStatus, String> {
    win_shell::shell_override_status(data_dir)
}

/// 启用/关闭接管系统文件资源管理器（Windows 用户级注册表，关闭时恢复原值）。
#[cfg(windows)]
pub fn set_shell_override(data_dir: &Path, enabled: bool) -> Result<ShellOverrideStatus, String> {
    win_shell::set_shell_override(data_dir, enabled)
}

#[cfg(not(windows))]
pub fn shell_override_status(_data_dir: &Path) -> Result<ShellOverrideStatus, String> {
    Ok(ShellOverrideStatus {
        supported: false,
        enabled: false,
        exe_path: None,
        note: Some("Replacing File Explorer is only available on Windows.".to_string()),
    })
}

#[cfg(not(windows))]
pub fn set_shell_override(_data_dir: &Path, _enabled: bool) -> Result<ShellOverrideStatus, String> {
    Err("Replacing File Explorer is only available on Windows.".to_string())
}

/// 当前编译目标的平台名（`linux` / `windows` / `macos` 等）。
pub fn platform_name() -> &'static str {
    std::env::consts::OS
}

/// 前端约定的 `platform` 字段（与 Node 的 `process.platform` 对齐：windows→win32、macos→darwin）。
pub fn js_platform() -> &'static str {
    match std::env::consts::OS {
        "windows" => "win32",
        "macos" => "darwin",
        other => other,
    }
}

/// 主目录：`HOME`（Unix）/ `USERPROFILE`（Windows），再退到 `HOMEDRIVE+HOMEPATH`。
pub fn home_dir() -> PathBuf {
    if cfg!(windows) {
        if let Ok(p) = std::env::var("USERPROFILE") {
            if !p.is_empty() {
                return PathBuf::from(p);
            }
        }
        let drive = std::env::var("HOMEDRIVE").unwrap_or_default();
        let path = std::env::var("HOMEPATH").unwrap_or_default();
        if !drive.is_empty() || !path.is_empty() {
            return PathBuf::from(format!("{drive}{path}"));
        }
    } else if let Ok(p) = std::env::var("HOME") {
        if !p.is_empty() {
            return PathBuf::from(p);
        }
    }
    std::env::current_dir().unwrap_or_else(|_| PathBuf::from("."))
}

/// 应用数据目录：`FINDER_DATA_DIR` 优先，否则 `~/.macfinder`（与 Web 版一致）。
pub fn data_dir() -> PathBuf {
    if let Ok(v) = std::env::var("FINDER_DATA_DIR") {
        if !v.trim().is_empty() {
            if let Ok(n) = normalize_path(&v) {
                return PathBuf::from(n);
            }
        }
    }
    home_dir().join(".macfinder")
}

/// 用户名。
pub fn username(home: &str) -> String {
    for key in ["USER", "USERNAME", "LOGNAME"] {
        if let Ok(v) = std::env::var(key) {
            if !v.trim().is_empty() {
                return v;
            }
        }
    }
    basename(home)
}

/// 主机名（读不到时回退 `localhost`）。
pub fn hostname() -> String {
    if cfg!(windows) {
        if let Ok(v) = std::env::var("COMPUTERNAME") {
            if !v.trim().is_empty() {
                return v;
            }
        }
    }
    if let Ok(v) = std::env::var("HOSTNAME") {
        if !v.trim().is_empty() {
            return v;
        }
    }
    if let Ok(s) = std::fs::read_to_string("/etc/hostname") {
        let s = s.trim();
        if !s.is_empty() {
            return s.to_string();
        }
    }
    "localhost".to_string()
}

/// 特殊文件夹的候选路径（按优先级排列，`pick_dir` 取第一个存在的目录）。
struct FolderCandidates {
    desktop: Vec<PathBuf>,
    documents: Vec<PathBuf>,
    downloads: Vec<PathBuf>,
    pictures: Vec<PathBuf>,
    music: Vec<PathBuf>,
    videos: Vec<PathBuf>,
    applications: Vec<PathBuf>,
}

#[cfg(windows)]
fn push_env_dir(out: &mut Vec<PathBuf>, vars: &[&str], suffix: Option<&str>) {
    for v in vars {
        if let Ok(p) = std::env::var(v) {
            if !p.trim().is_empty() {
                let mut pb = PathBuf::from(p);
                if let Some(s) = suffix {
                    pb.push(s);
                }
                out.push(pb);
            }
        }
    }
}

/// Windows：KnownFolder 优先（支持重定向），再回退到 `%USERPROFILE%\<子目录>` / `%APPDATA%` / `%ProgramData%`。
#[cfg(windows)]
fn folder_candidates(profile: &Path, _home: &Path) -> FolderCandidates {
    fn kf(v: Option<String>) -> Vec<PathBuf> {
        v.filter(|s| !s.trim().is_empty()).map(PathBuf::from).into_iter().collect()
    }
    let with_fallback = |known: Vec<PathBuf>, fallback: PathBuf| -> Vec<PathBuf> {
        let mut v = known;
        v.push(fallback);
        v
    };
    let mut apps = kf(win::known_programs());
    push_env_dir(&mut apps, &["APPDATA"], Some("Microsoft/Windows/Start Menu/Programs"));
    push_env_dir(&mut apps, &["ProgramData"], Some("Microsoft/Windows/Start Menu/Programs"));
    FolderCandidates {
        desktop: with_fallback(kf(win::known_desktop()), profile.join("Desktop")),
        documents: with_fallback(kf(win::known_documents()), profile.join("Documents")),
        downloads: with_fallback(kf(win::known_downloads()), profile.join("Downloads")),
        pictures: with_fallback(kf(win::known_pictures()), profile.join("Pictures")),
        music: with_fallback(kf(win::known_music()), profile.join("Music")),
        videos: with_fallback(kf(win::known_videos()), profile.join("Videos")),
        applications: apps,
    }
}

/// Unix（Linux / macOS）：`~/Desktop` 等约定目录；macOS 额外有 `~/Movies` 与 `/Applications`。
#[cfg(not(windows))]
fn folder_candidates(profile: &Path, home: &Path) -> FolderCandidates {
    if cfg!(target_os = "macos") {
        FolderCandidates {
            desktop: vec![profile.join("Desktop")],
            documents: vec![profile.join("Documents")],
            downloads: vec![profile.join("Downloads")],
            pictures: vec![profile.join("Pictures")],
            music: vec![profile.join("Music")],
            videos: vec![profile.join("Movies"), home.join("Movies"), profile.join("Videos")],
            applications: vec![PathBuf::from("/Applications")],
        }
    } else {
        FolderCandidates {
            desktop: vec![profile.join("Desktop")],
            documents: vec![profile.join("Documents")],
            downloads: vec![profile.join("Downloads")],
            pictures: vec![profile.join("Pictures")],
            music: vec![profile.join("Music")],
            videos: vec![profile.join("Videos"), home.join("Movies")],
            applications: vec![PathBuf::from("/usr/share/applications")],
        }
    }
}

fn pick_dir(candidates: &[PathBuf]) -> Option<String> {
    for c in candidates {
        if c.as_os_str().is_empty() {
            continue;
        }
        if let Ok(n) = normalize_path(&c.to_string_lossy()) {
            if Path::new(&n).is_dir() {
                return Some(n);
            }
        }
    }
    None
}

fn profile_dir(home: &Path) -> PathBuf {
    if cfg!(windows) {
        if let Ok(p) = std::env::var("USERPROFILE") {
            if !p.is_empty() {
                return PathBuf::from(p);
            }
        }
    }
    home.to_path_buf()
}

/// 采集系统信息（主目录、已知文件夹、收藏夹、磁盘；回收站计数由 app 层填充）。
pub fn system_info() -> SystemInfo {
    let home_pb = {
        let h = home_dir();
        let s = h.to_string_lossy().into_owned();
        PathBuf::from(normalize_path(&s).unwrap_or(s))
    };
    let home = home_pb.to_string_lossy().into_owned();
    let profile = profile_dir(&home_pb);
    let cands = folder_candidates(&profile, &home_pb);

    let sf = SpecialFolders {
        home: pick_dir(&[home_pb.clone()]),
        desktop: pick_dir(&cands.desktop),
        documents: pick_dir(&cands.documents),
        downloads: pick_dir(&cands.downloads),
        pictures: pick_dir(&cands.pictures),
        music: pick_dir(&cands.music),
        videos: pick_dir(&cands.videos),
        applications: pick_dir(&cands.applications),
    };

    let user = username(&home);
    let defs: [(&str, &str, &str, &str, &Option<String>); 8] = [
        ("applications", "Applications", "apps", "folder-applications", &sf.applications),
        ("desktop", "Desktop", "desktop", "folder-desktop", &sf.desktop),
        ("documents", "Documents", "documents", "folder-documents", &sf.documents),
        ("downloads", "Downloads", "downloads", "folder-downloads", &sf.downloads),
        ("home", &user, "home", "folder-home", &sf.home),
        ("pictures", "Pictures", "photos", "folder-pictures", &sf.pictures),
        ("music", "Music", "music", "folder-music", &sf.music),
        ("videos", "Videos", "videos", "folder-videos", &sf.videos),
    ];
    let mut favorites = Vec::new();
    for (key, label, glyph, icon, path) in defs {
        if let Some(p) = path {
            favorites.push(Favorite {
                key: key.to_string(),
                label: label.to_string(),
                glyph: glyph.to_string(),
                icon: icon.to_string(),
                path: p.clone(),
            });
        }
    }

    SystemInfo {
        platform: js_platform().to_string(),
        sep: std::path::MAIN_SEPARATOR.to_string(),
        home,
        username: user,
        hostname: hostname(),
        node: None,
        runtime: Some(format!("Tauri 2 · Rust ({})", platform_name())),
        favorites,
        special_folders: sf,
        drives: list_drives(),
        trash_count: 0,
    }
}

/* ------------------------------------------------------------------ */
/* 磁盘容量 / 卷                                                        */
/* ------------------------------------------------------------------ */

/// 某路径所在卷的 (可用字节, 总字节)，失败返回 (0, 0)。
#[cfg(windows)]
pub fn disk_usage(path: &str) -> (u64, u64) {
    win::disk_usage(path)
}

#[cfg(unix)]
fn statvfs_usage(path: &str) -> (u64, u64) {
    use std::ffi::CString;
    match CString::new(path) {
        Ok(c) => {
            let mut st: libc::statvfs = unsafe { std::mem::zeroed() };
            let rc = unsafe { libc::statvfs(c.as_ptr(), &mut st) };
            if rc == 0 {
                let bsize = if st.f_frsize > 0 {
                    st.f_frsize as u64
                } else {
                    st.f_bsize as u64
                };
                return (st.f_bavail as u64 * bsize, st.f_blocks as u64 * bsize);
            }
            (0, 0)
        }
        Err(_) => (0, 0),
    }
}

/// 某路径所在卷的 (可用字节, 总字节)，失败返回 (0, 0)。
#[cfg(not(windows))]
pub fn disk_usage(path: &str) -> (u64, u64) {
    statvfs_usage(path)
}

/// 驱动器显示名（与 server.js `driveName` 一致）：C: → "Macintosh HD"；有卷标 → "卷标 (X:)"；否则 "Local Disk (X:)"。
#[cfg_attr(not(windows), allow(dead_code))]
fn drive_name(id: &str, volume_name: &str) -> String {
    if id.eq_ignore_ascii_case("C:") {
        return "Macintosh HD".to_string();
    }
    let clean = volume_name.trim();
    if clean.is_empty() {
        format!("Local Disk ({})", id.to_uppercase())
    } else {
        format!("{clean} ({})", id.to_uppercase())
    }
}

#[cfg(windows)]
fn list_drives() -> Vec<Drive> {
    win::logical_drives()
        .into_iter()
        .map(|d| {
            let is_system = d.id.eq_ignore_ascii_case("C:");
            Drive {
                name: drive_name(&d.id, &d.volume_name),
                id: d.id,
                path: d.path,
                volume_name: d.volume_name,
                is_system,
                free: d.free,
                total: d.total,
                drive_type: d.drive_type,
            }
        })
        .collect()
}

#[cfg(not(windows))]
fn list_drives() -> Vec<Drive> {
    let mut drives = Vec::new();
    let (free, total) = disk_usage("/");
    let name = if cfg!(target_os = "macos") {
        "Macintosh HD"
    } else {
        "Computer"
    };
    drives.push(Drive {
        id: "/".to_string(),
        path: "/".to_string(),
        name: name.to_string(),
        volume_name: String::new(),
        is_system: true,
        free,
        total,
        drive_type: 3,
    });
    if cfg!(target_os = "macos") {
        if let Ok(rd) = std::fs::read_dir("/Volumes") {
            let mut extra: Vec<Drive> = Vec::new();
            for e in rd.flatten() {
                let p = e.path();
                let ps = p.to_string_lossy().into_owned();
                if ps == "/" {
                    continue;
                }
                let (f, t) = disk_usage(&ps);
                let label = e.file_name().to_string_lossy().into_owned();
                extra.push(Drive {
                    id: ps.clone(),
                    path: ps,
                    name: label.clone(),
                    volume_name: label,
                    is_system: false,
                    free: f,
                    total: t,
                    drive_type: 2,
                });
            }
            extra.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
            drives.extend(extra);
        }
    }
    drives
}

/* ------------------------------------------------------------------ */
/* Shell：默认程序打开 / 在文件管理器中定位                              */
/* ------------------------------------------------------------------ */

fn spawn_detached(program: &str, args: &[&str]) -> Result<(), String> {
    use std::process::{Command, Stdio};
    let mut cmd = Command::new(program);
    cmd.args(args)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        // CREATE_NEW_PROCESS_GROUP | DETACHED_PROCESS：与父进程解耦
        cmd.creation_flags(0x0000_0200 | 0x0000_0008);
    }
    cmd.spawn().map(|_| ()).map_err(|e| e.to_string())
}

/// 用系统默认程序打开（Windows: `explorer.exe <path>`；macOS: `open`；Linux: `xdg-open`）。
pub fn open_with_default(path: &str) -> Result<(), String> {
    if !Path::new(path).exists() {
        return Err("The item can’t be found.".to_string());
    }
    if cfg!(windows) {
        spawn_detached("explorer.exe", &[path])
    } else if cfg!(target_os = "macos") {
        spawn_detached("open", &[path])
    } else {
        spawn_detached("xdg-open", &[path])
    }
}

/// 在系统文件管理器中定位：Windows `explorer.exe /select,<path>`；macOS `open -R`；Linux 打开父目录。
/// Windows `explorer.exe` 的定位参数：`/select,<路径>`。
/// 整段作为**单个**参数传给 `Command`（Rust 对含空格参数自动加引号，路径里的空格 / 中文 / `&`
/// 原样保留、不经 cmd.exe 解析，因此 `&` 不会被当作命令分隔符）。
#[cfg_attr(not(windows), allow(dead_code))]
fn explorer_select_arg(target: &str) -> String {
    format!("/select,{target}")
}

pub fn reveal_in_os(path: &str) -> Result<(), String> {
    let target = if Path::new(path).exists() {
        path.to_string()
    } else {
        let dir = dirname(path);
        if dir.is_empty() {
            path.to_string()
        } else {
            dir
        }
    };
    if cfg!(windows) {
        spawn_detached("explorer.exe", &[&explorer_select_arg(&target)])
    } else if cfg!(target_os = "macos") {
        spawn_detached("open", &["-R", &target])
    } else {
        let dir = dirname(&target);
        let open = if dir.is_empty() {
            "/".to_string()
        } else {
            dir
        };
        spawn_detached("xdg-open", &[&open])
    }
}

#[allow(dead_code)]
pub fn drive_matches(d: &Drive, dir: &str) -> bool {
    same_path(&d.path, dir)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn system_info_basics() {
        let info = system_info();
        assert_eq!(info.sep, std::path::MAIN_SEPARATOR.to_string());
        assert!(!info.home.is_empty());
        assert!(!info.username.is_empty());
        assert!(!info.drives.is_empty());
        assert!(info.special_folders.home.is_some());
        assert!(info.runtime.is_some());
        assert_eq!(info.platform, js_platform());
    }

    #[test]
    fn drive_name_rules() {
        assert_eq!(drive_name("C:", ""), "Macintosh HD");
        assert_eq!(drive_name("D:", ""), "Local Disk (D:)");
        assert_eq!(drive_name("e:", "  Data  "), "Data (E:)");
    }

    #[test]
    fn explorer_select_arg_keeps_spaces_cjk_ampersand() {
        let p = "C:\\Users\\张 三 & 李四\\My Files\\a&b.txt";
        let arg = explorer_select_arg(p);
        assert_eq!(arg, format!("/select,{p}"));
        assert!(arg.starts_with("/select,"));
        assert!(arg.contains("张 三 & 李四"));
        assert!(!arg.contains('"'));
        let d = explorer_select_arg("D:\\a b\\c d");
        assert_eq!(d, "/select,D:\\a b\\c d");
    }

    #[test]
    fn disk_usage_root_positive() {
        #[cfg(unix)]
        {
            let (free, total) = disk_usage("/");
            assert!(total > 0, "total={total}");
            assert!(free <= total);
        }
        #[cfg(windows)]
        {
            let (_free, total) = disk_usage("C:\\");
            assert!(total > 0, "total={total}");
        }
    }
}