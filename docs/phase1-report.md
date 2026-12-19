# Phase 1 报告：Rust API 迁移（finder-core / finder-platform / finder-app + 前端传输层）

> 日期：2026-12-19 10:10–11:00（UTC+8）
> 环境：豆包云主机 `vm`（Ubuntu 22.04.5 LTS，Xvfb `:99.0` 1920x1080，Openbox）
> 约束：全程在云电脑操作，未在本机安装/构建任何东西；产物打包同步回本机 `D:\AI\Deepseekharness\Expl`

## 1. 结论

`server.js` 的 HTTP API 已**全部**迁到 Rust Tauri 命令，前端只在 `api()` / `rawUrl()` 两层做适配，其余界面逻辑未动。
**生产模式二进制**（`cargo tauri build --debug --no-bundle`，内嵌 `../public`，**不启动 Node server、不连 `devUrl`**）在 Xvfb 下实测：

- 集成探针（走产品自身的 `api()` → `tauriApi()` → `invoke` → Rust）：**47 / 47 PASS**（§5.1，截图 `screenshots/phase1-probe-47-pass.png`）；
- 真实 UI 交互（xdotool 点击）：目录列表 / 缩略图 / 图片与文本与 PDF 快速查看 / 搜索 / 标签视图 / 移动到废纸篓 / 放回 / 关于对话框，全部由 Rust 侧提供数据（§5.2）。

**未在真机验证的部分**：Windows 运行时行为（已知文件夹、盘符与卷标、`explorer.exe /select,` 等）；
本机是 Linux 云主机，只做了 `--target x86_64-pc-windows-gnu` 的**类型检查**（`finder-core` + `finder-platform` 通过），
`finder-app` 的 Tauri 依赖树没有为 Windows 交叉编译。详见 §7。

![probe 47/47](screenshots/phase1-probe-47-pass.png)

## 2. 代码地图（本次新增 / 修改）

```
src-tauri/
├─ Cargo.toml                       # tauri 特性加 protocol-asset（asset 协议必需）；新增 http-range 进入 Cargo.lock
├─ tauri.conf.json                  # app.security.assetProtocol = { enable: true, scope: ["**"] }
└─ crates/
   ├─ core/src/                     # finder-core：只依赖 serde / serde_json（与平台无关）
   │  ├─ lib.rs                     #   CoreError{message} / CoreResult / io::Error → server.js 文案映射
   │  ├─ model.rs                   #   全部 DTO（camelCase），字段与 server.js 响应一一对应
   │  ├─ pathutil.rs                #   normalize_path / basename / dirname / join / key / validate_name …
   │  ├─ classify.rs                #   EXT_INFO / SPECIAL_FILENAMES / HIDDEN_NAMES / MIME 完整移植
   │  ├─ fsops.rs                   #   list / item+stats / search / read_text / mkdir / rename / duplicate / paste / move_back …
   │  ├─ tags.rs                    #   tags.json 读写（tmp+rename）、前缀重映射、标签快照
   │  └─ trash.rs                   #   Trash/ + trash.json、trash / restore / delete_permanent / empty
   ├─ platform/                     # finder-platform：新增 [target.'cfg(unix)'.dependencies] libc = "0.2"
   │  └─ src/lib.rs                 #   system_info()（home/用户名/主机名/特殊文件夹/收藏夹/磁盘）、disk_usage()（statvfs / GetDiskFreeSpaceExW）、
   │                                #   data_dir()（FINDER_DATA_DIR 或 ~/.macfinder）、open_with_default()、reveal_in_os()
   └─ app/src/lib.rs                # finder-app：AppState{data_dir, mutation: Mutex<()>} + 20 个 api_* 命令 + ping
public/js/app.js                    # tauriCore / tauriConvertFileSrc、api() 分支、tauriApi() 路由表、rawUrl() 走 asset、
                                    # setRawUrlResolver(rawUrl)、About 的 Runtime 行、window.__finder 调试桥（保持 CRLF）
public/js/icons.js                  # fileIcon() 缩略图 <img> 不再硬编码 /api/raw，改走 rawUrlResolver（默认行为不变）
```

