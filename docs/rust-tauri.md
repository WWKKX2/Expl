# Rust 适配性评估与 Tauri 2 落地方案

本文回答三个问题：这个仿 Finder 文件管理器适不适合用 Rust 写、为什么；如果选 Rust，需要什么开发环境与依赖；以及大致会占多少资源。文中所有版本号与命令均以 2026 年 12 月编写时的稳定版为准，实际落地时请以 `cargo add` / 官方文档为准。

## 1. 结论

**适合用 Rust 写“桌面外壳 + 文件系统内核”，不适合用纯 Rust 从零手绘全部 UI 来追求 Finder 的像素级还原。推荐路线是 Tauri 2：前端继续使用本仓库的 `public/`（HTML/CSS/SVG/JS），后端用 Rust 实现文件系统、搜索、回收站、标签与系统集成。**

原因可以压缩成一句话：Finder 类产品的 80% 工作量在界面与交互细节，20% 在文件系统；HTML/CSS 做前者效率最高，Rust 做后者性能与资源占用最好，Tauri 正好把两者接起来。

| 关注点 | 纯 Rust GUI（egui / iced / Slint / GPUI） | Rust + Tauri 2（推荐） | 当前 Node + Web |
| --- | --- | --- | --- |
| Finder 视觉还原度 | 低：毛玻璃、交通灯、Dock 放大、字体与阴影大多要自绘 | 高：现有 CSS/SVG 原样复用 | 高（已实现） |
| UI 迭代效率 | 低到中：改一处要重新编译，预览链路长 | 中到高：前端改动仍可热刷新 | 最高：刷新页面即可 |
| 大目录 / 递归搜索性能 | 最高 | 高：Rust 侧并行枚举、解码、复制 | 中高：常规目录足够，上万项受 DOM 限制 |
| 空闲内存（估算） | 25–80 MB | 70–140 MB（主要是 WebView 进程） | 300–450 MB（Node + 浏览器） |
| 冷启动（估算 / 实测） | 约 0.2–0.6 s | 约 0.4–1.2 s | 本机实测约 1.9 s 就绪（含首次系统信息查询） |
| 分发体积（估算） | 10–25 MB 单文件 | 3–10 MB 安装包（依赖系统 WebView2） | 需要 Node 运行时 + 浏览器 |
| 跨平台一致性 | 中 | 中高（WebView2 / WKWebView / WebKitGTK 有差异） | 高（同一浏览器内核） |
| 复用现有代码 | 无 | 高（前端全部复用，替换传输层） | — |
| 综合建议 | 仅当“必须零 WebView、单二进制”时考虑 | **产品化推荐** | 原型 / 评审 / 轻量使用合适 |

## 2. 分维度分析

### 2.1 性能：Rust 强在哪里，弱在哪里

Rust 的优势是真实存在的，但要用在对的地方：

- **目录枚举与元数据**：Rust 直接调用系统调用，无 GC、无 JIT 预热；`std::fs::read_dir` + `DirEntry::metadata` 在 Windows 上比逐项 `stat` 的跨进程调用快得多。Node 的 `fs.promises` 走 libuv 线程池，单目录几千项时同样很快（本项目在本机主目录实测 `/api/list` 约 3 ms），差距要到上万项、深层递归或同时读取大量元数据时才明显。
- **递归搜索**：Rust 可以用 `walkdir` / `jwalk` + `rayon` 做并行遍历、按扩展名/大小/时间过滤、边遍历边返回；当前 Node 版本为了不卡死设置了 3.5 秒、9,000 项、深度 9、200 条结果的上限。若产品要求“全盘秒级搜索”，Rust 后端 + 增量索引（如 SQLite FTS / tantivy）是更合适的形态。
- **复制、哈希、图片解码与缩略图**：`image` crate 解码 JPEG/PNG/WebP 生成缩略图，Rust 侧多线程处理不会阻塞 UI；Node 侧要么阻塞事件循环，要么另起 worker，内存峰值也更高。
- **内存与启动**：Rust 后端常驻通常只有个位数到十几 MB；Tauri 的主要内存来自 WebView 进程，而不是 Rust 本身。纯 Rust GUI 没有浏览器内核，内存和启动最有优势。
- **真正的瓶颈常在渲染**：当前图标/列表视图一次渲染全部 DOM 节点，上万项时浏览器布局与绘制会先变慢。换 Rust 后端并不会自动解决这个问题；需要虚拟列表（只渲染可视区域）或原生控件。Tauri 方案下建议：Rust 负责“取数据 + 分页/分块”，前端负责“虚拟滚动渲染”。

