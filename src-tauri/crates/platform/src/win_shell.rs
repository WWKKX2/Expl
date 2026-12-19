//! Windows 默认文件管理器接管（HKCU 注册表，用户级、可逆）。
//!
//! 通过当前用户 `HKCU\Software\Classes` 覆盖 Windows 资源管理器的“打开”动词：
//! - `Folder\shell\open\command`：所有文件夹（含虚拟文件夹/特殊路径）
//! - `Directory\shell\open\command`：文件系统文件夹
//! - `Drive\shell`（默认值设为 `open`）+ `Drive\shell\open\command`：磁盘根目录
//!
//! Windows 11 的 `Folder\shell\open\command` 在 HKLM 里带 `DelegateExecute` 委托，会绕过命令行；
//! 因此同时写入空的 `DelegateExecute` 覆盖它（实测空白值可让 Shell 走命令行）。
//!
//! 启用前把用户原有值备份到 `~/.macfinder/shell-override.json`，关闭时按备份逐项恢复
//! 并删除由我们创建的空键，避免破坏用户原有文件管理器或自定义关联。

use crate::ShellOverrideStatus;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use windows_sys::Win32::Foundation::{ERROR_FILE_NOT_FOUND, ERROR_SUCCESS};
use windows_sys::Win32::System::Registry::{
    RegCloseKey, RegCreateKeyExW, RegDeleteTreeW, RegDeleteValueW, RegOpenKeyExW,
    RegQueryValueExW, RegSetValueExW, HKEY, HKEY_CURRENT_USER, KEY_READ, KEY_WOW64_64KEY,
    KEY_WRITE, REG_OPTION_NON_VOLATILE, REG_SZ,
};

const STATE_FILE: &str = "shell-override.json";
const FOLDER_ROOT: &str = r"Software\Classes\Folder";
const FOLDER_SHELL: &str = r"Software\Classes\Folder\shell";
const FOLDER_OPEN: &str = r"Software\Classes\Folder\shell\open";
const FOLDER_CMD: &str = r"Software\Classes\Folder\shell\open\command";
const DIRECTORY_ROOT: &str = r"Software\Classes\Directory";
const DIRECTORY_SHELL: &str = r"Software\Classes\Directory\shell";
const DIRECTORY_OPEN: &str = r"Software\Classes\Directory\shell\open";
const DIRECTORY_CMD: &str = r"Software\Classes\Directory\shell\open\command";
const DRIVE_ROOT: &str = r"Software\Classes\Drive";
const DRIVE_SHELL: &str = r"Software\Classes\Drive\shell";
const DRIVE_OPEN: &str = r"Software\Classes\Drive\shell\open";
const DRIVE_CMD: &str = r"Software\Classes\Drive\shell\open\command";

#[derive(Debug, Clone, Serialize, Deserialize)]
struct RegVal {
    kind: u32,
    data: Vec<u8>,
}