### 2.1 命令对照表（`server.js` 路由 → Tauri 命令）

| HTTP | JS `api()` 入参 | Tauri 命令 | Rust 形参（camelCase ↔ snake_case） |
| --- | --- | --- | --- |
| GET `/api/info` | `refresh` | `api_info` | `refresh: Option<bool>`（不缓存，仅兼容） |
| GET `/api/list` | `path` | `api_list` | `path` |
| GET `/api/item` | `path`,`size` | `api_item` | `path`, `size: Option<bool>` |
| GET `/api/text` | `path`,`max` | `api_text` | `path`, `max: Option<u64>` |
| GET `/api/search` | `path`,`q`,`hidden` | `api_search` | `path`, `q`, `hidden: Option<bool>` |
| GET `/api/tags` | — | `api_tags` | — → `{tags}` |
| GET `/api/tag-files` | `tag` | `api_tag_files` | `tag` |
| GET `/api/trash` | — | `api_trash_list` | — → `{items}` |
| GET `/api/raw` | `path`,`v` | **不走命令**：`rawUrl()` → `convertFileSrc(path)`（`asset://localhost/<encoded>`） | assetProtocol |
| POST `/api/mkdir` | `parent`,`name?` | `api_mkdir` | `parent`, `name: Option<String>` |
| POST `/api/rename` | `path`,`newName` | `api_rename` | `path`, `new_name` |
| POST `/api/duplicate` | `paths` | `api_duplicate` | `paths` |
| POST `/api/paste` | `sources`,`destDir`,`mode` | `api_paste` | `sources`, `dest_dir`, `mode: Option<String>` |
| POST `/api/move-back` | `pairs:[{from,to}]` | `api_move_back` | `pairs: Vec<MoveBackPair>` |
| POST `/api/trash` | `paths` 或 `path` | `api_trash` | `paths: Option<Vec<String>>`, `path: Option<String>` |
| POST `/api/restore` | `ids` | `api_restore` | `ids` |
| POST `/api/trash/delete` | `ids` | `api_trash_delete` | `ids` |
| POST `/api/trash/empty` | `{}` | `api_trash_empty` | — |
| POST `/api/tags` | `paths`/`path`,`tag`,`add` | `api_set_tags` | `paths`, `path`, `tag`, `add: Option<bool>` |
| POST `/api/open` | `path` | `api_open` | `path` |
| POST `/api/reveal` | `path` | `api_reveal` | `path` |

### 2.2 传输层适配（`public/js/app.js`）

- 新增 `tauriCore = window.__TAURI__?.core`（要求 `invoke` 为函数）与 `tauriConvertFileSrc`（要求 `convertFileSrc` 为函数）；浏览器 / Node 版两者为 `null`，**原路径逐字节不变**。
- `api(path, {method, body, signal})`：`if (tauriCore) return tauriApi(path, method, body);` 否则走原 `fetch`。
  `tauriApi()` 用 `new URL(path, 'http://finder.local')` 解析 pathname 与 query，按上表 `invoke`；
  `invoke` 以 `Err(String)` reject（Tauri 2 会把命令错误原样作为 reject 值）→ 包装成 `Error(msg)`、`err.status = 0`，现有调用点的 `err.message` 展示逻辑可直接复用。
- `rawUrl(item)`：桌面壳下返回 `tauriConvertFileSrc(item.path)`；Node 版仍拼 `/api/raw?...&v=mtime`。
- **`icons.js` 的 `fileIcon()` 原本自己硬编码 `/api/raw?...` 字符串**（不经 `rawUrl()`），是唯一绕过传输层的地方 → 首次实测时图标视图缩略图 404 并回退成通用图标。已改为可插拔 `rawUrlResolver`（默认仍是旧 `/api/raw` 拼法），`app.js` 在 `rawUrl` 定义后 `setRawUrlResolver(rawUrl)`，两处共用同一解析器。
- 关于对话框：`Runtime` 行改为 `info.runtime || \`Node.js ${info.node}\``；Rust 返回 `runtime = "Tauri 2 · Rust (linux)"`、`node = null`。
- 末尾新增 2 行调试桥 `window.__finder = { api, rawUrl, state }`（不参与业务）；Phase 1 的集成探针 `__probe.js` 就是通过它驱动真实 `api()` 的，探针文件已删除。

