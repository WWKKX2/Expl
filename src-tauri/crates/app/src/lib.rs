//! finder-app：Tauri 应用装配、命令、状态、事件与窗口控制。
//!
//! Phase 1 起把 `server.js` 的 HTTP API 全部迁移为 Tauri 命令（`api_*`），
//! 前端 `api()` 在桌面壳下直接 `invoke` 对应命令，Node 版继续走 `fetch`。

use finder_core::fsops;
use finder_core::model::*;
use finder_core::pathutil::normalize_path;
use finder_core::{tags, trash, CoreError, CoreResult, APP_NAME};
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use tauri::{Manager, PhysicalPosition, PhysicalSize, State, WindowEvent};

mod jobs;
mod watch;
mod window_state;

/// 由命令行参数解析出的启动目标：由 Windows Shell / 快捷方式把文件夹传进来时使用。
#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StartupTarget {
    pub directory: String,
    pub select: Option<String>,
}

/// 拆分 Windows 命令行（跳过 argv[0]）。Explorer 传盘符根目录时会给出 `"F:\"`，
/// 标准 CRT 解析会把 `\"` 当成转义引号而得到 `F:"`，这里把“引用内末尾的 `\"`”
/// 视为路径结尾的反斜杠 + 闭合引号。
fn parse_windows_cmdline(cmd: &str) -> Vec<String> {
    let mut args = Vec::new();
    let mut cur = String::new();
    let mut in_quotes = false;
    let mut has_token = false;
    let mut chars = cmd.chars().peekable();
    while let Some(c) = chars.next() {
        match c {
            '"' => {
                in_quotes = !in_quotes;
                has_token = true;
            }
            '\\' => {
                if chars.peek() == Some(&'"') {
                    let mut clone = chars.clone();
                    clone.next();
                    let after = clone.peek().copied();
                    let closes_quote = in_quotes
                        && (after.is_none() || after.map(|x| x.is_whitespace()).unwrap_or(false));
                    chars.next(); // consume the quote
                    if closes_quote {
                        cur.push('\\');
                        in_quotes = false;
                    } else {
                        cur.push('"');
                    }
                    has_token = true;
                } else {
                    cur.push('\\');
                    has_token = true;
                }
            }
            c if c.is_whitespace() && !in_quotes => {
                if has_token {
                    args.push(std::mem::take(&mut cur));
                    has_token = false;
                }
            }
            c => {
                cur.push(c);
                has_token = true;
            }
        }
    }
    if has_token {
        args.push(cur);
    }
    args
}

fn startup_args() -> Vec<String> {
    #[cfg(windows)]
    {
        use std::os::windows::ffi::OsStringExt;
        unsafe {
            let ptr = windows_sys::Win32::System::Environment::GetCommandLineW();
            if ptr.is_null() {
                return Vec::new();
            }
            let mut len = 0usize;
            while *ptr.add(len) != 0 {
                len += 1;
            }
            let slice = std::slice::from_raw_parts(ptr, len);
            let raw = std::ffi::OsString::from_wide(slice)
                .to_string_lossy()
                .into_owned();
            parse_windows_cmdline(&raw).into_iter().skip(1).collect()
        }
    }
    #[cfg(not(windows))]
    {
        std::env::args_os()
            .skip(1)
            .map(|s| s.to_string_lossy().into_owned())
            .collect()
    }
}

/// 解析启动参数：取第一个存在的绝对路径；目录直接打开，文件则打开所在目录并选中它。
/// 忽略 `::{CLSID}` / `shell:` 等虚拟地址以及以 `-` 开头的开关。
fn detect_startup_target() -> Option<StartupTarget> {
    for raw in startup_args() {
        let s = raw.trim().to_string();
        if s.is_empty() || s.starts_with('-') { continue; }
        let lower = s.to_ascii_lowercase();
        if s.starts_with("::") || lower.starts_with("shell:") || lower.starts_with("::{") { continue; }
        let Ok(p) = normalize_path(&s) else { continue };
        let path = std::path::Path::new(&p);
        if path.is_dir() {
            return Some(StartupTarget { directory: p, select: None });
        }
        if path.is_file() {
            let dir = finder_core::pathutil::dirname(&p);
            if std::path::Path::new(&dir).is_dir() {
                return Some(StartupTarget { directory: dir, select: Some(p) });
            }
        }
    }
    None
}