结论：**Rust 值得用在文件系统内核与重计算任务上；但不要指望换语言就能让像素级 Web UI 更快，渲染层要单独优化。**

### 2.2 开发效率：为什么 UI 不推荐纯 Rust 手绘

- **视觉细节成本**：Finder 的质感来自半透明毛玻璃、多层阴影、0.5px 边框、圆角、交通灯悬停符号、Dock 放大与相邻图标联动、图标网格、暗色主题、弹层动画。这些在 CSS 里是声明式的，在本项目里已经全部实现（约 2,500 行 CSS + 约 500 行 SVG 图标）。用 `egui` 需要自己处理布局、字体回退、命中测试、文本省略、拖拽阈值、动画；`iced` 需要维护消息与状态树；`Slint` 表达力好一些，但复杂自定义控件仍要写原生代码；`GPUI` 性能好但生态和跨平台成熟度仍在演进。
- **输入与可访问性**：行内重命名、输入法候选框、剪贴板、右键菜单、键盘焦点、`aria-*`、屏幕阅读器、拖拽文件到窗口——Web 平台免费提供，纯 Rust GUI 大多要逐项补齐。
- **迭代速度**：改 CSS 后刷新即可看到结果；Rust GUI 每次改布局都要重新编译，Tauri 的 Rust 侧改动也需要编译，但前端改动仍然即时。Tauri 把“慢”的部分限制在文件系统命令里，是更务实的折中。
- **团队与生态**：前端开发者可以直接维护界面；Rust 侧只需维护一组职责清晰的命令（列目录、搜索、复制、回收站、标签、打开/定位），边界明确，测试也好写。

### 2.3 跨平台与系统集成

- **Windows**：WebView2 在 Win11 自带、Win10 需装 Evergreen Runtime；Tauri 安装包默认引导安装 WebView2，或选择离线捆绑（体积增加约 100–130 MB）。原生交通灯不存在，需要用 `decorations: false` 自绘红黄绿按钮；毛玻璃可用 CSS `backdrop-filter`（WebView2 支持）。
- **macOS**：WKWebView 自带，`backdrop-filter` 支持良好；推荐 `titleBarStyle: "Overlay"` + `hiddenTitle: true` 保留系统原生交通灯，避免自绘按钮与系统行为不一致；签名与公证需要 Apple Developer 账号。
- **Linux**：WebKitGTK 4.1 是主要差异来源（字体渲染、部分 CSS 特性、视频解码）；需要额外安装 GTK3 / WebKitGTK 开发包，打包 AppImage/deb 前要在目标发行版实测。
- **当前 Web 版本**：同一浏览器内核下表现最一致，但必须带 Node 运行时，且浏览器地址栏、标签页会削弱“桌面应用”感。

### 2.4 什么时候该选纯 Rust GUI

满足以下任意两条时，纯 Rust GUI 更合理：

1. 安装包必须单文件、不能依赖系统 WebView；
2. 目标机器内存非常紧张（< 2 GB 可用），或需要嵌入到无浏览器的环境；
3. 需要极致的启动速度、原生绘制或 GPU 加速的大列表；
4. 团队以 Rust 为主，愿意为 UI 细节投入额外时间。

否则，Tauri 2 的投入产出比更高。

## 3. 推荐架构：Tauri 2 + 复用现有前端

### 3.1 目录结构

```text
finder-tauri/
├─ public/                     # 直接复制本仓库 public/，HTML/CSS/SVG 不变
├─ src-tauri/
│  ├─ Cargo.toml
│  ├─ build.rs                 # fn main() { tauri_build::build() }
│  ├─ tauri.conf.json
│  ├─ capabilities/
│  │  └─ default.json          # 窗口与插件权限
│  ├─ icons/                   # 32x32.png / 128x128.png / icon.ico / icon.icns
│  └─ src/
│     ├─ main.rs               # 入口：调用 finder_lib::run()
│     ├─ lib.rs                # 注册插件与 invoke_handler
│     ├─ model.rs              # DTO：ItemDto / DirListing / TrashEntry ...
│     ├─ fs_ops.rs             # list_dir / mkdir / rename / duplicate / paste
│     ├─ search.rs             # walkdir + 过滤 + 上限
│     ├─ trash.rs              # 应用托管回收站与索引
│     ├─ tags.rs               # tags.json 读写
│     └─ system.rs             # 系统信息、磁盘、打开/定位、窗口
└─ package.json                # 仅 @tauri-apps/api、@tauri-apps/cli 等前端包
```

