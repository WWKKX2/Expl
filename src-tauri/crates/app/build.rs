//! tauri-build 必须在与 `tauri::generate_context!` 相同的 crate 中运行（ACL 等产物写入同一 OUT_DIR）。
//! 配置文件位于仓库约定的 `src-tauri/tauri.conf.json`，因此显式指定绝对路径。
//!
//! 注意：tauri-build 用 **进程当前目录** 解析 `./capabilities/**/*` 与 `gen/schemas`，
//! 而 cargo 运行 build script 时 cwd 是本包目录（`crates/app`）。
//! 不切目录的话 capability 会被静默忽略（`gen/schemas/capabilities.json` 为 `{}`），
//! 运行时所有 `plugin:window|*` 调用都会报 not allowed。所以先切到 `src-tauri/`。

use std::path::PathBuf;

fn main() {
    let manifest_dir = PathBuf::from(std::env::var("CARGO_MANIFEST_DIR").unwrap());
    let tauri_dir = manifest_dir
        .join("../..")
        .canonicalize()
        .expect("locate src-tauri directory");
    std::env::set_current_dir(&tauri_dir).expect("chdir into src-tauri");

    let config = tauri_dir.join("tauri.conf.json");
    let attributes = tauri_build::Attributes::new().config_path(config);
    tauri_build::try_build(attributes).expect("failed to run tauri-build");
}