/// 全局应用状态：数据目录（`FINDER_DATA_DIR` 或 `~/.macfinder`）+ 变更类操作的串行锁
/// （对应 server.js 的 `withMutationLock`）。
#[derive(Clone)]
pub struct AppState {
    data_dir: Arc<PathBuf>,
    mutation: Arc<Mutex<()>>,
    /// 当前生效的目录监听（同一时刻至多一个；`api_watch` 替换 / 停止）。
    watcher: Arc<Mutex<Option<watch::WatchHandle>>>,
    /// 后台任务注册表（Phase 3：复制/移动/删除的进度与取消）。
    jobs: Arc<jobs::JobManager>,
    /// 主窗口位置/大小记忆。
    window_tracker: window_state::WindowTracker,
    /// Shell 传入的启动路径（若由文件夹关联启动 Expl）。
    startup_target: Option<StartupTarget>,
}

impl AppState {
    pub fn new() -> Self {
        Self {
            data_dir: Arc::new(finder_platform::data_dir()),
            mutation: Arc::new(Mutex::new(())),
            watcher: Arc::new(Mutex::new(None)),
            jobs: Arc::new(jobs::JobManager::new()),
            window_tracker: window_state::WindowTracker::new(),
            startup_target: detect_startup_target(),
        }
    }

    fn data_dir(&self) -> &PathBuf {
        &self.data_dir
    }

    fn sys(&self) -> SystemInfo {
        let mut info = finder_platform::system_info();
        info.trash_count = trash::trash_count(self.data_dir());
        info
    }
}

impl Default for AppState {
    fn default() -> Self {
        Self::new()
    }
}

fn fail(e: CoreError) -> String {
    e.message
}

/// 在阻塞线程池里跑一段内核逻辑，把 `CoreError` 折叠成前端 `err.message` 所需的字符串。
async fn kernel<T, F>(f: F) -> Result<T, String>
where
    T: Send + 'static,
    F: FnOnce() -> CoreResult<T> + Send + 'static,
{
    match tauri::async_runtime::spawn_blocking(move || f().map_err(fail)).await {
        Ok(r) => r,
        Err(e) => Err(format!("Internal error: {e}")),
    }
}

/// 在变更锁内跑一段逻辑（同一时刻只允许一个变更类命令落盘）。
async fn run_locked<T, F>(state: &AppState, f: F) -> Result<T, String>
where
    T: Send + 'static,
    F: FnOnce(&AppState) -> CoreResult<T> + Send + 'static,
{
    let st = state.clone();
    kernel(move || {
        let _guard = st.mutation.lock().unwrap_or_else(|p| p.into_inner());
        f(&st)
    })
    .await
}

fn home_string() -> String {
    let h = finder_platform::home_dir();
    let s = h.to_string_lossy().into_owned();
    normalize_path(&s).unwrap_or(s)
}

/// 追加一条操作日志（写失败不影响主操作）。
fn note(st: &AppState, kind: &str, summary: impl Into<String>, detail: serde_json::Value) {
    let _ = finder_core::journal::append(st.data_dir(), kind, summary, detail);
}

fn items_word(n: usize) -> &'static str {
    if n == 1 { "item" } else { "items" }
}

/* ------------------------------------------------------------------ */
/* 查询类                                                              */
/* ------------------------------------------------------------------ */

/// 最小连通性命令：确认前端 `window.__TAURI__.core.invoke("ping")` 可到达 Rust 侧。
#[tauri::command]
fn ping() -> String {
    format!("pong from {APP_NAME} ({})", finder_platform::platform_name())
}

/// 对照 `GET /api/info`。`refresh` 仅为兼容旧调用保留：Rust 侧每次实时采集、不缓存。
#[tauri::command]
async fn api_info(state: State<'_, AppState>, refresh: Option<bool>) -> Result<SystemInfo, String> {
    let _ = refresh;
    let st = state.inner().clone();
    kernel(move || Ok(st.sys())).await
}

/// 对照 `GET /api/list?path=`。
#[tauri::command]
async fn api_list(state: State<'_, AppState>, path: String) -> Result<Listing, String> {
    let st = state.inner().clone();
    kernel(move || {
        let dir = normalize_path(&path)?;
        let sys = st.sys();
        let usage = finder_platform::disk_usage(&dir);
        fsops::list_directory(&dir, &sys, usage)
    })
    .await
}