### 3.2 前端适配层

现有前端只在 `public/js/app.js` 的 `api()` 函数里使用 `/api/*`。Tauri 版新增一个传输层，把同样的路径映射到 `invoke`，其余 UI 代码不动：

```js
// public/js/transport.js（迁移时新增）
import { invoke } from '@tauri-apps/api/core';

const ROUTES = {
  '/api/info': 'system_info',
  '/api/list': 'list_dir',
  '/api/item': 'describe_item',
  '/api/search': 'search_files',
  '/api/mkdir': 'create_folder',
  '/api/rename': 'rename_item',
  '/api/duplicate': 'duplicate_items',
  '/api/paste': 'paste_items',
  '/api/trash/empty': 'empty_trash',
  '/api/tags': 'tags_dispatch',
  // 其余路由按第 3.3 节映射
};

export async function api(path, { method = 'GET', body } = {}) {
  // 浏览器开发模式：仍走 server.js，方便继续用热刷新调试 UI
  if (!window.__TAURI_INTERNALS__) {
    const headers = { 'X-Finder-Client': '1' };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const res = await fetch(path, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || `Error ${res.status}`);
    return data;
  }

  const [route, query = ''] = path.split('?');
  const cmd = ROUTES[route];
  if (!cmd) throw new Error(`No Tauri command for ${route}`);
  const params = Object.fromEntries(new URLSearchParams(query));
  return invoke(cmd, { ...params, body });
}
```

注意：Tauri 2 默认把 Rust 侧的 `snake_case` 参数名映射为前端的 `camelCase`（例如 Rust `dest_dir` 对应 JS `destDir`）。如果前端参数名不一致，在命令上加 `#[tauri::command(rename_all = "snake_case")]` 或在前端显式转换。

图片缩略图与 `/api/raw` 有两类做法：

1. 开启 Tauri `assetProtocol`，前端用 `convertFileSrc(path)` 生成 `asset://` 地址；
2. 提供 `read_file_data_url(path, max_bytes)` 命令，把缩略图/文本以内联 data URL 或字节数组返回。

方案 1 更适合大图与视频流式读取；方案 2 更可控、无需放开全盘 asset scope。

### 3.3 命令映射

| 现有 API | Tauri command | 备注 |
| --- | --- | --- |
| `GET /api/info` | `system_info` | 平台、主目录、收藏夹、磁盘列表（可用 `sysinfo` 或平台 API） |
| `GET /api/list` | `list_dir` | 返回与现有 `listing` 相同结构的 JSON |
| `GET /api/item` | `describe_item` | 可选 `with_size` 统计文件夹大小 |
| `GET /api/raw` | `read_file` / `assetProtocol` | 缩略图、Quick Look、PDF/音视频 |
| `GET /api/text` | `read_text_preview` | 限制字节数并检测二进制 |
| `GET /api/search` | `search_files` | `walkdir` 并行遍历 + 上限 + 截断标记 |
| `POST /api/mkdir` | `create_folder` | 名称校验、重名检测 |
| `POST /api/rename` | `rename_item` | 同步重映射标签 |
| `POST /api/duplicate` | `duplicate_items` | 始终生成 “copy” 后缀 |
| `POST /api/paste` | `paste_items` | `mode: "copy" \| "cut"` |
| `POST /api/trash` | `trash_items` | 移入托管回收站 |
| `GET /api/trash` | `list_trash` | 读取回收站索引 |
| `POST /api/restore` | `restore_items` | 放回原目录，冲突则编号 |
| `POST /api/trash/delete` | `delete_trash_items` | 永久删除 |
| `POST /api/trash/empty` | `empty_trash` | 清空并保留失败项索引 |
| `GET/POST /api/tags`、`GET /api/tag-files` | `get_tags` / `set_tag` / `list_tagged` | 存储可用 `tauri-plugin-store` 或自管 JSON |
| `POST /api/open` | `open_with_default` | `tauri-plugin-opener` 或 `open` crate |
| `POST /api/reveal` | `reveal_in_os` | Windows `explorer /select,`，macOS `open -R` |

### 3.4 Cargo.toml（示例）

