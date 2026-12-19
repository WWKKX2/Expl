# 项目状态与交接文档（STATUS）

> 更新时间：2026-12-19（GMT+8）
> 项目：**Expl 0.2.0** — macOS Finder 风格的 Windows 文件管理器
> 技术栈：Tauri 2 + Rust workspace（`finder-core` / `finder-platform` / `finder-app`）+ 原生 HTML/CSS/JS 前端（无前端构建步骤、无 npm 运行时依赖）
> 当前状态：**Phase 0–4 全部完成，Windows 真机运行、安装包、资源管理器接管、窗口状态记忆、Quick Look 等均已在 Windows 10 Pro (19044) 真机验证。**
> 文档定位：把项目现状、构建方式、功能、数据格式、限制与后续工作写清楚，可据此直接把项目迁移到新的云主机继续开发。

---

## 0. 当前进度总览

| 阶段 | 状态 | 内容 |
| --- | --- | --- |
| Phase 0 窗口壳 | ✅ 完成 | Tauri 2 无边框/透明窗口、自绘 macOS 交通灯、拖动、最小化/最大化/关闭、最小尺寸 860×560 |
| Phase 1 Rust API 迁移 | ✅ 完成 | Node `server.js` 的 `/api/*` → 32 个 Tauri 命令；桌面壳下前端 `api()` 走 `invoke`，浏览器/Node 模式仍走 HTTP |
| Phase 2 Windows 集成 | ✅ 完成 | 卷信息/KnownFolder/磁盘容量、`explorer.exe /select`、单目录 `notify` 文件监听（180 ms 去抖）、`dragDropEnabled:false` 保住 HTML5 拖拽 |
| Phase 3 内核增强 | ✅ 完成 | 可取消/可暂停后台任务队列、`ops.json` 操作日志 ≤300 条、Undo、Activity Log、四视图虚拟滚动（>300 项） |
| Phase 4 发布打包 | ✅ 完成 | 自绘应用图标、元数据、`cargo-xwin` 交叉编译 Windows x64 `expl.exe` + NSIS 安装包（per-user，LZMA，embedBootstrapper）并完成真机安装/运行/卸载验证；未做代码签名 |
| 后续增强 1 | ✅ 完成 | 自定义窗口标题栏；删除旧系统窗口边框白线（`shadow:false` + `inset:14px` 自绘阴影） |
| 后续增强 2 | ✅ 完成 | Quick Look 增强：Markdown / DOCX / PDF / CSV-TSV / JSON / 文本代码 / 视频 / 音频 / 图片 / 文件夹摘要，玻璃质感浮层（内置 pdf.js、mammoth.js） |
| 后续增强 3 | ✅ 完成 | 设置中「替换系统文件资源管理器（Explorer）」接管开关，可逆、带确认、可自愈 |
| 后续增强 4 | ✅ 完成 | 窗口位置/大小记忆（最大化状态恢复）；框选（marquee）多选；侧边栏/标题栏/工具栏玻璃美化 |
| 后续增强 5 | ✅ 完成 | **Liquid Glass（液态玻璃）**材质：更实的雾面玻璃底色 + 强模糊/饱和 + 折射边光线框 + 指针跟随高光 + 缓慢流动折射光带（明/暗双主题）；控件胶囊化与交通灯液滴重做已按要求回退到改版前样式 |

---

## 1. 代码与目录结构

