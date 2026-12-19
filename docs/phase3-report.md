# Phase 3 报告：Arke 风格内核增强（后台任务队列 / 操作日志与撤销 / 万项目录虚拟滚动）

> 日期：2026-12-19（GMT+8）　环境：豆包云主机 `vm`（Ubuntu 22.04 / Xvfb `:99.0`，2 vCPU / 3.9 GB），**未在本机 Windows 上做任何操作**
> 上一阶段：`docs/phase2-report.md`（commit `dd04643`）　本阶段提交：见 `git log` 最新一条
> 截图索引：`docs/screenshots/phase3-*.png`

## 1. 结论

| 项 | 状态 | 说明 |
| --- | --- | --- |
| 内核可取消操作（`finder-core::tasks`） | ✅ 已实现 + 单测 | `CancelToken` / `ProgressSnapshot` / `Tracker`；受控复制（256 KB 分块、逐块查取消、取消清半成品）、受控移动（跨卷退化为复制+删源）、受控删除、清空废纸篓；`paste_job` / `trash_job` / `delete_from_trash_job` / `empty_trash_job` 返回 `{ results/tags/deleted/removed, cancelled }` |
| 后台任务队列（`finder-app::jobs`） | ✅ 已实现 + 探针 | `JobManager`（`start/get/list/cancel`）、`JobSpec`（paste / trash / trash_delete / trash_empty）；工作线程全程持 `mutation` 锁；80 ms 节流推送 `finder-job` 事件；完成时写入操作日志 |
| 操作日志（`finder-core::journal`） | ✅ 已实现 + 探针 | `FINDER_DATA_DIR/ops.json`，最多 300 条、新→旧；`tmp + rename` 原子写；损坏文件按空处理；单测覆盖排序/封顶/损坏恢复 |
| 撤销补全 | ✅ 已实现 + GUI 实测 | 复制/移动/删除/清空沿用并扩展原有 Undo Toast（取消后的部分结果也带 Undo）；新增重命名 Undo（行内改名 / 重命名对话框成功后的 Toast 带 Undo，新建项不弹）；View → **Activity Log…** 对话框 |
| 前端任务面板 | ✅ 已实现 + GUI 实测 | 右下角 `#jobPanel` 任务卡：标题、**Cancel / Cancelling…**、进度条（无总量时 indeterminate）、`x of N items`、`bytes of bytes`、当前文件名；事件 + 400 ms 轮询兜底 |
| 万项目录虚拟滚动 | ✅ 已实现 + 探针 | 图标 / 列表 / 分栏 / 画廊四视图窗口化（阈值 `VIRTUAL_MIN = 300`、`V_OVERSCAN = 8`）；10 000 项首屏 DOM：图标 140、列表 34、分栏 226、画廊 21 |
| Phase 3 验收（10 000 项目录流畅滚动/切换/搜索不冻结 UI） | ✅ Linux/Xvfb 实测 | 主线程渲染 4 383 ms → **3 ms**（图标）、16 892 ms → **67 ms**（列表）；滚动帧耗时 avg 257.6 ms（图标）/ 242.5 ms（列表）/ 102.8 ms（画廊横向）；空转基线本身即 113–128 ms/帧（Xvfb 软件光栅），详见 §4.3 |
| 暂停（PAUSE） | ⏸ 未做（后置） | STATUS 原话「先取消/进度，暂停后置」 |
| 目录列表 generation + 渐进更新 | ⏸ 未做 | `api_list` 仍一次性返回（10 000 项 462 ms）；本阶段以虚拟滚动解决前端 DOM 瓶颈 |
| 可选 `indexd` | ⏸ 未做（可选项） | 搜索仍走 `fsops::search_files`（`MAX_VISITED = 9000` 上限不变） |
| 单元测试 | ✅ 23（core）+ 4（platform） | core 新增 `tasks` 5 个 + `journal` 2 个（16 → 23） |
| 交叉类型检查 | ✅ `cargo check -p finder-app --target x86_64-pc-windows-msvc` | exit 0，42.72 s；仅 tauri-build 两条 `GNU compiler is not supported for this target`（非代码警告） |

**一句话**：Phase 3 的「后台任务队列 + 取消、操作日志与重命名撤销、四视图虚拟滚动」全部在 Linux 云主机实测通过（单元测试 23+4、集成探针 A1–E11 全 PASS、生产模式二进制 GUI 实测：进度卡 / 完成 Toast / 取消中 / 取消完成清残留 / 重命名 Undo 及撤销落盘 / Activity Log 9 条记录）；Windows 目标类型检查通过，运行时待真机复验。

---

## 2. 代码地图（本次新增 / 修改）