/// 对照 `GET /api/item?path=&size=1`。
#[tauri::command]
async fn api_item(
    state: State<'_, AppState>,
    path: String,
    size: Option<bool>,
) -> Result<ItemResponse, String> {
    let st = state.inner().clone();
    let want_size = size.unwrap_or(false);
    kernel(move || {
        let p = normalize_path(&path)?;
        let sys = st.sys();
        fsops::item_with_stats(&p, want_size, &sys)
    })
    .await
}

/// 对照 `GET /api/text?path=&max=`。
#[tauri::command]
async fn api_text(path: String, max: Option<u64>) -> Result<TextResponse, String> {
    kernel(move || {
        let p = normalize_path(&path)?;
        fsops::read_text(&p, max)
    })
    .await
}

/// 对照 `GET /api/search?path=&q=&hidden=1`。
#[tauri::command]
async fn api_search(
    path: String,
    q: String,
    hidden: Option<bool>,
) -> Result<SearchResult, String> {
    let include_hidden = hidden.unwrap_or(false);
    kernel(move || {
        let base = normalize_path(&path)?;
        let query = q.trim().to_string();
        if query.is_empty() {
            return Ok(SearchResult {
                items: Vec::new(),
                truncated: false,
                base,
                query,
            });
        }
        Ok(fsops::search_files(&base, &query, include_hidden))
    })
    .await
}

/// 对照 `GET /api/tags`。
#[tauri::command]
async fn api_tags(state: State<'_, AppState>) -> Result<TagsResult, String> {
    let st = state.inner().clone();
    kernel(move || {
        Ok(TagsResult {
            tags: tags::load_tags(st.data_dir()),
        })
    })
    .await
}

/// 对照 `GET /api/tag-files?tag=`。
#[tauri::command]
async fn api_tag_files(state: State<'_, AppState>, tag: String) -> Result<TagFilesResult, String> {
    let st = state.inner().clone();
    kernel(move || {
        if !tags::is_tag_color(&tag) {
            return Err(CoreError::new("Unknown tag."));
        }
        let map = tags::load_tags(st.data_dir());
        let mut items: Vec<Item> = Vec::new();
        for (p, list) in map.iter() {
            if !list.iter().any(|t| t == &tag) {
                continue;
            }
            if let Ok(item) = fsops::describe_path(p, None) {
                items.push(item);
            }
        }
        Ok(TagFilesResult { items, tag })
    })
    .await
}

/// 对照 `GET /api/trash`。
#[tauri::command]
async fn api_trash_list(state: State<'_, AppState>) -> Result<TrashListResult, String> {
    let st = state.inner().clone();
    kernel(move || {
        Ok(TrashListResult {
            items: trash::trash_listing(st.data_dir()),
        })
    })
    .await
}

/* ------------------------------------------------------------------ */
/* 变更类（串行锁）                                                     */
/* ------------------------------------------------------------------ */

/// 对照 `POST /api/mkdir { parent?, name? }`。
#[tauri::command]
async fn api_mkdir(
    state: State<'_, AppState>,
    parent: String,
    name: Option<String>,
) -> Result<MkdirResult, String> {
    run_locked(state.inner(), move |st| {
        let dir = normalize_path(&parent)?;
        let res = fsops::mkdir(&dir, name.as_deref())?;
        note(st, "mkdir", format!("Created “{}”", res.name), serde_json::json!({ "path": res.path }));
        Ok(res)
    })
    .await
}

/// 对照 `POST /api/rename { path, newName }`。
#[tauri::command]
async fn api_rename(
    state: State<'_, AppState>,
    path: String,
    new_name: String,
) -> Result<RenameResult, String> {
    run_locked(state.inner(), move |st| {
        let from = normalize_path(&path)?;
        let res = fsops::rename(&path, &new_name, st.data_dir())?;
        if !finder_core::pathutil::same_path(&from, &res.path) {
            note(
                st,
                "rename",
                format!("Renamed “{}” to “{}”", finder_core::pathutil::basename(&from), res.name),
                serde_json::json!({ "from": from, "to": res.path, "name": res.name }),
            );
        }
        Ok(res)
    })
    .await
}

/// 对照 `POST /api/duplicate { paths }`。
#[tauri::command]
async fn api_duplicate(
    state: State<'_, AppState>,
    paths: Vec<String>,
) -> Result<DuplicateResult, String> {
    run_locked(state.inner(), move |st| {
        let res = fsops::duplicate(&paths, st.data_dir())?;
        let n = res.results.len();
        note(
            st,
            "duplicate",
            format!("Duplicated {} {}", n, items_word(n)),
            serde_json::json!({ "results": res.results }),
        );
        Ok(res)
    })
    .await
}

