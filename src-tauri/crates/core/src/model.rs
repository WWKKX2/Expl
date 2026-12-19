//! DTO：字段名与 `server.js` 返回的 JSON 完全一致（serde camelCase），前端无需改字段。

use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

/// 标签表：绝对路径 → 标签颜色列表。BTreeMap 序列化为普通 JSON 对象。
pub type TagsMap = BTreeMap<String, Vec<String>>;

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct Item {
    pub name: String,
    pub path: String,
    pub is_directory: bool,
    pub is_symlink: bool,
    pub size: u64,
    pub mtime: f64,
    pub btime: f64,
    pub ext: String,
    pub kind: String,
    pub category: String,
    pub hidden: bool,
    pub is_image: bool,
    pub is_text: bool,
    pub is_pdf: bool,
    pub is_audio: bool,
    pub is_video: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub original_path: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub deleted_at: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub trash_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub search_base: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub special: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Listing {
    pub path: String,
    pub parent: Option<String>,
    pub name: String,
    pub is_drive_root: bool,
    pub drive_id: Option<String>,
    pub items: Vec<Item>,
    pub free: u64,
    pub total: u64,
    pub root: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FolderStats {
    pub size: u64,
    pub files: u64,
    pub folders: u64,
    pub partial: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ItemResponse {
    pub item: Item,
    pub folder_stats: Option<FolderStats>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TextResponse {
    pub text: String,
    pub truncated: bool,
    pub size: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchResult {
    pub items: Vec<Item>,
    pub truncated: bool,
    pub base: String,
    pub query: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Favorite {
    pub key: String,
    pub label: String,
    pub glyph: String,
    pub icon: String,
    pub path: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct SpecialFolders {
    pub home: Option<String>,
    pub desktop: Option<String>,
    pub documents: Option<String>,
    pub downloads: Option<String>,
    pub pictures: Option<String>,
    pub music: Option<String>,
    pub videos: Option<String>,
    pub applications: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Drive {
    pub id: String,
    pub path: String,
    pub name: String,
    pub volume_name: String,
    pub is_system: bool,
    pub free: u64,
    pub total: u64,
    #[serde(rename = "type")]
    pub drive_type: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SystemInfo {
    pub platform: String,
    pub sep: String,
    pub home: String,
    pub username: String,
    pub hostname: String,
    /// 浏览器版（Node）才有意义；桌面壳为 `None`。
    pub node: Option<String>,
    /// 桌面壳运行时描述（如 `Tauri 2 · Rust`）；Node 版为 `None`。
    pub runtime: Option<String>,
    pub favorites: Vec<Favorite>,
    pub special_folders: SpecialFolders,
    pub drives: Vec<Drive>,
    pub trash_count: usize,
}

/* ----------------------------- 变更类响应 ----------------------------- */

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MkdirResult {
    pub path: String,
    pub name: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RenameResult {
    pub path: String,
    pub name: String,
    pub tags: TagsMap,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MovePair {
    pub from: String,
    pub to: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DuplicateResult {
    pub results: Vec<MovePair>,
    pub tags: TagsMap,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MoveBackResult {
    pub results: Vec<MovePair>,
    pub tags: TagsMap,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PasteItem {
    pub from: String,
    pub to: String,
    pub mode: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub skipped: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PasteResult {
    pub results: Vec<PasteItem>,
    pub tags: TagsMap,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RestoredItem {
    pub id: String,
    pub from: String,
    pub to: String,
    pub name: String,
    pub original_path: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RestoreResult {
    pub restored: Vec<RestoredItem>,
    pub tags: TagsMap,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TagsResult {
    pub tags: TagsMap,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TagFilesResult {
    pub items: Vec<Item>,
    pub tag: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TrashListResult {
    pub items: Vec<Item>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OkResult {
    pub ok: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TagSnapshot {
    /// 相对被删条目的后缀（空串表示条目本身）。
    pub suffix: String,
    pub tags: Vec<String>,
}

/// 回收站索引条目（`<data_dir>/trash.json` 的数组元素）。
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TrashEntry {
    pub id: String,
    pub trashed_name: String,
    pub original_path: String,
    pub name: String,
    pub is_directory: bool,
    #[serde(default)]
    pub size: u64,
    pub deleted_at: f64,
    #[serde(default)]
    pub tag_snapshot: Vec<TagSnapshot>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TrashMoveResult {
    pub entries: Vec<TrashEntry>,
    pub tags: TagsMap,
}