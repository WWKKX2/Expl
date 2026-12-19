# 项目状态与交接文档（STATUS）

> 更新时间：2026-12-19 14:05 GMT+8
> 当前阶段：**Phase 0 ✅ / Phase 1 ✅ / Phase 2 🟡（Linux 可测项通过；Windows 运行时待真机）/ Phase 3 ✅（Linux 云主机实测通过；Windows 真机待验）/ Phase 4 🟡（图标、产品标识/版本/包配置、WebView2 策略完成；Linux 重建 + 23+4 单测通过；已在 Linux 云主机用 `cargo-xwin` + `makensis` 交叉编译出 Windows `expl.exe` 与 NSIS 安装包 `Expl_0.2.0_x64-setup.exe`，产物静态校验通过；**Windows 真机安装/运行/卸载待复验**，未做代码签名）。下一步：Windows 真机复验（Phase 2/3/4 清单）并回填。**
> 详细报告：`docs/phase0-report.md`、`docs/phase1-report.md`、`docs/phase2-report.md`、`docs/phase3-report.md`、`docs/phase4-report.md`（含实测截图 `docs/screenshots/phase1-*.png` … `phase4-*.png`）。
> 本文档用于把项目迁移到云电脑继续构建与开发，内容自包含；代码事实以当前工作区为准。

---

## 0. 进度快照（2026-12-19 14:05）

| 阶段 | 状态 | 说明 |
| --- | --- | --- |
| Phase 0 窗口壳 | ✅ Linux 实测（Windows 真机待验） | 无边框/透明窗口、拖动、双击最大化、绿钮最大化/还原、黄钮最小化、红钮关闭、最小尺寸 860x560；见 `docs/phase0-report.md` |
| Phase 1 Rust API 迁移 | ✅ Linux 实测（Windows 真机待验） | `server.js` 全部 `/api/*` → 20 个 Tauri 命令 + `asset://` 协议；`public/js/app.js` 的 `api()` 在桌面壳下走 `invoke`、Node 版走原 `fetch`；见 `docs/phase1-report.md` |
| Phase 2 Windows 集成 | 🟡 Linux 可测项 ✅ / 交叉类型检查 ✅（Windows 运行时待真机） | ① `crates/platform/src/win.rs`（windows-sys 0.61：`SHGetKnownFolderPath` 特殊文件夹、`GetLogicalDrives`/`GetDriveTypeW`/`GetVolumeInformationW`/`GetDiskFreeSpaceExW` 卷标容量、`explorer.exe /select,`）② `crates/app/src/watch.rs` + `api_watch` + `notify 9`（非递归单目录、180 ms 去抖 → `finder-fs-changed`）③ `app.js`：`syncWatcher()`/`autoRefreshFromWatch()`/`tauriEvent.listen` 自动刷新 ④ `tauri.conf.json` `dragDropEnabled:false` 保住 Windows HTML5 拖拽 ⑤ 从资源管理器拖入（增强）与 Shell 图标（可选）未做；见 `docs/phase2-report.md` §7 真机复验清单 |
| Phase 3 内核增强 | ✅ Linux 实测（Windows 真机待验） | ① `crates/core/src/tasks.rs`：`CancelToken`/`ProgressSnapshot`/`Tracker`，256 KB 分块受控复制（逐块查取消、取消清半成品）、跨卷移动退化为受控复制、受控删除/清空；`paste_job`/`trash_job`/`delete_from_trash_job`/`empty_trash_job` ② `crates/core/src/journal.rs`：`FINDER_DATA_DIR/ops.json`（≤300 条、tmp+rename 原子写、损坏按空） ③ `crates/app/src/jobs.rs`：`JobManager` 后台任务队列（工作线程持全局 `mutation` 锁、`finder-job` 事件 80 ms 节流、终态写日志） ④ `lib.rs` 新命令 `api_job_start/api_job_get/api_job_cancel/api_job_list/api_journal`，同步命令写日志 ⑤ 前端：`#jobPanel` 任务卡（进度/取消/Cancelling…/部分结果 Toast）、重命名 Undo、View → Activity Log… 对话框 ⑥ 四视图虚拟滚动（`VIRTUAL_MIN=300`、`V_OVERSCAN=8`；10 000 项首屏渲染 图标 4383→3 ms、列表 16892→67 ms，DOM 10000+→140/34）；探针 `phase3-probe-pass.png` + GUI 截图 `phase3-job-*.png`/`phase3-rename-undo.png`/`phase3-activity-log.png`；**暂停、目录列表 generation/渐进更新、可选 `indexd` 未做**；见 `docs/phase3-report.md` |
| Phase 4 打包发布 | 🟡 产物已交叉编译 / Windows 真机待验 | ① 图标：`scripts/make-icon.py` 生成 1024 RGBA 母版 `src-tauri/icons/app-icon-1024.png` → `cargo tauri icon` 全量重生成 `icon.ico`(16/24/32/48/64/256)、`icon.icns`、各 PNG/Square/Store；删 android/ios；预览 `docs/screenshots/phase4-app-icon.png` ② 元数据：`productName=Expl`、`version=0.2.0`、`window.title=Expl`、`publisher=Virshow`、`copyright`、`category=Utility`、描述、`license=MIT`；`bundle.windows.webviewInstallMode=embedBootstrapper(silent)`、`allowDowngrades=false`、`nsis.{installMode=currentUser, compression=lzma, languages=[English], displayLanguageSelector=false, installerIcon=icons/icon.ico}`；workspace 版本 0.2.0 ③ 新增根 `src-tauri/build.rs`（+根 dev-dep `tauri-build`）：修复 `expl.exe` 缺 `.rsrc`（图标/版本/manifest 资源只在根 bin package 链接） ④ Linux 验证：`cargo test -p finder-core -p finder-platform` = 23+4；`cargo tauri build --debug --no-bundle` exit 0（0 warning）；Xvfb 启动截图 `phase4-linux-run.png` ⑤ **Windows 交叉产物**（云主机 Linux，`cargo-xwin 0.25.0` + xwin MSVC 14.44/Win11 SDK 10.0.26100 + clang-14 + lld-link 14 + makensis 3.08[补 `Win\RestartManager.nsh`] + `nsis_tauri_utils 0.6.1` 插件）：`expl.exe` 10 855 936 B sha256 `e711b103…3e9d`（PE32+ GUI x64，含 `.rsrc`，无 VCRUNTIME140 导入=静态 VC 运行时）；`Expl_0.2.0_x64-setup.exe` 4 400 718 B sha256 `2674318b…8a32`（嵌入 WebView2 引导器，per-user，LZMA，卸载注册表+快捷方式+可选删 `%APPDATA%`/`%LOCALAPPDATA%\dev.virshow.expl`）；副本在 `dist/windows/`（已 gitignore，随同步到本机） ⑥ **未做**：代码签名（SmartScreen 提示）、MSI、Windows 真机安装/卸载/功能复验；详见 `docs/phase4-report.md` |