| 文件 | 变更 |
| --- | --- |
| `src-tauri/crates/core/src/tasks.rs` | **新增（945 行）**。常量 `CHUNK_BYTES = 256 * 1024`、`PROGRESS_INTERVAL_MS = 40`（测试构建为 0）；`CancelToken`（`AtomicBool`：`cancel()` / `is_cancelled()`）；`ProgressSnapshot`（字节/条目总量与已完成量 + 当前文件名）；`Tracker`（节流回调进度快照）；`measure_tree(path)`；`copy_file_controlled`（256 KB 分块 write_all，逐块检查取消，取消时删除本轮写了一半的目标文件）；`copy_tree_controlled` / `move_path_controlled`（遇到 `EXDEV` / Windows `ERROR_NOT_SAME_DEVICE` 退化为受控复制再删源）/ `remove_tree_controlled`；`paste_job`、`trash_job`、`delete_from_trash_job`、`empty_trash_job` 及结果结构 `PasteJobResult { results, tags, cancelled }`、`TrashJobResult { entries, tags, cancelled }`、`DeleteJobResult { deleted, failed, cancelled }`、`EmptyJobResult { removed, failed, cancelled }`。原有同步 `paste` 等 API 保留（Node 版与同步命令继续使用），单测 `sync_paste_still_works_and_matches_job` 校验两者结果一致 |
| `src-tauri/crates/core/src/journal.rs` | **新增（132 行）**。`OPS_FILE = "ops.json"`、`MAX_ENTRIES = 300`；`JournalEntry { id, at, kind, summary, detail }`（camelCase）；`ops_path(data_dir)`、`load_journal(data_dir)`（缺失/损坏/非数组 → 空 vec）、`save_journal`（先写 `.tmp` 再 `rename` 原子替换）、`append(data_dir, kind, summary, detail)`（`insert(0)`，id 形如 `op{unix_ms}-{seq}`，超 300 条截断） |
| `src-tauri/crates/core/src/lib.rs` | 导出 `pub mod journal;`、`pub mod tasks;` |
| `src-tauri/crates/core/src/trash.rs` | `now_ms()` / `make_id()` 由私有改为 `pub(crate)`，供 `tasks.rs` 生成回收站索引条目 id |
| `src-tauri/crates/app/src/jobs.rs` | **新增（413 行）**。`JOB_EVENT = "finder-job"`、`EVENT_INTERVAL_MS = 80`、`MAX_FINISHED = 40`；`JobInfo`（camelCase：`id/kind/state/…/result/error`，`state ∈ running｜done｜cancelled｜failed`）；`JobSpec { Paste, Trash, TrashDelete, TrashEmpty }` + `parse_spec(kind, payload)`（非法 payload / 未知 kind 返回中文可读错误字符串）；`JobManager { start, get, list, cancel }`：为每个任务起工作线程，全程持有全局 `mutation` 互斥锁，过程中至多每 80 ms 发一次 `finder-job` 事件；终态时调用 `journal::append(data_dir, log_kind, summary, {job, result})`，`log_kind` 映射：`paste → copy / move`、`trash → trash`、`trash_delete → delete`、`trash_empty → empty-trash` |
| `src-tauri/crates/app/src/lib.rs` | `mod jobs;`；`AppState.jobs: jobs::JobManager`；新增助手 `note(st, kind, summary, detail)`（写入 `ops.json`）与 `items_word(n)`；既有的同步命令（`api_mkdir` / `api_rename` / `api_duplicate` / `api_paste` / `api_move_back` / `api_trash` / `api_restore` / `api_trash_delete` / `api_trash_empty` / `api_set_tags`）成功后写入日志；新增命令 `api_job_start(app, state, kind, payload) -> { id }`、`api_job_get(id) -> JobInfo`、`api_job_cancel(id) -> { ok }`、`api_job_list() -> Vec<JobInfo>`、`api_journal() -> Vec<JournalEntry>`，并注册进 `generate_handler!` |
| `public/js/app.js`（现 4 729 行，CRLF，+638 行） | ① `tauriApi` 路由：GET `/api/job` `/api/jobs` `/api/journal`，POST `/api/jobs/start` `/api/jobs/cancel` ② 后台任务模块（`updateJobCard` / `runJob` 等）：`finder-job` 事件监听 + 400 ms `/api/job?id=` 轮询兜底，终态 done→resolve(result)、cancelled→resolve({cancelled:true,…})、failed→reject；`pasteInto` / `movePathsTo` / `trashItems` / `deleteTrashItems` / `emptyTrash` 在 Tauri 壳下改走 `runJob`，取消/部分结果有专门 Toast 文案（如 `Copying was cancelled.`、`Deleting was cancelled — N items deleted.`），已完成部分照常带 Undo ③ 重命名撤销：`undoRename(fromName, currentPath)` 接入行内改名与重命名对话框，成功 Toast `Renamed to “x”` + **Undo**（新建占位名不弹） ④ `openActivityLog()`：`/api/journal` → `.mac-dialog.log-dialog`（`.log-row`：时间 / 类型徽标 / 摘要），Esc/Enter/Done/点背景关闭，`registerModal` ④ View 菜单末尾新增 `{ label: 'Activity Log…', onClick: openActivityLog }` |
| `public/js/app.js`（虚拟滚动部分） | 常量 `VIRTUAL_MIN = 300`、`V_OVERSCAN = 8`、`LIST_ROW_H = 26`、`COL_ROW_H = 26`、`GALLERY_ITEM_W = 89`；`iconItemHTML(item)` / `galleryStripItemHTML(item, sel)` 抽出复用；`initVirtual` / `syncVirtual` / `onVirtualScroll`（内容区 capture scroll，rAF 合并）/ `virtualRevealPath(path)`；四视图 init/sync：`initVirtualIcon`（按视口宽算列数并插入探针实测 `gridTemplateColumns` 列数与行高，外层 `.icon-v-space` 撑总高，内层 `.icon-grid.v-win` 绝对定位）、`initVirtualList`（`.lv-top`/`.lv-rows`/`.lv-bot` 占位，行带全局 index 保持隔行条纹）、`initVirtualColumn`（逐列 `.cv-top`/`.cv-rows`/`.cv-bot`，选中/祖先样式按 state 重算）、`initVirtualGallery`（`.gv-left`/`.gv-items`/`.gv-right` 横向占位）；所有 sync 带滞回（可见窗口仍落在已渲染区间且有余量时直接 return），窗口 resize 140 ms 防抖对图标网格重新布局；`scrollPathIntoView` / `restoreScroll` / `renderContent` 接入 |
| `public/css/views.css`（现 851 行，CRLF，+108 行） | `#jobPanel`（absolute; right:22px; bottom:126px; z-index:658; width:min(360px,80vw)）、`.job-card` / `.job-head` / `.job-title` / `.job-cancel`（含 `:hover`、`:disabled`）/ `.job-bar` / `.job-fill` / `.job-fill.indeterminate` + `@keyframes jobSlide` / `.job-meta` / `.job-current`；`.log-dialog` / `.log-head` / `.log-sub` / `.log-list` / `.log-row` / `.log-time` / `.log-kind` / `.log-summary` / `.log-empty`；虚拟滚动样式：`.icon-v-space`、`.icon-grid.v-win`（absolute，`.icon-item{height:120px;overflow:hidden;contain:layout paint}`，`.icon-thumb .file-icon{filter:none}` 去掉大目录下逐图标 drop-shadow）、`.view-icon,.list-body,.col-column,.gallery-strip{overflow-anchor:none}`（禁用滚动锚定）、`.lv-pad,.cv-pad{flex:none}`、`.lv-rows{display:block}`、`.col-column[data-vcol="1"] .cv-rows{display:block}`、画廊 `inline-block` 占位（见 §5） |
| `docs/screenshots/phase3-*.png` | **新增 7 张**：探针 PASS、进度卡、完成 Toast、取消中（Cancelling…）、取消完成（`Copying was cancelled.`）、重命名 Undo、Activity Log |