/// 对照 `POST /api/paste { sources, destDir, mode }`。
#[tauri::command]
async fn api_paste(
    state: State<'_, AppState>,
    sources: Vec<String>,
    dest_dir: String,
    mode: Option<String>,
) -> Result<PasteResult, String> {
    let mode = mode.unwrap_or_else(|| "copy".to_string());
    run_locked(state.inner(), move |st| {
        let res = fsops::paste(&sources, &dest_dir, &mode, st.data_dir())?;
        let done = res.results.iter().filter(|r| r.skipped != Some(true)).count();
        let verb = if mode == "cut" { "Moved" } else { "Copied" };
        note(
            st,
            if mode == "cut" { "move" } else { "copy" },
            format!("{verb} {} {} to “{}”", done, items_word(done), finder_core::pathutil::basename(&normalize_path(&dest_dir).unwrap_or(dest_dir.clone()))),
            serde_json::json!({ "results": res.results, "destDir": dest_dir, "mode": mode }),
        );
        Ok(res)
    })
    .await
}

/// 对照 `POST /api/move-back { pairs: [{ from, to }] }`。
#[tauri::command]
async fn api_move_back(
    state: State<'_, AppState>,
    pairs: Vec<fsops::MoveBackPair>,
) -> Result<MoveBackResult, String> {
    run_locked(state.inner(), move |st| {
        let res = fsops::move_back(&pairs, st.data_dir())?;
        let n = res.results.len();
        note(st, "move-back", format!("Moved back {} {}", n, items_word(n)), serde_json::json!({ "results": res.results }));
        Ok(res)
    })
    .await
}

/// 对照 `POST /api/trash { paths }` 或 `{ path }`。
#[tauri::command]
async fn api_trash(
    state: State<'_, AppState>,
    paths: Option<Vec<String>>,
    path: Option<String>,
) -> Result<TrashMoveResult, String> {
    let list: Vec<String> = match paths {
        Some(v) if !v.is_empty() => v,
        _ => path.into_iter().collect(),
    };
    run_locked(state.inner(), move |st| {
        let res = trash::trash_items(st.data_dir(), &home_string(), &list)?;
        let n = res.entries.len();
        note(st, "trash", format!("Moved {n} {} to Trash", items_word(n)), serde_json::json!({ "entries": res.entries }));
        Ok(res)
    })
    .await
}

/// 对照 `POST /api/restore { ids }`。
#[tauri::command]
async fn api_restore(
    state: State<'_, AppState>,
    ids: Vec<String>,
) -> Result<RestoreResult, String> {
    run_locked(state.inner(), move |st| {
        let res = trash::restore(st.data_dir(), &home_string(), &ids)?;
        let n = res.restored.len();
        note(st, "restore", format!("Put back {n} {}", items_word(n)), serde_json::json!({ "restored": res.restored }));
        Ok(res)
    })
    .await
}

/// 对照 `POST /api/trash/delete { ids }`。
#[tauri::command]
async fn api_trash_delete(
    state: State<'_, AppState>,
    ids: Vec<String>,
) -> Result<OkResult, String> {
    run_locked(state.inner(), move |st| {
        trash::delete_permanent(st.data_dir(), &ids)?;
        let n = ids.len();
        note(st, "delete", format!("Deleted {n} {} permanently", items_word(n)), serde_json::json!({ "ids": ids }));
        Ok(OkResult { ok: true })
    })
    .await
}

/// 对照 `POST /api/trash/empty {}`。
#[tauri::command]
async fn api_trash_empty(state: State<'_, AppState>) -> Result<OkResult, String> {
    run_locked(state.inner(), move |st| {
        trash::empty_trash(st.data_dir())?;
        note(st, "empty-trash", "Emptied the Trash", serde_json::json!({}));
        Ok(OkResult { ok: true })
    })
    .await
}

