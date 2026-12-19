//! finder-app：Tauri 应用装配、命令、状态、事件与窗口控制。
//!
//! Phase 0 只做最小窗口壳：加载现有 `public/`（dev 模式走 `http://127.0.0.1:4173` 的 Node 服务），
//! 提供一个 `ping` 命令用于确认 `window.__TAURI__.core.invoke` 通路。
//! Phase 1 起在此注册文件系统、搜索、回收站、标签等命令。

use finder_core::APP_NAME;

/// 最小连通性命令：确认前端 `window.__TAURI__.core.invoke("ping")` 可到达 Rust 侧。
#[tauri::command]
fn ping() -> String {
    format!("pong from {APP_NAME} ({})", finder_platform::platform_name())
}

/// 启动 Tauri 应用。
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![ping])
        .run(tauri::generate_context!("../../tauri.conf.json"))
        .expect("error while running Expl");
}