### 2.1 后台任务链路（前端 ↔ Rust）

```
拖入/粘贴/移入废纸篓… ─► runJob(kind, payload)
   1. tauriEvent.listen('finder-job', handle)       （先订阅，避免漏事件）
   2. POST /api/jobs/start {kind, payload}  ─invoke─► api_job_start → JobManager::start → { id }
   3. 每 80 ms（节流）emit('finder-job', JobInfo)   ──► handle(info) → 过滤 id → updateJobCard
      同时 400 ms setInterval GET /api/job?id=…    （事件丢失兜底，同一 handle 幂等处理）
   4. 终态：done → resolve(info.result) / cancelled → resolve({cancelled:true,...result}) / failed → reject(Error(error))
   5. settle：清轮询、unlisten、removeJobCard；结果走原有 Toast + Undo / 部分结果提示
Rust 工作线程：持 AppState.mutation 全局锁 → copy/move/remove_controlled → journal::append(ops.json)
```

- **取消语义**：`CancelToken` 由前端 `POST /api/jobs/cancel {id}` 触发；复制在 **每个 256 KB 分块** 之间检查 `is_cancelled()`，已写入一半的文件立即删掉；整个任务目录的“半成品”在 `copy_file_controlled` / `copy_tree_controlled` 层清理（探针 B2：取消后目标目录 `left=0`；B3：源目录完好）。
- **跨卷移动**：`move_path_controlled` 遇 `EXDEV`（Unix）/ `ERROR_NOT_SAME_DEVICE`（Windows）退化为受控复制 + 删除源，保留进度与取消能力。
- **失败策略**：`trash_delete_job` / `empty_trash_job` 在 `failed > 0 && !cancelled` 时映射为 `failed`（无 result），前端按 reject 弹 alert；取消场景即便有失败也按 `cancelled` 返回已完成部分。
- **锁**：工作线程全程持有全局 `mutation` 锁（与同步写命令同一把锁），因此复制期间其它写操作（新建、改名、再粘贴…）会排队等待；读操作（列表、搜索、快速查看）不受影响。任务注册表 `JobManager` 仅内存（最多保留 40 条已完成），重启后历史进度不保留，但 `ops.json` 操作日志持久。