fn default_true() -> bool { true }

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
struct OverrideBackup {
    // 祖先键是否原本存在：全部跟踪，关闭时能把由我们创建的空键整棵删干净。
    #[serde(default = "default_true")] folder_root_existed: bool,
    #[serde(default = "default_true")] folder_shell_existed: bool,
    #[serde(default = "default_true")] folder_open_existed: bool,
    folder_cmd_existed: bool,
    folder_default: Option<RegVal>,
    folder_delegate: Option<RegVal>,
    #[serde(default = "default_true")] directory_root_existed: bool,
    #[serde(default = "default_true")] directory_shell_existed: bool,
    #[serde(default = "default_true")] directory_open_existed: bool,
    directory_cmd_existed: bool,
    directory_default: Option<RegVal>,
    directory_delegate: Option<RegVal>,
    #[serde(default = "default_true")] drive_root_existed: bool,
    drive_shell_existed: bool,
    #[serde(default = "default_true")] drive_open_existed: bool,
    drive_shell_default: Option<RegVal>,
    drive_cmd_existed: bool,
    drive_default: Option<RegVal>,
    drive_delegate: Option<RegVal>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct OverrideState {
    enabled: bool,
    exe_path: String,
    backup: OverrideBackup,
}

struct KeyGuard(HKEY);
impl Drop for KeyGuard {
    fn drop(&mut self) {
        if !self.0.is_null() {
            unsafe { RegCloseKey(self.0) };
        }
    }
}

fn wide(s: &str) -> Vec<u16> {
    s.encode_utf16().chain(std::iter::once(0)).collect()
}

fn reg_err(op: &str, code: u32) -> String {
    format!("{op} failed (Windows error {code}).")
}

fn key_exists(path: &str) -> Result<bool, String> {
    let w = wide(path);
    let mut h: HKEY = std::ptr::null_mut();
    let rc = unsafe { RegOpenKeyExW(HKEY_CURRENT_USER, w.as_ptr(), 0, KEY_READ | KEY_WOW64_64KEY, &mut h) };
    if rc == ERROR_SUCCESS {
        let _g = KeyGuard(h);
        Ok(true)
    } else if rc == ERROR_FILE_NOT_FOUND {
        Ok(false)
    } else {
        Err(reg_err("Registry open", rc))
    }
}

fn open_key(path: &str, sam: u32) -> Result<Option<KeyGuard>, String> {
    let w = wide(path);
    let mut h: HKEY = std::ptr::null_mut();
    let rc = unsafe { RegOpenKeyExW(HKEY_CURRENT_USER, w.as_ptr(), 0, sam | KEY_WOW64_64KEY, &mut h) };
    if rc == ERROR_SUCCESS {
        Ok(Some(KeyGuard(h)))
    } else if rc == ERROR_FILE_NOT_FOUND {
        Ok(None)
    } else {
        Err(reg_err("Registry open", rc))
    }
}

fn query_value(path: &str, name: &str) -> Result<Option<RegVal>, String> {
    let Some(key) = open_key(path, KEY_READ)? else { return Ok(None); };
    let nw = wide(name);
    let mut kind: u32 = 0;
    let mut size: u32 = 0;
    let rc = unsafe {
        RegQueryValueExW(key.0, nw.as_ptr(), std::ptr::null(), &mut kind, std::ptr::null_mut(), &mut size)
    };
    if rc == ERROR_FILE_NOT_FOUND {
        return Ok(None);
    }
    if rc != ERROR_SUCCESS && rc != 234 /* ERROR_MORE_DATA */ {
        return Err(reg_err("Registry query", rc));
    }
    let mut data = vec![0u8; size as usize];
    let mut got = size;
    let rc2 = unsafe {
        RegQueryValueExW(key.0, nw.as_ptr(), std::ptr::null(), &mut kind, data.as_mut_ptr(), &mut got)
    };
    if rc2 == ERROR_FILE_NOT_FOUND {
        return Ok(None);
    }
    if rc2 != ERROR_SUCCESS {
        return Err(reg_err("Registry query", rc2));
    }
    data.truncate(got as usize);
    Ok(Some(RegVal { kind, data }))
}

fn set_value_raw(path: &str, name: &str, kind: u32, data: &[u8]) -> Result<(), String> {
    let w = wide(path);
    let mut h: HKEY = std::ptr::null_mut();
    let mut disp: u32 = 0;
    let rc = unsafe {
        RegCreateKeyExW(
            HKEY_CURRENT_USER,
            w.as_ptr(),
            0,
            std::ptr::null(),
            REG_OPTION_NON_VOLATILE,
            KEY_READ | KEY_WRITE | KEY_WOW64_64KEY,
            std::ptr::null(),
            &mut h,
            &mut disp,
        )
    };
    if rc != ERROR_SUCCESS {
        return Err(reg_err("Registry create", rc));
    }
    let key = KeyGuard(h);
    let nw = wide(name);
    let rc2 = unsafe { RegSetValueExW(key.0, nw.as_ptr(), 0, kind, data.as_ptr(), data.len() as u32) };
    if rc2 != ERROR_SUCCESS {
        return Err(reg_err("Registry write", rc2));
    }
    Ok(())
}

fn string_bytes(s: &str) -> Vec<u8> {
    let w = wide(s);
    let mut out = Vec::with_capacity(w.len() * 2);
    for unit in w {
        out.extend_from_slice(&unit.to_le_bytes());
    }
    out
}

fn set_string(path: &str, name: &str, value: &str) -> Result<(), String> {
    set_value_raw(path, name, REG_SZ, &string_bytes(value))
}

fn value_as_string(v: &RegVal) -> Option<String> {
    if v.kind != REG_SZ && v.kind != 2 /* REG_EXPAND_SZ */ {
        return None;
    }
    if v.data.len() % 2 != 0 {
        return None;
    }
    let mut units: Vec<u16> = v.data.chunks_exact(2).map(|c| u16::from_le_bytes([c[0], c[1]])).collect();
    while units.last() == Some(&0) {
        units.pop();
    }
    Some(String::from_utf16_lossy(&units))
}

fn get_string(path: &str, name: &str) -> Result<Option<String>, String> {
    Ok(query_value(path, name)?.and_then(|v| value_as_string(&v)))
}

fn delete_value(path: &str, name: &str) -> Result<(), String> {
    let Some(key) = open_key(path, KEY_WRITE)? else { return Ok(()); };
    let nw = wide(name);
    let rc = unsafe { RegDeleteValueW(key.0, nw.as_ptr()) };
    if rc == ERROR_SUCCESS || rc == ERROR_FILE_NOT_FOUND {
        Ok(())
    } else {
        Err(reg_err("Registry delete", rc))
    }
}

fn delete_tree(path: &str) -> Result<(), String> {
    let w = wide(path);
    let rc = unsafe { RegDeleteTreeW(HKEY_CURRENT_USER, w.as_ptr()) };
    if rc == ERROR_SUCCESS || rc == ERROR_FILE_NOT_FOUND {
        Ok(())
    } else {
        Err(reg_err("Registry cleanup", rc))
    }
}

fn restore_value(path: &str, name: &str, backup: &Option<RegVal>) -> Result<(), String> {
    match backup {
        Some(v) => set_value_raw(path, name, v.kind, &v.data),
        None => delete_value(path, name),
    }
}

fn current_exe_string() -> Result<String, String> {
    let p = std::env::current_exe().map_err(|e| format!("Can’t locate the Expl executable: {e}"))?;
    Ok(clean_exe_path(p))
}

fn clean_exe_path(p: PathBuf) -> String {
    let s = p.to_string_lossy().into_owned();
    if let Some(rest) = s.strip_prefix(r"\\?\") {
        rest.to_string()
    } else {
        s
    }
}

fn state_path(data_dir: &Path) -> PathBuf {
    data_dir.join(STATE_FILE)
}

fn load_state(data_dir: &Path) -> Option<OverrideState> {
    let text = fs::read_to_string(state_path(data_dir)).ok()?;
    serde_json::from_str::<OverrideState>(&text).ok()
}

fn save_state(data_dir: &Path, st: &OverrideState) -> Result<(), String> {
    fs::create_dir_all(data_dir).map_err(|e| format!("Can’t create settings folder: {e}"))?;
    let text = serde_json::to_string_pretty(st).map_err(|e| e.to_string())?;
    fs::write(state_path(data_dir), text).map_err(|e| format!("Can’t save shell override state: {e}"))
}

fn command_for(exe: &str) -> String {
    format!("\"{}\" \"%1\"", exe.replace('"', ""))
}

fn apply_registry(exe: &str) -> Result<(), String> {
    let cmd = command_for(exe);
    for path in [FOLDER_CMD, DIRECTORY_CMD] {
        set_string(path, "", &cmd)?;
        // 覆盖 HKLM 中 Explorer 的 DelegateExecute 委托；空字符串让 Shell 走命令行。
        set_string(path, "DelegateExecute", "")?;
    }
    set_string(DRIVE_SHELL, "", "open")?;
    set_string(DRIVE_CMD, "", &cmd)?;
    set_string(DRIVE_CMD, "DelegateExecute", "")?;
    Ok(())
}

fn capture_backup() -> Result<OverrideBackup, String> {
    Ok(OverrideBackup {
        folder_root_existed: key_exists(FOLDER_ROOT)?,
        folder_shell_existed: key_exists(FOLDER_SHELL)?,
        folder_open_existed: key_exists(FOLDER_OPEN)?,
        folder_cmd_existed: key_exists(FOLDER_CMD)?,
        folder_default: query_value(FOLDER_CMD, "")?,
        folder_delegate: query_value(FOLDER_CMD, "DelegateExecute")?,
        directory_root_existed: key_exists(DIRECTORY_ROOT)?,
        directory_shell_existed: key_exists(DIRECTORY_SHELL)?,
        directory_open_existed: key_exists(DIRECTORY_OPEN)?,
        directory_cmd_existed: key_exists(DIRECTORY_CMD)?,
        directory_default: query_value(DIRECTORY_CMD, "")?,
        directory_delegate: query_value(DIRECTORY_CMD, "DelegateExecute")?,
        drive_root_existed: key_exists(DRIVE_ROOT)?,
        drive_shell_existed: key_exists(DRIVE_SHELL)?,
        drive_open_existed: key_exists(DRIVE_OPEN)?,
        drive_shell_default: query_value(DRIVE_SHELL, "")?,
        drive_cmd_existed: key_exists(DRIVE_CMD)?,
        drive_default: query_value(DRIVE_CMD, "")?,
        drive_delegate: query_value(DRIVE_CMD, "DelegateExecute")?,
    })
}

fn restore_registry(b: &OverrideBackup) -> Result<(), String> {
    restore_value(FOLDER_CMD, "", &b.folder_default)?;
    restore_value(FOLDER_CMD, "DelegateExecute", &b.folder_delegate)?;
    restore_value(DIRECTORY_CMD, "", &b.directory_default)?;
    restore_value(DIRECTORY_CMD, "DelegateExecute", &b.directory_delegate)?;
    restore_value(DRIVE_SHELL, "", &b.drive_shell_default)?;
    restore_value(DRIVE_CMD, "", &b.drive_default)?;
    restore_value(DRIVE_CMD, "DelegateExecute", &b.drive_delegate)?;
    // 如果这些键原本不存在，逐层把由我们创建的空键整棵删掉（从最深开始）。
    if !b.folder_open_existed {
        let _ = delete_tree(FOLDER_OPEN);
    } else if !b.folder_cmd_existed {
        let _ = delete_tree(FOLDER_CMD);
    }
    if !b.folder_shell_existed {
        let _ = delete_tree(FOLDER_SHELL);
    }
    if !b.folder_root_existed {
        let _ = delete_tree(FOLDER_ROOT);
    }
    if !b.directory_open_existed {
        let _ = delete_tree(DIRECTORY_OPEN);
    } else if !b.directory_cmd_existed {
        let _ = delete_tree(DIRECTORY_CMD);
    }
    if !b.directory_shell_existed {
        let _ = delete_tree(DIRECTORY_SHELL);
    }
    if !b.directory_root_existed {
        let _ = delete_tree(DIRECTORY_ROOT);
    }
    if !b.drive_open_existed {
        let _ = delete_tree(DRIVE_OPEN);
    } else if !b.drive_cmd_existed {
        let _ = delete_tree(DRIVE_CMD);
    }
    if !b.drive_shell_existed {
        let _ = delete_tree(DRIVE_SHELL);
    }
    if !b.drive_root_existed {
        let _ = delete_tree(DRIVE_ROOT);
    }
    Ok(())
}

fn is_applied(exe: &str) -> Result<bool, String> {
    let cmd = command_for(exe);
    for path in [FOLDER_CMD, DIRECTORY_CMD] {
        if get_string(path, "")?.as_deref() != Some(cmd.as_str()) {
            return Ok(false);
        }
        if get_string(path, "DelegateExecute")?.as_deref() != Some("") {
            return Ok(false);
        }
    }
    if get_string(DRIVE_SHELL, "")?.as_deref() != Some("open") {
        return Ok(false);
    }
    if get_string(DRIVE_CMD, "")?.as_deref() != Some(cmd.as_str()) {
        return Ok(false);
    }
    if get_string(DRIVE_CMD, "DelegateExecute")?.as_deref() != Some("") {
        return Ok(false);
    }
    Ok(true)
}

fn status_obj(enabled: bool, exe: &str) -> ShellOverrideStatus {
    ShellOverrideStatus {
        supported: true,
        enabled,
        exe_path: Some(exe.to_string()),
        note: None,
    }
}

/// 查询接管状态；若已启用但 Expl 被移动/更新了位置，则自动把命令更新到当前 exe 并自愈。
pub fn shell_override_status(data_dir: &Path) -> Result<ShellOverrideStatus, String> {
    let exe = current_exe_string()?;
    if let Some(mut st) = load_state(data_dir) {
        if st.enabled {
            if !st.exe_path.eq_ignore_ascii_case(&exe) || !is_applied(&exe).unwrap_or(false) {
                apply_registry(&exe)?;
                st.exe_path = exe.clone();
                save_state(data_dir, &st)?;
            }
            let active = is_applied(&exe).unwrap_or(false);
            return Ok(status_obj(active, &exe));
        }
    }
    Ok(status_obj(false, &exe))
}

/// 启用或关闭“接管系统文件资源管理器”。启用时先备份用户原值，关闭时恢复。
pub fn set_shell_override(data_dir: &Path, enabled: bool) -> Result<ShellOverrideStatus, String> {
    let exe = current_exe_string()?;
    if enabled {
        let existing = load_state(data_dir).filter(|s| s.enabled);
        let backup = match existing {
            Some(st) => st.backup,
            None => capture_backup()?,
        };
        apply_registry(&exe)?;
        let st = OverrideState { enabled: true, exe_path: exe.clone(), backup };
        save_state(data_dir, &st)?;
        Ok(status_obj(is_applied(&exe).unwrap_or(false), &exe))
    } else {
        if let Some(st) = load_state(data_dir) {
            if st.enabled {
                restore_registry(&st.backup)?;
            }
        }
        let _ = fs::remove_file(state_path(data_dir));
        Ok(status_obj(false, &exe))
    }
}