//! Expl 桌面入口：仅负责调用 `finder_app::run()`。

#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    finder_app::run();
}