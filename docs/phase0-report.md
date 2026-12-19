# Phase 0 报告：Tauri 2 窗口壳（云主机 Ubuntu 22.04 / Xvfb 验证）

> 日期：2026-12-19 09:30–10:00（UTC+8）
> 环境：豆包云主机 `vm`（Ubuntu 22.04.5 LTS，Xvfb `:99.0` 1920x1080，Openbox）
> 约束：全程在云电脑操作，未在本机安装/构建任何东西；每步产物打包同步回本机 `D:\AI\Deepseekharness\Expl`

## 1. 结论

Phase 0 中**与操作系统无关**的部分已全部完成并在 Linux 上实测通过：
Tauri 2 最小壳能加载现有 `public/` 前端，窗口无边框/透明/可缩放，原生窗口可拖动、可最小化、
可最大化/还原、可关闭，自绘交通灯与工具栏空白区已接入原生窗口 API。

**Windows 专属项未验证**（本云电脑是 Linux，无 MSVC / WebView2 / DWM）：
Win10/11 的无边框透明窗口、DWM 圆角/阴影、Mica/Acrylic、边缘缩放手感、Win10 与 Win11 的差异记录，
需在 Windows 环境复验后再勾选 STATUS.md §6.2 的 Phase 0 全部条目。

![Finder on Tauri (dev mode, 1440x900)](screenshots/phase0-finder-dev-1440x900.png)

## 2. 新增 / 修改的文件

```
src-tauri/
├─ Cargo.toml                  # workspace 根 + 根包 expl（bin，src/main.rs）
├─ tauri.conf.json             # 窗口 / 构建配置
├─ capabilities/default.json   # 主窗口最小权限（core:default + window 控制/拖动）
├─ icons/                      # cargo tauri icon 生成的 17 个图标文件
├─ gen/schemas/                # tauri-build 生成的 ACL schema（已提交，供 IDE 校验 capabilities）
├─ src/main.rs                 # 仅调用 finder_app::run()
└─ crates/
   ├─ core/     (finder-core)     # APP_NAME、CoreError（后续放 DTO / 业务内核）
   ├─ platform/ (finder-platform) # platform_name() → std::env::consts::OS（后续放 Windows 集成）
   └─ app/      (finder-app)      # build.rs（tauri-build）+ lib.rs（run() / ping 命令 / generate_context!）
scripts/cloud-setup.sh         # 云主机环境幂等恢复脚本（切 apt 源 → 装系统库 → rustup/clippy → tauri-cli）
docs/phase0-report.md          # 本文件
docs/screenshots/phase0-*.png  # 验证截图
```

前端只做了「桌面壳接入」所需的最小改动：

| 文件 | 改动 |
| --- | --- |
| `public/index.html` | `<header class="toolbar">` 与 `.tb-spacer` 增加 `data-tauri-drag-region` |
| `public/js/app.js` | 新增 `tauriWindow`（`window.__TAURI__?.window?.getCurrentWindow()`，浏览器下为 `null`）；交通灯 close/min ≈ 原生 close/minimize、zoom ≈ toggleMaximize；`toggleZoom()` 在桌面壳下走原生 toggleMaximize；工具栏 `dblclick` 在桌面壳下**直接 return**（双击最大化由 Tauri 对 drag region 的内置脚本处理） |

浏览器版行为不变（`tauriWindow === null` 时全部走原逻辑）。

## 3. 关键配置

`src-tauri/tauri.conf.json`（摘要）：

```json
{
  "productName": "Expl",
  "version": "0.1.0",
  "identifier": "dev.virshow.expl",
  "build": { "devUrl": "http://127.0.0.1:4173", "frontendDist": "../public" },
  "app": {
    "withGlobalTauri": true,
    "windows": [{
      "label": "main", "title": "Finder",
      "width": 1440, "height": 900, "minWidth": 860, "minHeight": 560,
      "resizable": true, "decorations": false, "transparent": true, "shadow": true
    }],
    "security": { "csp": null }
  }
}
```