```
Expl/
├─ public/                    # 前端（直接由 Tauri 内嵌）
│  ├─ index.html              # 应用外壳（约 71 行）
│  ├─ styles.css              # 导入各 CSS 文件
│  ├─ css/
│  │  ├─ base.css             # 主题变量（含 Liquid Glass tokens）、基础控件、菜单、对话框
│  │  ├─ window.css           # 窗口外框/圆角/阴影/折射边线、交通灯、侧边栏、标题栏工具栏、底部路径栏
│  │  ├─ views.css            # 图标/列表/分栏/画廊视图、框选 marquee
│  │  └─ overlays.css         # Quick Look、设置、任务面板、菜单、Toast 等浮层
│  ├─ js/
│  │  ├─ app.js               # 前端主程序（约 5960 行）：状态、传输层、视图、操作、Quick Look、任务、框选等
│  │  └─ icons.js             # 图标解析（fileIcon / rawUrl 共用解析器）
│  └─ vendor/
│     ├─ pdfjs/               # 内置 PDF.js（legacy build + worker/cmaps/standard_fonts，离线可用）
│     └─ mammoth.browser.min.js
├─ server.js                  # 零依赖 Node HTTP 服务（浏览器模式 / 开发调试用）
├─ src-tauri/
│  ├─ tauri.conf.json         # 窗口/安全/资源/NSIS 打包配置
│  ├─ capabilities/default.json
│  ├─ Cargo.toml / Cargo.lock # workspace
│  ├─ icons/                  # 由 src-tauri/icons/app-icon-1024.png 生成全平台图标
│  └─ crates/
│     ├─ core/                # finder-core：fsops、tasks、trash、classify、model、pathutil、tags、journal
│     ├─ platform/            # finder-platform：Windows 卷/特殊文件夹/磁盘容量/Shell 集成（win.rs、win_shell.rs）
│     └─ app/                 # finder-app：Tauri 命令、jobs.rs、window_state.rs、watch.rs、lib.rs
├─ scripts/                   # 云主机环境/图标等辅助脚本
├─ docs/                      # phase0–phase4 报告、screenshots/
├─ dist/windows/              # 最新 Windows 产物副本（被 .gitignore 忽略）
├─ demo-folder/               # 演示目录
├─ package.json               # 仅脚本，无 dependencies
└─ STATUS.md                  # 本文档
```

当前代码规模（约）：`public/js/app.js` ≈ 5960 行；`base.css` ≈ 426、`window.css` ≈ 810、`views.css` ≈ 882、`overlays.css` ≈ 1176 行。Rust 侧：`app/lib.rs` 774、`jobs.rs` 459、`window_state.rs` 278、`watch.rs` 91；`core/tasks.rs` 1087、`fsops.rs` 1026、`trash.rs` 357、`classify.rs` 339、`model.rs` 267、`pathutil.rs` 220、`tags.rs` 222、`journal.rs` 132；`platform/lib.rs` 544、`win_shell.rs` 423、`win.rs` 161。

---

## 2. 环境与构建（云主机全部命令都在云主机执行）

### 2.1 云主机工具链（已验证）

- Node.js v22.23.4
- rustc / cargo 1.100.1
- `tauri-cli` 2.13.1
- `cargo-xwin` 0.25.0（MSVC 交叉编译到 `x86_64-pc-windows-msvc`）
- NSIS + `nsis_tauri_utils` 插件（Windows 安装包）
- Linux 侧运行依赖：WebKitGTK、llvm 等；云主机系统层可能回滚，重启后如有缺失执行 `bash scripts/cloud-setup.sh`

### 2.2 构建命令

```bash
# 单测
cd Expl/src-tauri
cargo test -p finder-core -p finder-platform

# Windows 交叉编译 + NSIS 安装包（云主机 → Windows exe）
export PATH="$HOME/.cargo/bin:$PATH" CARGO_BUILD_JOBS=2 XWIN_ARCH=x86_64
unset RUSTFLAGS
cargo tauri build --runner cargo-xwin --target x86_64-pc-windows-msvc --bundles nsis

# 产物：
# src-tauri/target/x86_64-pc-windows-msvc/release/expl.exe
# src-tauri/target/x86_64-pc-windows-msvc/release/bundle/nsis/Expl_0.2.0_x64-setup.exe
# 复制到 Expl/dist/windows/ 后再同步到本机
```

```bash
# 浏览器 / Node 模式（开发调试）
node server.js --no-open     # http://127.0.0.1:4173
```

### 2.3 路径约定

- 云主机源码：`/home/user/Doubao/chats/38461088307197954/Expl`
- 本机源码：`D:\AI\Deepseekharness\Expl`
- 本机运行目录：`D:\AI\Expl-0.2.0`（包含最新 `expl.exe` 与 `Expl_0.2.0_x64-setup.exe`）
- 所有修改、编译、测试都在云主机执行，完成后分别同步本机源码与运行目录。
- 本机测试规范：测试 exe / 数据目录 / 截图**只准放在桌面**下的独立临时目录，测试结束删除整个临时目录并确认无残留进程；使用独立测试 exe 名（如 `expl_glass_test.exe`）与 `FINDER_DATA_DIR` 隔离，避免干扰用户正在运行的 Expl 与真实数据。

---

## 3. 功能现状

### 3.1 窗口与外观