### 2.3 内核与命令要点

- **DTO**：`Item` / `Listing` / `ItemResponse` / `TextResponse` / `SearchResult` / `SystemInfo` / `Drive`(`type`) / `SpecialFolders` / `Favorite` / `MkdirResult` / `RenameResult` / `DuplicateResult` / `MoveBackResult` / `PasteResult` / `PasteItem` / `RestoreResult` / `RestoredItem` / `TagsResult` / `TagFilesResult` / `TrashListResult` / `TrashMoveResult` / `TrashEntry` / `TagSnapshot` / `OkResult` 全部 `#[serde(rename_all = "camelCase")]`，可选字段 `skip_serializing_if = "Option::is_none"` 与 server.js 的 `undefined` 省略对齐。
- **错误文案**：`CoreError.message` 复刻 server.js 的 sendError 文案（含 `can’t` 的弯引号 `’` 与 `“X”` 书名双引号），探针逐条比对。
- **并发**：`AppState.mutation: Arc<Mutex<()>>` 对应 `withMutationLock`，所有变更类命令经 `run_locked()`；查询类命令经 `kernel()` 只受 `tauri::async_runtime::spawn_blocking` 调度，不占锁。
- **数据目录**：`FINDER_DATA_DIR` 优先，否则 `~/.macfinder`；与 Node 版共用同一目录格式（`tags.json` / `trash.json` / `Trash/`），互操作。
- **`api_info`** 每次实时采集 `system_info()` 并填 `trash_count`；`api_list` 在列表时现取 `disk_usage(dir)`（Linux `statvfs`，`free = f_bavail * f_frsize`，`total = f_blocks * f_frsize`）并交给 `fsops::list_directory` 填 `Listing.free/total/drive_id`。
- **搜索剪枝** 与 server 相同（3.5 s 预算 / 9000 访问上限 / 深度 9 / 200 条上限，跳过 `node_modules`、`.git`、`$RECYCLE.BIN` 等），按名称不区分大小写子串匹配、前缀优先 + 自然排序。
- **回收站**：沿用应用托管索引，`trash.json` 记录 `id/trashedName/originalPath/name/isDirectory/size/deletedAt/tagSnapshot`；`restore` 写回原路径（重名自动编号），标签用 `apply_tag_snapshot` 还原。

## 3. 关键配置变更

```toml
# src-tauri/Cargo.toml
tauri = { version = "2", features = ["protocol-asset"] }   # 之前是 features = []
# src-tauri/crates/platform/Cargo.toml
[target.'cfg(unix)'.dependencies]
libc = "0.2"                                               # statvfs 取磁盘容量；Windows 用 kernel32 FFI，不引 libc
```

```json
// src-tauri/tauri.conf.json → app.security
{ "csp": null, "assetProtocol": { "enable": true, "scope": ["**"] } }
```

- 只开 `assetProtocol.enable` 不够：`tauri-build` 会检查 `Cargo.toml` 的 tauri 特性与 `tauri.conf.json` 允许表一致，缺 `protocol-asset` 时构建脚本直接报
  `Please run tauri dev or tauri build or add the protocol-asset feature`；加上后 Cargo.lock 新增 `http-range v0.1.7`（asset 协议的 Range 支持）。
- capabilities 未加新权限：`api_*` 是本应用的 `#[tauri::command]`，不受 ACL 管控；asset 协议由配置里的 scope 决定。

## 4. 构建与运行（云主机实测命令）

```bash
export PATH="$HOME/.cargo/bin:$PATH"; export CARGO_BUILD_JOBS=2
cd Expl/src-tauri

cargo test -p finder-core -p finder-platform     # 16 + 2 单测
cargo tauri build --debug --no-bundle            # 生产模式（内嵌 ../public），增量 ~57s
# 直接用夹具 HOME 启动（不启动任何 Node 服务）：
HOME=/tmp/expl-p1-home FINDER_DATA_DIR=/tmp/expl-p1-data \
  DISPLAY=:99.0 WEBKIT_DISABLE_COMPOSITING_MODE=1 WEBKIT_DISABLE_DMABUF_RENDERER=1 \
  ./target/debug/expl &
```