```toml
[package]
name = "finder"
version = "0.1.0"
description = "A macOS Finder-style local file manager"
edition = "2021"

[lib]
name = "finder_lib"
crate-type = ["staticlib", "cdylib", "rlib"]

[build-dependencies]
tauri-build = { version = "2.8", features = [] }

[dependencies]
tauri = { version = "2.13", features = [] }
tauri-plugin-dialog = "2.9"
tauri-plugin-opener = "2.7"
tauri-plugin-store = "2.5"
tauri-plugin-window-state = "2.5"

serde = { version = "1.0", features = ["derive"] }
serde_json = "1.0"
tokio = { version = "1.54", features = ["rt-multi-thread", "macros", "fs", "sync", "time"] }
walkdir = "3.1"
notify = "9.0"
trash = "5.4"
image = { version = "0.25", default-features = false, features = ["png", "jpeg", "webp", "gif"] }
anyhow = "1.0"
thiserror = "2.0"
```

以上版本是编写时 crates.io 的稳定版；建议用 `cargo add` 让 Cargo 解析最新兼容版本：

```bash
cargo add tauri@2 tauri-plugin-dialog@2 tauri-plugin-opener@2 tauri-plugin-store@2 tauri-plugin-window-state@2
cargo add serde --features derive
cargo add serde_json tokio --features tokio/rt-multi-thread,tokio/macros,tokio/fs,tokio/sync,tokio/time
cargo add walkdir notify trash image anyhow thiserror
cargo add --build tauri-build@2
```

### 3.5 tauri.conf.json（示例）

```json
{
  "$schema": "https://schema.tauri.app/config/2",
  "productName": "Finder",
  "version": "0.1.0",
  "identifier": "com.example.finder",
  "build": {
    "frontendDist": "../public"
  },
  "app": {
    "windows": [
      {
        "label": "main",
        "title": "Finder",
        "width": 1440,
        "height": 900,
        "minWidth": 860,
        "minHeight": 560,
        "resizable": true,
        "decorations": false,
        "transparent": true,
        "shadow": true
      }
    ],
    "security": {
      "csp": null
    }
  },
  "bundle": {
    "active": true,
    "targets": "all",
    "icon": ["icons/32x32.png", "icons/128x128.png", "icons/icon.ico", "icons/icon.icns"]
  }
}
```

窗口装饰的平台差异：

- **Windows / Linux**：使用上面的 `decorations: false` + `transparent: true`，由前端现有的 `.traffic-lights` 接管关闭、最小化、缩放，并调用 `getCurrentWindow().close() / minimize() / toggleMaximize()`；工具栏空白处加 `data-tauri-drag-region` 实现拖动窗口。透明窗口才能露出 12px 圆角外的桌面。
- **macOS**：建议 `decorations: true` + `titleBarStyle: "Overlay"` + `hiddenTitle: true`，保留原生红黄绿按钮与系统行为（透明窗口在 macOS 上还需要私有 API 开关，优先用原生 Overlay）。前端检测平台后隐藏自绘的 `.traffic-lights` 即可。
- 若不需要窗口圆角外透明，可把 `transparent` 设为 `false`，各平台最省事，但窗口四角会是直角。

### 3.6 Rust 命令示例

`src-tauri/src/lib.rs`：

```rust
mod model;
mod system;
mod fs_ops;

use model::*;

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_store::Builder::default().build())
        .plugin(tauri_plugin_window_state::Builder::default().build())
        .invoke_handler(tauri::generate_handler![
            system::system_info,
            fs_ops::list_dir,
            fs_ops::create_folder,
            fs_ops::rename_item,
            fs_ops::duplicate_items,
            fs_ops::paste_items,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Finder");
}
```

`src-tauri/src/fs_ops.rs`（节选，演示非阻塞列目录与错误序列化）：

```rust
use crate::model::{AppError, ItemDto};
use std::path::PathBuf;

#[tauri::command]
pub async fn list_dir(path: String) -> Result<Vec<ItemDto>, AppError> {
    tauri::async_runtime::spawn_blocking(move || list_dir_sync(&path))
        .await
        .map_err(|e| AppError::Message(e.to_string()))?
}

fn list_dir_sync(path: &str) -> Result<Vec<ItemDto>, AppError> {
    let dir = PathBuf::from(path);
    if !dir.is_absolute() {
        return Err(AppError::Message("Path must be absolute".into()));
    }
    let mut out = Vec::new();
    for entry in std::fs::read_dir(&dir)? {
        let entry = entry?;
        let meta = entry.metadata()?;
        let name = entry.file_name().to_string_lossy().into_owned();
        let p = entry.path();
        let ext = p.extension().and_then(|e| e.to_str()).unwrap_or("").to_lowercase();
        out.push(ItemDto::from_meta(name, &p, &meta, &ext));
    }
    Ok(out)
}
```

