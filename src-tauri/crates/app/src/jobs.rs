//! 后台任务队列（Phase 3）：把耗时的变更操作（复制/移动、移入回收站、彻底删除、清空回收站）
//! 放到独立工作线程执行，前台不必等待；通过 `finder-job` 事件推送进度，可随时暂停 / 继续 / 取消。
//!
//! - 注册表 [`JobManager`] 挂在 `AppState.jobs`；每个任务持有 [`CancelToken`]、最新 [`JobInfo`]。
//! - 暂停（`paused: true`）时状态仍为 `running`，工作线程阻塞在分块/条目检查点；`resume` 继续，
//!   `cancel` 会唤醒暂停并取消。
//! - 工作线程全程持有全局变更锁 `AppState.mutation`：任务执行期间其它变更类命令会排队等待，
//!   保持与同步命令一致的串行语义；查询类命令（列表/预览/搜索）不受影响。
//! - 终态：`done`（成功）、`cancelled`（被取消，`result` 里可能带已完成的部分结果）、`failed`（出错）。
//! - 任务结束后在 `ops.json` 操作日志里追加一条记录。

use finder_core::tasks::{self, CancelToken, ProgressSnapshot};
use finder_core::journal;
use serde_json::{json, Value};
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter};

/// 进度 / 状态变化事件名（payload：[`JobInfo`]）。
pub const JOB_EVENT: &str = "finder-job";
/// 事件节流间隔（毫秒）。
const EVENT_INTERVAL_MS: u64 = 80;
/// 注册表里最多保留的已结束任务数（避免无限增长）。
const MAX_FINISHED: usize = 40;

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct JobInfo {
    pub id: String,
    pub kind: String,
    /// `running` | `done` | `cancelled` | `failed`
    pub state: String,
    /// 仅在 `state == "running"` 时有意义：true 表示工作线程已暂停在检查点
    pub paused: bool,
    pub items_done: u64,
    pub items_total: u64,
    pub bytes_done: u64,
    pub bytes_total: u64,
    pub current: String,
    pub error: Option<String>,
    /// 终态结果（与对应同步命令返回结构一致；取消时只含已完成的部分）
    pub result: Option<Value>,
    pub started_at: u64,
    pub finished_at: Option<u64>,
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn lock<T>(m: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|p| p.into_inner())
}

struct JobRecord {
    cancel: CancelToken,
    info: Arc<Mutex<JobInfo>>,
}

#[derive(Default)]
struct Registry {
    jobs: HashMap<String, JobRecord>,
    order: Vec<String>,
}

/// 全局任务注册表（无状态以外仅内存；进程退出即清空）。
#[derive(Default)]
pub struct JobManager {
    seq: AtomicU64,
    reg: Mutex<Registry>,
}

/// 解析后的任务参数。
enum JobSpec {
    Paste {
        sources: Vec<String>,
        dest_dir: String,
        mode: String,
    },
    Trash {
        paths: Vec<String>,
    },
    TrashDelete {
        ids: Vec<String>,
    },
    TrashEmpty,
}

fn parse_string_list(v: Option<&Value>, field: &str) -> Result<Vec<String>, String> {
    let arr = v
        .and_then(|x| x.as_array())
        .ok_or_else(|| format!("Invalid job payload: “{field}” must be an array of paths."))?;
    let mut out = Vec::with_capacity(arr.len());
    for item in arr {
        let s = item
            .as_str()
            .ok_or_else(|| format!("Invalid job payload: “{field}” must contain only strings."))?;
        out.push(s.to_string());
    }
    if out.is_empty() {
        return Err(format!("Invalid job payload: “{field}” is empty."));
    }
    Ok(out)
}