> 云主机在 Phase 1 中途又重启了一次：`/usr` 下 webkit/gtk 开发包消失、链接器报 `unable to find library -lwebkit2gtk-4.1`。
> 重跑 `bash scripts/cloud-setup.sh` 后恢复正常（脚本幂等性第二次得到验证）。`rustup target add x86_64-pc-windows-gnu` 额外装了 Windows std，仅用于 `cargo check`。

## 5. 验收记录

### 5.1 集成探针（生产模式二进制，47 项断言）

临时把 `public/js/__probe.js` 与 `<script>` 标签嵌入生产构建，用 `window.__finder.api()` 依次调用，结果铺满窗口截图后已移除探针并还原 `index.html`。

| 分组 | 覆盖与实测结果 |
| --- | --- |
| 启动 | `state.info` 来自 Rust：`platform=linux`、`runtime=Tauri 2 · Rust (linux)`、`node=null`、`sep="/"` |
| `/api/info` | `user=user`；`favorites=[applications,desktop,documents,downloads,home,pictures,music,videos]`（8 项齐全，`applications=/usr/share/applications`）；`drives=[{id:"/",name:"Computer",free:9.39G,total:9.75G}]`；`trashCount=0` |
| `/api/list` | 11 项 = 10 个夹具 + 1 个 WebKitGTK 自建的隐藏目录 `.local`；`root="/"`、`parent="/tmp"`、`name="expl-p1-home"`、`driveId=null`、`free=10087747584` |
| 条目分类 | `sample.png` → `kind="PNG image"`、`category="image"`、`isImage=true`、`size=2658`；`report.pdf` → `category="pdf"`、`isPdf=true`；`Desktop` → `special="desktop"` |
| `/api/item` | `Projects?size=1` → `folderStats={size:45,files:2,folders:0,partial:false}`；`sample.png`（无 size）→ `folderStats=null` |
| `/api/text` | `notes.txt&max=1400` → `len=1386`（1400 字节截断，末字符为多字节剩余）、`truncated=true`、`size=6755`；`max=262144` → 全量 6741 字符；对文件夹 → `Folders can’t be read as text.` |
| `/api/search` | `alp` → `Projects/alpha.txt`；`PRO`（大写）→ `Projects`；空 `q` → `{items:[],truncated:false,base,query:""}` |
| 错误映射 | 不存在的目录 → `The folder “here” can’t be found.`；相对路径 → `Path must be absolute.`；未知标签 → `Unknown tag.`；`err.status===0` |
| mkdir / rename | 命名创建、空名自动 `untitled folder`、`Sub`、重名 → `The name “Sub” is already taken. Please choose a different name.`；rename → `Sub Renamed`；非法名 → `The name can’t contain “/” or “\”.` |
| duplicate / paste / move-back | `notes.txt` → `notes copy.txt`；复制文件夹 → `P1 Sandbox/Projects`（`mode="copy"`）；剪切 → `…/Sub Renamed/notes copy.txt`（`mode="cut"`，磁盘可见）；`move-back` → 回到原路径且磁盘可见 |
| 标签 | 加 `red` 到 2 个路径 → `tags` 两键均为 `["red"]`；`GET /api/tags` 一致；`tag-files?tag=red` → 2 项 `[Projects, sample.png]`；移除后仅剩 1 键；非法 tag → `Unknown tag.` |
| 回收站 | `trash` 1 目录 → `entries[0]={id,trashedName:"<id>__Sub Renamed",originalPath,isDirectory:true}`；`info.trashCount=1`；`GET /api/trash` 1 项；`restore` → 回到 `…/P1 Sandbox/Sub Renamed` 且磁盘可见；再删 2 项 → `trash/delete` 剩 1 项 → `trash/empty` 后列表与 `trashCount` 均归零 |
| shell 接线 | `open` 不存在路径 → `The item can’t be found.`；相对路径 → `Path must be absolute.`（真实拉起外部程序未在探针里执行） |
| asset 协议 | `rawUrl(sample.png)` → `asset://localhost/%2Ftmp%2Fexpl-p1-home%2Fsample.png`；`<img>` 加载成功 `640x420`；`fetch(rawUrl)` → 200、2658 B |