**现在怎么构建 / 运行（云主机）**

```bash
bash scripts/cloud-setup.sh                       # 云主机重启后先跑（系统层会回滚），幂等
export PATH="$HOME/.cargo/bin:$PATH"; export CARGO_BUILD_JOBS=2
cd src-tauri
cargo test -p finder-core -p finder-platform      # 23 + 4 单测
cargo check -p finder-app --target x86_64-pc-windows-msvc   # Windows 交叉类型检查（需 llvm-rc：apt 包 llvm，cloud-setup.sh 步骤 2b）
cargo build                                       # dev 模式：加载 devUrl http://127.0.0.1:4173（需另起 node server.js）
cargo tauri build --debug --no-bundle             # 生产模式：内嵌 ../public，产物 target/debug/expl，增量约 1 分钟
DISPLAY=:99.0 WEBKIT_DISABLE_COMPOSITING_MODE=1 WEBKIT_DISABLE_DMABUF_RENDERER=1 ./target/debug/expl &

# Windows 交叉编译 + NSIS（Linux 云主机；一次性环境见 docs/phase4-report.md §4.3：cargo-xwin 预编译、clang-14、clang 软链、nsis_tauri_utils 插件、NSIS 3.13 RestartManager.nsh）
export XWIN_ARCH=x86_64; unset RUSTFLAGS
cargo tauri build --runner cargo-xwin --target x86_64-pc-windows-msvc --bundles nsis
# 产物：target/x86_64-pc-windows-msvc/release/expl.exe
#       target/x86_64-pc-windows-msvc/release/bundle/nsis/Expl_0.2.0_x64-setup.exe
```

**当前结构要点（与下文 §3–§6 的旧描述冲突时，以这里为准）**

- `src-tauri/` 已存在：workspace（`crates/core` finder-core、`crates/platform` finder-platform、`crates/app` finder-app + 根包 `expl`），`tauri = { features = ["protocol-asset"] }`，`tauri.conf.json → app.security.assetProtocol = { enable: true, scope: ["**"] }`。
- 数据目录：`FINDER_DATA_DIR` 优先，否则 `~/.macfinder`（`tags.json` / `trash.json` / `Trash/`），Node 版与 Rust 版共用同一格式。
- 前端传输层：`app.js` 的 `tauriCore = window.__TAURI__?.core`；`api()` → `tauriApi()` 路由表 → `invoke('api_*')`；`rawUrl()` → `convertFileSrc()`；`icons.js::fileIcon()` 通过 `setRawUrlResolver(rawUrl)` 共用解析器；末尾有调试桥 `window.__finder = { api, rawUrl, state }`。
- 本目录现为 Git 仓库（`core.filemode=false`），提交历史：`3bd7e15`（Web 基线）→ `392cf3d`（环境检查）→ `5054de1`（Phase 0）→ Phase 1（见 `git log`）。
- 文件监听（Phase 2）：`refresh()` 成功分支 `syncWatcher(state.cwd)` → `invoke('api_watch', {path})`（`tauriApi` 也有 `POST /api/watch` 映射）；Rust 侧 `AppState.watcher: Arc<Mutex<Option<WatchHandle>>>`，`watch_dir()` 用 `notify::recommended_watcher` 监听单个目录（非递归），跳过 `Access` 事件，180 ms 静默期后 `app.emit("finder-fs-changed", {"path": dir})`；前端 `tauriEvent.listen` → `autoRefreshFromWatch()`（守卫：`autoRefreshBusy`/隐藏/搜索/行内改名/拖拽/模态/路径匹配）→ `refresh({keepSelection:true, silent:true})` 并恢复滚动。进入废纸篓或标签视图时 `syncWatcher(null)` 停绑。
- Windows 平台（Phase 2）：`platform/src/win.rs` 仅 `cfg(windows)` 编译；`list_drives()`/`folder_candidates()`/`disk_usage()` 按 `cfg(windows)` 分支；`tauri.conf.json` `app.windows[0].dragDropEnabled = false`（否则 Windows WebView2 接管拖放、应用内 HTML5 DnD 会失效）。
- 后台任务 / 日志 / 虚拟滚动（Phase 3）：
  - 数据：`FINDER_DATA_DIR/ops.json`（`journal::append` 新→旧，最多 300 条；`kind` ∈ `mkdir/rename/duplicate/copy/move/move-back/trash/restore/delete/empty-trash/tags`）。
  - Tauri 命令：`api_job_start(kind, payload) -> {id}`、`api_job_get(id) -> JobInfo`、`api_job_cancel(id)`、`api_job_list()`、`api_journal() -> JournalEntry[]`；`JobManager` 在 `AppState.jobs`，工作线程全程持 `AppState.mutation` 锁，每 80 ms 至多发一次 `finder-job` 事件，终态写 `ops.json` 并推送最终 `JobInfo{state: running|done|cancelled|failed, result?, error?}`。
  - 前端（`app.js`，现 4 729 行）：`runJob(kind, payload)` 先 `tauriEvent.listen('finder-job')` 再 `POST /api/jobs/start`，400 ms 轮询 `/api/job?id=` 兜底；`pasteInto/movePathsTo/trashItems/deleteTrashItems/emptyTrash` 在 `tauriCore` 下走 `runJob`，取消/部分结果有专门 Toast（`Copying was cancelled.`、`Moving stopped — …`、`Deleting was cancelled — N items deleted.`）；`updateJobCard` 渲染 `#jobPanel` 的 `.job-card`（`.job-cancel` → `POST /api/jobs/cancel`，`.job-fill` 可 indeterminate）；`undoRename(fromName, currentPath)` 用于行内/对话框重命名后的 `Renamed to “x”` + Undo Toast；`openActivityLog()` → `.mac-dialog.log-dialog`，View 菜单末尾 `Activity Log…`。
  - 虚拟滚动（`app.js` 常量 `VIRTUAL_MIN=300`、`V_OVERSCAN=8`、`LIST_ROW_H=26`、`COL_ROW_H=26`、`GALLERY_ITEM_W=89`）：图标（`.icon-v-space` + 绝对定位 `.icon-grid.v-win`，探针实测列数/行高）、列表（`.lv-top/.lv-rows/.lv-bot`）、分栏（逐列 `.cv-top/.cv-rows/.cv-bot`，`data-vcol="1"`）、画廊（`.gv-left/.gv-items/.gv-right`，`inline-block` 占位解决 WebKit flex 漏算）；`initVirtual()`/`syncVirtual(force)`/`onVirtualScroll`（capture 监听 + rAF 合并）/`virtualRevealPath`；滞回避免逐帧重建；`overflow-anchor: none` 禁滚动锚定；窗口 resize 140 ms 防抖重排图标网格。