`src-tauri/capabilities/default.json`：`windows: ["main"]`，权限 =
`core:default` + `core:window:allow-{close, minimize, unminimize, maximize, unmaximize, toggle-maximize, start-dragging, internal-toggle-maximize}`。
（`core:window:default` 只有只读 getter，写操作必须显式 allow。）

工程结构要点（与 STATUS.md §6.1 一致）：

- `tauri_build::try_build` 与 `tauri::generate_context!` 必须在**同一个 crate**（共享 OUT_DIR 的 ACL 产物）→ 都放在 `crates/app`；
  根包 `expl` 只是薄壳，`tauri` 依赖在根包与 workspace 中都声明（`tauri-cli` 会向 cargo 传 `--features tauri/custom-protocol`）。
- **`crates/app/build.rs` 先 `set_current_dir(src-tauri)` 再 `try_build`**：tauri-build 用进程 cwd 解析 `./capabilities/**/*` 和 `gen/schemas`，而 cargo 给 build script 的 cwd 是包目录 `crates/app`；不切目录 capability 会被**静默忽略**（`gen/schemas/capabilities.json` 写成 `{}`），运行时所有 `plugin:window|*` 都报 not allowed。切目录后 `gen/schemas` 正好落在 `src-tauri/gen/schemas`，与 capability 里 `$schema: ../gen/schemas/desktop-schema.json` 对上。

## 4. 构建与运行（云主机实测命令）

```bash
export PATH="$HOME/.cargo/bin:$PATH"; export CARGO_BUILD_JOBS=2
cd Expl

# 开 Node dev server（开发期前端与 /api 仍由它提供）
NO_OPEN=1 PORT=4173 FINDER_DATA_DIR=/tmp/expl-check-data nohup node server.js >/tmp/expl-node.log 2>&1 &

# 开发模式（不带 custom-protocol 特性 → 加载 devUrl，走热更新友好路径）
cd src-tauri && cargo build            # 首次 3m49s / 增量 25s
DISPLAY=:99.0 WEBKIT_DISABLE_COMPOSITING_MODE=1 WEBKIT_DISABLE_DMABUF_RENDERER=1 \
  ../src-tauri/target/debug/expl &

# 生产模式（内嵌 ../public，不依赖 devUrl / server.js 静态资源）
cargo tauri build --debug --no-bundle  # 25s，产物同上路径
```

## 5. 验收记录（Xvfb + xdotool 实测）

| 验收项 | 方法 | 结果 |
| --- | --- | --- |
| 窗口壳参数 | `xwininfo` 查窗口 | `"Finder" ("expl" "Expl") 1440x900+0+0`；无系统标题栏/边框（decorations:false）；透明窗在 Xvfb 下正常绘制 |
| 视觉（浅色 / 1440x900） | 截图 | 菜单栏、工具栏（含图标/搜索框）、侧边栏（Favorites/Locations/Tags）、图标视图、路径栏/状态栏、Dock、壁纸、红黄绿交通灯全部与 Web 版一致，无缺失字体/SVG；工具栏高斯模糊玻璃可见（见截图） |
| 窗口拖动 | 在工具栏空白处 `mousedown → mousemove×8 → mouseup` | 窗口左上角 (0,0) → **(160,88)**，位移 = 鼠标位移 |
| 双击最大化 | 在 `data-tauri-drag-region` 空白处双击 | 1440x900 → **1920x1080**（事件探针记录：`mousedown d=1 → mousedown d=2 → dblclick d=2`，target = `HEADER.toolbar drag=`） |
| 最大化/还原（绿交通灯） | 点击绿钮两次 | 1440x900 → **1920x1080** → **1440x900** |
| 缩放 / 最小尺寸 | `xdotool windowsize` | 1200x760 ✓；请求 600x400 被钳制为 **860x560**（= config minWidth/minHeight）✓；最小尺寸下工具栏自动收起 Share/Tag 按钮，布局不破 |
| 最小化（黄交通灯） | 点击黄钮 | X 状态 `IsUnMapped` / `WM_STATE: Iconic`，`xdotool search --onlyvisible --class Expl` 为 0 ✓；`windowactivate` 可恢复 |
| 关闭（红交通灯） | 点击红钮 | 进程退出、窗口销毁 ✓ |
| 空白区拖动手感 | — | 拖动期间窗口跟随；拖完位置保持 |
| 生产模式构建 | `cargo tauri build --debug --no-bundle` | 编译/链接通过，产出 `target/debug/expl`（内嵌 `../public`） |
| 生产模式运行 | 直接运行该二进制 | 窗口能起来并加载内嵌 UI 资源；但 `/api/*` 仍只有 Node 版，`initApp` 的 `api('/api/info')` 失败 → 页面停在初始化前的空壳。**属预期**：API 迁移是 Phase 1 的内容 |