- 无边框、透明、圆角（12px）窗口；`decorations:false`、`transparent:true`、`shadow:false`（禁用系统阴影以消除 Windows 10 下 1px 白边），JS 以 14px 透明内边距 + 自绘多层 `box-shadow` 形成圆角投影；最大化时 `inset:0; border-radius:0; box-shadow:none`。
- 自绘标题栏：交通灯（红关闭/黄最小化/绿最大化·还原）保持原有圆点样式（已回退液滴高光与悬停光晕）；整条标题栏可拖动，双击最大化；标题按整个窗口居中，可点击进入父级菜单。
- **Liquid Glass（液态玻璃）**：
  - `base.css` 定义 `--glass-blur: blur(34px) saturate(200%) contrast(1.03) brightness(1.04)`、`--glass-highlight`、`--glass-edge`、`--glass-glow`、`--glass-field-*`、`--glass-seg-*`、`--glass-pill-*`、`--glass-selected-*`、`--glass-text-shadow` 等明/暗 token。
  - 侧边栏/工具栏/底部路径栏使用高不透明度雾面渐变底（约 0.90–0.93）避免 Windows 透明窗口下只是“透出来”，叠加高光、内阴影、顶部镜面层与缓慢流动的折射光带（`lgSidebarFlow` 22s / `lgToolbarSweep` 26s）。
  - `.finder-window::after` 用 1px 渐变遮罩边线形成带冷/暖色散的折射亮边。
  - 分段视图切换器、搜索框、侧边栏选中项、路径按钮已回退到液态玻璃改版前的造型与底色（恢复改版前的圆角尺寸、分段/选中 token、搜索框静态磨砂底与聚焦样式），不做玻璃胶囊化。
  - 工具栏按钮悬停保留径向高光玻璃块与弹性缩放。
  - `app.js::initLiquidGlass()` 在 `.sidebar`、`.toolbar`、`.bottom-bar` 上监听 `pointermove`，rAF 节流写入 `--lg-glow-x/--lg-glow-y`，由径向渐变产生指针跟随折射高光；`prefers-reduced-motion` 时禁用动画与光斑。
  - 亮/暗/跟随系统主题完整适配；`window.css` 中 `data-theme="dark"` 有对应暗色材质与折射边线。
- 注意：Tauri 透明窗口的 CSS `backdrop-filter` 只能模糊页面内内容，不能模糊 Windows 桌面；因此材质底色不透明度设得较高（~0.91–0.93），主要玻璃观感由 CSS 材质层/高光/折射边/动态光带实现，避免真机上“只是透明”。

### 3.2 侧边栏 / 工具栏 / 路径栏

- 侧边栏 Favorites、Locations（真实磁盘/卷）、Tags；显隐、拖拽调宽（168–380，双击复位 222）、标题栏左上拖动区、调整宽度时高亮分隔线。
- 工具栏：侧边栏开关、后退/前进、居中文件夹标题（可切父级）、四视图切换、排序、分享、标签、更多、可展开搜索框；窄屏自动隐藏次要按钮。
- 底部栏：面包屑路径（点击跳转）+ 状态文本（项目数/选中数/可用空间）；可隐藏路径栏。

### 3.3 文件管理

- 四种视图：图标、列表（表头排序、行内重命名）、分栏（级联 + 预览）、画廊（大预览 + 胶片条）；>300 项启用虚拟滚动。
- 新建文件夹、重命名、复制/剪切/粘贴、复制副本、拖拽移动、移入废纸篓/放回/立即删除/清空、撤销、七色标签、递归名称搜索、显示简介、隐藏文件、打开方式、在资源管理器中显示。
- **框选多选（marquee）**：在内容区空白处按住拖动出现选框，支持四视图、附加选择（Ctrl/⌘）、靠近边缘自动滚动、Esc/失焦取消；拖拽期间暂停自动刷新守卫。
- **窗口状态记忆**（`window_state.rs`）：`window-state.json` 保存位置/逻辑尺寸/最大化状态；Moved/Resized 只记录非最大化边界，关闭时保存，启动校验与显示器重叠并恢复最大化。
- **资源管理器接管**（仅在 Windows Tauri 生效）：Settings → System Integration 中开启/关闭，带确认框；写入 HKCU `Software\Classes\Folder\shell\open\command`、`Directory\...`、`Drive\shell` 默认值及 `Drive\shell\open\command`，并覆盖 `DelegateExecute` 空值；备份到 `~/.macfinder/shell-override.json`；关闭恢复并删除自建空键；启动时 `api_shell_override_status` 自检并自愈。