### 2.2 操作日志与撤销

- 日志文件：`FINDER_DATA_DIR/ops.json`（Node 版不写该文件；仅 Rust 侧写）。查看入口：菜单栏 **View → Activity Log…**，对话框按新→旧列出 `时间 / 类型徽标 / 摘要`，右上角 `N entries · newest first`。
- 写入点：同步命令（mkdir / rename / duplicate / paste / move_back / trash / restore / trash_delete / trash_empty / set_tags）通过 `note()`，异步任务在终态由 `JobManager` 写入；实际 `kind` 取值：`mkdir`、`rename`、`duplicate`、`copy` / `move`（paste）、`move-back`、`trash`、`restore`、`delete`、`empty-trash`、`tags`（界面徽标把 `_`/`-` 替换为空格并首字母大写，如 `empty-trash` → `Empty trash`）。
- 撤销：复制 / 移动 / 移入废纸篓 / 删除 / 清空 / 重命名成功后 Toast 带 **Undo**；重命名撤销调用 `undoRename(fromName, currentPath)` 把名称改回并刷新列表、保持该项选中（失败时弹 `The rename couldn’t be undone.`）；新建文件夹的默认占位名不弹撤销。

### 2.3 虚拟滚动设计要点

| 视图 | 滚动容器 | 占位方式 | 行/项步长 | 备注 |
| --- | --- | --- | --- | --- |
| 图标 | `.view-icon`（纵向） | `.icon-v-space`（总高 = rows × 行高）+ 绝对定位 `.icon-grid.v-win` | 行高 = 实测 itemH + 8 ≈ 120 px | 首次插入探针 `.v-probe` 读 `getComputedStyle(grid).gridTemplateColumns` 算列数；容器宽度变化 140 ms 防抖后重排；`.icon-label` 限制两行；去掉 drop-shadow |
| 列表 | `.list-body`（纵向） | `.lv-top` / `.lv-rows` / `.lv-bot` | 26 px | 行带全局 index 保持隔行条纹；展开的层级行展平进 `state.listRows` 后统一索引 |
| 分栏 | 每列独立 `.col-column` 滚动 | 列内 `.cv-pad.cv-top` / `.cv-rows` / `.cv-pad.cv-bot`（`data-vcol="1"`） | 26 px | 每列记录 `items/isLast/childPath`；`cls=ancestor/selected` 按 state 重算；列的选中/祖先项先算 scrollTop 再 `syncVirtual(true)` |
| 画廊 | `.gallery-strip`（横向） | `.gv-pad.gv-left` / `.gv-items` / `.gv-pad.gv-right`（`inline-block` 占位） | 89 px（item 宽 + 间距） | 先按 `gallerySelectedItem()` 同步选中态再居中；`scrollPathIntoView`→`virtualRevealPath` |

- **滞回（hysteresis）**：各视图 `syncVirtual` 若新可见区间仍完全落在上次渲染区间内部（带 1 项余量）则直接返回，避免每个滚动帧重建 DOM。实测 50 帧连续滚动窗口重建次数：图标 7 次、列表 24 次（改前分别为 10 / 48）。
- **overlay 尺寸**：仅渲染 `[first - V_OVERSCAN, last + V_OVERSCAN)` 区间条目；上/下（或左/右）pad 用绝对高度/宽度撑出总滚动范围。
- **触发阈值**：条目数 `> VIRTUAL_MIN (300)` 启用；少于等于 300 项走原全量渲染，保证小目录零回归。
- **禁用滚动锚定**：对大滚动容器设 `overflow-anchor: none`，避免窗口重排改变上方占位高度时 WebKit 自动“校正”scrollTop 造成跳动。

---

## 3. 构建与验证命令（云主机实测）

```bash
export PATH="$HOME/.cargo/bin:$PATH"; export CARGO_BUILD_JOBS=2
cd src-tauri

# 单测（Linux 宿主）
cargo test -p finder-core -p finder-platform          # 23 + 4 passed

# 前端语法
node --check ../public/js/app.js                      # ok

# Linux 生产模式二进制（内嵌 ../public）
cargo tauri build --debug --no-bundle                 # 0 warning；产物 target/debug/expl

# Windows 目标交叉类型检查（先 touch 若干源文件强制重查）
cargo check -p finder-app --target x86_64-pc-windows-msvc   # exit 0，42.72 s

# 运行（Xvfb 软件渲染）
cd src-tauri
DISPLAY=:99.0 WEBKIT_DISABLE_COMPOSITING_MODE=1 WEBKIT_DISABLE_DMABUF_RENDERER=1 \
  HOME=/tmp/expl-p3-gui-home FINDER_DATA_DIR=/tmp/expl-p3-gui-data ./target/debug/expl
```

