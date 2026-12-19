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
use tauri::State;

mod watch;

/// 全局应用状态：数据目录（`FINDER_DATA_DIR` 或 `~/.macfinder`）+ 变更类操作的串行锁
/// （对应 server.js 的 `withMutationLock`）。
#[derive(Clone)]
pub struct AppState {
    data_dir: Arc<PathBuf>,
    mutation: Arc<Mutex<()>>,
    /// 当前生效的目录监听（同一时刻至多一个；`api_watch` 替换 / 停止）。
    watcher: Arc<Mutex<Option<watch::WatchHandle>>>,
}

impl AppState {
    pub fn new() -> Self {
        Self {
            data_dir: Arc::new(finder_platform::data_dir()),
            mutation: Arc::new(Mutex::new(())),
            watcher: Arc::new(Mutex::new(None)),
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
    run_locked(state.inner(), move |_st| {
        let dir = normalize_path(&parent)?;
        fsops::mkdir(&dir, name.as_deref())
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
        fsops::rename(&path, &new_name, st.data_dir())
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
        fsops::duplicate(&paths, st.data_dir())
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
        fsops::paste(&sources, &dest_dir, &mode, st.data_dir())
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
        fsops::move_back(&pairs, st.data_dir())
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
        trash::trash_items(st.data_dir(), &home_string(), &list)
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
        trash::restore(st.data_dir(), &home_string(), &ids)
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
        Ok(OkResult { ok: true })
    })
    .await
}

/// 对照 `POST /api/trash/empty {}`。
#[tauri::command]
async fn api_trash_empty(state: State<'_, AppState>) -> Result<OkResult, String> {
    run_locked(state.inner(), move |st| {
        trash::empty_trash(st.data_dir())?;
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

/// 启动 Tauri 应用。
pub fn run() {
    tauri::Builder::default()
        .manage(AppState::new())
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
            api_watch
        ])
        .run(tauri::generate_context!("../../tauri.conf.json"))
        .expect("error while running Expl");
}