`src-tauri/src/model.rs`（错误类型需可序列化，前端才能拿到字符串）：

```rust
use serde::{Serialize, Serializer};
use std::path::Path;
use std::time::UNIX_EPOCH;

#[derive(Debug, thiserror::Error)]
pub enum AppError {
    #[error("{0}")]
    Message(String),
    #[error(transparent)]
    Io(#[from] std::io::Error),
}

impl Serialize for AppError {
    fn serialize<S: Serializer>(&self, s: S) -> Result<S::Ok, S::Error> {
        s.serialize_str(&self.to_string())
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ItemDto {
    pub name: String,
    pub path: String,
    pub is_directory: bool,
    pub size: u64,
    pub mtime: u64,
    pub ext: String,
    pub kind: String,
    pub is_image: bool,
    pub is_text: bool,
    pub is_pdf: bool,
    pub is_audio: bool,
    pub is_video: bool,
}

impl ItemDto {
    pub fn from_meta(name: String, path: &Path, meta: &std::fs::Metadata, ext: &str) -> Self {
        let is_directory = meta.is_dir();
        let mtime = meta.modified().ok()
            .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
            .map(|d| d.as_millis() as u64).unwrap_or(0);
        let kind = if is_directory { "Folder".to_string() } else { format!("{} document", ext.to_uppercase()) };
        Self {
            name,
            path: path.to_string_lossy().into_owned(),
            is_directory,
            size: if is_directory { 0 } else { meta.len() },
            mtime,
            ext: ext.to_string(),
            kind,
            is_image: matches!(ext, "png" | "jpg" | "jpeg" | "gif" | "webp" | "bmp" | "svg" | "avif"),
            is_text: matches!(ext, "txt" | "md" | "json" | "js" | "ts" | "css" | "html" | "rs" | "toml" | "yaml" | "yml"),
            is_pdf: ext == "pdf",
            is_audio: matches!(ext, "mp3" | "wav" | "m4a" | "flac" | "ogg"),
            is_video: matches!(ext, "mp4" | "mov" | "webm" | "mkv" | "m4v"),
        }
    }
}
```

实际工程还需要补齐：Windows 长路径前缀（`\\?\`）、隐藏文件判定（`.` 开头 + Windows `FILE_ATTRIBUTE_HIDDEN`）、符号链接策略、回收站索引锁、标签重映射、搜索截断与取消、错误消息中文化等；这些逻辑都可以从现有 `server.js` 一对一移植。

### 3.7 构建与发布

```bash
# 安装 Tauri CLI（二选一）
cargo install tauri-cli --version "^2"
npm install -D @tauri-apps/cli@^2

# 开发（Rust 侧改动自动重编译，前端静态资源直接读取）
cargo tauri dev

# 发布：生成 MSI/NSIS（Windows）、DMG/App（macOS）、AppImage/deb（Linux）
cargo tauri build
```

产物位于 `src-tauri/target/release/bundle/`。正式分发还需：应用图标、版本号、Windows 代码签名证书（可选但建议）、macOS Developer ID 签名与公证、自动更新签名密钥（`TAURI_SIGNING_PRIVATE_KEY`）。

## 4. 开发环境配置

### 4.1 通用

| 工具 | 要求 | 验证命令 |
| --- | --- | --- |
| Git | 任意近期版本 | `git --version` |
| Node.js | 20 / 22 LTS（Tauri CLI 与前端工具链需要；本项目当前用 v22.23.4 验证） | `node -v`、`npm -v` |
| Rust | stable 工具链（`rustup` 安装），含 `rustfmt`、`clippy` | `rustc -V`、`cargo -V`、`rustup show` |
| Tauri CLI | 2.x | `cargo tauri --version` |

安装 Rust（Windows 需先装好 MSVC 构建工具，见下）：

```bash
# macOS / Linux
curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh
rustup default stable
rustup component add rustfmt clippy

