//! 标签表：`<data_dir>/tags.json`，键为绝对路径、值为颜色列表。
//! 规则对照 `server.js` 的 loadTags / saveTags / remapTagPrefix / extractTags / applyTagSnapshot / /api/tags。

use crate::model::*;
use crate::pathutil::*;
use crate::{CoreError, CoreResult};
use std::fs;
use std::path::Path;

pub const TAG_COLORS: [&str; 7] = ["red", "orange", "yellow", "green", "blue", "purple", "gray"];
pub const TAGS_FILE: &str = "tags.json";

pub fn is_tag_color(tag: &str) -> bool {
    TAG_COLORS.contains(&tag)
}

pub fn tags_file(data_dir: &Path) -> std::path::PathBuf {
    data_dir.join(TAGS_FILE)
}

/// 读取标签表（文件缺失/损坏时返回空表）。
pub fn load_tags(data_dir: &Path) -> TagsMap {
    let raw = match fs::read_to_string(tags_file(data_dir)) {
        Ok(s) => s,
        Err(_) => return TagsMap::new(),
    };
    let val: serde_json::Value = match serde_json::from_str(&raw) {
        Ok(v) => v,
        Err(_) => return TagsMap::new(),
    };
    let mut out = TagsMap::new();
    if let Some(obj) = val.as_object() {
        for (k, v) in obj {
            if let Some(arr) = v.as_array() {
                let list: Vec<String> = arr
                    .iter()
                    .filter_map(|x| x.as_str().map(|s| s.to_string()))
                    .collect();
                if !list.is_empty() {
                    out.insert(k.clone(), list);
                }
            }
        }
    }
    out
}

/// 原子写回（先写临时文件再 rename），并保证 data_dir 存在。
pub fn save_tags(data_dir: &Path, tags: &TagsMap) -> CoreResult<()> {
    fs::create_dir_all(data_dir)?;
    let json = serde_json::to_string_pretty(tags).map_err(|e| CoreError::new(e.to_string()))?;
    let tmp = data_dir.join("tags.json.tmp");
    fs::write(&tmp, json)?;
    fs::rename(&tmp, tags_file(data_dir))?;
    Ok(())
}

fn union(mut base: Vec<String>, extra: &[String]) -> Vec<String> {
    for t in extra {
        if !base.contains(t) {
            base.push(t.clone());
        }
    }
    base
}

/// 对照 `remapTagPrefix(tags, oldPath, newPath, {copy})`。
pub fn remap_tag_prefix(tags: &TagsMap, old_path: &str, new_path: &str, copy: bool) -> TagsMap {
    let mut out = tags.clone();
    for (k, v) in tags {
        let suffix = match relative_inside(k, old_path) {
            Some(s) => s,
            None => continue,
        };
        let nk = if suffix.is_empty() {
            new_path.to_string()
        } else {
            join(new_path, &suffix)
        };
        if !copy {
            if nk == *k {
                continue;
            }
            if is_windows() && nk.to_lowercase() == k.to_lowercase() {
                out.remove(k);
                out.insert(nk, v.clone());
                continue;
            }
            out.remove(k);
        }
        let existing = out.get(&nk).cloned().unwrap_or_default();
        out.insert(nk, union(existing, v));
    }
    out
}

/// 对照 `extractTags(tags, p)`：把 `p` 及其子路径的标签摘下并快照（用于移入回收站）。
pub fn extract_tags(tags: &TagsMap, p: &str) -> (TagsMap, Vec<TagSnapshot>) {
    let mut out = tags.clone();
    let mut snapshot: Vec<TagSnapshot> = Vec::new();
    for (k, v) in tags {
        if let Some(suffix) = relative_inside(k, p) {
            snapshot.push(TagSnapshot {
                suffix,
                tags: v.clone(),
            });
            out.remove(k);
        }
    }
    (out, snapshot)
}

/// 对照 `applyTagSnapshot`：从回收站还原时把快照挂回新路径。
pub fn apply_tag_snapshot(tags: &TagsMap, p: &str, snapshot: &[TagSnapshot]) -> TagsMap {
    let mut out = tags.clone();
    for s in snapshot {
        let key = if s.suffix.is_empty() {
            p.to_string()
        } else {
            join(p, &s.suffix)
        };
        let existing = out.get(&key).cloned().unwrap_or_default();
        out.insert(key, union(existing, &s.tags));
    }
    out
}

/// 对照 `POST /api/tags`：给一组路径加/去某个颜色标签。
pub fn set_tags(
    data_dir: &Path,
    paths: &[String],
    tag: &str,
    add: bool,
) -> CoreResult<TagsMap> {
    if !is_tag_color(tag) {
        return Err(CoreError::new("Unknown tag."));
    }
    let mut tags = load_tags(data_dir);
    for raw in paths {
        let p = normalize_path(raw)?;
        let existing_key = tags
            .keys()
            .find(|k| {
                if is_windows() {
                    k.to_lowercase() == p.to_lowercase()
                } else {
                    *k == &p
                }
            })
            .cloned();
        let mut list = existing_key
            .as_ref()
            .and_then(|k| tags.get(k).cloned())
            .unwrap_or_default();
        if add {
            if !list.iter().any(|t| t == tag) {
                list.push(tag.to_string());
            }
        } else {
            list.retain(|t| t != tag);
        }
        if let Some(ek) = &existing_key {
            if *ek != p {
                tags.remove(ek);
            }
        }
        if !list.is_empty() {
            tags.insert(p, list);
        } else {
            if let Some(ek) = &existing_key {
                tags.remove(ek);
            }
            tags.remove(&p);
        }
    }
    save_tags(data_dir, &tags)?;
    Ok(tags)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn map(pairs: &[(&str, &[&str])]) -> TagsMap {
        let mut m = TagsMap::new();
        for (k, v) in pairs {
            m.insert(k.to_string(), v.iter().map(|s| s.to_string()).collect());
        }
        m
    }

    #[test]
    fn remap_prefix_copy_and_move() {
        if is_windows() {
            return;
        }
        let tags = map(&[("/a/f.txt", &["red"]), ("/a/sub/g.txt", &["blue"]), ("/x/h.txt", &["green"])]);
        let moved = remap_tag_prefix(&tags, "/a", "/b", false);
        assert!(!moved.contains_key("/a/f.txt"));
        assert_eq!(moved.get("/b/f.txt").unwrap(), &vec!["red".to_string()]);
        assert_eq!(moved.get("/b/sub/g.txt").unwrap(), &vec!["blue".to_string()]);
        assert!(moved.contains_key("/x/h.txt"));

        let copied = remap_tag_prefix(&tags, "/a", "/b", true);
        assert!(copied.contains_key("/a/f.txt"));
        assert_eq!(copied.get("/b/f.txt").unwrap(), &vec!["red".to_string()]);
    }

    #[test]
    fn extract_and_apply_snapshot() {
        if is_windows() {
            return;
        }
        let tags = map(&[("/a/f.txt", &["red"]), ("/a/sub/g.txt", &["blue"]), ("/x/h.txt", &["green"])]);
        let (rest, snap) = extract_tags(&tags, "/a");
        assert!(!rest.contains_key("/a/f.txt"));
        assert!(rest.contains_key("/x/h.txt"));
        assert_eq!(snap.len(), 2);
        let back = apply_tag_snapshot(&rest, "/new/a", &snap);
        assert_eq!(back.get("/new/a/f.txt").unwrap(), &vec!["red".to_string()]);
        assert_eq!(back.get("/new/a/sub/g.txt").unwrap(), &vec!["blue".to_string()]);
    }
}