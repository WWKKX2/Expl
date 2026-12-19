# Expl — 仿 macOS Finder 的本地文件管理器

[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Live Demo](https://img.shields.io/badge/demo-GitHub%20Pages-2ea44f.svg)](https://wwkkx2.github.io/Expl/)
[![Platform: Windows](https://img.shields.io/badge/platform-Windows%2010%2F11-0078D6.svg)](#快速开始tauri-2-桌面版)
[![Tauri 2](https://img.shields.io/badge/Tauri-2-24C8DB.svg)](https://tauri.app)
[![Rust](https://img.shields.io/badge/Rust-2021-orange.svg)](src-tauri/Cargo.toml)

一个在浏览器中运行、外观高度还原 macOS Finder 的本地文件管理器。它真实读写本机文件系统，复刻了 Finder 的窗口结构、侧边栏、工具栏、四种视图、交通灯窗口控件、菜单栏、Dock、快速查看、显示简介、设置面板与明暗主题。

当前主线是 **Tauri 2 + Rust 桌面版（v0.2.0）**：Rust workspace 位于 `src-tauri/`（`crates/core` 文件系统内核、`crates/platform` 系统集成、`crates/app` Tauri commands + 前端资源），复用 `public/` 原生前端，不再需要 Node 进程。原先的 **Node.js 本地服务 + 浏览器** 形态仍保留为回退方案（`server.js` + `package.json`）。关于是否应该用 Rust 重写、如何迁移到 Tauri 2，以及 Rust 开发环境、依赖与资源占用，见 [docs/rust-tauri.md](docs/rust-tauri.md)，下文也给出结论摘要。

> **云电脑构建 / 继续开发**：请先阅读 [STATUS.md](STATUS.md)（当前进度、已确定路线、环境安装清单、磁盘占用、Phase 0–4 任务与交接注意事项）。

## 界面预览

| 图标视图 | 列表视图（展开层级） |
| --- | --- |
| ![图标视图](docs/screenshots/icon-view.png) | ![列表视图](docs/screenshots/list-view.png) |
| 画廊视图 | 深色模式 |
| ![画廊视图](docs/screenshots/gallery-view.png) | ![深色模式](docs/screenshots/dark-mode.png) |
| 快速查看 | 设置面板 |
| ![快速查看](docs/screenshots/quicklook.png) | ![设置面板](docs/screenshots/settings.png) |

## 在线演示（GitHub Pages）

**<https://wwkkx2.github.io/Expl/>**

GitHub Pages 只能托管静态文件，无法运行 Node 服务（`server.js`）。因此 Pages 上部署的是 **静态演示版**：

- 前端仍是完整的 `public/`（四视图、快速查看、搜索、标签、废纸篓、明暗主题等全部可用）
- 浏览器内的 `site-demo/demo-backend.js` 接管 `/api/*`，文件系统来自仓库自带的 `demo-folder/`（挂载在虚拟路径 `/Users/demo`）
- 新建、重命名、复制、移动、废纸篓、标签等写操作在内存中生效，**刷新页面即恢复初始状态**；不读写访问者电脑上的真实文件
- 真实的本地文件能力请使用 Tauri 桌面版，或在本机运行 Node Web 版（见下文）

本地预览 Pages 产物：

```bash
npm run build:pages     # 生成 pages-dist/
# 把 pages-dist/ 作为站点根目录（或挂在 /Expl/ 子路径）起一个静态服务器即可
```

部署由 [.github/workflows/pages.yml](.github/workflows/pages.yml) 在推送到 `main` 时自动完成：安装 Node → `node scripts/build-pages.mjs` → 上传并发布 Pages。仓库需要在 **Settings → Pages → Build and deployment → Source** 选择 **GitHub Actions**。

## 快速开始（Tauri 2 桌面版）

Windows 前置：Rust stable + `x86_64-pc-windows-msvc` target、Visual Studio Build Tools 2022（“使用 C++ 的桌面开发” + Windows SDK）、Tauri CLI 2（`cargo install tauri-cli --version "^2"`）；WebView2 Runtime 在 Win11 自带，Win10 由安装包内嵌的 Evergreen Bootstrapper 引导安装。

```powershell
cd src-tauri
cargo tauri dev                # 开发运行（devUrl 指向 127.0.0.1:4173，需同时 npm start；打包走 frontendDist）
cargo tauri build              # 发布构建并打 NSIS 安装包（--bundles nsis；前端资源直接嵌入 public/）
cargo test -p finder-core -p finder-platform   # 内核与平台层单元测试
```

产物：`src-tauri/target/release/expl.exe` 与 `src-tauri/target/release/bundle/nsis/Expl_0.2.0_x64-setup.exe`。安装包为 per-user（无需管理员），支持升级/卸载，卸载时可清除应用数据。当前未做代码签名，首次运行可能触发 SmartScreen 提示（更多信息 → 仍要运行）。桌面版同样支持 `FINDER_DATA_DIR` 环境变量覆盖数据目录（设置、废纸篓、`tags.json`、`ops.json`）。

> 云主机 Linux 上没有 MSVC 链接器，无法直接产出 Windows 安装包；可在 Linux 上执行 `cargo tauri build --debug --no-bundle` 验证壳与前端，再在 Windows 真机执行上面的 `cargo tauri build` 出安装包。

## 快速开始（Node Web 回退版）

要求：Node.js 18 及以上（已在 Windows 上的 Node.js v22.23.4 验证），以及任意现代浏览器（Chrome / Edge / Safari / Firefox）。

```bash
# 无需 npm install：项目没有任何运行时 npm 依赖
npm start              # 启动服务并自动打开默认浏览器
npm run start:noopen   # 只启动服务，不自动打开浏览器
```

默认地址：<http://127.0.0.1:4173>。仓库自带 `demo-folder/`，可在应用里进入它体验图标、列表、画廊、快速查看、重命名、拖拽等全部功能，不必拿个人文件做试验。

### 环境变量

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `PORT` | `4173` | 本地服务端口；被占用时自动尝试后续端口（最多 25 次） |
| `HOST` | `127.0.0.1` | 监听地址。仅建议本机使用，不要暴露到不可信网络 |
| `FINDER_DATA_DIR` | `~/.macfinder` | 应用数据目录：`Trash/`、`trash.json`、`tags.json` |
| `NO_OPEN` | 未设置 | 设为 `1` 时等价于 `--no-open` |

偏好设置（主题、默认视图、排序、侧边栏宽度等）保存在浏览器 `localStorage`；标签与回收站索引保存在 `FINDER_DATA_DIR`。

> 安全提示：本应用对本地文件系统的操作是真实的（新建、重命名、移动、删除、清空回收站）。应用内“废纸篓”是 `FINDER_DATA_DIR/Trash` 下的独立托管目录，不是 Windows 回收站，支持“放回原处”和清空；删除前请确认目标。

## 已实现功能

### 视觉与窗口

- macOS 桌面氛围：抽象渐变壁纸、半透明毛玻璃菜单栏、状态栏图标、控制中心弹层、Dock（运行指示点、悬停放大、相邻图标联动、点击弹跳、垃圾桶满/空状态）。
- Finder 窗口：12px 圆角、多层投影、红黄绿交通灯（悬停显示 × / − / +，关闭、最小化到 Dock、缩放）、双击工具栏空白处缩放、最小宽度与窄屏适配。
- 侧边栏：`Favorites`、`Locations`（自动枚举本机磁盘/卷）、`Tags` 三组；图标、选中态、拖拽调宽（168–380px，双击复位 222px）、显示/隐藏。
- 工具栏：侧边栏开关、后退/前进、居中标题（点击返回上级）、四视图切换、排序、分享、标签、更多、可聚焦展开的搜索框；窄屏自动收起次要按钮。
- 底部路径栏与状态栏：可点击路径段、磁盘/文件夹图标；状态栏显示项目数、剩余空间、选中数量、搜索结果数。
- 完整明暗主题、字体与图标全部内联 SVG，无外部图片依赖。

### 四种视图

| 视图 | 能力 |
| --- | --- |
| 图标视图 | 网格布局、真实图片缩略图与矢量回退、标签圆点、选中/剪切/拖拽态、类型首字母定位 |
| 列表视图 | 可展开/折叠的层级行、点击表头排序（名称/修改日期/大小/种类）、隔行底色、多列对齐、行内重命名 |
| 列视图 | 从根到当前目录的级联列、祖先高亮、选中文件预览（文本/图片/PDF/音视频/文件信息）、点击文件夹继续深入 |
| 画廊视图 | 大图/文本/媒体预览、右侧元数据、底部胶片条、左右切换、拖拽源 |

### 文件操作

- 浏览、进入、返回/前进（历史栈）、返回上级、点击路径栏跳转、侧边栏快速定位。
- 新建文件夹（`⇧⌘N` / `Ctrl+Shift+N`），创建后直接进入行内命名。
- 重命名：图标/列表视图行内编辑，列/画廊视图对话框编辑；重名与非法字符校验。
- 复制、剪切、粘贴、复制副本（`⌘D`）、拖拽移动（可拖到内容区文件夹、侧边栏文件夹、路径栏段、工具栏标题）。
- 移到废纸篓、放回原处、立即删除、清空废纸篓（带确认对话框）；支持 `Undo` 轻提示撤销复制/移动/删除。
- 七色标签：右键菜单或工具栏标签按钮切换；标签页视图实时过滤；重命名/移动时标签跟随。
- 搜索：按名称递归搜索，限定 3.5 秒、9000 个条目、深度 9、最多 200 条结果并标记截断；跳过 `node_modules`、`.git`、`AppData` 等目录。
- 快速查看：文本（前 256 KB）、图片、PDF、音频、视频、文件夹摘要；空格键打开/关闭，左右方向键切换。
- 显示简介：类型、大小、路径、标签、创建/修改时间；文件夹可异步统计大小。
- 显示/隐藏隐藏文件、排序方式、文件夹置顶、打开方式（系统默认应用）、在资源管理器中显示。
- 窗口重新获得焦点时自动刷新当前目录（保留选中与滚动位置），以反映外部改动。

### 键盘

macOS 快捷键标签（`⌘`）保留用于还原视觉；在 Windows / Linux 上同时接受 `Ctrl` 作为 `⌘`。

| 操作 | 快捷键 |
| --- | --- |
| 切换视图 | `⌘1` 图标、`⌘2` 列表、`⌘3` 列、`⌘4` 画廊 |
| 快速查看 / 关闭 | `Space`、`Esc` |
| 打开所选 / 返回上级 | `⌘↓` 或 `⌘O`、`⌘↑` |
| 重命名 / 移到废纸篓 | `Enter`（或 `F2`）、`⌘⌫`（Windows 也可用 `Delete`） |
| 新建文件夹 / 新建窗口 | `⇧⌘N`、`⌘N` |
| 复制 / 剪切 / 粘贴 / 全选 / 撤销 | `⌘C`、`⌘X`、`⌘V`、`⌘A`、`⌘Z` |
| 复制副本 / 显示简介 / 查找 | `⌘D`、`⌘I`、`⌘F` |
| 后退 / 前进 | `⌘[`、`⌘]` |
| 主目录 / 桌面 / 文稿 / 下载 / 应用程序 | `⇧⌘H`、`⇧⌘D`、`⇧⌘O`、`⌥⌘L`、`⇧⌘A` |
| 显示隐藏文件 / 侧边栏 / 路径栏 | `⇧⌘.`、`⌥⌘S`、`⌥⌘P` |
| 复制路径 / 设置 / 关闭窗口 / 最小化 | `⌥⌘C`、`⌘,`、`⌘W`、`⌘M` |
| 选择 | 方向键（图标视图按网格列移动）、`Shift+方向键` 扩展、`⌘/Ctrl+点击` 增减 |

## 实现方案

### 为什么当前采用 Node.js + Web 前端

1. **视觉还原效率最高**：Finder 的核心难点在细节——毛玻璃、半透明侧边栏、圆角与多层阴影、交通灯、Dock 放大、图标网格、明暗主题、响应式工具栏。HTML/CSS/SVG 对这些有原生支持，迭代一次样式只需刷新页面；用原生 GUI 框架逐项自绘的成本要高一个数量级。
2. **文件系统能力完整**：浏览器本身不能任意读写本地路径，因此用一个零依赖的 Node HTTP 服务承担文件系统与系统集成，前端只通过 `/api/*` 调用，天然形成清晰的前后端边界。
3. **零依赖、零构建**：没有 `node_modules`、没有打包器、没有原生编译链；克隆后 `npm start` 即可运行，便于评审、演示和二次开发。
4. **为 Rust/Tauri 迁移留好边界**：所有系统能力集中在 `server.js` 的 `/api/*` 路由中，前端只依赖一个 `api()` 函数。迁移到 Tauri 时，前端与 CSS 可原样复用，只需把 `/api/*` 适配为 Tauri commands。

### 架构

```text
┌───────────────────────────── 浏览器（渲染与交互） ─────────────────────────────┐
│ index.html · styles.css → base/window/views/overlays.css                        │
│ js/app.js   状态机、视图渲染、事件委托、快捷键、拖拽、弹层、撤销                 │
│ js/icons.js 内联 SVG 图标库（文件夹、文件类型、Dock 应用、菜单栏符号）           │
└───────────────▲──────────────────────────────────────────────┬─────────────────┘
                │ fetch /api/*（JSON，POST 带 X-Finder-Client: 1）│ /api/raw、/api/text
┌───────────────┴──────────────────────────────────────────────▼─────────────────┐
│ server.js  Node.js 原生 http（默认 127.0.0.1:4173，零 npm 依赖）                │
│ 路由 → 路径校验 → 文件操作 → 回收站/标签索引 → 系统集成（PowerShell/explorer）   │
└───────────────┬──────────────────────────────────────────────┬─────────────────┘
                ▼                                              ▼
        本机文件系统                          FINDER_DATA_DIR（默认 ~/.macfinder）
                                               Trash/ · trash.json · tags.json
```

### 目录结构

```text
.
├─ server.js                  # 零依赖 Node HTTP 服务（浏览器回退版 / 开发调试用）
├─ package.json               # 仅脚本与元数据，无 dependencies
├─ src-tauri/                 # Tauri 2 桌面版（Rust workspace，版本 0.2.0）
│  ├─ Cargo.toml              # workspace：crates/core · crates/platform · crates/app
│  ├─ tauri.conf.json         # 窗口、安全、资源与 NSIS 打包配置
│  ├─ capabilities/           # Tauri 权限清单
│  ├─ icons/                  # 全平台应用图标
│  ├─ src/main.rs             # 可执行入口（expl）
│  └─ crates/
│     ├─ core/                # finder-core：文件操作、任务队列、回收站、标签、操作日志
│     ├─ platform/            # finder-platform：卷/已知文件夹/Shell 集成/窗口状态等系统能力
│     └─ app/                 # finder-app：Tauri commands、后台任务、文件监听、窗口状态
├─ public/                    # 前端（桌面版直接内嵌，无构建步骤）
│  ├─ index.html              # 应用外壳：桌面、菜单栏、窗口、Dock、根节点
│  ├─ styles.css              # 汇总导入四个样式文件
│  ├─ css/                    # base.css · window.css · views.css · overlays.css
│  ├─ js/
│  │  ├─ app.js               # 应用逻辑（状态、传输层、视图、操作、快速查看、任务）
│  │  └─ icons.js             # 内联 SVG 图标库
│  ├─ fonts/inter-var.woff2   # 界面字体（离线可用）
│  └─ vendor/                 # 离线第三方库：pdf.js、mammoth.js（Quick Look 用）
├─ demo-folder/               # 体验用示例目录（文档、图片、嵌套工程文件夹）
├─ site-demo/
│  └─ demo-backend.js         # GitHub Pages 静态演示用的浏览器内 /api/* 模拟后端
├─ scripts/
│  ├─ build-pages.mjs         # 构建 Pages 演示站 → pages-dist/（不提交）
│  ├─ cloud-setup.sh          # 云主机环境恢复脚本
│  └─ make-icon.py            # 应用图标生成脚本
├─ docs/                      # 各阶段报告、rust-tauri 评估、screenshots/ 截图
├─ .github/workflows/
│  ├─ ci.yml                  # CI：前端语法检查 + finder-core/platform 单测
│  └─ pages.yml               # 推送到 main 时构建并发布 GitHub Pages 演示站
├─ LICENSE                    # MIT
├─ README.md
└─ STATUS.md                  # 项目状态与交接文档（最新进度以此为准）
```

### 前端设计要点

- **单一状态源**：`state` 保存当前位置（文件夹/废纸篓/标签）、条目索引、选择集、历史栈、视图、排序、展开集合、搜索状态、剪贴板、弹层栈等。
- **按视图整段渲染**：`renderContent()` 根据当前视图生成 HTML 并一次性替换 `#content`，配合 `captureScroll()` / `restoreScroll()` 保留滚动位置；事件通过 `#content` 上的委托统一处理。
- **防竞态**：目录刷新、搜索、列数据构建均带递增序号（`refreshSeq` / `search.seq` / 列 token），过期响应直接丢弃。
- **路径与选择规范化**：Windows 下用大小写不敏感的 `normKey` 比较路径；选中项在刷新、重命名、搜索退出后通过 `pruneSelection` / `applyPendingSelection` 自动修复。
- **弹层与可访问性**：菜单、右键菜单、对话框、快速查看、设置统一进入弹层/模态栈；模态打开时键盘事件优先交给栈顶，`Esc` 逐层关闭；关键按钮带 `aria-label`。
- **持久化**：偏好写入 `localStorage`，位置与标签/回收站数据分别落在浏览器与服务端，重启后恢复上次目录（目录不存在时自动回退到主目录）。

### 服务端设计要点

- 仅监听 `127.0.0.1`；所有写操作要求 `X-Finder-Client: 1`，并校验 `Origin` 与 `Host` 同源，降低本地 CSRF 风险。
- 路径必须为绝对路径并 `path.resolve` 规范化；Windows 长路径（>230 字符）自动加 `\\?\` 前缀；根目录与主目录禁止移入回收站。
- 所有变更操作串行化（`withMutationLock`），回收站操作额外加锁（`withTrashLock`），避免并发写坏索引。
- 回收站使用独立目录 + 索引（含原始路径、名称、是否目录、标签快照、时间），重命名/移动时同步重映射标签前缀；清空与永久删除对 Windows 文件锁做多次重试，并只清理真正删除成功的索引项。
- 静态资源与 `/api/raw` 防目录穿越；HTML/SVG 以沙箱 CSP 提供，避免本地文件预览执行脚本。
- 系统集成：Windows 通过一次 PowerShell `Get-CimInstance` 获取真实桌面/文稿/下载路径与磁盘卷标、容量；打开文件用 `explorer.exe`，定位文件用 `explorer.exe /select,`；macOS 用 `open` / `open -R`；Linux 用 `xdg-open`。

### 主要 API

| 方法 | 路径 | 作用 |
| --- | --- | --- |
| GET | `/api/info` | 平台、主目录、收藏夹、磁盘、回收站数量 |
| GET | `/api/list?path=` | 目录列表与磁盘剩余空间 |
| GET | `/api/item?path=&size=1` | 单项详情，可选统计文件夹大小 |
| GET | `/api/raw?path=&download=1` | 流式读取文件（支持 Range），用于缩略图/预览 |
| GET | `/api/text?path=&max=` | 读取文本预览 |
| GET | `/api/search?path=&q=&hidden=1` | 递归名称搜索（有上限） |
| GET / POST | `/api/tags`、`/api/tag-files` | 读取/设置标签、按标签列文件 |
| GET / POST | `/api/trash` | 列出回收站 / 移入回收站 |
| POST | `/api/mkdir`、`/api/rename`、`/api/duplicate`、`/api/paste`、`/api/move-back` | 新建、重命名、复制副本、复制/剪切粘贴、撤销移动 |
| POST | `/api/restore`、`/api/trash/delete`、`/api/trash/empty` | 放回、永久删除、清空 |
| POST | `/api/open`、`/api/reveal` | 用默认应用打开、在系统文件管理器中定位 |

## Rust 适合吗？结论与理由

完整版本（含 Cargo/Tauri 配置、迁移代码、三平台环境安装命令、依赖表与资源估算）见 [docs/rust-tauri.md](docs/rust-tauri.md)。核心结论：

**适合，但推荐“Rust + Tauri 2”而不是“纯 Rust 手绘 UI”。**

| 维度 | 纯 Rust GUI（egui / iced / Slint / GPUI） | Rust + Tauri 2（推荐） | 当前 Node + Web |
| --- | --- | --- | --- |
| Finder 像素级还原 | 低：控件、字体、输入法、毛玻璃、拖拽、动画多需自绘 | 高：复用本仓库全部 HTML/CSS/SVG | 高（已实现） |
| 开发效率 | 低到中，UI 迭代慢、编译等待长 | 中到高：前端零改动，后端写 Rust 命令 | 最高：改完刷新即可 |
| 文件系统/大目录性能 | 最高，原生线程与零 GC | 高：重活放 Rust，渲染在 WebView | 中高：常规目录足够，超大目录受 DOM 限制 |
| 空闲内存（估算） | 约 25–80 MB | 约 70–140 MB（主要是 WebView） | 约 300–450 MB（Node + 浏览器） |
| 安装包（估算） | 约 10–25 MB | 约 3–10 MB（依赖系统 WebView2） | 需 Node + 浏览器，无原生安装包 |
| 跨平台一致性 | 中：字体/输入法/窗口行为需分别处理 | 中高：WebView 内核不同（WebView2 / WKWebView / WebKitGTK） | 高：同一浏览器内核下表现一致 |
| 迁移成本 | 高：前端与后端全部重写 | 低：保留 `public/`，替换传输层与系统调用 | — |

关键理由：

- **性能**：Rust 在递归搜索、海量小文件枚举、复制/哈希、图片解码与缩略图生成上确实更快、内存更可控；但常规 Finder 使用（几百到几千项）的瓶颈通常在 DOM 渲染与 IPC，而不是 Node 的 `fs.promises`。当前 `/api/list` 在本机主目录约 3 ms 返回，应用整体体验流畅；只有上万项目录才需要虚拟列表或原生渲染。
- **开发效率**：本项目约 8,500 行代码中，约 80% 是界面与交互。用 CSS 实现毛玻璃、阴影、圆角、Dock 放大、暗色主题、拖拽反馈，比在立即模式 GUI 中逐项绘制快得多；Tauri 又能把性能敏感的文件操作交给 Rust，是两者的平衡点。
- **分发与资源**：若目标是给非开发用户安装的桌面软件，当前方案需要 Node 运行时和浏览器，不够像“应用”；Tauri 2 可产出 MSI/NSIS、DMG、AppImage/deb，安装包小、启动快、内存低，是产品化阶段的推荐形态。
- **若只做 macOS**：Swift + AppKit/SwiftUI 能获得最正宗的交通灯、侧边栏材质、Quick Look 与全盘访问体验，但会放弃跨平台；本项目选择跨平台优先。

### 选择 Rust 时的环境与依赖（摘要）

- **通用**：Git、Node.js 20/22 LTS、`rustup`（stable，含 `rustfmt`、`clippy`）、Tauri CLI 2（`cargo install tauri-cli --version "^2"` 或 `npm i -D @tauri-apps/cli@^2`）。
- **Windows**：Visual Studio Build Tools 2022（“使用 C++ 的桌面开发” + Windows 10/11 SDK）、WebView2 Runtime（Win11 自带，Win10 装 Evergreen）、`rustup target add x86_64-pc-windows-msvc`；可选 NSIS / WiX 用于安装包。
- **macOS**：`xcode-select --install`；`rustup target add aarch64-apple-darwin x86_64-apple-darwin`；发布需 Developer ID 签名与公证。
- **Linux**：`build-essential`、`pkg-config`、`libwebkit2gtk-4.1-dev`、`libgtk-3-dev`、`librsvg2-dev`、`libayatana-appindicator3-dev`、`libssl-dev`、`patchelf` 等。
- **Rust 依赖（当前 crates.io 稳定版）**：`tauri 2.13`、`tauri-build 2.8`、`tauri-plugin-dialog 2.9`、`tauri-plugin-opener 2.7`、`tauri-plugin-store 2.5`、`tauri-plugin-window-state 2.5`、`serde 1`、`serde_json 1`、`tokio 1`、`walkdir 3.1`、`notify 9`、`trash 5.4`、`image 0.25`、`anyhow 1`、`thiserror 2`。
- **平台依赖**：WebView2（Win）、WKWebView（macOS 自带）、WebKitGTK 4.1（Linux）；Linux 还需要 GTK3、libsoup3 等运行库。

### 资源占用（本机实测 + 工程估算）

本机实测（Windows，1440×900，浏览 `demo-folder/`）：

| 项目 | 实测值 |
| --- | --- |
| Node 服务空闲 | 工作集约 47 MB，私有内存约 51 MB，CPU 累计约 0.08 s |
| 页面 JS 堆 | 约 9.5 MB，DOM 节点约 1,058 个 |
| 首屏加载 | 导航约 109 ms；含首次系统信息查询与字体加载，约 1.9 s 就绪 |
| 测试浏览器进程树（无头 Chromium，4 进程） | 约 334 MB（47.7 + 83.1 + 31.6 + 171.3 MB） |
| 源码体积 | `public/` 约 353 KB + `server.js` 约 60 KB，无 `node_modules` |

Rust 方案为工程估算，需以目标机器实测为准：

| 方案 | 空闲内存 | 冷启动 | 分发体积 |
| --- | --- | --- | --- |
| Rust + Tauri 2（WebView2） | 约 70–140 MB（Rust 后端约 5–15 MB，其余为 WebView 进程） | 约 0.4–1.2 s | 安装包约 3–10 MB；若捆绑 WebView2 运行时约 130 MB |
| 纯 Rust GUI（egui/iced） | 约 25–80 MB | 约 0.2–0.6 s | 单文件约 10–25 MB |

## 验证与已知限制

开发过程中使用 Playwright 对真实浏览器做了自动化回归，共 55 项断言全部通过，覆盖：新建/行内重命名/复制副本、复制粘贴、剪切粘贴与撤销、拖拽移动、键盘导航与范围选择、四视图切换与列视图展开、标签添加/移除与标签视图过滤、隐藏文件、搜索、侧边栏显隐与拖拽调宽、设置与主题切换、Apple 菜单与控制中心、快速查看（文本/图片）、回收站移入/放回/清空及磁盘一致性、窗口最小化/缩放/关闭/恢复等；另检查了 1440×900、1280×720、1024×640、860×600 四档布局无横向溢出。

已知限制（当前 v0.2.0 桌面版）：

- 未做代码签名：首次运行 exe 或 NSIS 安装包可能触发 SmartScreen 提示；仅提供 NSIS 安装包，未做 MSI。
- 仅面向 Windows 10/11（x64）；macOS / Linux 未发布桌面安装包。
- 应用内废纸篓是独立目录（`FINDER_DATA_DIR/Trash`），不是 Windows 回收站；清空后不可通过系统回收站恢复。
- 写操作持全局锁串行排队；`api_list` 一次返回完整目录，无分页；搜索上限为 9000 个条目 / 200 条结果 / 3.5 秒 / 深度 9。
- 暂不支持从系统资源管理器拖入（系统拖放已禁用以保证应用内 HTML5 拖拽）；单窗口，不支持多标签页、网络共享、压缩/解压、权限编辑。
- WebView2 透明窗口下 CSS `backdrop-filter` 无法模糊真实桌面，Liquid Glass 材质以高不透明度底色、折射边线与高光实现。
- 界面文案为英文以贴近原版 Finder；Windows 上快捷键提示仍显示 `⌘`，实际同时支持 `Ctrl`。
- `docs/phase*-report.md` 为历史阶段报告，可能落后于当前实现；最新状态以 [STATUS.md](STATUS.md) 为准。

## 后续路线

1. 代码签名 / MSI 安装包。
2. 搜索索引 `indexd`、目录列举分页 / 渐进更新。
3. 从系统资源管理器拖入、Shell 图标与右键菜单集成。
4. 原生 Windows Acrylic/Mica 与 Liquid Glass 叠加的真机实验。

## License

本项目以 [MIT License](LICENSE) 发布。内置的第三方库（`public/vendor/pdfjs`、`public/vendor/mammoth.browser.min.js`）遵循其各自许可证。