- 打包（Phase 4）：根 `src-tauri/build.rs` + 根 package `[build-dependencies] tauri-build`（让 `cargo:rustc-link-arg-bins` 的 `resource.lib` 真正链进 `expl.exe`，`.rsrc` 含图标/manifest/版本信息）；`crates/app/build.rs` 仍负责 `generate_context!` 所在 crate 的 ACL；`dist/windows/{expl.exe,Expl_0.2.0_x64-setup.exe}` 为交叉产物（`.gitignore` 忽略 `dist/`，随同步到本机）；图标母版 `src-tauri/icons/app-icon-1024.png` 由 `scripts/make-icon.py` 生成。
- 已知限制：Windows 运行时未验证（仅 msvc 类型检查 + Linux 交叉编译产物，未在真机运行）；Windows 安装包未做代码签名（SmartScreen 提示）、MSI 未做；从资源管理器拖入未做；云主机缺 GStreamer 解码插件，MP4 快速查看显示 “This video can’t be played.”（环境问题，非代码）；Phase 3 任务线程持全局 `mutation` 锁（写命令排队）、暂停未做、`api_list` 仍一次性返回（无 generation 渐进更新）、`indexd` 未做、`search_files` 上限 `MAX_VISITED=9000`/200 条不变。

## 1. 一句话现状

- 现有版本是 **零依赖 Node.js 本地服务 + 原生 HTML/CSS/ES Modules 前端** 的仿 macOS Finder 文件管理器，功能完整、可直接运行。
- 当前计划路线（上一轮方案，待 Phase 0 验证）：**只做 Windows；用 Tauri 2 包住现有 UI，Rust 后端按 Arke 的分层与工程方式重写**，以最大限度保留 Finder 的玻璃、圆角、阴影、交通灯、Dock 等观感。
- **Tauri / Rust 代码尚未创建**；本机没有安装 `cargo` / `rustc` / `rustup`；`src-tauri/` 不存在。
- 当前目录**不是 Git 仓库**（没有 `.git`），复制到云电脑时直接拷贝整个文件夹即可（约 6.4 MB，无 `node_modules`）。

---

## 2. 立即运行（云电脑先验证现有版本）

要求：Node.js ≥ 18（本机验证版本 v22.23.4），现代浏览器（Edge / Chrome 等）。

```bash
npm start              # 启动服务并自动打开默认浏览器
npm run start:noopen   # 只启动服务
# 打开 http://127.0.0.1:4173
```

- **无需 `npm install`**：`package.json` 没有任何 dependencies，这是刻意保持的状态，不要随意加包。
- 当前交接时本机服务未在运行（`curl 127.0.0.1:4173` 无响应）；在云电脑上执行 `npm start` 即可。
- 仓库自带 `demo-folder/`，进入该目录可体验全部功能，不必用个人文件试验。
- 环境变量：`PORT`（默认 4173）、`HOST`（默认 127.0.0.1）、`FINDER_DATA_DIR`（默认 `~/.macfinder`，存放 `Trash/`、`trash.json`、`tags.json`）、`NO_OPEN=1`。
- 偏好设置存浏览器 `localStorage`（键：`macfinder.prefs.v1`、`macfinder.location.v1`）。

---

## 3. 已完成内容

### 3.1 功能

