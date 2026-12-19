//! finder-platform：平台相关实现（Windows / Linux / macOS）。
//!
//! Phase 1：已知文件夹、主目录、主机名、磁盘卷与容量、默认程序打开 / 文件管理器定位。
//! Phase 2 起在 Windows 上替换为更强的实现（KnownFolder、卷标、Shell 等），接口不变。

use finder_core::model::{Drive, Favorite, SpecialFolders, SystemInfo};
use finder_core::pathutil::{basename, dirname, normalize_path, same_path};
use std::path::{Path, PathBuf};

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

    let (videos_sub, mut app_candidates): (&str, Vec<PathBuf>) = if cfg!(target_os = "macos") {
        ("Movies", vec![PathBuf::from("/Applications")])
    } else if cfg!(windows) {
        let appdata = std::env::var("APPDATA").unwrap_or_default();
        let mut v = Vec::new();
        if !appdata.is_empty() {
            v.push(PathBuf::from(&appdata).join("Microsoft/Windows/Start Menu/Programs"));
        }
        ("Videos", v)
    } else {
        ("Videos", vec![PathBuf::from("/usr/share/applications")])
    };
    if !cfg!(target_os = "macos") {
        app_candidates.push(PathBuf::from("/usr/share/applications"));
    }

    let sf = SpecialFolders {
        home: pick_dir(&[home_pb.clone()]),
        desktop: pick_dir(&[profile.join("Desktop")]),
        documents: pick_dir(&[profile.join("Documents")]),
        downloads: pick_dir(&[profile.join("Downloads")]),
        pictures: pick_dir(&[profile.join("Pictures")]),
        music: pick_dir(&[profile.join("Music")]),
        videos: pick_dir(&[profile.join(videos_sub), home_pb.join("Movies")]),
        applications: pick_dir(&app_candidates),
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
/* 磁盘容量                                                            */
/* ------------------------------------------------------------------ */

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

#[cfg(windows)]
mod win {
    #[link(name = "kernel32")]
    extern "system" {
        pub fn GetDiskFreeSpaceExW(
            lp_directory_name: *const u16,
            lp_free_bytes_available_to_caller: *mut u64,
            lp_total_number_of_bytes: *mut u64,
            lp_total_number_of_free_bytes: *mut u64,
        ) -> i32;
    }
}

#[cfg(windows)]
fn statvfs_usage(path: &str) -> (u64, u64) {
    let wide: Vec<u16> = path.encode_utf16().chain(std::iter::once(0)).collect();
    let mut free = 0u64;
    let mut total = 0u64;
    let mut total_free = 0u64;
    let ok = unsafe {
        win::GetDiskFreeSpaceExW(wide.as_ptr(), &mut free, &mut total, &mut total_free)
    };
    if ok != 0 {
        (free, total)
    } else {
        (0, 0)
    }
}

#[cfg(not(any(unix, windows)))]
fn statvfs_usage(_path: &str) -> (u64, u64) {
    (0, 0)
}

/// 某路径所在卷的 (可用字节, 总字节)，失败返回 (0, 0)。
pub fn disk_usage(path: &str) -> (u64, u64) {
    statvfs_usage(path)
}

fn list_drives() -> Vec<Drive> {
    let mut drives = Vec::new();
    if cfg!(windows) {
        for letter in b'A'..=b'Z' {
            let id = format!("{}:", letter as char);
            let root = format!("{id}\\");
            if !Path::new(&root).exists() {
                continue;
            }
            let (free, total) = disk_usage(&root);
            let is_system = letter == b'C';
            let name = if is_system {
                "Macintosh HD".to_string()
            } else {
                format!("Local Disk ({id})")
            };
            drives.push(Drive {
                id,
                path: root,
                name,
                volume_name: String::new(),
                is_system,
                free,
                total,
                drive_type: 3,
            });
        }
    } else {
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
        spawn_detached("explorer.exe", &[&format!("/select,{target}")])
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
    fn disk_usage_root_positive() {
        let (free, total) = disk_usage("/");
        assert!(total > 0, "total={total}");
        assert!(free <= total);
    }
}