fn parse_spec(kind: &str, payload: &Value) -> Result<JobSpec, String> {
    match kind {
        "paste" => {
            let sources = parse_string_list(payload.get("sources"), "sources")?;
            let dest_dir = payload
                .get("destDir")
                .and_then(|v| v.as_str())
                .filter(|s| !s.trim().is_empty())
                .ok_or_else(|| "Invalid job payload: “destDir” is required.".to_string())?
                .to_string();
            let mode = match payload.get("mode").and_then(|v| v.as_str()).unwrap_or("copy") {
                "cut" => "cut".to_string(),
                _ => "copy".to_string(),
            };
            Ok(JobSpec::Paste { sources, dest_dir, mode })
        }
        "trash" => Ok(JobSpec::Trash {
            paths: parse_string_list(payload.get("paths"), "paths")?,
        }),
        "trash_delete" => Ok(JobSpec::TrashDelete {
            ids: parse_string_list(payload.get("ids"), "ids")?,
        }),
        "trash_empty" => Ok(JobSpec::TrashEmpty),
        other => Err(format!("Unknown job kind “{other}”.")),
    }
}

impl JobManager {
    pub fn new() -> Self {
        Self::default()
    }

    /// 登记并启动一个后台任务，返回任务 id。参数不合法时同步返回错误（不登记）。
    pub fn start(
        &self,
        app: AppHandle,
        data_dir: Arc<PathBuf>,
        mutation: Arc<Mutex<()>>,
        home: String,
        kind: String,
        payload: Value,
    ) -> Result<String, String> {
        let spec = parse_spec(&kind, &payload)?;
        let id = format!("job{}", self.seq.fetch_add(1, Ordering::SeqCst) + 1);
        let info = Arc::new(Mutex::new(JobInfo {
            id: id.clone(),
            kind: kind.clone(),
            state: "running".to_string(),
            paused: false,
            items_done: 0,
            items_total: 0,
            bytes_done: 0,
            bytes_total: 0,
            current: String::new(),
            error: None,
            result: None,
            started_at: now_ms(),
            finished_at: None,
        }));
        let cancel = CancelToken::new();
        {
            let mut reg = lock(&self.reg);
            reg.jobs.insert(
                id.clone(),
                JobRecord {
                    cancel: cancel.clone(),
                    info: info.clone(),
                },
            );
            reg.order.push(id.clone());
            prune(&mut reg);
        }

        let app_t = app.clone();
        let info_t = info.clone();
        let id_t = id.clone();
        let data_t = data_dir.clone();
        let home_t = home.clone();
        let spawned = std::thread::Builder::new()
            .name(format!("finder-job-{id}"))
            .spawn(move || {
                run_job(app_t, info_t, id_t, data_t, mutation, home_t, spec, cancel);
            });
        if let Err(e) = spawned {
            let mut reg = lock(&self.reg);
            reg.jobs.remove(&id);
            reg.order.retain(|x| x != &id);
            return Err(format!("Can’t start the background task: {e}"));
        }
        Ok(id)
    }

    pub fn get(&self, id: &str) -> Option<JobInfo> {
        let reg = lock(&self.reg);
        reg.jobs.get(id).map(|r| lock(&r.info).clone())
    }

    /// 按新 → 旧顺序列出全部任务（运行中 + 最近结束的）。
    pub fn list(&self) -> Vec<JobInfo> {
        let reg = lock(&self.reg);
        reg.order
            .iter()
            .rev()
            .filter_map(|id| reg.jobs.get(id).map(|r| lock(&r.info).clone()))
            .collect()
    }

    /// 请求取消一个运行中的任务（对已结束的任务是无害的 no-op；暂停中的任务会被立即唤醒并取消）。
    pub fn cancel(&self, id: &str) -> Result<(), String> {
        let reg = lock(&self.reg);
        let rec = reg
            .jobs
            .get(id)
            .ok_or_else(|| "The task can’t be found.".to_string())?;
        rec.cancel.cancel();
        let mut i = lock(&rec.info);
        i.paused = false;
        Ok(())
    }