- **窗口与桌面**：macOS 风格壁纸、毛玻璃菜单栏、控制中心、Dock（运行点、悬停放大、相邻联动、弹跳、垃圾桶满/空）、Finder 窗口（12px 圆角、投影、红黄绿交通灯、关闭/最小化/缩放、双击工具栏缩放、居中标题）。
- **侧边栏**：Favorites、Locations（真实磁盘/卷）、Tags；显隐、拖拽调宽（168–380，双击复位 222）。
- **工具栏**：侧边栏开关、后退/前进、居中标题、四视图切换、排序、分享、标签、更多、可展开搜索框；窄屏自动收起次要按钮。
- **四种视图**：图标、列表（可展开层级/表头排序/行内重命名）、列（级联列+文件预览）、画廊（大预览+元数据+胶片条）。
- **文件操作**：新建文件夹、重命名、复制/剪切/粘贴、复制副本、拖拽移动、移入废纸篓/放回/立即删除/清空、撤销 Toast、七色标签、递归名称搜索、快速查看（文本/图片/PDF/音视频/文件夹摘要）、显示简介、隐藏文件、打开方式、在资源管理器中显示。
- **主题与持久化**：明/暗/跟随系统；设置面板（外观、默认视图、侧边栏、路径栏、隐藏文件、文件夹置顶、重置）。
- **键盘**：macOS 快捷键标签（⌘）保留；Windows/Linux 同时接受 `Ctrl` 作为 `⌘`；方向键/Shift 扩选/类型首字母定位/空格快速查看/Enter 重命名/Delete 或 ⌘⌫ 移入废纸篓等。
- **自动刷新**：窗口重新获得焦点时刷新当前目录（保留选中与滚动）；无后台常驻文件监听。

### 3.2 本轮补齐与修复（相对初始脚手架）

- 补齐 `public/js/app.js` 启动引导 `initApp()`、工具栏图标注入、全局快捷键、模态键分发、拖拽移动（内容区文件夹/侧边栏/路径栏/标题）、焦点自动刷新。
- 修复：跨目录复制被错误追加 `copy` 后缀（`uniqueCopyName` 的 `alwaysCopy` 区分 duplicate 与 paste）；标签视图移除标签后不刷新；Windows 回收站清空/永久删除遇文件锁失败（改为逐项删除 + 最多 20 次重试 + 只清理成功项索引）。
- 视觉修正：标题按 Finder 方式居中于整个窗口；侧边栏图标改苹果蓝；控制中心“Hidden Files”不再换行；Toast 上移避免遮挡路径栏；拖拽源半透明反馈。
- 安全/稳定性：Windows 打开文件从 `cmd /c start` 改为 `explorer.exe` 避免 shell 注入；清空/删除失败会返回 500 并保留索引。

### 3.3 验证记录

- **Playwright 自动化**：功能断言 **31/31**，扩展断言 **24/24**，共 55 项全部通过。覆盖：新建/行内重命名/复制副本、复制粘贴、剪切粘贴与撤销、拖拽移动、键盘导航/扩选、四视图切换与列视图展开、标签添加/移除与标签视图过滤、隐藏文件、搜索、侧边栏显隐/调宽、设置与主题、Apple 菜单/控制中心、快速查看（文本/图片）、回收站移入/放回/清空及磁盘一致性、窗口最小化/缩放/关闭/恢复。
- **布局**：1440×900、1280×720、1024×640、860×600 四档无横向溢出，标题与控件无重叠。
- **静态检查**：ESLint 0 error（仅 9 个未使用变量 warning）；`node --check server.js`、`node --input-type=module --check < public/js/app.js` 通过。
- **资源实测（Windows，1440×900，demo-folder）**：Node 服务空闲工作集 47.1 MB / 私有 50.6 MB；页面 JS 堆 9.5 MB；DOM 约 1,058 节点；首屏约 1.9 s 就绪；无头 Chromium 进程树约 334 MB。
- 测试脚本与 Playwright 依赖已清理，不在仓库内；云电脑如需回归，可临时用独立目录安装 Playwright，**不要装进项目根目录**（npm 会沿目录向上查找 `package.json`，曾导致根目录被写入 dependencies）。

---

## 4. 文件地图

| 路径 | 作用 | 规模 |
| --- | --- | --- |
| `server.js` | 零依赖 Node HTTP 服务：静态资源、`/api/*`、回收站/标签索引、系统集成 | 约 1,500 行 / 58 KB |
| `public/index.html` | 应用外壳：桌面、菜单栏、窗口、Dock、根节点 | 4.8 KB |
| `public/styles.css` | 导入四个 CSS 文件 | 127 B |
| `public/css/base.css` | 主题变量、菜单栏、控制中心、基础控件 | 504 行 |
| `public/css/window.css` | 窗口、交通灯、侧边栏、工具栏、路径栏、Dock、响应式 | 622 行 |
| `public/css/views.css` | 图标/列表/列/画廊视图、Toast、拖拽态 | 743 行 |
| `public/css/overlays.css` | 弹窗、右键菜单、快速查看、简介、设置、关于 | 648 行 |
| `public/js/app.js` | 状态机、渲染、事件、快捷键、拖拽、弹层、启动 | 4,044 行 / 168 KB |
| `public/js/icons.js` | 内联 SVG 图标雪碧图与图标选择 | 497 行 / 40 KB |
| `public/fonts/inter-var.woff2` | 界面字体（离线） | 48 KB |
| `demo-folder/` | 体验/截图用示例目录（文档、JSON、4 张 PNG、嵌套工程文件夹、空目录） | 25 个文件 / 35 KB |
| `README.md` | 功能、架构、API、快捷键、Rust 评估摘要 | 255 行 |
| `docs/rust-tauri.md` | Rust 适配性、Tauri 迁移代码、环境/依赖/资源估算 | 611 行 |
| `docs/screenshots/` | 6 张 README 预览图（2x） | 约 5.9 MB |
| `.workbuddy-ai/memory/` | 工作区日志（项目数据，不要删） | 小 |
| `STATUS.md` | 本文件 | — |