### 3.4 Quick Look 快速查看

- 浮动玻璃面板，支持前后切换、Esc/Space/方向键、点击遮罩关闭、与列表选中同步。
- 支持格式：图片；PDF（内置 `public/vendor/pdfjs/legacy/pdf.min.js` + worker/cmaps/standard_fonts，最多懒渲染 150 页，支持缩放/适应宽度/页码，完全离线）；DOCX（`mammoth.browser.min.js` → HTML 清洗展示）；Markdown（自写解析：标题/列表/任务列表/表格/引用/代码/行内样式/链接点击复制/相对路径图片通过 `rawUrl`）；CSV/TSV 表格（最多 600 行）；JSON/JSONC pretty 格式化；普通文本/代码（卡片显示 512KB 上限、行数/截断提示）；视频 `<video controls>` + 尺寸/时长与失败 fallback；音频带波形/时长；文件夹摘要（前 16 项）；未知格式 fallback + Open with Default App。

### 3.5 后台任务、日志与撤销

- 内核 `CancelToken`（Mutex + Condvar）支持取消与**暂停/继续**；`wait_if_paused` 在分块/条目检查点阻塞，resume 继续、cancel 唤醒取消；前端任务卡 Pause/Resume 按钮。
- `JobManager` 后台任务队列，工作线程持全局 `mutation` 锁，`finder-job` 事件 80 ms 节流，终态写 `ops.json`（≤300 条，新→旧，tmp+rename 原子写，损坏按空）；跨卷移动退化为受控复制；256KB 分块复制逐块检查取消并清理半成品。
- 前端任务卡：进度条、取消/暂停/继续、部分结果 Toast；View → Activity Log…；重命名 Undo。

### 3.6 自动刷新

- Rust 侧 `notify 9` 监听当前目录（非递归），180 ms 去抖后 `emit("finder-fs-changed")`；前端 `autoRefreshFromWatch()` 守卫：搜索/拖拽/框选/行内改名/模态/非当前目录时不刷新；刷新时保留选择与滚动。进入回收站/标签视图停止监听。
- 窗口重新获得焦点时也会静默刷新。

---

## 4. Tauri 命令清单（32 个）

`ping`、`api_info`、`api_list`、`api_item`、`api_text`、`api_search`、`api_tags`、`api_tag_files`、`api_trash_list`、`api_mkdir`、`api_rename`、`api_duplicate`、`api_paste`、`api_move_back`、`api_trash`、`api_restore`、`api_trash_delete`、`api_trash_empty`、`api_set_tags`、`api_open`、`api_reveal`、`api_watch`、`api_job_start`、`api_job_get`、`api_job_cancel`、`api_job_pause`、`api_job_resume`、`api_job_list`、`api_journal`、`api_startup_target`、`api_shell_override_status`、`api_set_shell_override`。

capabilities/default.json 允许：`close`、`minimize`、`unminimize`、`is-maximized`、`maximize`、`unmaximize`、`toggle-maximize`、`start-dragging`、`internal-toggle-maximize`。

---

## 5. 配置与数据文件

- `src-tauri/tauri.conf.json`：`productName: Expl`，`version: 0.2.0`，`identifier: dev.virshow.expl`，窗口 1400×840 居中、最小 860×560、`decorations:false`、`transparent:true`、`shadow:false`、`resizable:true`、`dragDropEnabled:false`、`withGlobalTauri:true`；`assetProtocol.enable=true`，scope `["**"]`；NSIS `installMode=currentUser`、`compression=lzma`、`embedBootstrapper(silent)`、`allowDowngrades=false`；`publisher: Virshow`，MIT。
- 数据目录：`FINDER_DATA_DIR` 优先，否则 `~/.macfinder`（Windows 下即用户目录下 `.macfinder`）：`tags.json`（标签）、`trash.json` + `Trash/`（应用内回收站）、`ops.json`（操作日志）、`window-state.json`（窗口位置/大小）、`shell-override.json`（Explorer 接管备份）。
- 前端偏好：`localStorage` 键 `macfinder.prefs.v1`、`macfinder.location.v1`。
- 环境变量：`FINDER_DATA_DIR`（数据目录）、`PORT`（默认 4173）、`HOST`（默认 127.0.0.1）、`NO_OPEN=1`。

