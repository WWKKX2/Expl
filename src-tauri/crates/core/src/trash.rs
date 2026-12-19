//! 应用托管回收站：`<data_dir>/Trash/` + `<data_dir>/trash.json` 索引。
//! 逻辑对照 `server.js` 的 loadTrashIndex / saveTrashIndex / trashItemsLocked / trashListing /
//! /api/restore / /api/trash/delete / /api/trash/empty（并发串行化由调用方的全局变更锁保证）。

use crate::fsops::{build_item, exists, fs_path, move_path, remove_recursive, unique_numbered_name};
use crate::model::*;
use crate::pathutil::*;
use crate::tags::{apply_tag_snapshot, extract_tags, load_tags, save_tags};
use crate::{CoreError, CoreResult};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};

pub const TRASH_DIR_NAME: &str = "Trash";
pub const TRASH_INDEX_NAME: &str = "trash.json";

static ID_COUNTER: AtomicU64 = AtomicU64::new(0);

pub fn trash_dir(data_dir: &Path) -> PathBuf {
    data_dir.join(TRASH_DIR_NAME)
}

pub fn trash_index_path(data_dir: &Path) -> PathBuf {
    data_dir.join(TRASH_INDEX_NAME)
}

pub(crate) fn now_ms() -> f64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as f64)
        .unwrap_or(0.0)
}

pub(crate) fn make_id() -> String {
    let ms = now_ms() as u64;
    let counter = ID_COUNTER.fetch_add(1, Ordering::SeqCst);
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.subsec_nanos() as u64)
        .unwrap_or(0);
    let mut rnd = nanos ^ (std::process::id() as u64).wrapping_mul(0x9E37_79B9_7F4A_7C15);
    const DIGITS: &[u8] = b"0123456789abcdefghijklmnopqrstuvwxyz";
    let mut suffix = String::new();
    for _ in 0..5 {
        rnd = rnd
            .wrapping_mul(6364136223846793005)
            .wrapping_add(1442695040888963407);
        suffix.push(DIGITS[((rnd >> 33) % 36) as usize] as char);
    }
    format!(
        "{}{}{}",
        crate::fsops::base36(ms),
        crate::fsops::base36(counter),
        suffix
    )
}

pub fn load_trash_index(data_dir: &Path) -> Vec<TrashEntry> {
    match fs::read_to_string(trash_index_path(data_dir)) {
        Ok(s) => serde_json::from_str::<Vec<TrashEntry>>(&s).unwrap_or_default(),
        Err(_) => Vec::new(),
    }
}

pub fn save_trash_index(data_dir: &Path, entries: &[TrashEntry]) -> CoreResult<()> {
    fs::create_dir_all(trash_dir(data_dir))?;
    let json = serde_json::to_string_pretty(entries).map_err(|e| CoreError::new(e.to_string()))?;
    let tmp = data_dir.join("trash.json.tmp");
    fs::write(&tmp, json)?;
    fs::rename(&tmp, trash_index_path(data_dir))?;
    Ok(())
}

/// 回收站里实际还存在的条目数（侧边栏 Dock 徽标用）。
pub fn trash_count(data_dir: &Path) -> usize {
    load_trash_index(data_dir)
        .iter()
        .filter(|e| exists(&join(&trash_dir(data_dir).to_string_lossy(), &e.trashed_name)))
        .count()
}