    /// 暂停一个运行中的任务：工作线程在下一次检查点阻塞；幂等。
    pub fn pause(&self, app: &AppHandle, id: &str) -> Result<(), String> {
        let reg = lock(&self.reg);
        let rec = reg
            .jobs
            .get(id)
            .ok_or_else(|| "The task can’t be found.".to_string())?;
        {
            let mut i = lock(&rec.info);
            if i.state != "running" {
                return Err("The task is no longer running.".to_string());
            }
            i.paused = true;
        }
        rec.cancel.pause();
        emit_info(app, &rec.info);
        Ok(())
    }

    /// 恢复一个已暂停的任务；幂等（对未暂停的运行中任务也是无害的）。
    pub fn resume(&self, app: &AppHandle, id: &str) -> Result<(), String> {
        let reg = lock(&self.reg);
        let rec = reg
            .jobs
            .get(id)
            .ok_or_else(|| "The task can’t be found.".to_string())?;
        {
            let mut i = lock(&rec.info);
            if i.state != "running" {
                return Err("The task is no longer running.".to_string());
            }
            i.paused = false;
        }
        rec.cancel.resume();
        emit_info(app, &rec.info);
        Ok(())
    }
}

/// 丢弃最旧的已结束任务，直到已结束数量 ≤ MAX_FINISHED（运行中的永不丢弃）。
fn prune(reg: &mut Registry) {
    let mut finished: usize = reg
        .order
        .iter()
        .filter(|id| {
            reg.jobs
                .get(*id)
                .map(|r| lock(&r.info).state != "running")
                .unwrap_or(false)
        })
        .count();
    if finished <= MAX_FINISHED {
        return;
    }
    let mut idx = 0;
    while finished > MAX_FINISHED && idx < reg.order.len() {
        let id = reg.order[idx].clone();
        let is_finished = reg
            .jobs
            .get(&id)
            .map(|r| lock(&r.info).state != "running")
            .unwrap_or(false);
        if is_finished {
            reg.jobs.remove(&id);
            reg.order.remove(idx);
            finished -= 1;
        } else {
            idx += 1;
        }
    }
}

fn emit_info(app: &AppHandle, info: &Arc<Mutex<JobInfo>>) {
    let snap = lock(info).clone();
    let _ = app.emit(JOB_EVENT, snap);
}

