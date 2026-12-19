# Phase 2 报告：Windows 集成（卷信息 / KnownFolder / 文件监听 / 拖拽配置）

> 日期：2026-12-19（GMT+8）　环境：豆包云主机 `vm`（Ubuntu 22.04 / Xvfb `:99.0`），**未在本机 Windows 上做任何操作**
> 上一阶段：`docs/phase1-report.md`（commit `12d0c04`）　本阶段提交：见 `git log` 最新一条
> 截图索引：`docs/screenshots/phase2-*.png`

## 1. 结论

| 项 | 状态 | 说明 |
| --- | --- | --- |
| Windows 平台实现（`win.rs`） | ✅ 已实现 + **msvc 目标交叉类型检查通过** | KnownFolder、逻辑驱动器（类型/卷标/容量）、`explorer.exe` 定位参数；**运行时行为待 Windows 真机复验** |
| 文件监听（notify 9 + `api_watch` + 前端自动刷新） | ✅ Linux 实测通过 | 探针 16/16；外部增删改在去抖 180 ms 后自动刷新 UI，切换目录 / 进入废纸篓 / 返回目录均正确换绑或停绑 |
| 应用内拖拽 | ✅ Linux 实测通过（Xvfb + xdotool 合成拖拽） | 文件拖到 Projects 文件夹：高亮放置目标 → 松开后移动落盘 + 提示条；见 `phase2-drag-*.png` |
| 拖拽配置（Windows HTML5 DnD） | ✅ 已改配置 | `tauri.conf.json` 加 `"dragDropEnabled": false`，避免 WebView2 接管拖放导致应用内 HTML5 拖拽在 Windows 上失效 |
| 从资源管理器拖入（增强项） | ⏸ 未做 | STATUS 原本即列为增强；与 `dragDropEnabled:false` 互斥，留待后续（见 §7） |
| Shell 图标 / 缩略图（可选项） | ⏸ 未做 | 保留现有 SVG 图标 + 图片文件缩略图 |
| 回收站 / 长路径 | ✅ 沿用 Phase 1 内核 | 自管 `FINDER_DATA_DIR/Trash` 索引 + Windows 长路径 `\\?\` 前缀（`finder-core::fsops`，16 单测）；Windows 真机待验 |
| 单元测试 | ✅ 16（core）+ 4（platform） | 新增 2 个 platform 测试：`drive_name_rules`、`explorer_select_arg_keeps_spaces_cjk_ampersand` |
| 交叉类型检查 | ✅ `cargo check -p finder-app --target x86_64-pc-windows-msvc` | `Checking finder-platform` + `Checking finder-app` 均通过；需要 `llvm-rc`（见 §4） |

**一句话**：Phase 2 中可在 Linux 云主机验证的部分（文件监听全链路、自动刷新 UI、应用内拖拽、单元测试、Windows 目标类型检查）全部通过；Windows 专属运行时行为（真实卷标/容量、KnownFolder 重定向、`ReadDirectoryChangesW`、`explorer.exe /select,`）代码已写完并通过 msvc 类型检查，但**未在 Windows 真机运行**，需真机复验（§7 给了逐项清单）。

---

## 2. 代码地图（本次新增 / 修改）

| 文件 | 变更 |
| --- | --- |
| `src-tauri/crates/platform/src/win.rs` | **新增**（`cfg(windows)`）：`known_*`（`SHGetKnownFolderPath` + `CoTaskMemFree`）、`logical_drives()`、`disk_usage()`，含 2 个 Windows-only 单测 |
| `src-tauri/crates/platform/src/lib.rs` | 重写特殊文件夹/磁盘组装：`folder_candidates()` 分 `cfg(windows)`（KnownFolder 优先，`%USERPROFILE%\Desktop` 等回退，Applications 追加 `%APPDATA%`、`%ProgramData%` 开始菜单目录）与 `cfg(not(windows))`；`list_drives()` windows 分支改走 `win::logical_drives()` + `drive_name()`；`disk_usage()` windows 分支走 `win::disk_usage`；新增 `explorer_select_arg()` 并用于 `reveal_in_os()` |
| `src-tauri/crates/platform/Cargo.toml` | `[target.'cfg(windows)'.dependencies] windows-sys = "0.61"`，features：`Win32_Foundation`、`Win32_Storage_FileSystem`、`Win32_UI_Shell`、`Win32_System_Com` |
| `src-tauri/crates/app/src/watch.rs` | **新增**：`WatchHandle{path, stop, watcher}`（`Drop` 置 `stop` 后析构 watcher，闭包里的 `mpsc::Sender` 随析构断开 → 去抖线程退出）；`watch_dir(app, dir)`：`notify::recommended_watcher`（跳过 `EventKind::Access(_)`）→ `watch(dir, NonRecursive)` → 线程 `recv()` + `recv_timeout(QUIET_MS = 180 ms)` 静默期循环 → `app.emit("finder-fs-changed", {path})` |
| `src-tauri/crates/app/src/lib.rs` | `mod watch;`；`AppState` 新增 `watcher: Arc<Mutex<Option<watch::WatchHandle>>>`；新增命令 `api_watch(app, path: Option<String>) -> OkResult`（空/None 停止；否则 `normalize_path` 并校验 `is_dir()`；同目录幂等；不同则先 `*guard = None` 再 `watch::watch_dir`）；注册进 `generate_handler!` |
| `src-tauri/crates/app/Cargo.toml` | `notify = "9"`（9.0.0，edition 2024） |
| `src-tauri/Cargo.lock` | 新增 notify 9 及其依赖（inotify 0.11 / mio 等） |
| `src-tauri/tauri.conf.json` | `app.windows[0]` 加 `"dragDropEnabled": false`（理由见 §3.3） |
| `public/js/app.js`（仍为 CRLF，4185 行，+50 行） | ① `tauriEvent`（`window.__TAURI__.event.listen`）② `syncWatcher(target)` + `watchedPath/watchSeq`（在 `refresh()` 成功分支 `state.lastRefresh = Date.now();` 之后调用 `syncWatcher(loc.kind === 'folder' ? state.cwd : null)`）③ `autoRefreshFromWatch(ev)`（`autoRefreshBusy` 互斥 + 静默期守卫：`search.active / inlineRenameState / dragPaths / modalStack / document.hidden / payload.path !== state.cwd`，`captureScroll → refresh({keepSelection:true, silent:true}) → restoreScroll`）④ `initApp()` 末尾 `tauriEvent.listen('finder-fs-changed', ev => autoRefreshFromWatch(ev))` ⑤ `tauriApi()` 路由表加 `POST /api/watch → invoke('api_watch', { path: b.path ?? null })` |
| `scripts/cloud-setup.sh` | 新增步骤 2b：缺 `llvm-rc` 时 `apt-get install -y llvm`（Windows 目标 cargo check 需要，系统层重启回滚后重跑脚本可恢复） |
| `src-tauri/gen/schemas/windows-schema.json` | 交叉检查时由 tauri-build 生成的 Windows 目标 schema（与 `linux-schema.json` 并列，随提交入库） |

### 2.1 Windows 平台实现对照（`server.js` PowerShell → `windows-sys` 0.61）

| 能力 | server.js（旧） | Rust（Phase 2，`win.rs`） | 一致性 |
| --- | --- | --- | --- |
| 特殊文件夹 | `[Environment]::GetFolderPath('Desktop'/'MyDocuments'/'MyPictures'/'MyMusic'/'MyVideos'/'Programs')`，Downloads = `%USERPROFILE%\Downloads` | `SHGetKnownFolderPath(FOLDERID_Desktop / Documents / Downloads / Pictures / Music / Videos / Programs, KF_FLAG_DEFAULT=0, null)` + `CoTaskMemFree`；失败回退 `%USERPROFILE%\<Desktop|Documents|Downloads|Pictures|Music|Videos>` | 语义对齐（KnownFolder 支持 OneDrive 等重定向；server.js 的 `GetFolderPath` 底层同样是 KnownFolder） |
| 程序目录回退 | `C:\ProgramData\Microsoft\Windows\Start Menu\Programs` | `FOLDERID_Programs` → `%APPDATA%\Microsoft\Windows\Start Menu\Programs` → `%ProgramData%\Microsoft\Windows\Start Menu\Programs` | 覆盖更全 |
| 逻辑磁盘 | `Get-CimInstance Win32_LogicalDisk`，`DriveType -in 2,3,4` | `GetLogicalDrives()` 位掩码 → `GetDriveTypeW("X:\")`，只保留 2(可移动)/3(固定)/4(网络) | 一致（CD-ROM 5 / RAM 6 跳过） |
| 卷标 | `VolumeName` | `GetVolumeInformationW(root, vol[261], …)` → trim | 一致 |
| 容量 | `Size` / `FreeSpace` | `GetDiskFreeSpaceExW(root, &freeToCaller, &total, &totalFree)`，取 (可用=freeToCaller, 总=total)；失败 (0,0) | 一致 |
| 显示名 | `driveName`：`C:`→`Macintosh HD`；有卷标→`卷标 (X:)`；否则 `Local Disk (X:)` | `drive_name(id, volume_name)` 同规则（`C:` 比较不区分大小写）；`isSystem = id == "C:"`；`type = GetDriveTypeW` 数值 | 一致（`drive_name_rules` 单测覆盖） |
| 打开 / 定位 | `explorer.exe <path>` / `explorer.exe /select,<path>` | Phase 1 已有 `spawn_detached("explorer.exe", …)`；Phase 2 抽出 `explorer_select_arg(target) = "/select,{target}"`，整段作为**单个参数**传给 `Command`（不经过 cmd.exe，空格由 Rust 自动加引号，中文与 `&` 原样保留） | 单测 `explorer_select_arg_keeps_spaces_cjk_ampersand` |

> `DriveType` 常量（2/3/4）直接以数值比较，未引入 `Win32_System_WindowsProgramming` feature；`KF_FLAG_DEFAULT` 来自 `Win32::UI::Shell`（值为 0）。

### 2.2 文件监听链路（前端 ↔ Rust）

```
refresh() 成功（目录视图）──► syncWatcher(state.cwd) ──invoke──► api_watch(path)
                                                                    │ normalize + is_dir 校验
                                                                    │ 同目录幂等；否则 *guard = None → watch_dir()
                                                                    ▼
                            watch_dir: notify::recommended_watcher(|ev| 跳过 Access(_) → tx.send(()))
                                       watcher.watch(dir, NonRecursive)
                                       线程：rx.recv() → 循环 rx.recv_timeout(180ms) 吸收连发事件 → app.emit("finder-fs-changed", {"path": dir})
                                                                    │
文件系统变更（外部程序 / 本应用内部操作都会触发） ───────────────────────┘
app.js: tauriEvent.listen('finder-fs-changed') → autoRefreshFromWatch(ev)
       守卫：autoRefreshBusy / state.info / location.kind==='folder' / !document.hidden /
             !search.active / !inlineRenameState / !dragPaths.length / !modalStack.length / payload.path===state.cwd
       ──► captureScroll() → refresh({keepSelection:true, silent:true}) → restoreScroll()
```

- 进入废纸篓、标签视图或 `search.active` 时：`syncWatcher(null)` 停止监听（search 早退分支不会调用 `syncWatcher`，保留原目录监听但事件回调因 `search.active` 早退）。
- 退出应用 / 切换目录时旧 `WatchHandle` 被 drop，watcher 析构 → 回调闭包里的 `Sender` 释放 → 去抖线程退出（`W9/W15` 验证停绑后不再推送）。
- 现有「窗口重新获得焦点刷新」（`refreshOnFocus`，1.2 s 节流）保持不变，作为兜底。

### 2.3 为什么加 `"dragDropEnabled": false`

tauri-utils 2.11.1 `WindowConfig::drag_drop_enabled` 文档原文：*"Disabling it is required to use HTML5 drag and drop on the frontend on Windows since we replace the drag drop handler of WebView2."*（映射到 `WebviewBuilder::disable_drag_drop_handler`，默认 `true`）。
本应用的应用内拖拽（文件 → 文件夹 / 侧栏 / 路径栏 / 工具栏标题移动、拖到废纸篓）是纯 HTML5 DnD（`dragstart/dragover/drop` + `dataTransfer`），若保留默认值，Windows 真机上很可能整条拖拽失效。两害相权：**保住核心的应用内拖拽**，关闭 Tauri 拖放处理器；「从资源管理器拖入」本就是 STATUS 中的增强项，留待 Phase 3/4 在 Rust 侧监听 `DragDropEvent` 后另行实现（届时可做「Tauri 接管外部拖入 + HTML5 内部拖拽」的混合方案）。

---

## 3. 构建与验证命令（云主机实测）

```bash
export PATH="$HOME/.cargo/bin:$PATH"; export CARGO_BUILD_JOBS=2
cd src-tauri

# 单测（Linux 宿主）
cargo test -p finder-core -p finder-platform          # 16 + 4 passed

# Linux 生产模式二进制（内嵌 ../public）
cargo tauri build --debug --no-bundle                  # 0 warning；产物 target/debug/expl

# Windows 目标交叉类型检查（不产可执行文件，只做类型/借用检查）
# 前置：llvm-rc（apt 包 llvm），否则 tauri-build → tauri-winres 在 finder-app build script 处 panic: NotAttempted("llvm-rc")
cargo check -p finder-platform --target x86_64-pc-windows-gnu   # 通过（6.7s）
cargo check -p finder-platform --target x86_64-pc-windows-msvc  # 通过（12.5s）
cargo check -p finder-app      --target x86_64-pc-windows-msvc  # 通过：Checking finder-platform + Checking finder-app（~33s）
```

- msvc 检查输出里只有 tauri-build 的两条 `warning: finder-app@0.1.0: GNU compiler is not supported for this target`（交叉环境无 MSVC 链接器的正常提示，不是代码警告）；我们的三个 crate **0 error / 0 warning**。
- `x86_64-pc-windows-gnu` 只对 `finder-platform` 做了检查；`finder-app` 在 gnu 目标下需要 `x86_64-w64-mingw32-windres`（未装），且真实 Windows 目标是 msvc，故不再追 gnu。

---

## 4. 验收记录

### 4.1 单元测试（Linux 宿主）

```
finder-core:      16 passed; 0 failed
  classify(3) pathutil(4) tags(2) trash(3) fsops(4) …
finder-platform:   4 passed; 0 failed
  disk_usage_root_positive · drive_name_rules · explorer_select_arg_keeps_spaces_cjk_ampersand · system_info_basics
```

新增断言：
- `drive_name_rules`：`C:` + 空卷标 → `Macintosh HD`；`D:` + 空 → `Local Disk (D:)`；`e:` + `"  Data  "` → `Data (E:)`。
- `explorer_select_arg_keeps_spaces_cjk_ampersand`：`C:\Users\张 三 & 李四\My Files\a&b.txt` → 原样 `/select,C:\Users\张 三 & 李四\My Files\a&b.txt`（无引号字符、含中文/空格/`&`）。

### 4.2 集成探针（生产模式二进制，16 项断言，**16 PASS / 0 FAIL**，截图 `phase2-probe-16-pass.png`）

探针 `public/js/__probe_p2.js` 仅在验收构建时临时注入 `index.html`，测完已删、`index.html` 已还原（不在仓库中）。探针等 `app-ready` 后才开始，避免与 `initApp` 首次 `syncWatcher(home)` 交错。沙箱目录 `/tmp/expl-p1-home/P2 Watch`。

| # | 断言 | 实测输出 |
| --- | --- | --- |
| W1 | `window.__TAURI__.event.listen('finder-fs-changed', …)` 注册成功 | PASS |
| W2 | `POST /api/watch {path: sandbox}` → `{ok:true}` | PASS |
| W3 | 同目录重复 watch 幂等 | PASS |
| W4 | 目录内新建子目录 → 收到 `finder-fs-changed` | PASS — 调用后 184 ms 收到 |
| W5 | 事件 `payload.path === sandbox` | PASS — `{"path":"/tmp/expl-p1-home/P2 Watch"}` |
| W6 | 去抖：通知不早于 180 ms 静默期 | PASS — 调用后 184 ms（mkdir RTT 83 ms） |
| W7 | 连发 5 次 mkdir → 合并为 1 个事件 | PASS — `1 event(s)` |
| W8 | `POST /api/watch {path:null}` → `{ok:true}` 停止 | PASS |
| W9 | 停止后再 mkdir 不再推送 | PASS — 0 event(s)（800 ms 窗口） |
| W10 | 监听不存在路径被拒绝 | PASS — `“/tmp/expl-p1-home/__no_such_dir__” isn’t a folder that can be watched.` |
| W11 | 监听普通文件被拒绝 | PASS — `“/tmp/expl-p1-home/notes.txt” isn’t a folder that can be watched.` |
| W12 | 停止后可监听另一目录（Projects） | PASS |
| W13 | 新目录的事件 payload 为其自身路径 | PASS — `{"path":"/tmp/expl-p1-home/Projects"}` |
| W14 | 切回 UI 当前目录（home） | PASS |
| W15 | 非递归：子目录内变更不触发父目录监听 | PASS — 0 event(s) |
| W16 | 再次 watch home 幂等 | PASS |

> 过程说明：探针第一版两条 FAIL（W4/W7）排查为探针自身时序问题——探针在 `state.info` 刚就绪时就开始调用 `api_watch(sandbox)`，而 `initApp` 此时还在继续跑 `applyHistoryLocation → refresh → syncWatcher(home)`，把 Rust 侧 watcher 抢回了 home；改为等 `html.app-ready` 后问题消失（产品逻辑无改动）。W6 第一版按「mkdir invoke 返回后」计时得到 92 ms，改为从调用前计时得 184 ms，与 `QUIET_MS = 180` 吻合。

### 4.3 真实 UI 交互（生产模式二进制，Xvfb `:99.0` + xdotool + 截图；**全程未给窗口焦点事件**，纯靠监听自动刷新）

| 步骤 | 操作 | 实测结果 | 截图 |
| --- | --- | --- | --- |
| 1 | 启动，停在 home（`/tmp/expl-p1-home`），10 items | 正常渲染 | `phase2-watch-before.png` |
| 2 | 外部 `printf > /tmp/expl-p1-home/外部写入.txt` | 约 1 s 内**无焦点变化**自动出现新文件，状态栏 11 items | `phase2-watch-after.png` |
| 3 | 外部 `rm` 该文件 | 自动消失，回到 10 items | （同场景，未单独留图） |
| 4 | 点击侧栏 Documents → 外部写入 `Documents/外部-文档.txt` | 自动出现在 Documents（3 items），说明 watcher 已换绑 | `phase2-watch-documents.png` |
| 5 | 在 Documents 选中 `budget.txt` 按 F2 行内改名 `budget-renamed.txt` 回车 | 改名成功；改名期间事件被 `inlineRenameState` 守卫跳过，改名后选中态保留、无重复渲染闪烁 | `phase2-rename-with-watcher.png` |
| 6 | 点击侧栏 Trash（空），期间外部在 home 新建 `闲置文件.txt` | 废纸篓视图保持空、不误刷新，说明已停绑 | — |
| 7 | 点回 home | 列表含 `闲置文件.txt`（11 items）；再外部新建 `回到首页后.txt` → 自动出现（12 items），watcher 重新绑定 | — |
| 8 | 外部删除 home 下临时目录 `P2 Watch` | 自动刷新为 12 items（该目录消失） | — |
| 9 | 把 `闲置文件.txt` 从图标拖到 `Projects` 文件夹图标上（xdotool 按下 → 分步移动 → 松开） | 拖拽中源图标淡化、Projects 显示蓝色圆角放置高亮环；松开后提示条 `Moved “闲置文件.txt” to “Projects”` + Undo，home 回到 11 items，磁盘上文件确已移入 `Projects/` | `phase2-drag-drop-target.png`、`phase2-drag-moved.png` |

### 4.4 Windows 目标交叉检查

```
cargo check -p finder-app --target x86_64-pc-windows-msvc
    Checking finder-platform v0.1.0 (…/crates/platform)
    Checking finder-app v0.1.0 (…/crates/app)
    Finished `dev` profile [unoptimized + debuginfo] target(s) in 32.77s   EXIT=0
```

- 覆盖：`win.rs` 全部 windows-sys 调用（`SHGetKnownFolderPath`/`CoTaskMemFree`/`GetLogicalDrives`/`GetDriveTypeW`/`GetVolumeInformationW`/`GetDiskFreeSpaceExW`）、`platform/lib.rs` 的 `cfg(windows)` 分支、`watch.rs`（notify 9 在 windows 目标启用 `ReadDirectoryChangesW` 后端）、`api_watch` 命令与 `generate_handler!`、`tauri.conf.json` 新配置。
- 交叉检查时生成 `src-tauri/gen/schemas/windows-schema.json`（入库）。
- 注意：`cargo check` 的 fresh 缓存不会因 `tauri.conf.json` 变化自动重查库目标，确认结论时 `touch` 过 `crates/*/src/*.rs` 强制重出 `Checking …` 行。

---

## 5. 过程中踩到 / 修掉的问题

1. **`api_watch` 的 `?` 不能把 `CoreError` 转成 `String`**：`normalize_path(&p).map_err(fail)?`（`kernel()` 里的 `fail` 只在那条闭包里，命令顶层直接 `.map_err(fail)`）。
2. **`cargo check --target x86_64-pc-windows-msvc` 失败于 `tauri-winres`：`NotAttempted("llvm-rc")`**：Linux 上交叉检查 Windows 目标时 tauri-build 要调 `llvm-rc` 编译资源；`sudo apt-get install -y llvm` 后通过（`/usr/bin/llvm-rc`）。已写进 `scripts/cloud-setup.sh` 步骤 2b，系统层回滚后重跑脚本自动恢复。
3. **`windows-sys` feature 选择**：`DRIVE_REMOVABLE/FIXED/REMOTE` 在 `Win32::System::WindowsProgramming`；为不额外拉 feature，直接按数值 `2..=4` 过滤（与 Win32 常量一致，`win.rs` 注释标明含义）。
4. **两条 Linux 侧 dead_code 警告**：`push_env_dir` 仅 Windows 用到 → `#[cfg(windows)]`；`drive_name` 非 Windows 只在测试里用 → `#[cfg_attr(not(windows), allow(dead_code))]`。
5. **`WatchHandle.watcher` 字段“从未读取”警告**：该字段仅用于“持有即监听”，加 `#[allow(dead_code)]` + 注释说明 Drop 顺序（先置 stop → 字段析构关句柄）。
6. **首次探针 FAIL 是探针竞态**（详见 §4.2 注），不是监听缺陷；真正的提示是：**`refresh()` 里的 `syncWatcher` 在 `initApp` 首次加载时必然会发一次 `api_watch(home)`**，任何自动化脚本都要等 `app-ready` 之后再调 `api_watch`。
7. **`cargo check` 缓存假阴性**：见 §4.4 末。
8. **合成拖拽第一次没成功**：xdotool 粗粒度跳步（每步 60~100 px、没有在目标上方停留/抖动）WebKitGTK 没有起拖；改为更细的步长 + 到达目标后小幅抖动并停留 ~1 s，即成功起拖并放下。属合成事件手法问题，不是应用缺陷。

---

## 6. 已知限制（Linux 云主机 / 现阶段）

- **Windows 运行时完全未实测**：所有 `win.rs` 行为（KnownFolder 解析、驱动器枚举与容量、卷标、`explorer.exe /select,` 含空格/中文/`&` 路径、`ReadDirectoryChangesW` 监听行为）只有 msvc 类型检查背书，须在 Windows 真机复验。
- **交叉检查不等于能链接/运行**：Linux 上没有 MSVC 链接器与 WebView2，未做 `cargo build --target x86_64-pc-windows-msvc`。
- **从资源管理器拖入未实现**（`dragDropEnabled:false` 下 Tauri 不会发 `DragDropEvent`），并因此不具备 OS 级外部拖入；应用内拖拽已实测正常。
- **Shell 图标 / 缩略图** 未做（可选项）：仍是内置 SVG 图标 + 浏览器侧图片缩略图。
- **监听是非递归单目录**：只监听前台当前目录；子目录、侧栏其他位置、回收站目录的变化不推送（切回去时 `refresh` 自然拿到最新）。
- 内部操作（改名、拖移等）结束后前端自己会 `refresh`，同时 watcher 也会推送一次导致一次冗余静默刷新；`autoRefreshBusy` 与 `refreshSeq` 保证不会乱序/重复渲染，仅多一点 IO。
- 云主机在 `rm` 后立即重建同名路径等极端连发场景未做压力测试；去抖窗口固定 180 ms（不可配置）。
- `src-tauri/target/` 体积继续增长（含 msvc 交叉检查产物 73 MB+、gnu 产物），未清理。

---

## 7. Windows 真机复验清单（做到哪项勾哪项）

```powershell
# 0) 安装 Rust（stable-msvc）+ Tauri CLI 2 + VS C++ 构建工具 + WebView2（见 STATUS §7.2）
# 1) 类型/编译
cd D:\AI\Deepseekharness\Expl\src-tauri
cargo test -p finder-core -p finder-platform
cargo check -p finder-app
cargo tauri build --debug --no-bundle
```

- [ ] `api/info`：`specialFolders` 指向真实 桌面/文档/下载/图片/音乐/视频/程序（含 OneDrive 重定向），`favorites` 8 项齐全。
- [ ] `api/info`：`drives` 列出 C:（`Macintosh HD`）及其他固定/可移动/网络盘；插拔 U 盘后重新取 `info` 能看到/消失；卷标显示为 `卷标 (X:)` 或 `Local Disk (X:)`；容量与实际一致；CD-ROM 不出现。
- [ ] `api/open`：含空格 / 中文 / `&` 的文件用默认程序打开。
- [ ] `api/reveal`：含空格 / 中文 / `&` 的文件在资源管理器中高亮选中；目标不存在时打开其父目录。
- [ ] 文件监听：资源管理器/记事本在该目录新建、改名、删除、保存文件 → 窗口无焦点变化时列表约 0.2~0.5 s 自动更新；`Ctrl+C/V` 大量文件复制不卡死 UI。
- [ ] 应用内拖拽：文件拖到文件夹 / 侧栏收藏 / 路径栏 / 工具栏标题 / Dock 废纸篓（验证 `dragDropEnabled:false` 生效）。
- [ ] 回收站：移入 → 还原 → 永久删除 → 清空；>230 字符深路径文件移入/还原不报 `MAX_PATH` 错误。
- [ ] 快捷方式/无关联扩展名双击时的系统行为（`explorer.exe <path>` 走 Shell 关联）。
- [ ] 若以上第 5 项中 HTML5 拖拽失效或反过来需要外部拖入：改回 `dragDropEnabled:true` 并接 `DragDropEvent`（记入 Phase 3/4）。

---

## 8. 下一步（Phase 3：Arke 风格内核增强）

见 `STATUS.md` §6.2：后台任务队列（复制/移动/删除进度、取消）、目录列表渐进更新 + 大目录虚拟滚动、操作撤销、可选 `indexd`；以及本轮挂起的增强项：资源管理器拖入、Windows Shell 图标/缩略图、Windows 真机复验回填。