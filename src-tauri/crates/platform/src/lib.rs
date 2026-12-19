//! finder-platform：平台相关实现（Windows / Linux）。
//!
//! Phase 0 仅建立 crate 边界与最小查询；Phase 2 起在此实现已知文件夹、磁盘卷、
//! 回收站、Shell（打开/定位）、DWM 与文件监听。

/// 当前编译目标的平台名（`linux` / `windows` / `macos` 等）。
pub fn platform_name() -> &'static str {
    std::env::consts::OS
}