/// 对照 `POST /api/tags { paths|path, tag, add }`。
#[tauri::command]
async fn api_set_tags(
    state: State<'_, AppState>,
    paths: Option<Vec<String>>,
    path: Option<String>,
    tag: String,
    add: Option<bool>,
) -> Result<TagsResult, String> {
    let list: Vec<String> = match paths {
        Some(v) if !v.is_empty() => v,
        _ => path.into_iter().collect(),
    };
    let add = add.unwrap_or(true);
    run_locked(state.inner(), move |st| {
        let map = tags::set_tags(st.data_dir(), &list, &tag, add)?;
        let n = list.len();
        note(
            st,
            "tags",
            format!("{} tag “{tag}” {} on {n} {}", if add { "Added" } else { "Removed" }, if add { "+" } else { "-" }, items_word(n)),
            serde_json::json!({ "paths": list, "tag": tag, "add": add }),
        );
        Ok(TagsResult { tags: map })
    })
    .await
}

/* ------------------------------------------------------------------ */
/* Shell                                                               */
/* ------------------------------------------------------------------ */

/// 对照 `POST /api/open { path }`：用系统默认程序打开。
#[tauri::command]
async fn api_open(path: String) -> Result<OkResult, String> {
    kernel(move || {
        let p = normalize_path(&path)?;
        finder_platform::open_with_default(&p).map_err(CoreError::new)?;
        Ok(OkResult { ok: true })
    })
    .await
}

/// 对照 `POST /api/reveal { path }`：在系统文件管理器中定位。
#[tauri::command]
async fn api_reveal(path: String) -> Result<OkResult, String> {
    kernel(move || {
        let p = normalize_path(&path)?;
        finder_platform::reveal_in_os(&p).map_err(CoreError::new)?;
        Ok(OkResult { ok: true })
    })
    .await
}

/* ------------------------------------------------------------------ */
/* 文件监听（Phase 2）                                                  */
/* ------------------------------------------------------------------ */

/// 对照 Phase 2 新增能力：切换当前监听的目录（`path = null` / 空串 → 停止监听）。
/// 监听非递归目录；变更经去抖后由 `watch::watch_dir` 推送 `finder-fs-changed` 事件。
/// 重复传入同一目录是幂等的（不重建 watcher）。
#[tauri::command]
async fn api_watch(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    path: Option<String>,
) -> Result<OkResult, String> {
    let st = state.inner().clone();
    let target = match path {
        Some(p) if !p.trim().is_empty() => Some(normalize_path(&p).map_err(fail)?),
        _ => None,
    };
    if let Some(ref dir) = target {
        if !std::path::Path::new(dir).is_dir() {
            return Err(format!("“{}” isn’t a folder that can be watched.", dir));
        }
    }
    match tauri::async_runtime::spawn_blocking(move || -> Result<OkResult, String> {
        let mut guard = st.watcher.lock().unwrap_or_else(|p| p.into_inner());
        let same = match (&*guard, &target) {
            (Some(cur), Some(next)) => cur.path == *next,
            (None, None) => true,
            _ => false,
        };
        if same {
            return Ok(OkResult { ok: true });
        }
        // 先丢弃旧监听（触发 Drop → watcher 析构 → 去抖线程退出），再建立新监听
        *guard = None;
        if let Some(dir) = target {
            *guard = Some(watch::watch_dir(app, dir)?);
        }
        Ok(OkResult { ok: true })
    })
    .await
    {
        Ok(r) => r,
        Err(e) => Err(format!("Internal error: {e}")),
    }
}

/* ------------------------------------------------------------------ */
/* 后台任务队列 + 操作日志（Phase 3）                                    */
/* ------------------------------------------------------------------ */

/// 启动一个后台任务；`kind` ∈ `paste` / `trash` / `trash_delete` / `trash_empty`，返回 `{ id }`。
/// 之后通过 `finder-job` 事件或 `api_job_get` 查进度/结果，`api_job_pause` / `api_job_resume` / `api_job_cancel` 控制。
#[tauri::command]
async fn api_job_start(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    kind: String,
    payload: serde_json::Value,
) -> Result<serde_json::Value, String> {
    let st = state.inner().clone();
    let id = st
        .jobs
        .start(app, st.data_dir.clone(), st.mutation.clone(), home_string(), kind, payload)?;
    Ok(serde_json::json!({ "id": id }))
}

#[tauri::command]
fn api_job_get(state: State<'_, AppState>, id: String) -> Result<jobs::JobInfo, String> {
    state
        .jobs
        .get(&id)
        .ok_or_else(|| "The task can’t be found.".to_string())
}

#[tauri::command]
fn api_job_cancel(state: State<'_, AppState>, id: String) -> Result<OkResult, String> {
    state.jobs.cancel(&id)?;
    Ok(OkResult { ok: true })
}

