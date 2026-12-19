//! 路径工具：对照 `server.js` 的 normalizePath / isRoot / isSameOrInside / validateName 等。
//! 纯字符串/Path 词法处理，不访问文件系统。

use crate::{CoreError, CoreResult};
use std::path::{Component, Path, PathBuf};

#[inline]
pub fn is_windows() -> bool {
    cfg!(windows)
}

/// 词法规范化（等价 `path.resolve`，不访问磁盘）：绝对路径、消去 `.`/`..`、去尾分隔符。
pub fn normalize_path(raw: &str) -> CoreResult<String> {
    if raw.trim().is_empty() {
        return Err(CoreError::new("A path is required."));
    }
    if raw.contains('\0') {
        return Err(CoreError::new("Invalid path."));
    }
    let p = Path::new(raw);
    if !p.is_absolute() {
        return Err(CoreError::new("Path must be absolute."));
    }
    let mut out = PathBuf::new();
    for comp in p.components() {
        match comp {
            Component::Prefix(pre) => out.push(pre.as_os_str()),
            Component::RootDir => out.push(comp.as_os_str()),
            Component::CurDir => {}
            Component::ParentDir => {
                out.pop();
            }
            Component::Normal(s) => out.push(s),
        }
    }
    Ok(out.to_string_lossy().into_owned())
}

/// 路径的根（`/` 或 `C:\`）。
pub fn root_of(p: &str) -> String {
    let root: PathBuf = Path::new(p)
        .components()
        .take_while(|c| matches!(c, Component::Prefix(_) | Component::RootDir))
        .collect();
    root.to_string_lossy().into_owned()
}

/// 是否已经是根（不会再往上走）。
pub fn is_root(p: &str) -> bool {
    Path::new(p).parent().is_none() || Path::new(p) == Path::new(&root_of(p))
}

/// 文件/目录名（根的 basename 为空串，对应 JS `path.basename("/") === ""`）。
pub fn basename(p: &str) -> String {
    match Path::new(p).file_name() {
        Some(s) => s.to_string_lossy().into_owned(),
        None => String::new(),
    }
}

/// 父目录（根的父目录仍是根）。
pub fn dirname(p: &str) -> String {
    let path = Path::new(p);
    match path.parent() {
        Some(par) if !par.as_os_str().is_empty() => par.to_string_lossy().into_owned(),
        _ => {
            let r = root_of(p);
            if r.is_empty() {
                p.to_string()
            } else {
                r
            }
        }
    }
}

/// 拼接目录与名字。
pub fn join(dir: &str, name: &str) -> String {
    if name.is_empty() {
        return dir.to_string();
    }
    Path::new(dir).join(name).to_string_lossy().into_owned()
}

/// Windows 下大小写不敏感的比较键。
pub fn key(p: &str) -> String {
    if is_windows() {
        p.to_lowercase()
    } else {
        p.to_string()
    }
}

/// 两路径是否指向同一位置（Windows 忽略大小写）。
pub fn same_path(a: &str, b: &str) -> bool {
    key(a) == key(b)
}

/// `child` 是否等于 `parent` 或位于其内部（路径词法比较）。
pub fn is_same_or_inside(child: &str, parent: &str) -> bool {
    if is_windows() {
        let (c, p) = (child.to_lowercase(), parent.to_lowercase());
        Path::new(&c).strip_prefix(Path::new(&p)).is_ok()
    } else {
        Path::new(child).strip_prefix(Path::new(parent)).is_ok()
    }
}

/// `child` 相对 `parent` 的后缀（相等时为空串）。仅当 `child` 在 `parent` 内时返回 `Some`。
pub fn relative_inside(child: &str, parent: &str) -> Option<String> {
    if let Ok(rel) = Path::new(child).strip_prefix(Path::new(parent)) {
        return Some(rel.to_string_lossy().into_owned());
    }
    if is_windows() && is_same_or_inside(child, parent) {
        let pc = Path::new(parent).components().count();
        let rest: PathBuf = Path::new(child).components().skip(pc).collect();
        return Some(rest.to_string_lossy().into_owned());
    }
    None
}