### 5.2 真实 UI 交互（生产模式二进制，xdotool 点击 + 截图）

| 场景 | 结果 | 截图 |
| --- | --- | --- |
| 启动主界面 | 侧边栏 8 个收藏 + Computer + Trash + 7 个标签；主区 10 项；状态栏 `10 items · 10.09 GB available`；**`sample.png` 显示真实缩略图**（640x420 橙圆图）且带 **红点标签**（预置 `tags.json`，经 Rust 读出） | `phase1-ui-home.png` |
| 图片快速查看 | 双击 `sample.png`：QuickLook 全尺寸图（asset 协议）、`1 of 10 selected` | `phase1-ui-quicklook-image.png` |
| 文本快速查看 | 双击 `notes.txt`：UTF-8 正文（`api_text`，1400 字符截断提示） | `phase1-ui-quicklook-text.png` |
| PDF 快速查看 | 双击 `report.pdf`（PIL 生成的有效 PDF）：`<iframe src="asset://localhost/…/report.pdf#toolbar=1…">` 内 WebKitGTK 内置 PDF 阅读器 `1 of 1` 页正常渲染 | `phase1-ui-quicklook-pdf.png` |
| 导航 | 双击 `Videos` 文件夹 → 标题 `Videos`、侧边栏高亮、路径栏 `Computer › tmp › expl-p1-home › Videos`；`Pictures` 等点进同理 | — |
| 标签视图 | 点侧边栏 `Red` → 标题 `Red`，列出 `sample.png`（缩略图 + 红点），状态 `1 item` | `phase1-ui-tag-view.png` |
| 搜索 | 顶栏搜索框输入 `alp` → `Searching “alp”`，结果 `alpha.txt`，`1 result` | `phase1-ui-search.png` |
| 移入废纸篓 | 右键 `notes.txt` → `Move to Trash`：文件从 HOME 消失，`trash.json` 写入 1 条；Trash 视图列出 `notes.txt`，Toast `Moved “notes.txt” to Trash`，Dock 垃圾桶变满 | — |
| 放回 | Trash 视图右键 `Put Back “notes.txt”`：文件回到 HOME、`trash.json` 变 `[]`、Toast `Put back “notes.txt”`、主界面恢复 10 项且垃圾桶图标变空 | `phase1-ui-restored-home.png` |
| 关于 | Finder 菜单 → About Finder：`Runtime: Tauri 2 · Rust (linux)`、`System: Linux · <hostname>`、`Home: /tmp/expl-p1-home` | `phase1-ui-about.png` |

### 5.3 单元测试与静态检查

- `cargo test -p finder-core` → **16 passed**（pathutil / classify / fsops 列表·搜索·读写·变更 / tags / trash）；
  `cargo test -p finder-platform` → **2 passed**（system_info 基本字段、根分区容量 > 0）。
- `node --input-type=module --check < public/js/app.js`、`icons.js` 通过；`app.js` 保持 CRLF（4135 行，0 个孤立 CR）。
- `cargo check -p finder-core -p finder-platform --target x86_64-pc-windows-gnu` → 通过（`cfg(windows)` 分支：`GetDiskFreeSpaceExW` FFI、盘符枚举、`explorer.exe` 调用、`creation_flags` 均通过类型检查）。
- Node Web 版回归：`api()` 在 `tauriCore === null` 时仍走原 `fetch`，`rawUrl()` 仍返回 `/api/raw?...`，`icons.js` 默认解析器与原先的模板字符串完全一致 → 行为不变（云主机无浏览器，未做页面级回归）。

## 6. 过程中发现并修掉的问题 / 现象