![Maximized 1920x1080](screenshots/phase0-maximized-1920x1080.png)

## 6. 过程中发现并修掉的问题

1. **capability 静默失效**（最隐蔽）：现象是窗口能开、页面能点，但交通灯绿钮和工具栏拖动毫无反应。
   排查：临时在 `index.html` 注入探针把 `__TAURI__` 状态与 invoke 报错画到页面上，看到
   `window.is_maximized not allowed. Permissions associated with this command: core:window:allow-is-maximized, core:window:default`
   → 反查 tauri-build 源码（`acl.rs`：`parse_capabilities("./capabilities/**/*")` 基于 cwd）+ 发现 `gen/schemas/capabilities.json` 仅 2 字节 `{}`
   → 修 `build.rs` 切 cwd。修后该文件 488 字节，`is_maximized=false / title=Finder` 正常返回，交通灯与拖动全部生效。
2. **双击拖拽区被切换两次**：Tauri 内置脚本在 `mousedown detail===2` 时调 `internal_toggle_maximize`，而 `app.js` 原有的 `dblclick` 监听也调了 `tauriWindow.toggleMaximize()` → 连续切两次回到原状（看起来「没反应」）。
   修法：`app.js` 的 `dblclick` 监听在桌面壳下直接 `return`，把双击最大化完全交给 drag region；浏览器逻辑保留。
3. **云主机重启会回滚系统层**：约 09:22 容器重启后 `/usr /etc /var` 回到镜像基线（刚装好的 webkit/gtk 开发包、apt 源全部消失），而 `/home/user`、`/tmp` 保留。
   处理：重跑「切镜像源 + 装系统库」，并沉淀为幂等脚本 `scripts/cloud-setup.sh`（以后重启先跑它）。

## 7. 已知限制（Linux 环境 / 现阶段）

- **双击还原在最大化状态下的 GTK 竞态**：最大化时首次 `mousedown` 触发 `start_dragging`，GTK 对最大化窗口开始移动拖拽会先取消最大化并吞掉本次 release，所以 Xvfb + xdotool 合成事件下「最大化 → 双击还原」不稳定（稳定路径是用绿交通灯还原，已实测✓）。这是 Linux/GTK 的 drag-region 行为，目标平台 Windows 不适用此路径，需在 Windows 上复验双击行为。
- **暗色主题 / Dock 放大 / 键盘快捷键** 未逐项实测（截图为浅色默认主题；样式与浏览器版同源，未新增覆盖）。
- **生产模式（内嵌资源）尚不可用**：依赖 Phase 1 把 `/api/*` 迁到 Rust commands；当前开发/验收统一用 dev 模式（`devUrl` + Node server）。
- **Windows 专属验收未做**：MSVC 链接、WebView2、Win10/11 无边框/透明/DWM 圆角阴影、Mica/Acrylic、边缘缩放。
- 云主机资源：`src-tauri/target` 约 3.0 GB，磁盘尚余 ~9.4 GB，后续注意 `cargo clean`。

## 8. 下一步（Phase 1）

1. 在 `public/js/app.js` 的 `api()` 加传输层适配：检测 `window.__TAURI__` → `invoke`，否则原 `fetch`。
2. 在 `crates/app` 注册命令（info/list/item/raw/text/search/mkdir/rename/duplicate/paste/move-back/trash/restore/tags/open/reveal），DTO 与现有前端字段逐一对齐，先打通 `info + list` 让生产模式页面能渲染目录。
3. 找一台 Windows 机器补 Phase 0 的 Windows 专属验收（含 Win10/Win11 差异记录）。