//! finder-core：与平台无关的内核。
//!
//! Phase 1 起把 `server.js` 的条目模型（DTO）、路径工具、文件分类、目录列表、搜索、
//! 文件夹统计、标签与回收站索引逐函数移植到这里，字段与前端保持完全一致。
//! 平台相关部分（已知文件夹、磁盘卷、Shell 打开/定位）在 `finder-platform`。

use serde::{Deserialize, Serialize};

pub mod classify;
pub mod fsops;
pub mod model;
pub mod pathutil;
pub mod journal;
pub mod tags;
pub mod tasks;
pub mod trash;

/// 应用显示名（窗口标题 / 产品名）。
pub const APP_NAME: &str = "Expl";

/// 内核错误：`message` 会原样作为命令的错误字符串返回前端（与现有 `api()` 的 `err.message` 兼容）。
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CoreError {
    pub message: String,
}

pub type CoreResult<T> = Result<T, CoreError>;

impl std::fmt::Display for CoreError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.message)
    }
}

impl std::error::Error for CoreError {}

impl CoreError {
    pub fn new(message: impl Into<String>) -> Self {
        Self {
            message: message.into(),
        }
    }
}

/// 按 `server.js` 的 `sendError` 规则把 IO 错误映射为面向用户的文案。
impl From<std::io::Error> for CoreError {
    fn from(err: std::io::Error) -> Self {
        use std::io::ErrorKind;
        let msg = match err.kind() {
            ErrorKind::PermissionDenied => "You don’t have permission to perform that operation.",
            ErrorKind::NotFound => "The item can’t be found. It may have been moved or deleted.",
            ErrorKind::StorageFull => "There isn’t enough space on the disk.",
            ErrorKind::InvalidFilename | ErrorKind::InvalidInput => {
                "The name contains characters that aren’t allowed."
            }
            _ => return CoreError::new(err.to_string()),
        };
        CoreError::new(msg)
    }
}