**尚不存在**：`src-tauri/`、`Cargo.toml`、`Cargo.lock`、任何 `.rs` 文件、`node_modules/`、`package-lock.json`、`.git/`。

---

## 5. 已确定的技术决策

1. **平台**：当前只做 **Windows 10/11 x64**；不再把 macOS 原生作为本轮目标（现有 Web UI 仍可在其他系统浏览器运行）。
2. **路线**：**Tauri 2 + Rust 后端 + 现有 Web UI**。不采用纯 Rust + GPUI 重写，原因是 Finder 的毛玻璃、圆角、阴影、SVG 图标、输入法/拖拽/弹层用现有 HTML/CSS 已经实现且观感最好，GPUI 重画成本高、降级风险大。
3. **Arke 的定位**：**只借鉴编写方式与架构，不复制其代码**。
   - Arke 是 Rust + GPUI 生产级项目（约 1,032 个 `.rs`、24.8 MB 源码、11 个业务 crate + 3 个工具 crate、third_party 补丁 GPUI），许可证 **AGPL-3.0-only**；复制/修改其代码会使衍生作品受 AGPL 约束。保持当前项目 MIT 的前提是 clean-room 重写。
   - 借鉴点：按职责拆 crate 且依赖单向、平台层 trait + fake、UI/渲染不做 IO、后台任务与取消/撤销、列表 generation/版本号、设计 token/组件规范、严格 lint 与测试。
   - 不借鉴：GPUI 界面实现、Arke 的 Windows 11 风格布局、Rust 1.100 固定工具链、third_party 补丁。
4. **保持前端零 npm 依赖**：Tauri 2 开启 `app.withGlobalTauri: true`，前端用 `window.__TAURI__`（`invoke`、窗口 API），不引入 `@tauri-apps/api` 或打包器；开发期 `devUrl` 继续连 `http://127.0.0.1:4173` 热刷新，发布时 `frontendDist: "../public"` 内嵌静态资源。
5. **回收站**：先沿用应用托管回收站（`FINDER_DATA_DIR/Trash` + 索引），保证“放回原处”和跨平台一致；是否切系统回收站后续再评估。
6. **真玻璃策略**：默认保留“页面内壁纸 + CSS `backdrop-filter`”（与浏览器观感一致，Win10/11 可用）；增强模式用 `window-vibrancy` 或 `windows` crate 调 DWM Mica/Acrylic。Win11 圆角用 DWM `DWMWA_WINDOW_CORNER_PREFERENCE`，Win10 用 CSS 圆角兜底。
7. **构建产物位置**：建议把 Cargo 缓存与 `target/` 放 D 盘（或云电脑数据盘），避免 C 盘爆满；不要提交 `target/`。

---

## 6. 下一阶段方案（待执行）

### 6.1 目标结构

```text
Expl/
├─ public/                      # 现有 Finder UI，保持为视觉唯一来源
├─ src-tauri/
│  ├─ Cargo.toml                # workspace
│  ├─ tauri.conf.json           # 无边框/透明窗口、withGlobalTauri、frontendDist
│  ├─ capabilities/default.json
│  ├─ src/main.rs               # 入口，调用 finder_app::run
│  └─ crates/
│     ├─ core/                  # finder-core：条目模型、排序过滤、路径、任务队列、操作日志、搜索
│     ├─ platform/              # finder-platform：Windows 实现（已知文件夹、磁盘、回收站、Shell、DWM、监听）
│     └─ app/                   # finder-app：Tauri commands、状态、事件、窗口控制
├─ server.js                    # 开发期浏览器回退/对照，稳定后退役
└─ docs/
```

### 6.2 分阶段任务（带验收标准）

**Phase 0：环境 + 窗口壳验证（先做，0.5–1 天）** — ✅ 2026-12-19 云主机 Linux 实测（Windows 真机项：Mica/圆角/WebView2 待复验）
- [ ] 安装/确认：rustup + stable-msvc、VS C++ 工作负载、WebView2、Tauri CLI 2（见第 7 节）。〔Linux 侧 rustup/cargo 1.100.1/tauri-cli 2.13.1 已装；**Windows 侧待做**〕
- [x] 创建 `src-tauri/` 最小工程：`decorations: false`、`transparent: true`、`resizable: true`、`withGlobalTauri: true`、`frontendDist: "../public"`。
- [x] 让现有 UI 在 Tauri 窗口内完整显示：字体、SVG、`backdrop-filter`、Dock 放大、暗色主题正常。〔Linux/Xvfb 浅色主题实测；暗色/Dock 放大未逐项复测〕
- [ ] 验证 Win11 无边框 + 透明 + 圆角 + 阴影 + 拖动 + 边缘缩放；交通灯接入窗口 API（最小化/最大化/关闭）；工具栏空白 `data-tauri-drag-region`。〔Linux 等价项已验证（§Phase0 报告）；**Win11 圆角/阴影/DWM 待真机**〕
- [ ] 验证可选 Mica/Acrylic 真玻璃；确认默认模式与降级路径。
- [x] **验收（Linux 云主机）**：视觉与浏览器版无可见降级，窗口可拖动/缩放/最小化/关闭。（Win10/11 差异记录待真机）
- [x] 若窗口壳方案不达标：先退到“系统边框 + 内部壁纸玻璃”，不要直接转 GPUI。〔方案已达标，未启用退路〕