/// 对照 `POST /api/trash`：把条目移入应用回收站并记入索引、摘除标签快照。
pub fn trash_items(data_dir: &Path, home: &str, paths: &[String]) -> CoreResult<TrashMoveResult> {
    let data_dir_s = data_dir.to_string_lossy().into_owned();
    let trash_root = trash_dir(data_dir);
    let trash_root_s = trash_root.to_string_lossy().into_owned();
    let mut tags = load_tags(data_dir);
    let mut tags_changed = false;
    let mut entries = load_trash_index(data_dir);
    let mut created: Vec<TrashEntry> = Vec::new();
    fs::create_dir_all(&trash_root)?;
    let mut counter = 0u64;
    for raw in paths {
        let p = normalize_path(raw)?;
        let base = basename(&p);
        if is_root(&p)
            || same_path(&p, home)
            || is_same_or_inside(&data_dir_s, &p)
            || is_same_or_inside(&p, &data_dir_s)
        {
            let shown = if base.is_empty() { p.clone() } else { base };
            return Err(CoreError::new(format!(
                "“{shown}” can’t be moved to the Trash."
            )));
        }
        let st = match fs::symlink_metadata(fs_path(&p)) {
            Ok(m) => m,
            Err(_) => return Err(CoreError::new(format!("“{base}” can’t be found."))),
        };
        let is_directory = st.is_dir();
        let id = format!("{}{}", make_id(), crate::fsops::base36(counter));
        counter += 1;
        let trashed_name = format!("{id}__{base}");
        let trashed_path = join(&trash_root_s, &trashed_name);
        move_path(&p, &trashed_path)?;
        let (new_tags, snapshot) = extract_tags(&tags, &p);
        if !snapshot.is_empty() {
            tags_changed = true;
        }
        tags = new_tags;
        let entry = TrashEntry {
            id,
            trashed_name,
            original_path: p,
            name: base,
            is_directory,
            size: if is_directory { 0 } else { st.len() },
            deleted_at: now_ms(),
            tag_snapshot: snapshot,
        };
        entries.push(entry.clone());
        created.push(entry);
    }
    save_trash_index(data_dir, &entries)?;
    if tags_changed {
        save_tags(data_dir, &tags)?;
    }
    Ok(TrashMoveResult {
        entries: created,
        tags,
    })
}

/// 对照 `trashListing()`：按删除时间倒序，缺失的磁盘条目自动跳过。
pub fn trash_listing(data_dir: &Path) -> Vec<Item> {
    let trash_root_s = trash_dir(data_dir).to_string_lossy().into_owned();
    let mut result: Vec<Item> = Vec::new();
    for e in load_trash_index(data_dir) {
        let tp = join(&trash_root_s, &e.trashed_name);
        let st = match fs::symlink_metadata(fs_path(&tp)) {
            Ok(m) => m,
            Err(_) => continue,
        };
        let mut item = build_item(&tp, &e.name, &st, e.is_directory);
        item.original_path = Some(e.original_path.clone());
        item.deleted_at = Some(e.deleted_at);
        item.trash_id = Some(e.id.clone());
        result.push(item);
    }
    result.sort_by(|a, b| {
        b.deleted_at
            .partial_cmp(&a.deleted_at)
            .unwrap_or(std::cmp::Ordering::Equal)
    });
    result
}

/// 对照 `POST /api/restore`：从回收站放回原处（原目录不存在则放回主目录），重名自动编号，并恢复标签快照。
pub fn restore(data_dir: &Path, home: &str, ids: &[String]) -> CoreResult<RestoreResult> {
    let trash_root_s = trash_dir(data_dir).to_string_lossy().into_owned();
    let mut tags = load_tags(data_dir);
    let mut entries = load_trash_index(data_dir);
    let mut restored: Vec<RestoredItem> = Vec::new();
    for id in ids {
        let idx = match entries.iter().position(|e| &e.id == id) {
            Some(i) => i,
            None => continue,
        };
        let entry = entries[idx].clone();
        let src = join(&trash_root_s, &entry.trashed_name);
        if !exists(&src) {
            entries.remove(idx);
            continue;
        }
        let mut dir = dirname(&entry.original_path);
        if !exists(&dir) {
            dir = home.to_string();
        }
        let name = unique_numbered_name(&dir, &entry.name, entry.is_directory);
        let target = join(&dir, &name);
        move_path(&src, &target)?;
        tags = apply_tag_snapshot(&tags, &target, &entry.tag_snapshot);
        entries.remove(idx);
        restored.push(RestoredItem {
            id: id.clone(),
            from: src,
            to: target,
            name,
            original_path: entry.original_path,
        });
    }
    save_trash_index(data_dir, &entries)?;
    save_tags(data_dir, &tags)?;
    Ok(RestoreResult { restored, tags })
}

/// 对照 `POST /api/trash/delete`：彻底删除选定条目。
pub fn delete_permanent(data_dir: &Path, ids: &[String]) -> CoreResult<()> {
    let trash_root_s = trash_dir(data_dir).to_string_lossy().into_owned();
    let entries = load_trash_index(data_dir);
    let mut keep: Vec<TrashEntry> = Vec::new();
    let mut failed = 0usize;
    for e in entries {
        if ids.iter().any(|id| id == &e.id) {
            let p = join(&trash_root_s, &e.trashed_name);
            if remove_recursive(&p, 8, 120).is_err() {
                failed += 1;
                keep.push(e);
            }
        } else {
            keep.push(e);
        }
    }
    save_trash_index(data_dir, &keep)?;
    if failed > 0 {
        return Err(CoreError::new(
            "Some items couldn’t be deleted because they are in use. Close any app using them and try again.",
        ));
    }
    Ok(())
}