# Windows：从 https://win.rustup.rs 下载 rustup-init.exe，或在已装 MSVC 后执行
rustup default stable
rustup component add rustfmt clippy
```

### 4.2 Windows 10 / 11

1. 安装 **Visual Studio Build Tools 2022**（或完整 VS 2022），勾选“使用 C++ 的桌面开发”工作负载，确保包含 MSVC v143 编译器与 Windows 10/11 SDK。只装 VS Code 或 Rust 是不够的，链接阶段会报 `link.exe not found`。
2. 安装 **WebView2 Runtime**：Windows 11 已内置；Windows 10 从微软官网安装 Evergreen Bootstrapper（Tauri 安装包也会自动处理）。
3. 安装 Rust 工具链，并确认目标：

   ```powershell
   rustup target add x86_64-pc-windows-msvc
   rustc -V
   cargo -V
   ```

4. 如果 `cargo build` 报链接器找不到，请在“x64 Native Tools Command Prompt for VS 2022”里执行，或重启终端让环境变量生效。
5. 安装 Tauri CLI：`cargo install tauri-cli --version "^2"`（或 `npm i -D @tauri-apps/cli@^2`）。
6. 打包安装程序：`cargo tauri build` 首次会自动下载 NSIS / WiX；离线环境需预装 NSIS 3 与 WiX Toolset 3.14 并加入 `PATH`。
7. 建议开启 Windows 长路径支持（注册表 `HKLM\SYSTEM\CurrentControlSet\Control\FileSystem\LongPathsEnabled = 1`），Rust 侧对超长路径仍建议主动加 `\\?\` 前缀。

### 4.3 macOS

```bash
xcode-select --install                 # Xcode Command Line Tools
rustup target add aarch64-apple-darwin x86_64-apple-darwin
cargo install tauri-cli --version "^2"
```

- WKWebView 与系统字体随 macOS 提供，无需额外安装。
- 发布需要 Apple Developer Program 账号：Developer ID Application 证书、`codesign`、`xcrun notarytool` 公证与 stapling；在 CI 中通过环境变量注入证书与密码。
- 若要透明窗口（`transparent: true`），需要在 Tauri 配置中开启 macOS 私有 API 开关，并接受无法上架 Mac App Store 的限制；更推荐原生 `titleBarStyle: "Overlay"`。

### 4.4 Linux（Ubuntu 22.04 / 24.04 为例）

```bash
sudo apt update
sudo apt install -y build-essential curl wget file pkg-config \
  libssl-dev libgtk-3-dev libwebkit2gtk-4.1-dev librsvg2-dev \
  libayatana-appindicator3-dev patchelf