/// 校验新名字（与 `validateName` 完全一致的文案）。
pub fn validate_name(raw: &str) -> CoreResult<String> {
    let name = raw.trim();
    if name.is_empty() {
        return Err(CoreError::new("The name can’t be empty."));
    }
    if name == "." || name == ".." {
        return Err(CoreError::new(
            "That name is reserved. Please choose another name.",
        ));
    }
    if name.chars().count() > 255 {
        return Err(CoreError::new("The name is too long."));
    }
    if name.contains('/') || name.contains('\\') || name.contains('\0') {
        return Err(CoreError::new("The name can’t contain “/” or “\\”."));
    }
    if is_windows() {
        let bad = name.chars().any(|c| {
            matches!(c, '<' | '>' | ':' | '"' | '|' | '?' | '*') || (c as u32) < 0x20
        });
        if bad {
            return Err(CoreError::new(
                "The name can’t contain any of these characters: : * ? \" < > |",
            ));
        }
        if name.ends_with('.') || name.ends_with(' ') {
            return Err(CoreError::new("Names can’t end with a period or a space."));
        }
        let lower = name.to_lowercase();
        let stem = lower.split('.').next().unwrap_or("");
        let reserved = matches!(stem, "con" | "prn" | "aux" | "nul")
            || ((stem.starts_with("com") || stem.starts_with("lpt"))
                && stem.len() == 4
                && stem.as_bytes()[3].is_ascii_digit()
                && stem.as_bytes()[3] != b'0');
        if reserved {
            return Err(CoreError::new(
                "That name is reserved by the system. Please choose another name.",
            ));
        }
    }
    Ok(name.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalize_basic() {
        if cfg!(windows) {
            return;
        }
        assert_eq!(normalize_path("/home/user/../user/x/./y/").unwrap(), "/home/user/x/y");
        assert_eq!(normalize_path("/").unwrap(), "/");
        assert_eq!(normalize_path("/../..").unwrap(), "/");
        assert!(normalize_path("relative/path").is_err());
        assert!(normalize_path("  ").is_err());
        assert_eq!(normalize_path("a").unwrap_err().message, "Path must be absolute.");
    }

    #[test]
    fn basename_dirname_root() {
        if cfg!(windows) {
            return;
        }
        assert_eq!(basename("/a/b.txt"), "b.txt");
        assert_eq!(basename("/"), "");
        assert_eq!(dirname("/a/b.txt"), "/a");
        assert_eq!(dirname("/a"), "/");
        assert_eq!(dirname("/"), "/");
        assert!(is_root("/"));
        assert!(!is_root("/a"));
        assert_eq!(join("/a", "b"), "/a/b");
    }

    #[test]
    fn inside_checks() {
        if cfg!(windows) {
            return;
        }
        assert!(is_same_or_inside("/a/b/c", "/a/b"));
        assert!(is_same_or_inside("/a/b", "/a/b"));
        assert!(!is_same_or_inside("/a/bc", "/a/b"));
        assert_eq!(relative_inside("/a/b/c", "/a/b").as_deref(), Some("c"));
        assert_eq!(relative_inside("/a/b", "/a/b").as_deref(), Some(""));
        assert!(relative_inside("/a/x", "/a/b").is_none());
    }

    #[test]
    fn validate_names() {
        assert_eq!(validate_name("  hello.txt ").unwrap(), "hello.txt");
        assert_eq!(validate_name("").unwrap_err().message, "The name can’t be empty.");
        assert_eq!(validate_name("..").unwrap_err().message, "That name is reserved. Please choose another name.");
        assert!(validate_name("a/b").is_err());
        assert!(validate_name("a\\b").is_err());
        assert!(validate_name(&"x".repeat(256)).is_err());
    }
}