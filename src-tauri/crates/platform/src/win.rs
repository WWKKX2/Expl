//! Windows 专属实现（windows-sys，仅在 `cfg(windows)` 下编译）。
//!
//! - KnownFolder（`SHGetKnownFolderPath`）：桌面 / 文档 / 下载 / 图片 / 音乐 / 视频 / 程序 的
//!   真实位置（支持 OneDrive 等重定向）；失败时由调用方回退到 `%USERPROFILE%\<子目录>`。
//! - 逻辑驱动器（`GetLogicalDrives` + `GetDriveTypeW` + `GetVolumeInformationW` +
//!   `GetDiskFreeSpaceExW`）：与 `server.js` 的 `Win32_LogicalDisk` 过滤一致，只列
//!   可移动(2) / 固定(3) / 网络(4) 三类；`drive_type` 保留 Win32 DriveType 数值。
//!
//! 注意：本文件在 Linux 云主机上只通过 `cargo check --target x86_64-pc-windows-msvc` 做了类型检查，
//! 运行时行为需在 Windows 真机复验（见 docs/phase2-report.md）。

use windows_sys::Win32::Storage::FileSystem::{
    GetDiskFreeSpaceExW, GetDriveTypeW, GetLogicalDrives, GetVolumeInformationW,
};
use windows_sys::Win32::System::Com::CoTaskMemFree;
use windows_sys::Win32::UI::Shell::{
    SHGetKnownFolderPath, FOLDERID_Desktop, FOLDERID_Documents, FOLDERID_Downloads,
    FOLDERID_Music, FOLDERID_Pictures, FOLDERID_Programs, FOLDERID_Videos, KF_FLAG_DEFAULT,
};

fn wide(s: &str) -> Vec<u16> {
    s.encode_utf16().chain(std::iter::once(0)).collect()
}

fn from_wide(buf: &[u16]) -> String {
    let len = buf.iter().position(|&c| c == 0).unwrap_or(buf.len());
    String::from_utf16_lossy(&buf[..len])
}

/// `SHGetKnownFolderPath(FOLDERID, KF_FLAG_DEFAULT, null)` → 宽字符串 → `String`。
/// 失败返回 `None`（调用方回退）。
pub fn known_folder(id: &windows_sys::core::GUID) -> Option<String> {
    let mut ptr: windows_sys::core::PWSTR = std::ptr::null_mut();
    let hr = unsafe { SHGetKnownFolderPath(id, KF_FLAG_DEFAULT as u32, std::ptr::null_mut(), &mut ptr) };
    if hr < 0 || ptr.is_null() {
        return None;
    }
    // SAFETY: 成功时 ppszpath 指向 CoTaskMemAlloc 分配的 NUL 结尾宽字符串，必须用 CoTaskMemFree 释放。
    let s = unsafe {
        let mut len = 0usize;
        while *ptr.add(len) != 0 {
            len += 1;
        }
        let s = String::from_utf16_lossy(std::slice::from_raw_parts(ptr, len));
        CoTaskMemFree(ptr as *const core::ffi::c_void);
        s
    };
    if s.is_empty() { None } else { Some(s) }
}

pub fn known_desktop() -> Option<String> {
    known_folder(&FOLDERID_Desktop)
}
pub fn known_documents() -> Option<String> {
    known_folder(&FOLDERID_Documents)
}
pub fn known_downloads() -> Option<String> {
    known_folder(&FOLDERID_Downloads)
}
pub fn known_pictures() -> Option<String> {
    known_folder(&FOLDERID_Pictures)
}
pub fn known_music() -> Option<String> {
    known_folder(&FOLDERID_Music)
}
pub fn known_videos() -> Option<String> {
    known_folder(&FOLDERID_Videos)
}
pub fn known_programs() -> Option<String> {
    known_folder(&FOLDERID_Programs)
}

/// 某路径所在卷的 (可用字节, 总字节)；失败 (0, 0)。
pub fn disk_usage(path: &str) -> (u64, u64) {
    let w = wide(path);
    let mut free_to_caller = 0u64;
    let mut total = 0u64;
    let mut total_free = 0u64;
    let ok = unsafe { GetDiskFreeSpaceExW(w.as_ptr(), &mut free_to_caller, &mut total, &mut total_free) };
    if ok != 0 {
        (free_to_caller, total)
    } else {
        (0, 0)
    }
}

/// 一条逻辑驱动器的原始信息（`volume_name` 为卷标，可能为空）。
#[derive(Debug, Clone)]
pub struct WinDrive {
    pub id: String,       // 例如 "C:"
    pub path: String,     // 例如 "C:\\"
    pub volume_name: String,
    pub drive_type: u32,  // 2 可移动 / 3 固定 / 4 网络（与 Win32 GetDriveTypeW 一致）
    pub free: u64,
    pub total: u64,
}

/// 枚举逻辑驱动器（过滤规则与 server.js `Where-Object { $_.DriveType -in 2,3,4 }` 一致）。
pub fn logical_drives() -> Vec<WinDrive> {
    let mask = unsafe { GetLogicalDrives() };
    let mut out = Vec::new();
    for i in 0..26u8 {
        if mask & (1u32 << i) == 0 {
            continue;
        }
        let id = format!("{}:", (b'A' + i) as char);
        let root = format!("{id}\\");
        let root_w = wide(&root);
        let dtype = unsafe { GetDriveTypeW(root_w.as_ptr()) };
        if !(2..=4).contains(&dtype) {
            continue; // 跳过 CD-ROM(5)/RAM(6)/未知(0)/无根目录(1)
        }
        let mut vol = [0u16; 261];
        let got_vol = unsafe {
            GetVolumeInformationW(
                root_w.as_ptr(),
                vol.as_mut_ptr(),
                vol.len() as u32,
                std::ptr::null_mut(),
                std::ptr::null_mut(),
                std::ptr::null_mut(),
                std::ptr::null_mut(),
                0,
            )
        };
        let volume_name = if got_vol != 0 {
            from_wide(&vol).trim().to_string()
        } else {
            String::new()
        };
        let (free, total) = disk_usage(&root);
        out.push(WinDrive {
            id,
            path: root,
            volume_name,
            drive_type: dtype,
            free,
            total,
        });
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    /// 仅在 Windows 上可运行：至少有一个固定盘且容量 > 0。
    #[test]
    fn drives_enumerated() {
        let drives = logical_drives();
        assert!(!drives.is_empty());
        assert!(drives.iter().any(|d| d.id == "C:" && d.total > 0));
        assert!(drives.iter().all(|d| (2..=4).contains(&d.drive_type)));
    }

    #[test]
    fn known_folders_resolvable() {
        let p = known_desktop().or_else(known_documents).or_else(known_programs);
        assert!(p.is_some(), "至少一个 KnownFolder 应能解析");
    }
}