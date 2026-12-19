//! finder-core：与平台无关的内核。
//!
//! Phase 0 仅建立 crate 边界与常量；Phase 1 起逐步迁入条目模型（DTO）、排序过滤、路径工具、
//! 任务队列、操作日志与搜索（对照现有 `server.js` 的逻辑逐函数移植，保持字段与前端一致）。

use serde::{Deserialize, Serialize};

/// 应用显示名（窗口标题 / 产品名）。
pub const APP_NAME: &str = "Expl";

/// 错误类型：序列化为字符串返回前端，与现有 `api()` 的 `err.message` 用法兼容。
#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CoreError {
    pub message: String,
}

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