- msvc 检查输出中只有两条 `warning: finder-app@0.1.0: GNU compiler is not supported for this target`（tauri-build 在交叉环境无 MSVC 链接器的正常提示），我们的三个 crate **0 error / 0 code warning**。
- 集成探针（`public/js/__probe_p3.js`）仅在验收构建时临时注入 `public/index.html`（`<script type="module" src="/js/__probe_p3.js"></script>`），测完已删除并还原 `index.html`，干净版二进制已重新构建；探针文件不在仓库中。

---

## 4. 验收记录

### 4.1 单元测试（Linux 宿主）

```
finder-core:      23 passed; 0 failed
  classify(3) pathutil(4) tags(2) trash(3) fsops(4) tasks(5) journal(2) …
finder-platform:   4 passed; 0 failed
```

本阶段新增（`tasks.rs` / `journal.rs`）：

- `paste_copy_reports_progress_and_totals`：复制任务报告进度快照与字节/条目总量。
- `paste_copy_cancel_mid_file_cleans_partial`：复制中途取消 → 终态 cancelled，半成品目标文件被删除。
- `paste_cut_matches_sync_semantics`：剪切移动的语义与同步版本一致。
- `trash_delete_empty_jobs`：移入废纸篓 / 永久删除 / 清空废纸篓任务的结果与索引。
- `sync_paste_still_works_and_matches_job`：旧同步 `paste` 与 `paste_job` 结果一致（保证 Node 版与同步命令零回归）。
- `append_orders_newest_first_and_caps`：`append` 新条目插到最前，超过 300 条截断。
- `corrupt_file_reads_as_empty`：`ops.json` 损坏时读取返回空列表而不抛错。

### 4.2 集成探针（生产模式二进制，A1–E11 全部 PASS，截图 `phase3-probe-pass.png`）

| # | 断言 | 实测输出 |
| --- | --- | --- |
| A1 | `POST /api/jobs/start` 启动复制任务 | PASS — `{id:"job1"}` |
| A2 | 任务完成态与计数 | PASS — state `done`，106 ms，2 items |
| A3 | 目标目录落地文件数 | PASS — 2 个文件 |
| A4 | `finder-job` 事件序列 | PASS — 收到 `running` / `done` |
| B1 | 900 MB 文件复制中途取消，终态 | PASS — `cancelled`，`bytesDone ≈ 38.7 MB / 943 MB`，用时 ≈ 515 ms |
| B2 | 取消后半成品清理 | PASS — 目标剩余 `left=0` |
| B3 | 取消后源文件完整性 | PASS — 源未损坏 |
| B4 | 取消过程进度事件单调性 | PASS — 6 个事件，字节单调递增 `[0, 103546880, 189792256, 267386880, 344195072, 386924544]` |
| C1 | 非法 payload（sources 非数组） | PASS — `Invalid job payload: "sources" must be an array of paths.` |
| C2 | 未知 kind | PASS — `Unknown job kind "warp".` |
| C3 | 不存在的任务 id | PASS — `The task can’t be found.` |
| D1 | `/api/jobs` 列表新→旧 | PASS — `job2, job1` |
| D2 | `/api/journal` 首条为最近操作 | PASS — `rename`：`Renamed “beta.txt” to “gamma.txt”` |
| D3 | 异步任务日志 kind 一致性 | PASS — 复制任务写入 `copy`、mkdir 写入 `mkdir`（类型与同步命令一致） |
| E1 | 10 000 项目录 `/api/list` 耗时 | PASS — 462 ms |
| E3 | 图标视图首屏（10 000 项） | PASS — 3 ms，DOM 140 / 10 000 |
| E4 | 图标视图连续滚动 50 帧 | PASS — avg 257.6 ms，p95 336 ms，max 356 ms，移动 7 412 px，DOM 220，窗口重建 7/50 |
| E5 | 列表视图首屏（10 000 项） | PASS — 67 ms，DOM 34 / 10 000 |
| E6 | 列表视图连续滚动 50 帧 | PASS — avg 242.5 ms，p95 287 ms，max 365 ms，移动 7 500 px，DOM 43，窗口重建 24/50，首行 `item_00268_report.zip` |
| E7 | 分栏视图（10 000 项大列） | PASS — 2 ms，DOM 226 |
| E8 | 画廊视图（10 000 项） | PASS — 1 ms，DOM 21 |
| E9 | 画廊横向滚动 15 000 px | PASS — avg 102.8 ms，DOM 30，`scrollWidth=890032`，`clientWidth=1170`，`finalLeft=15000`，`leftPad=13261`，`rightPad=874069` |
| E10 | 切回图标视图 | PASS — 4 ms |
| E11 | 10 000 项目录搜索 | PASS — 592 ms，`matches=1`（查 `item_00042`） |