#[allow(clippy::too_many_arguments)]
fn run_job(
    app: AppHandle,
    info: Arc<Mutex<JobInfo>>,
    id: String,
    data_dir: Arc<PathBuf>,
    mutation: Arc<Mutex<()>>,
    home: String,
    spec: JobSpec,
    cancel: CancelToken,
) {
    // 与同步变更命令互斥：任务执行期间其它变更命令排队（查询类命令不受影响）
    let _guard = lock(&mutation);

    let mut last_emit = Instant::now()
        .checked_sub(Duration::from_millis(EVENT_INTERVAL_MS))
        .unwrap_or_else(Instant::now);
    let mut progress_cb = |snap: &ProgressSnapshot| {
        {
            let mut i = lock(&info);
            i.items_done = snap.items_done;
            i.items_total = snap.items_total;
            i.bytes_done = snap.bytes_done;
            i.bytes_total = snap.bytes_total;
            i.current = snap.current.clone();
        }
        if last_emit.elapsed() >= Duration::from_millis(EVENT_INTERVAL_MS) {
            last_emit = Instant::now();
            emit_info(&app, &info);
        }
    };

    // 日志里的操作类型与同步命令保持一致（paste → copy/move、trash_delete → delete、trash_empty → empty-trash）
    let log_kind = match &spec {
        JobSpec::Paste { mode, .. } => {
            if mode == "cut" {
                "move"
            } else {
                "copy"
            }
        }
        JobSpec::Trash { .. } => "trash",
        JobSpec::TrashDelete { .. } => "delete",
        JobSpec::TrashEmpty => "empty-trash",
    };

    // 执行；返回 (结果 JSON, 是否被取消, 日志摘要)
    let outcome: Result<(Value, bool, String, bool), String> = match spec {
        JobSpec::Paste { sources, dest_dir, mode } => {
            let dd = data_dir.clone();
            let m = mode.clone();
            match tasks::paste_job(&sources, &dest_dir, &m, &dd, &cancel, &mut progress_cb) {
                Ok(res) => {
                    let done = res.results.iter().filter(|r| r.skipped != Some(true)).count();
                    let cancelled = res.cancelled;
                    let dest_name = finder_core::pathutil::basename(
                        &finder_core::pathutil::normalize_path(&dest_dir).unwrap_or(dest_dir.clone()),
                    );
                    let dest_name = if dest_name.is_empty() { dest_dir.clone() } else { dest_name };
                    let verb = if m == "cut" { "Moved" } else { "Copied" };
                    let summary = format!(
                        "{verb} {done} {} to “{dest_name}”{}",
                        if done == 1 { "item" } else { "items" },
                        if cancelled { " (cancelled)" } else { "" }
                    );
                    let v = serde_json::to_value(&res).unwrap_or(Value::Null);
                    Ok((v, cancelled, summary, done > 0))
                }
                Err(e) => Err(e.message),
            }
        }
        JobSpec::Trash { paths } => match tasks::trash_job(&data_dir, &home, &paths, &cancel, &mut progress_cb) {
            Ok(res) => {
                let n = res.entries.len();
                let cancelled = res.cancelled;
                let summary = format!(
                    "Moved {n} {} to Trash{}",
                    if n == 1 { "item" } else { "items" },
                    if cancelled { " (cancelled)" } else { "" }
                );
                let v = serde_json::to_value(&res).unwrap_or(Value::Null);
                Ok((v, cancelled, summary, n > 0))
            }
            Err(e) => Err(e.message),
        },
        JobSpec::TrashDelete { ids } => match tasks::delete_from_trash_job(&data_dir, &ids, &cancel, &mut progress_cb) {
            Ok(res) => {
                let cancelled = res.cancelled;
                let summary = format!(
                    "Deleted {} {} permanently{}",
                    res.deleted,
                    if res.deleted == 1 { "item" } else { "items" },
                    if cancelled { " (cancelled)" } else { "" }
                );
                let ok = res.deleted > 0;
                let v = serde_json::to_value(&res).unwrap_or(Value::Null);
                if res.failed > 0 && !cancelled && res.deleted == 0 {
                    // 与同步版一致的错误文案（全部失败且非取消）
                    Err("Some items couldn’t be deleted because they are in use. Close any app using them and try again.".to_string())
                } else {
                    Ok((v, cancelled, summary, ok))
                }
            }
            Err(e) => Err(e.message),
        },
        JobSpec::TrashEmpty => match tasks::empty_trash_job(&data_dir, &cancel, &mut progress_cb) {
            Ok(res) => {
                let cancelled = res.cancelled;
                let summary = format!(
                    "Emptied the Trash ({} {}){}",
                    res.removed,
                    if res.removed == 1 { "item" } else { "items" },
                    if cancelled { " (cancelled)" } else { "" }
                );
                let ok = res.removed > 0;
                let v = serde_json::to_value(&res).unwrap_or(Value::Null);
                if res.failed > 0 && !cancelled {
                    Err("Some items couldn’t be deleted because they are in use. Close any app using them and try again.".to_string())
                } else {
                    Ok((v, cancelled, summary, ok))
                }
            }
            Err(e) => Err(e.message),
        },
    };

    // 收尾：写日志、更新终态、推送最终事件
    let (state, result, error) = match outcome {
        Ok((value, cancelled, summary, logged)) => {
            if logged {
                let _ = journal::append(
                    &data_dir,
                    log_kind,
                    summary,
                    json!({ "job": id, "result": value }),
                );
            }
            let st = if cancelled { "cancelled" } else { "done" };
            (st.to_string(), Some(value), None)
        }
        Err(msg) => ("failed".to_string(), None, Some(msg)),
    };
    {
        let mut i = lock(&info);
        i.state = state;
        i.result = result;
        i.error = error;
        i.paused = false;
        i.finished_at = Some(now_ms());
    }
    emit_info(&app, &info);
}