**Phase 1：Rust API 迁移（2–3 天）** — ✅ 2026-12-19 云主机 Linux 实测（探针 47/47 + UI 交互；Windows 运行时待真机复验）
- [x] 在 `public/js/app.js` 的 `api()` 处接入传输层适配：检测 `window.__TAURI__` 走 `invoke`，否则走原 `fetch`；其余前端逻辑不动。
- [x] 迁移命令：`info`、`list`、`item`、`raw`/asset、`text`、`search`、`mkdir`、`rename`、`duplicate`、`paste`、`move-back`、`trash`(GET/POST)、`restore`、`trash/delete`、`trash/empty`、`tags`(GET/POST)、`tag-files`、`open`、`reveal`。
- [x] DTO 字段与现有前端完全一致（`path/parent/name/items/free/total/root`、`isDirectory/isSymlink/isImage/isText/isPdf/isAudio/isVideo/kind/ext/hidden/mtime/size` 等）。
- [x] 错误以字符串返回，前端现有 `api()` 错误处理可直接使用；POST 参数注意 Tauri 2 的 camelCase 映射。
- [x] **验收（Linux 云主机）**：不启动 Node 服务，生产模式二进制内嵌 `public/` 实测——集成探针 47/47（20 个路由全部命令 + 错误映射 + asset 协议）+ 真实 UI 交互（列表/缩略图/图片·文本·PDF 快速查看/搜索/标签视图/废纸篓/放回/关于）；夹具为 `/tmp/expl-p1-home`（等价 demo-folder），未逐项回归 `demo-folder/` 本身；视频预览受云主机缺 GStreamer 解码插件限制。Windows 运行时待真机复验。