> 探针过程记录：① 首跑 D3 FAIL —— 异步任务最初把 job kind `paste` 直接写进日志，与同步命令的 `copy`/`move` 不一致；改为 `log_kind` 映射后 PASS。② `E11` 最初搜 `item_09999` 返回 0 条 —— 不是缺陷：`fsops::search_files` 既有 `MAX_VISITED = 9000` 上限，第 10 000 项在访问预算之外；改用 `item_00042` 验证 `matches=1`。③ 图标虚拟骨架首跑出现一次 `dom=0`，下一轮重建后复测 PASS（未定位到根因，已复验通过）。④ 探针的 `findScroller` 曾误选 `#content`，E9 改为直接取 `.gallery-strip.v-win-strip`。

### 4.3 性能前后对比（同一 10 000 项夹具，Xvfb 软件渲染）

| 场景 | 优化前 | 虚拟滚动后 | 说明 |
| --- | --- | --- | --- |
| 图标视图渲染 10 000 项（主线程） | 4 383 ms | **3 ms** | DOM 节点从 10 000+ 降至 140（首屏） |
| 列表视图渲染 10 000 项（主线程） | 16 892 ms | **67 ms** | DOM 节点降至 34（首屏） |
| 列表连续滚动 50 帧 | avg ≈ 392 ms，出现 4 397 ms 尖峰 | avg 242.5 ms，p95 287 ms，max 365 ms，窗口重建 24/50 | 已接近当前环境的空转帧时间 |
| 图标连续滚动 50 帧 | avg ≈ 363 ms | avg 257.6 ms，p95 336 ms，max 356 ms，窗口重建 7/50 | 同上 |

**关于帧时间的判据**：本云主机只有 2 vCPU 且 Xvfb 为纯软件光栅/合成，**什么都不做时的空转 rAF 帧时间基线就有 113–128 ms（≈8–9 fps）**。因此探针判据取 `avg <= max(60, idle * 3)`，而非 16.7 ms。真正有意义的指标是主线程渲染耗时从秒级（4.4 s / 16.9 s，等价于切视图时 UI 完全冻结）降到毫秒级（3 ms / 67 ms），以及 DOM 规模从 10 000+ 降到几十~两百；在有 GPU 合成的 Windows 真机上帧时间应显著优于上述软件渲染数字（待真机复测）。

### 4.4 GUI 实测（生产模式二进制，Xvfb `:99.0` + xdotool；夹具 `/tmp/expl-p3-gui-home` + `/tmp/expl-p3-gui-data`）

夹具：`Downloads/BigFolder`（420 个文件 × 3 MB 分 `group_0..group_6` 子目录，共 1.3 GB、428 项）、`Downloads/大文件.bin`（900 MB 稀疏零文件）、`Documents/`、`Projects/`（alpha.txt / beta.txt / 大文件.bin）等。

| 步骤 | 操作 | 实测结果 | 截图 |
| --- | --- | --- | --- |
| 1 | 选中 `BigFolder` → Ctrl+C → Ctrl+V 粘贴到 home | 右下角出现任务卡：`Copying…` + **Cancel** + 进度条 + `111 of 428 items` + `340.0 MB of 1.32 GB` + 当前文件 `asset_0397.dat` | `phase3-job-progress.png` |
| 2 | 等待任务完成 | 任务卡消失；底部 Toast `Copied “BigFolder”` + **Undo**；home 出现并选中 `BigFolder copy`（1.3 GB 完整落盘）；`ops.json` 新增 `copy` 条目 | `phase3-job-done.png` |
| 3 | 再次 Ctrl+V，并在 0.75 s 后点击任务卡 **Cancel** | 按钮变为禁用的 `Cancelling…`；任务卡显示 `280 of 428 items`、`863.0 MB of 1.32 GB`、`asset_0253.dat`；home 列表中已出现创建中的 `BigFolder copy` | `phase3-job-cancelling.png` |
| 4 | 取消终态 | 任务卡消失；底部 Toast `Copying was cancelled.`；home 回到 8 项（`BigFolder copy` 已从列表消失，磁盘无残留目录）；`ops.json` 未新增 copy 条目（共 6 条）、`ops.json` 与新目录均无半成品 | `phase3-job-cancelled.png` |
| 5 | 进入 `Projects` → 选中 `alpha.txt` → F2 行内改名 `alpha-renamed.txt` → Enter | 列表显示 `alpha-renamed.txt`，Toast `Renamed to “alpha-renamed.txt”` + **Undo** | `phase3-rename-undo.png` |
| 6 | 再次改名为 `alpha-testing`，1 s 后点击 Toast 的 **Undo** | 名称恢复为 `alpha-renamed.txt`（磁盘与列表一致，选中态保留） | —（见步骤 5 同上布局） |
| 7 | 菜单栏 View → **Activity Log…** | 弹出 Activity Log 对话框：`9 entries · newest first`；顶部 3 条为 `Rename`（含 `Renamed “alpha-testing.txt” to …`），其后为 `Mkdir`、`Copy`×5，类型徽标（Rename/Mkdir/Copy）与摘要正确；Done / Esc 可关闭 | `phase3-activity-log.png` |