---

## 6. 验证与测试状态

- Rust 单测（云主机，最近一次）：`cargo test -p finder-core -p finder-platform` → **finder-core 26 passed + finder-platform 4 passed = 30 passed**（含 job pause/resume 与同步任务语义测试）。
- 前端语法：`node --check public/js/app.js` 通过。
- 无头 Chromium（云主机，1400×860，注入彩色渐变壁纸模拟桌面）：Liquid Glass 亮/暗主题截图检查通过，`app-ready` 正常、侧边栏选中与指针高光变量（`--lg-glow-x` 随鼠标更新）正常。
- Windows 10 Pro 19044 真机验证（前几轮）：exe 正常启动；无系统白边与最大化正常；框选多选正常；Quick Look 多格式正常；Explorer 接管开启/关闭与恢复三处注册表键正常；窗口位置/大小记忆正常；PrintWindow 渲染检查正常。
- 测试临时文件清理规范：云主机 `/tmp/expl-*`、`/tmp/glass-*`、`/tmp/cdp-*`、桌面 `C:\Users\Administrator\Desktop\Expl*Test` 用完删除。

---

## 7. 已知限制 / 未做

- 未做代码签名：首次运行 exe/安装包可能有 SmartScreen 提示；未做 MSI（仅 NSIS）。
- 任务线程持全局 `mutation` 锁，写操作串行排队；`api_list` 一次返回完整目录（无分页/generation 渐进更新）；未做索引守护进程 `indexd`。
- 搜索上限：`MAX_VISITED=9000`、最多 200 条、3.5 秒、深度 9。
- 从系统资源管理器拖入尚未实现（当前禁用系统拖放以保住应用内 HTML5 拖拽）。
- Windows 透明窗口下 CSS `backdrop-filter` 无法模糊真实桌面；Liquid Glass 主要依靠高不透明度材质、渐变折射边、高光与动态光带实现，桌面仅在约 7–9% 透出。
- 云主机若缺 GStreamer 解码插件，Linux 下 MP4 预览会 fallback；不影响 Windows WebView2。
- `README.md` 与 `docs/phase*-report.md` 保留历史信息，可能落后于当前实现；**以本 STATUS.md 为准**。

---

## 8. 当前产物

- 构建产物目录：`Expl/dist/windows/`（2026-12-19 液态玻璃版构建）
  - `expl.exe` — 12,920,320 bytes，SHA256 `06888e89787ee445041b742a163170053c2660e072ed72db97fd0a53563d991e`
  - `Expl_0.2.0_x64-setup.exe` — 6,419,083 bytes，SHA256 `eb7ae9c086fc3db28056684540463c09366022b8bbb05b66b7bfdfe92acbfa93`
- 关键源码哈希（同次构建）：`base.css` `815f6f2a564aa8489b71c7119ca7c6dff32359b0e178e42ef6a3d73ce85f2c83`；`window.css` `bed0f99a05f54f90a0cef80d1a767e8a1989aac1212c9fd5cfb5f058561507a5`；`app.js` `3a4fc6958351e8a4fb62a522a3807d9c7bf95f9a6845762cf5ab8655b1a7dca2`。
- 本版说明：在液态玻璃版基础上回退了「玻璃胶囊控件（视图切换器/搜索框/侧边栏选中项/路径按钮）」与「交通灯高光液滴重做」，其余液态玻璃材质、折射亮边、指针高光与流动光带保留。
- 产物同步位置：本机 `D:\AI\Deepseekharness\Expl\dist\windows\`、本机运行目录 `D:\AI\Expl-0.2.0\`；源码改动同步到 `D:\AI\Deepseekharness\Expl\`。
- 每次重新构建后更新本节哈希。

---

## 9. 后续可做事项

1. 代码签名 / MSI 安装包。
2. 搜索索引 `indexd`、目录列举分页/渐进更新。
3. 从系统资源管理器拖入、Shell 图标与右键菜单集成。
4. 原生 Windows Acrylic/Mica 与 Liquid Glass 叠加的真机实验（当前未启用，避免与透明窗口/WebView2 合成冲突）。
5. 持续把新功能与验证结论回填本文件；旧 `docs/phase*-report.md` 作为历史报告保留即可。
