//! 根二进制 `expl` 是最终链接发生的地方：Windows 的图标 / 版本信息 / manifest 资源
//! 由 `tauri-build` 的 build script 以 `cargo:rustc-link-arg-bins` 注入，Cargo 只把它
//! 作用于**同一 package** 的 bin，不会跨 package 传给依赖中的 bin。
//! 因此 `crates/app`（`generate_context!` 所在 crate）之外，根 package 也必须跑一次
//! `tauri-build`，否则 release 出来的 `expl.exe` 会缺少 `.rsrc`（无图标、无版本资源）。

fn main() {
    let manifest_dir = std::path::PathBuf::from(std::env::var("CARGO_MANIFEST_DIR").unwrap());
    let config = manifest_dir.join("tauri.conf.json");
    let attributes = tauri_build::Attributes::new().config_path(config);
    tauri_build::try_build(attributes).expect("failed to run tauri-build for root binary");
}