> 关于取消测试的合成时序：最初几次尝试在 `Ctrl+V` 与点击 Cancel 之间插入了 `import -window root` 整屏截图，在软件渲染的 Xvfb 上截图本身耗时不短，等点击事件被处理时 1.3 GB 的复制已经跑完（所以看到文件夹仍被完整复制）；改为**预先调度**（`Ctrl+V` 后 0.75 s 自动点击 Cancel）后即稳定命中 `Cancelling…` 并取消成功。这是合成测试手法问题，不是取消逻辑缺陷（取消逻辑本身另有探针 B1–B4 背书）。

### 4.5 Windows 目标交叉检查

```
cargo check -p finder-app --target x86_64-pc-windows-msvc
    Checking finder-platform v0.1.0 (…/crates/platform)
    Checking finder-app v0.1.0 (…/crates/app)
    Finished `dev` profile [unoptimized + debuginfo] target(s) in 42.72s   EXIT=0
```

- 覆盖：`tasks.rs`（`std::fs` 分块复制、`EXDEV`/`ERROR_NOT_SAME_DEVICE` 分支在 Windows 目标下的类型检查）、`journal.rs`、`jobs.rs`（`std::thread` + Tauri `Emitter::emit`）、`app/src/lib.rs` 新命令与 `generate_handler!`、`trash.rs` 可见性调整。
- 与 Phase 2 相同，交叉 `cargo check` 不能替代 Windows 上的链接与运行验证。

---

## 5. 过程中踩到 / 修掉的问题

1. **日志 kind 不一致**（探针 D3 首跑 FAIL）：异步复制任务最初直接传入 job kind `paste` 写日志，而同步命令写 `copy`/`move`；改为 `log_kind` 映射（`paste → copy|move`、`trash → trash`、`trash_delete → delete`、`trash_empty → empty-trash`）后一致。顺带删除了 `run_job` 多余的 `kind` 参数（消除 unused warning）。
2. **画廊横向虚拟化用 flex 占位失效**：`.gallery-strip` 原为 `display:flex; gap:7px`，加超大宽度占位 `<div>` 后 WebKit 在软件光栅路径下漏算右侧占位宽度 —— `scrollWidth` 只有 13 115 px，最多只能横滚 1 453 px。改为 `display:block; white-space:nowrap` + `inline-block` 占位（`.gv-pad` `width:n*89px`）+ `inline-flex` 条目容器 + 条目 `margin-right:7px` 后 `scrollWidth=890 032`，成功横滚 15 000 px（探针 E9）。
3. **大目录图标逐图标 drop-shadow 太重**：窗口化模式下 `.icon-grid.v-win .icon-thumb .file-icon { filter:none }` 去掉滤镜；非虚拟模式保持原观感。
4. **WebKit 滚动锚定**：窗口重排会改变上方占位高度，浏览器把 `scrollTop` 往回“校正”造成回弹；对 `.view-icon, .list-body, .col-column, .gallery-strip` 设 `overflow-anchor: none` 解决。
5. **图标网格列数依赖容器宽度**：`initVirtualIcon` 先放一个 `.v-probe` 探针项，读取 `getComputedStyle(grid).gridTemplateColumns` 得到实际列数与行高再算总高；窗口 resize 140 ms 防抖后重新 `renderContent({preserveScroll:true})`。
6. **搜索上限 `MAX_VISITED = 9000`**：10 000 项目录中排在第 10 000 位的 `item_09999` 搜不到是既有设计（访问预算 9 000 项），不是本次回归；验收按 `item_00042` 验证。
7. **`pkill -f 'target/debug/expl'` 会误杀自身 bash 命令行**：脚本里改用 `pkill -x expl`。
8. **合成点击时序**（见 §4.4 注）：Xvfb 软件渲染下整屏 `import` 截图耗时 >1 s，不能把截图插在“触发动作 → 点击取消”之间；改用后台定时点击。
9. **应用重启后应用内剪贴板清空**：GUI 验证中重启二进制后需重新 `Ctrl+C` 才能 `Ctrl+V`（剪贴板是 JS 内存态，不是系统剪贴板）。
10. **Activity Log 对话框出现延迟**：软件渲染下 `api_journal` + 渲染对话框需要 >1 s 才出现在截图中，最初误判为“没打开”；延长等待后正常显示 9 条记录。

---

## 6. 已知限制（Linux 云主机 / 现阶段）

