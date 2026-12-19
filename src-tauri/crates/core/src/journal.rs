//! 操作日志（Phase 3）：`<data_dir>/ops.json`，记录最近的变更类操作，供活动记录面板查看。
//!
//! 只追加、定长（保留最近 [`MAX_ENTRIES`] 条）、写入失败不影响主操作（调用方 `let _ =`）。
//! Node 版（server.js）不写该文件；当前由 Rust 命令层（api_* / 任务队列）在操作成功后记录。

use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};

pub const OPS_FILE: &str = "ops.json";
/// 最多保留的日志条数（新记录插在数组头部，旧的截断）。
pub const MAX_ENTRIES: usize = 300;

static SEQ: AtomicU64 = AtomicU64::new(0);

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct JournalEntry {
    pub id: String,
    /// Unix 毫秒时间戳
    pub at: u64,
    /// 操作类别：paste / move / trash / restore / delete / empty-trash / rename / duplicate / mkdir / tags ……
    pub kind: String,
    /// 面向用户的一句话摘要，如 `Moved 3 items to “Documents”`
    pub summary: String,
    /// 结构化细节（路径列表、结果等），供后续撤销/诊断使用
    #[serde(default)]
    pub detail: serde_json::Value,
}

pub fn ops_path(data_dir: &Path) -> PathBuf {
    data_dir.join(OPS_FILE)
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn new_id() -> String {
    let n = SEQ.fetch_add(1, Ordering::SeqCst);
    format!("op{}-{}", now_ms(), n)
}

/// 读取日志（新 → 旧）；文件缺失/损坏返回空表。
pub fn load_journal(data_dir: &Path) -> Vec<JournalEntry> {
    match fs::read_to_string(ops_path(data_dir)) {
        Ok(s) => serde_json::from_str(&s).unwrap_or_default(),
        Err(_) => Vec::new(),
    }
}

fn save_journal(data_dir: &Path, entries: &[JournalEntry]) -> std::io::Result<()> {
    fs::create_dir_all(data_dir)?;
    let json = serde_json::to_string(entries).unwrap_or_else(|_| "[]".to_string());
    // 先写临时文件再 rename，避免写入中断留下半截 JSON
    let tmp = data_dir.join(format!("{OPS_FILE}.tmp"));
    fs::write(&tmp, json.as_bytes())?;
    fs::rename(&tmp, ops_path(data_dir))
}

/// 追加一条记录（新记录在最前，超过上限截断旧记录）。
pub fn append(
    data_dir: &Path,
    kind: &str,
    summary: impl Into<String>,
    detail: serde_json::Value,
) -> std::io::Result<JournalEntry> {
    let mut entries = load_journal(data_dir);
    let entry = JournalEntry {
        id: new_id(),
        at: now_ms(),
        kind: kind.to_string(),
        summary: summary.into(),
        detail,
    };
    entries.insert(0, entry.clone());
    entries.truncate(MAX_ENTRIES);
    save_journal(data_dir, &entries)?;
    Ok(entry)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn tmp(tag: &str) -> PathBuf {
        let p = std::env::temp_dir().join(format!(
            "finder-core-journal-{}-{}-{}",
            tag,
            std::process::id(),
            SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_nanos()
        ));
        fs::create_dir_all(&p).unwrap();
        p
    }

    #[test]
    fn append_orders_newest_first_and_caps() {
        let dir = tmp("cap");
        assert!(load_journal(&dir).is_empty());
        for i in 0..(MAX_ENTRIES + 5) {
            append(&dir, "mkdir", format!("Created folder #{i}"), serde_json::json!({"i": i})).unwrap();
        }
        let all = load_journal(&dir);
        assert_eq!(all.len(), MAX_ENTRIES);
        assert_eq!(all[0].summary, format!("Created folder #{}", MAX_ENTRIES + 4));
        assert_eq!(all[0].kind, "mkdir");
        assert_eq!(all[0].detail["i"], MAX_ENTRIES + 4);
        // id 唯一
        let mut ids: Vec<String> = all.iter().map(|e| e.id.clone()).collect();
        ids.sort();
        ids.dedup();
        assert_eq!(ids.len(), MAX_ENTRIES);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn corrupt_file_reads_as_empty() {
        let dir = tmp("corrupt");
        fs::write(ops_path(&dir), b"{not json").unwrap();
        assert!(load_journal(&dir).is_empty());
        append(&dir, "rename", "Renamed “a” to “b”", serde_json::json!({})).unwrap();
        assert_eq!(load_journal(&dir).len(), 1);
        let _ = fs::remove_dir_all(&dir);
    }
}