#[tauri::command]
fn api_job_pause(app: tauri::AppHandle, state: State<'_, AppState>, id: String) -> Result<OkResult, String> {
    state.jobs.pause(&app, &id)?;
    Ok(OkResult { ok: true })
}

#[tauri::command]
fn api_job_resume(app: tauri::AppHandle, state: State<'_, AppState>, id: String) -> Result<OkResult, String> {
    state.jobs.resume(&app, &id)?;
    Ok(OkResult { ok: true })
}

#[tauri::command]
fn api_job_list(state: State<'_, AppState>) -> Result<Vec<jobs::JobInfo>, String> {
    Ok(state.jobs.list())
}

/// 操作日志（新 → 旧，最多 300 条）。
#[tauri::command]
async fn api_journal(state: State<'_, AppState>) -> Result<Vec<finder_core::journal::JournalEntry>, String> {
    let st = state.inner().clone();
    kernel(move || Ok(finder_core::journal::load_journal(st.data_dir()))).await
}

/// 命令行启动目标（由 Windows Shell 覆盖关联传入的文件夹/文件）。
#[tauri::command]
fn api_startup_target(state: State<'_, AppState>) -> Option<StartupTarget> {
    state.startup_target.clone()
}

/// 查询“覆盖系统文件资源管理器”设置状态。
#[tauri::command]
async fn api_shell_override_status(
    state: State<'_, AppState>,
) -> Result<finder_platform::ShellOverrideStatus, String> {
    let dir = (*state.data_dir).clone();
    kernel(move || finder_platform::shell_override_status(&dir).map_err(CoreError::new)).await
}

/// 启用/关闭“覆盖系统文件资源管理器”（写入/恢复当前用户注册表关联）。
#[tauri::command]
async fn api_set_shell_override(
    state: State<'_, AppState>,
    enabled: bool,
) -> Result<finder_platform::ShellOverrideStatus, String> {
    let dir = (*state.data_dir).clone();
    let res = kernel(move || finder_platform::set_shell_override(&dir, enabled).map_err(CoreError::new)).await?;
    let st = state.inner().clone();
    note(
        &st,
        "shell-override",
        if enabled { "Enabled: Replace Windows File Explorer" } else { "Disabled: Replace Windows File Explorer" },
        serde_json::json!({ "enabled": enabled, "exePath": res.exe_path.clone() }),
    );
    Ok(res)
}

/// 启动 Tauri 应用。
pub fn run() {
    let app_state = AppState::new();
    let tracker = app_state.window_tracker.clone();
    let data_dir = (*app_state.data_dir).clone();
    let setup_dir = data_dir.clone();
    tauri::Builder::default()
        .manage(app_state)
        .setup(move |app| {
            // 如果此前开启了系统文件管理器接管，启动时自愈一次（exe 路径变更、注册表被改回等）。
            let _ = finder_platform::shell_override_status(&setup_dir);
            if let Some(win) = app.get_webview_window("main") {
                tracker.restore(&win, &setup_dir);
            }
            Ok(())
        })
        .on_window_event(move |window, event| {
            if window.label() != "main" { return; }
            match event {
                WindowEvent::Moved(pos) => {
                    let st = window.state::<AppState>();
                    st.window_tracker.on_moved(window, PhysicalPosition::new(pos.x, pos.y));
                }
                WindowEvent::Resized(size) => {
                    let st = window.state::<AppState>();
                    st.window_tracker.on_resized(window, PhysicalSize::new(size.width, size.height));
                }
                WindowEvent::CloseRequested { .. } => {
                    let st = window.state::<AppState>();
                    st.window_tracker.save_on_close(window, &data_dir);
                }
                _ => {}
            }
        })
        .invoke_handler(tauri::generate_handler![
            ping,
            api_info,
            api_list,
            api_item,
            api_text,
            api_search,
            api_tags,
            api_tag_files,
            api_trash_list,
            api_mkdir,
            api_rename,
            api_duplicate,
            api_paste,
            api_move_back,
            api_trash,
            api_restore,
            api_trash_delete,
            api_trash_empty,
            api_set_tags,
            api_open,
            api_reveal,
            api_watch,
            api_job_start,
            api_job_get,
            api_job_cancel,
            api_job_pause,
            api_job_resume,
            api_job_list,
            api_journal,
            api_startup_target,
            api_shell_override_status,
            api_set_shell_override
        ])
        .run(tauri::generate_context!("../../tauri.conf.json"))
        .expect("error while running Expl");
}