1. **asset 协议缺 feature**：`protocol-asset` 未加时 `tauri-build` 直接拒绝构建（见 §3）。已加并锁定 `http-range`。
2. **缩略图绕过传输层**：`icons.js::fileIcon()` 自己拼 `/api/raw`，生产模式下缩略图 404 回退为通用图标（首次截图 `sample.png` 是普通图片图标）。改为 `rawUrlResolver` 注入后，主界面与 Quick Look 都走 `asset://`，缩略图正常。
3. **云主机重启回滚**：见 §4。第二次运行 `scripts/cloud-setup.sh` 解决（apt 源 → 阿里云镜像 → 6 个开发库 → rustc/cargo/tauri-cli 版本确认）。
4. **探针自身的三处误报**（非产品问题，已修正断言）：① 隐藏目录 `.local`/`.dbus` 是 WebKitGTK 在 HOME 下自建的运行时目录，`/api/list` 会连同 `hidden:true` 一起返回（与 server.js 相同），非隐藏夹具仍是 10 项；② `category` 实际值是 `image` / `pdf` 而非 `images` / `documents`；③ 显式重名 `mkdir` 是报错 `The name “Sub” is already taken…`（与 server.js 一致），不是自动编号。
5. **PDF 夹具无效**：最初手写的极简 PDF 缺 xref 表，WebKit PDF 阅读器显示 `0 of 1` 页、灰屏；换成 PIL 输出的合法 PDF 后正常渲染。**与代码无关**。
6. **视频快速查看显示 “This video can’t be played.”**：云主机只装了 `gstreamer1.0-plugins-base/good`，没有 `gstreamer1.0-libav`（H.264 解码）等插件，WebKitGTK 无法解码 H.264 MP4 → 回退提示与 “Open with Default App” 按钮（文案与大小 `41.71 KB` 来自 Rust 的 `Item`，说明数据链路正常）。属容器缺少系统解码器，不是代码缺陷；Windows WebView2 自带 H.264 解码。音频同理未单独验证。

## 7. 已知限制（Linux 云主机 / 现阶段）

- **Windows 运行时未验证**：已知文件夹（`%APPDATA%\Microsoft\Windows\Start Menu\Programs` 等）、`USERPROFILE`、盘符枚举（名称 `Macintosh HD` / `Local Disk (X:)`，`volume_name` 为空，Phase 2 用卷 API 补全）、`GetDiskFreeSpaceExW` 返回值、`explorer.exe <path>` 与 `explorer.exe /select,<path>`、`creation_flags(0x200|0x8)`、Windows 路径规范化/长路径前缀 — 只过了类型检查，需真机复验。
- **`api_open` / `api_reveal` 的真实拉起未实测**：探针只覆盖错误路径（不存在 / 相对路径）。云主机是无 xdg 桌面环境的容器，`xdg-open` 虽存在但无实际意义；在 Windows 上应验证含空格、中文、`&` 的路径。
- **`/api/info` 的 `refresh` 参数**：Rust 侧每次实时采集、不缓存，参数仅为兼容保留。
- **目录统计/回收站索引/标签** 由 `core` 内的阻塞 IO 在 `spawn_blocking` 中完成，没有 Phase 3 的进度/取消/generation 机制。
- **视频/音频预览**：见 §6.6，需带完整 GStreamer 解码插件的 Linux 环境或 Windows WebView2 才能验证真实播放。
- **`docs/phase0-report.md` §7 中「生产模式尚不可用」已在本阶段解除**。
- 云主机 `src-tauri/target` 体积继续增长（含 windows-gnu 检查产物），注意磁盘余量。

## 8. 下一步（Phase 2：Windows 集成）

1. 在 **Windows 真机** 上补 Phase 0 + Phase 1 的 Windows 专属验收：无边框/透明/DWM、`explorer.exe` 打开与 `/select,` 定位、盘符/卷标/容量、已知文件夹、`SYSTEM`/隐藏属性、长路径（`\\?\`）、MSVC 链接与 WebView2。
2. Phase 2 功能项：`sysinfo`/`windows` crate 取卷信息（卷标、类型、总/可用），`notify` 文件监听替代仅焦点刷新，拖入资源管理器文件（Tauri drag-drop），Shell 图标/缩略图评估。
3. 若真机上发现 `api_list` 的 `driveId` / `Listing` 字段与前端假设有出入（例如盘符根的 `parent`），以真机结果补测试。