rustup target add x86_64-unknown-linux-gnu
cargo install tauri-cli --version "^2"
```

不同发行版的包名略有差异（例如部分系统仍是 `libwebkit2gtk-4.0-dev`，需与 Tauri 2 要求的 4.1 对应）；AppImage 需要 FUSE 2 才能直接运行。

### 4.5 常用环境变量

| 变量 | 用途 |
| --- | --- |
| `CARGO_HOME` / `RUSTUP_HOME` | 自定义 Cargo 缓存与工具链目录（默认 `~/.cargo`、`~/.rustup`） |
| `CARGO_TARGET_DIR` | 把编译产物放到独立磁盘，例如 `D:\cargo-target`，避免项目盘膨胀 |
| `HTTPS_PROXY` / `HTTP_PROXY` | 下载 crates、Tauri CLI 与 NSIS/WiX 时走代理 |
| `TAURI_SIGNING_PRIVATE_KEY` / `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` | Tauri 自动更新包签名（只在发布时使用） |
| `APPLE_CERTIFICATE` / `APPLE_SIGNING_IDENTITY` / `APPLE_ID` / `APPLE_PASSWORD` / `APPLE_TEAM_ID` | macOS 签名与公证（CI 常用） |
| `FINDER_DATA_DIR` | 本应用的数据目录（当前 Node 版已支持；Tauri 版可继续沿用） |

### 4.6 环境自检清单

```bash
node -v && npm -v
rustc -V && cargo -V && rustup show
cargo tauri --version
# Windows 额外确认（x64 Native Tools 命令行中）
where link.exe
```

全部通过后，`cargo tauri dev` 能弹出窗口即环境就绪。

## 5. 依赖项清单

### 5.1 当前 Node + Web 版本

- 运行时：Node.js ≥ 18（实测 v22.23.4），现代浏览器。
- npm 运行时依赖：**无**。
- 数据文件：`FINDER_DATA_DIR/trash.json`、`tags.json`、`Trash/`；浏览器 `localStorage` 保存偏好。
- 开发/测试可选：Playwright（仅开发期自动化验证使用，不随应用分发）、ESLint。

### 5.2 Rust / Tauri 版本

| 依赖 | 版本（编写时稳定版） | 用途 |
| --- | --- | --- |
| `tauri` | 2.13.x | 桌面壳、窗口、IPC、打包 |
| `tauri-build` | 2.8.x | 构建脚本与权限/配置代码生成 |
| `tauri-plugin-dialog` | 2.9.x | 原生确认/输入/文件选择对话框（可选，现有 HTML 对话框也可保留） |
| `tauri-plugin-opener` | 2.7.x | 用默认应用打开文件/URL |
| `tauri-plugin-store` | 2.5.x | 持久化偏好、标签索引 |
| `tauri-plugin-window-state` | 2.5.x | 记忆窗口位置与大小 |
| `serde` / `serde_json` | 1.0.x | DTO 与 JSON 索引序列化 |
| `tokio` | 1.54.x | 异步运行时（文件 IO、并发任务） |
| `walkdir` | 3.1.x | 递归遍历（搜索、文件夹大小） |
| `notify` | 9.0.x | 文件系统监听（后续实时刷新） |
| `trash` | 5.4.x | 可选的系统回收站实现（若不想自管回收站） |
| `image` | 0.25.x | 图片解码与缩略图 |
| `anyhow` / `thiserror` | 1.0.x / 2.0.x | 错误处理 |
| 可选 `sysinfo` / `disks` | 最新稳定版 | 磁盘卷标、容量、系统信息 |

平台运行库：Windows 的 WebView2 Runtime 与 MSVC 运行库；macOS 的 WKWebView（系统自带）；Linux 的 WebKitGTK 4.1、GTK3、libsoup3、librsvg、AppIndicator（如使用托盘）。

### 5.3 版本更新策略

- Tauri 主版本固定在 `2`，小版本用 `cargo update` 跟进；升级前跑一遍前端回归（拖拽、菜单、Quick Look、回收站）。
- `notify`、`image`、`walkdir` 这类库主版本升级可能带 API 变化，按 `cargo add` 解析后编译错误逐项修正即可。
- 不建议在 `Cargo.toml` 里写 `"*"`；示例中的版本号仅用于说明编写时的稳定版。

## 6. 资源占用

### 6.1 当前 Node + Web 版本（本机实测）

测试环境：Windows，1440×900，浏览仓库自带 `demo-folder/`，Node.js v22.23.4。

| 指标 | 实测值 | 测量方式 |
| --- | --- | --- |
| Node 服务空闲工作集 | 47.1 MB | PowerShell `Get-Process` 读取 `WorkingSet64` |
| Node 服务私有内存 | 50.6 MB | `PrivateMemorySize64` |
| Node 累计 CPU（启动 + 多次页面加载后） | 0.078 s | `Get-Process` 的 `CPU` |
| 页面 JS 堆 | 9.5 MB | `performance.memory.usedJSHeapSize` |
| DOM 节点数 | 1,058 | `document.querySelectorAll('*').length` |
| 导航耗时 | 109 ms | Navigation Timing `duration` |
| 就绪耗时 | 约 1.9 s | 首次加载含 `/api/info` 的 PowerShell 系统查询、字体与图标注入 |
| 测试浏览器进程树 | 约 334 MB（4 个进程：47.7 / 83.1 / 31.6 / 171.3 MB） | 无头 Chromium（Playwright）`tasklist`；正常桌面浏览器单标签页量级相近 |
| 源码体积 | `public/` 约 353 KB，`server.js` 约 60 KB | `du` |

说明：Node 服务内存与目录规模弱相关（列表项一次性序列化返回）；浏览器内存主要是内核本身开销，页面 JS 堆只占很小一部分。整体典型占用约 **300–450 MB**，首次启动约 1–2 秒。

### 6.2 Rust / Tauri 2（工程估算）

| 指标 | 估算值 | 说明 |
| --- | --- | --- |
| Rust 后端常驻内存 | 5–15 MB | 取决于缓存、搜索索引与缩略图队列 |
| WebView2 / WKWebView 进程 | 60–120 MB（空闲） | 多进程架构，含 GPU/网络/渲染进程；打开大图或视频会上升 |
| 整机空闲内存 | 约 70–140 MB | 以 Windows 11 WebView2 为例；macOS WKWebView 通常略低 |
| 冷启动 | 约 0.4–1.2 s | 热启动可到 0.2–0.5 s |
| 安装包 | 约 3–10 MB | 不捆绑 WebView2 运行时；捆绑则约 130 MB |
| 安装后磁盘占用 | 约 15–30 MB | 含可执行文件、资源、卸载器 |
| 大目录扫描 CPU | 单核到多核跑满（按并行度） | Rust 侧并行遍历，不阻塞 WebView |

### 6.3 纯 Rust GUI（工程估算）

| 指标 | 估算值 |
| --- | --- |
| 空闲内存 | 25–80 MB（取决于字体与图标缓存） |
| 冷启动 | 0.2–0.6 s |
| 二进制体积 | 10–25 MB（release，启用 LTO/strip 后更小） |
| UI 开发成本 | 高：毛玻璃、动画、输入法、无障碍、拖拽需自行实现或妥协 |

以上 Tauri / 纯 Rust 数字是工程估算，不是本机实测（本机未安装 Rust 工具链）。落地后建议在目标机器上用任务管理器 / `Get-Process`、`ps`、`/usr/bin/time -v` 实测，并分别记录：空闲、打开 1 万项目录、执行搜索、生成 200 张缩略图四种场景。

### 6.4 优化方向

- **前端**：图标/列表虚拟滚动；缩略图懒加载 + `IntersectionObserver`；大目录分页（每页 500–1000 项，滚动到底再取）。
- **Rust 后端**：`spawn_blocking` 隔离阻塞 IO；搜索用 `walkdir` + 有界并发 + 取消令牌；缩略图用 `image` 在独立线程池生成并缓存到 `FINDER_DATA_DIR/thumbnails`；文件监听用 `notify` 做防抖。
- **数据层**：标签、回收站索引规模大时改用 SQLite（`rusqlite`）替代 JSON 文件，避免每次全量读写。

## 7. 迁移工作量与风险

### 7.1 粗略工作量（单人，有经验）

| 阶段 | 内容 | 粗估 |
| --- | --- | --- |
| 0. 脚手架 | Tauri 2 工程、加载 `public/`、窗口透明/圆角、开发脚本 | 0.5–1 天 |
| 1. API 移植 | `list_dir`、`describe_item`、`mkdir/rename/duplicate/paste`、回收站、标签、搜索 | 1.5–2.5 天 |
| 2. 系统集成 | `system_info`/磁盘、打开与定位、缩略图协议、剪贴板、窗口控制与快捷键 | 1–2 天 |
| 3. 打包发布 | 图标、安装包、签名/公证、三平台回归 | 1–2 天 |
| 合计 | 不含证书申请与审核等待 | 约 4–7 人天 |

现有 `server.js` 的逻辑可以逐函数翻译，前端 8,500 行代码基本不动；主要不确定性在平台差异与打包签名，而不是业务逻辑。

### 7.2 主要风险与对策

| 风险 | 影响 | 对策 |
| --- | --- | --- |
| WebView 内核差异 | Linux 字体/毛玻璃/视频解码与 Windows 不一致 | 先保 Windows + macOS；Linux 单独回归，必要时降级模糊效果 |
| 自定义标题栏与系统行为 | 自绘交通灯在 macOS 上不符合系统习惯、无法全屏动画 | macOS 用原生 Overlay 标题栏，仅 Windows/Linux 自绘 |
| 权限 / CSP | Tauri 2 capabilities 配置缺失导致命令或插件不可用 | 只开放必要权限；`assetProtocol` 尽量限定目录或改用命令读文件 |
| 回收站语义 | 自管回收站与系统回收站不一致 | 继续自管并保留索引；或用 `trash` crate 接入系统回收站（失去跨平台一致的“放回”体验） |
| 大目录与内存 | 一次返回/渲染全部条目导致卡顿 | 分页/虚拟列表；搜索带上限与取消 |
| 签名与分发 | 未签名应用被 SmartScreen / Gatekeeper 拦截 | 购买代码签名证书、完成 macOS 公证；内部分发可先用未签名构建并说明 |

## 8. 命令速查

```bash
# 当前 Node 版本
npm start
npm run start:noopen

# Rust 环境
rustup show
rustc -V && cargo -V
cargo tauri --version

# Tauri 开发与打包
cargo tauri dev
cargo tauri build
cargo tauri build --debug

# 代码质量
cargo fmt --check
cargo clippy -- -D warnings
cargo test
```