**Phase 2：Windows 集成（1.5–2.5 天）** — 🟡 2026-12-19 云主机 Linux 可测项实测 + msvc 交叉类型检查通过；Windows 运行时待真机复验（`docs/phase2-report.md` §7 清单）
- [x] 系统信息：主目录、桌面/文稿/下载/图片/音乐/视频/程序目录、真实磁盘卷标与容量（`windows-sys 0.61`：`SHGetKnownFolderPath` + `GetLogicalDrives`/`GetDriveTypeW`/`GetVolumeInformationW`/`GetDiskFreeSpaceExW`，替代 PowerShell）。〔已实现并通过 `--target x86_64-pc-windows-msvc` 类型检查；**Windows 运行时待真机**；`drive_name` 规则有单测〕
- [x] 打开文件/定位：`explorer.exe`、`/select,`；验证含空格、中文、`&` 的路径。〔参数构造 `explorer_select_arg()` 有单测（空格/中文/`&` 原样单参数传入，不经 cmd.exe）；Linux 等价路径 `xdg-open`；**Windows 真机待验**〕
- [x] 剪贴板/拖拽：至少保证应用内拖拽；从资源管理器拖入（Tauri drag-drop 事件）列为增强。〔应用内拖拽 Linux/Xvfb 实测通过（拖到文件夹 → 高亮 → 移动落盘 + Undo 提示，`phase2-drag-*.png`）；`tauri.conf.json` 设 `dragDropEnabled:false` 以免 Windows WebView2 接管拖放破坏 HTML5 DnD；**从资源管理器拖入未做（增强项）**；Windows 真机待验〕
- [x] 文件监听：`notify`（ReadDirectoryChangesW）做防抖刷新，替代仅焦点刷新。〔notify 9，非递归单目录，180 ms 静默期；探针 16/16（`phase2-probe-16-pass.png`）+ UI 实测：外部增/删/新建自动出现、导航换绑、废纸篓停绑、返回重绑、行内改名不被打断；**Windows `ReadDirectoryChangesW` 运行时待真机**〕
- [x] 回收站：沿用 `FINDER_DATA_DIR/Trash` 索引与重试逻辑；路径长度 >230 加 `\\?\`。〔Phase 1 内核已实现（`finder-core::fsops::fs_path` + trash 单测）；**Windows >230 长路径真机待验**〕
- [ ] 可选：Shell 图标/缩略图（保留现有 SVG 图标作为默认，缩略图可用 `image` crate 或 Windows Shell）。〔未做（可选项）〕

**Phase 3：Arke 风格内核增强（3–5 天，可迭代）** — ✅ 2026-12-19 云主机 Linux 实测（探针 A1–E11 全 PASS + GUI 实测；Windows 真机待复验；`docs/phase3-report.md`）
- [x] 后台任务队列：复制/移动/删除支持进度、取消（暂停后置）。〔`finder-core::tasks` 受控复制 256 KB 分块逐块查 `CancelToken`、取消清半成品；`finder-app::jobs::JobManager`（`api_job_start/get/cancel/list`，`finder-job` 事件 80 ms 节流 + 400 ms 轮询兜底）；探针 A/B 段 + GUI：进度卡 `phase3-job-progress.png`、完成 `phase3-job-done.png`、`Cancelling…` `phase3-job-cancelling.png`、`Copying was cancelled.` + 残留清空 `phase3-job-cancelled.png`；**暂停未做（按计划后置）**；Windows 真机待验〕
- [x] 前端四视图虚拟滚动（超过 `VIRTUAL_MIN=300` 项启用；STATUS 原写「约 2,000 项」，实测将阈值降到 300 更早启用；10 000 项首屏渲染 图标 4 383→3 ms、列表 16 892→67 ms，DOM 10000+→140/34，滚动 avg 257.6/242.5/102.8 ms 对比空转基线 113–128 ms）。〔图标/列表/分栏/画廊全部窗口化；探针 E1–E11；**目录列表 generation + 渐进更新未做**：`api_list` 仍一次性返回（10 000 项 462 ms）〕
- [x] 操作日志/撤销（复制、移动、删除、重命名）。〔`FINDER_DATA_DIR/ops.json` ≤300 条（`journal.rs`）；复制/移动/删除/清空沿用并扩展 Undo Toast（含取消后的部分结果）；新增重命名 Undo（`phase3-rename-undo.png` + 点击 Undo 落盘恢复实测）；View → Activity Log…（`phase3-activity-log.png`，9 条记录含 Rename/Mkdir/Copy）；**日志仅 Rust 侧写，Node 版不写**〕
- [ ] 可选 `indexd`：NTFS MFT/USN 文件名索引实现全盘快速搜索；先用 `notify` + SQLite/JSON 做小规模版本。〔未做（可选项）；搜索仍为 `fsops::search_files`，10 000 项目录搜索 592 ms 命中 1 条，受 `MAX_VISITED=9000` 上限约束〕
- [x] **验收**：1 万项目录可流畅滚动/切换视图/搜索不冻结 UI。〔Linux/Xvfb 软件渲染 10 000 项夹具实测：E1/E3–E11 全 PASS；`docs/phase3-report.md` §4.2–4.3；**Windows 真机复验清单见报告 §7**〕

**Phase 4：打包发布（1–2 天）** — 🟡 图标/元数据/配置 + Linux 交叉编译产物完成；Windows 真机安装/卸载待验（`docs/phase4-report.md`）
- [x] 应用图标（`.ico` 等）、产品名、版本、标识符；NSIS 或 MSI 安装包。〔图标：`scripts/make-icon.py` → `cargo tauri icon` 全量重生成（`icon.ico` 6 帧、`icon.icns`、PNG/Square/Store）；Expl 0.2.0 / `dev.virshow.expl`；NSIS 安装包在 Linux 云主机交叉编译产出 `Expl_0.2.0_x64-setup.exe`（4.20 MiB，sha256 `2674318b…8a32`）并静态审计 installer.nsi；MSI 未做〕
- [x] WebView2 安装策略（Win11 自带；Win10 引导安装或离线捆绑）。〔`webviewInstallMode = embedBootstrapper + silent`：安装包内嵌 `MicrosoftEdgeWebview2Setup.exe` 1.99 MB，缺 Runtime 时静默引导安装；离线 Fixed Version / offlineInstaller 未做〕
- [ ] 回归：四视图、重命名、拖拽、标签、快速查看、回收站、设置、暗色、窗口控制、安装/卸载。〔四视图/重命名/拖拽/标签/快速查看/回收站/设置/暗色/窗口控制已在 Linux/Xvfb 及探针中验证；**安装/卸载与 Windows 真机全量回归待真机**（清单见报告 §7）〕
- [ ] 可选代码签名；未签名需说明 SmartScreen 提示。〔未签名；已在 README 与报告 §6 说明 SmartScreen 提示〕
- [ ] **验收**：干净 Windows 机器可安装、启动、浏览 `demo-folder/`、卸载无残留。〔**待真机**；产物已同步到本机 `dist\windows\`，按 `docs/phase4-report.md` §7 执行〕

---

## 7. 云电脑需要安装的环境与空间

### 7.1 当前机器已具备 / 缺失

- 已有：Node.js v22.23.4、npm 10.9.9、Git、Windows SDK 10.0.26100、Visual Studio 目录（C++ 工作负载是否完整未验证）。
- 缺失：`rustup`、`rustc`、`cargo`、Tauri CLI。
- 注意：云电脑可能是全新环境，按下面清单从头检查。

### 7.2 安装清单

1. **rustup + Rust stable MSVC 工具链**（不需要 Arke 的 1.100/GPUI）：
   ```powershell
   # 安装 rustup 后
   rustup default stable
   rustup target add x86_64-pc-windows-msvc
   rustup component add rustfmt clippy
   ```
2. **Visual Studio Build Tools**（若未装 C++ 工作负载）：勾选“使用 C++ 的桌面开发”，包含 MSVC v143+ 与 Windows 10/11 SDK；在 **x64 Native Tools Command Prompt** 中确认 `where cl`、`where link`。
3. **WebView2 Runtime**：Win11 自带；Win10 安装 Evergreen Bootstrapper。检查注册表项 `HKLM:\SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}` 的 `pv` 是否非空。
4. **Tauri CLI 2**：
   ```powershell
   cargo install tauri-cli --version "^2"
   cargo tauri --version
   ```
5. **可选**：VS Code + rust-analyzer；离线打包预装 NSIS 3 / WiX 3.14；代码签名证书（发布时）。

### 7.3 验证命令

```powershell
node -v
npm -v
rustc -V
cargo -V
rustup show
cargo tauri --version
# x64 Native Tools Command Prompt
where cl
where link
```

### 7.4 磁盘空间

| 项目 | 估算 |
| --- | --- |
| Rust 工具链（stable MSVC + 组件） | 1.5–2.5 GB |
| VS Build Tools C++ 工作负载 + Windows SDK（若缺） | 4–8 GB；已装则 0 |
| Tauri CLI + Cargo 注册表/源码缓存 | 0.8–1.5 GB |
| `src-tauri/target/`（debug + release，会增长） | 2–6 GB，可 `cargo clean` |
| NSIS/WiX 打包缓存 | 0.1–0.3 GB |
| **合计预留** | **MSVC 已完整约 6–10 GB；需补装 C++ 工作负载约 12–18 GB** |

建议云电脑至少留 **20 GB** 可用；把 `CARGO_HOME`、`CARGO_TARGET_DIR` 指到数据盘可减轻系统盘压力。当前项目本身仅约 **6.4 MB**（其中截图 5.9 MB）。

### 7.5 运行时资源目标（估算，落地后需实测）

- Rust 后端常驻 5–15 MB；WebView2 空闲 60–120 MB；整体约 70–140 MB（当前 Node + 浏览器约 300–450 MB）。
- 安装包 3–10 MB；安装后约 15–30 MB；冷启动约 0.4–1.2 s。

---

## 8. 云电脑开工步骤（建议顺序）

1. 复制整个 `Expl/` 文件夹到云电脑（含 `public/`、`server.js`、`demo-folder/`、`docs/`、`README.md`、`STATUS.md`、`.workbuddy-ai/`）；**不需要** `node_modules`。
2. 先跑 `npm start`，打开 `http://127.0.0.1:4173`，进入 `demo-folder/` 确认现有版本正常；可再跑 `npm run start:noopen` 验证 API。
3. 安装第 7 节环境；逐条执行验证命令。
4. 建议先 `git init && git add -A && git commit -m "web version baseline"`，后续 Tauri 改动可回滚（当前目录没有 Git）。
5. 按 Phase 0 开始：只搭 Tauri 最小壳加载现有 `public/`，先验收玻璃/圆角/无边框/拖拽/交通灯，再进入 API 迁移。
6. 给协作者/AI 的约束：
   - **不要重写现有 UI**，`public/` 是视觉唯一来源；先适配传输层。
   - **不要复制 Arke 代码**；只借鉴架构；项目保持 MIT。
   - **不要给根 `package.json` 随意加依赖**；Tauri 用 `withGlobalTauri` 保持前端零 npm 依赖。
   - 改动 Rust 后先 `cargo fmt --check`、`cargo clippy -- -D warnings`、`cargo test`。
   - 不要把 `target/`、`node_modules/`、`src-tauri/target/` 提交进仓库。