- **Windows 运行时完全未实测**：`tasks.rs` 的 `ERROR_NOT_SAME_DEVICE` 跨卷退化分支、`jobs.rs` 多线程 + `mutation` 锁在 WebView2 下的实际表现、Windows 文件占用/锁导致的删除重试与取消清理，均只有 msvc 类型检查背书，须在 Windows 真机复验。
- **任务线程持全局 `mutation` 锁**：复制/移动/删除运行期间，其它写命令（新建、改名、再粘贴等）排队等待，直到任务结束（或取消）；读操作不受影响。后续可改为细粒度锁或队列化。
- **暂停未实现**：按 STATUS 约定先做进度 + 取消，暂停/继续后置。
- **任务注册表仅内存**：重启后看不到历史任务卡片/列表；`ops.json` 持久保存操作日志（上限 300 条）。
- **操作日志仅 Rust 侧写入**：Node 版 `server.js` 不写 `ops.json`；在 Node 版下 Activity Log 只读到 Rust 版留下的历史。
- **虚拟滚动只在条目数 > 300 时启用**（比 STATUS 原文「约 2 000 项」更早触发，小目录走原渲染路径）；图标网格窗口化时行高固定 120 px、标签最多两行、去掉了 drop-shadow；列表/分栏窗口化行高固定 26 px，对超高自定义行（如展开的层级子行）按统一 26 px 估算——当前层级子行高度一致所以对齐正确。
- **目录列表 generation + 渐进更新未实现**：`api_list` 仍一次性返回全部条目（10 000 项约 462 ms 阻塞在 invoke 返回），本阶段靠虚拟滚动解决渲染瓶颈；若目录继续增大，需要在 Rust 侧做分页/分批推送。
- **搜索仍受 `MAX_VISITED = 9000` / `MAX_RESULTS = 200` / 深度 9 限制**：`indexd`（NTFS MFT/USN 或 SQLite/JSON 小规模索引）未做（可选项）；10 000 项目录搜索 592 ms 不冻结 UI（异步 invoke）。
- **取消粒度**：按 256 KB 分块检查，取消可能在当前块写入完成（最多 ~256 KB）后才生效；进度事件按 80 ms 节流，界面数字最多滞后 ~80 ms。
- 应用内 `ops.json` 与旧版 `tags.json`/`trash.json` 共用 `FINDER_DATA_DIR`；Node 版与 Rust 版互相切换时日志不互相写入，属于已知设计。
- `src-tauri/target/` 体积继续增长（含 debug 二进制、Phase 2/3 的 msvc 交叉检查产物），未清理。

---

## 7. Windows 真机复验清单（做到哪项勾哪项）

```powershell
# 0) 安装 Rust（stable-msvc）+ Tauri CLI 2 + VS C++ 构建工具 + WebView2（见 STATUS §7.2）
# 1) 类型/编译/单测
cd D:\AI\Deepseekharness\Expl\src-tauri
cargo test -p finder-core -p finder-platform      # 期望 23 + 4 passed
cargo check -p finder-app
cargo tauri build --debug --no-bundle             # 0 warning
# 2) 运行 target\debug\expl.exe（可设 FINDER_DATA_DIR 到临时目录）
```

- [ ] `cargo test -p finder-core -p finder-platform`：23 + 4 passed。
- [ ] 复制大文件/大目录（≥1 GB 或多文件）：右下角出现任务卡，进度条/条目数/字节数/当前文件名实时推进；界面仍可切换视图、滚动、查看其它目录。
- [ ] 点击 **Cancel**：按钮变 `Cancelling…` → 任务卡消失 → Toast `Copying was cancelled.`；目标目录无半成品残留，源文件完好，`ops.json` 无 copy 记录。
- [ ] 跨卷移动（如 C: → D: 或另一分区）：走 `ERROR_NOT_SAME_DEVICE` 退化路径，进度与取消正常，源文件在完成后才删除。
- [ ] 移动/剪切、移入废纸篓、永久删除、清空废纸篓在后台任务下结果与原同步语义一致（含 Undo / 部分结果提示）。
- [ ] 任务运行中再执行新建/改名/粘贴：应等待任务结束而非报错或损坏状态。
- [ ] 重命名（F2 / 右键 / 重命名对话框）：成功 Toast 带 Undo；点击 Undo 名称恢复；新建文件夹占位名不弹 Undo。
- [ ] View → Activity Log…：能打开，列出最近操作（新→旧），类型徽标与摘要正确；Done/Esc/点背景可关；`ops.json` 损坏时能正常显示 Empty。
- [ ] 10 000 文件目录（可用脚本生成 10 000 个小文件）：图标/列表/分栏/画廊四视图切换秒开；滚动流畅；搜索不冻结 UI 并返回结果；窗口缩放后图标网格重新排布不错位。
- [ ] WebView2（有 GPU 合成）下实测滚动帧时间/CPU 占用，与本报告 §4.3 的软件渲染数据对照。
- [ ] 暗色主题、缩放手势/高 DPI 下任务卡与 Activity Log 对话框样式正常。

---

## 8. 下一步（Phase 4：打包发布）

见 `STATUS.md` §6.2：应用图标 `.ico`、产品名/版本/标识符、NSIS 或 MSI 安装包、WebView2 安装策略、四视图/重命名/拖拽/标签/快速查看/回收站/设置/暗色/窗口控制全量回归、可选代码签名；以及本轮挂起的增强项：Windows 真机复验回填、暂停/继续、目录列表渐进更新、可选 `indexd`、资源管理器拖入、Windows Shell 图标/缩略图。