/// 对照 `POST /api/trash/empty`：清空回收站（逐项删除带重试；删不掉的保留在索引里）。
pub fn empty_trash(data_dir: &Path) -> CoreResult<()> {
    let trash_root = trash_dir(data_dir);
    let trash_root_s = trash_root.to_string_lossy().into_owned();
    fs::create_dir_all(&trash_root)?;
    let mut failed: Vec<String> = Vec::new();
    if let Ok(rd) = fs::read_dir(fs_path(&trash_root_s)) {
        for entry in rd.flatten() {
            let name = entry.file_name().to_string_lossy().into_owned();
            let p = join(&trash_root_s, &name);
            if remove_recursive(&p, 20, 150).is_err() {
                failed.push(name);
            }
        }
    }
    let entries = load_trash_index(data_dir);
    let kept: Vec<TrashEntry> = entries
        .into_iter()
        .filter(|e| failed.iter().any(|n| n == &e.trashed_name))
        .collect();
    save_trash_index(data_dir, &kept)?;
    if !failed.is_empty() {
        return Err(CoreError::new(
            "Some items couldn’t be deleted because they are in use. Close any app using them and try again.",
        ));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tmp_dir(tag: &str) -> PathBuf {
        let p = std::env::temp_dir().join(format!(
            "finder-core-trash-{}-{}-{}",
            tag,
            std::process::id(),
            now_ms() as u64
        ));
        fs::create_dir_all(&p).unwrap();
        p
    }

    #[test]
    fn trash_restore_roundtrip() {
        if is_windows() {
            return;
        }
        let root = tmp_dir("rt");
        let home = root.join("home");
        let data = root.join(".macfinder");
        fs::create_dir_all(home.join("docs")).unwrap();
        let file = home.join("docs/a.txt");
        fs::write(&file, b"hello").unwrap();

        // 加标签
        let path_s = file.to_string_lossy().into_owned();
        crate::tags::set_tags(&data, &[path_s.clone()], "red", true).unwrap();

        let res = trash_items(&data, &home.to_string_lossy(), &[path_s.clone()]).unwrap();
        assert_eq!(res.entries.len(), 1);
        assert!(!file.exists());
        assert!(!res.tags.contains_key(&path_s));
        assert_eq!(trash_count(&data), 1);
        let listing = trash_listing(&data);
        assert_eq!(listing.len(), 1);
        assert_eq!(listing[0].original_path.as_deref(), Some(path_s.as_str()));
        assert_eq!(listing[0].name, "a.txt");

        let id = listing[0].trash_id.clone().unwrap();
        let restored = restore(&data, &home.to_string_lossy(), &[id]).unwrap();
        assert_eq!(restored.restored.len(), 1);
        assert!(file.exists());
        assert_eq!(restored.tags.get(&path_s).unwrap(), &vec!["red".to_string()]);
        assert_eq!(trash_count(&data), 0);
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn trash_rejects_app_dir_and_root() {
        if is_windows() {
            return;
        }
        let root = tmp_dir("guard");
        let data = root.join("data");
        fs::create_dir_all(&data).unwrap();
        let inside = data.join("x.txt");
        fs::write(&inside, b"x").unwrap();
        let inside_s = inside.to_string_lossy().into_owned();
        assert!(trash_items(&data, "/home/none", &[inside_s]).is_err());
        assert!(trash_items(&data, "/home/none", &["/".to_string()]).is_err());
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn empty_and_delete() {
        if is_windows() {
            return;
        }
        let root = tmp_dir("empty");
        let home = root.join("home");
        let data = root.join(".macfinder");
        fs::create_dir_all(&home).unwrap();
        let f1 = home.join("1.txt");
        let f2 = home.join("2.txt");
        fs::write(&f1, b"1").unwrap();
        fs::write(&f2, b"2").unwrap();
        let res = trash_items(
            &data,
            &home.to_string_lossy(),
            &[
                f1.to_string_lossy().into_owned(),
                f2.to_string_lossy().into_owned(),
            ],
        )
        .unwrap();
        let id1 = res.entries[0].id.clone();
        delete_permanent(&data, &[id1]).unwrap();
        assert_eq!(trash_count(&data), 1);
        empty_trash(&data).unwrap();
        assert_eq!(trash_count(&data), 0);
        let _ = fs::remove_dir_all(&root);
    }
}