---

## 9. 已知限制与风险

- 现有 Web 版：应用内回收站不是 Windows 回收站；无后台文件监听；图标/列表未虚拟滚动（>5,000 项变慢）；搜索上限 200 条 / 3.5 秒 / 9,000 项 / 深度 9；单窗口；Quick Look 依赖浏览器解码（HEIC/RAW 可能不支持）；界面英文、Windows 上提示仍显示 ⌘ 但支持 Ctrl。
- Tauri 迁移风险：无边框透明窗口在 Win10/11 表现不同（圆角/阴影/缩放）；`backdrop-filter` 在 WebView2 正常，但真 Mica/Acrylic 需额外 DWM 调用并测试性能；WebView2 版本/显卡差异；`assetProtocol` 权限范围；从资源管理器拖入与系统右键菜单成本较高；Windows 文件锁导致删除失败需重试。
- 许可证：Arke 为 AGPL-3.0-only；任何代码级复用都需重新评估许可证与 NOTICE，不能把 Arke 代码直接放进 MIT 项目。
- Phase 3（Linux 侧实测后的遗留）：后台任务线程全程持全局 `mutation` 锁（复制/移动/删除运行期间新建/改名等写命令排队，读操作不受影响）；暂停/继续未做；任务注册表仅内存（重启后任务列表清空，`ops.json` 保留）；`ops.json` 仅 Rust 侧写入；虚拟滚动 >300 项启用、图标窗口化行高 120 px 且去 drop-shadow、列表/分栏行高 26 px；`api_list` 一次性返回无渐进更新；`indexd` 未做；Windows 真机待验（跨卷 `ERROR_NOT_SAME_DEVICE` 退化移动、WebView2 多线程表现、GPU 合成下帧时间）。

---

## 10. 参考与代理

- Arke 仓库：<https://github.com/Koimsurai/Arke>（Rust + GPUI，AGPL-3.0-only，v0.14.0，Windows 10/11 + Linux 预览，macOS 无时间表；README 称约 1.0 才开放 PR）。
- Arke 架构文档：`docs/architecture.md`；设计规范：`docs/design.md`；贡献指南：`CONTRIBUTING.md`。
- GitHub 加速代理（拉取 Arke 或其他仓库时使用，按顺序尝试）：
  1. `https://gh-proxy.com/` + 原始 URL，例如 `https://gh-proxy.com/https://raw.githubusercontent.com/Koimsurai/Arke/main/README.zh-CN.md`
  2. `https://gh.07150721.xyz/` + 原始 URL
  3. `https://cfgh.ikgy.top/` + 原始 URL
  4. 代理都不可用时回退直连 `https://github.com`
- 本机此前调研已用 `gh-proxy.com` 成功拉取 Arke 的 README、`docs/architecture.md`、`docs/design.md`、`Cargo.toml`、`rust-toolchain.toml` 与仓库树（无需在云电脑重新拉取，除非要读 Arke 源码）。
- 本机用户级长期记忆 `MEMORY.md` 已记录上述代理；换到云电脑后以本文档为准。

---

## 11. 待办总览

- [x] Web 版功能实现与缺陷修复
- [x] 自动化回归（55 项）与响应式检查
- [x] README、Rust/Tauri 评估文档、预览截图、demo 目录
- [x] Arke 调研与路线决策（Windows-only，Tauri 2 + 现有 UI，借鉴架构不复制代码）
- [x] 长期记忆写入代理
- [ ] **云电脑：安装 Rust/MSVC/WebView2/Tauri CLI 并验证**
- [x] **Phase 0：Tauri 壳 + 玻璃/圆角/无边框窗口验证**（Linux 云主机通过；Windows 真机项待验）
- [x] Phase 1：Rust API 迁移（Linux 云主机通过；Windows 运行时待真机复验）
- [x] Phase 2：Windows 集成（磁盘、监听、打开/定位、拖拽）〔Linux 实测 + msvc 交叉类型检查通过；Windows 运行时与增强项「从资源管理器拖入」待真机/后续〕
- [x] Phase 3：后台任务队列（进度/取消）、操作日志与重命名撤销、四视图虚拟滚动〔Linux 云主机实测 + msvc 交叉类型检查通过；Windows 真机待验；暂停、目录 generation 渐进更新、可选 `indexd` 未做〕
- [ ] Phase 4：打包安装与回归〔图标、产品标识/版本/NSIS+WebView2 配置、根 `build.rs` 资源链接修复、Linux 交叉编译出 Windows `expl.exe` + NSIS 安装包并静态校验通过；**Windows 真机安装/启动/卸载与全量回归待验**；代码签名/MSI 未做〕
