//! 文件分类与 MIME：逐项对照 `server.js` 的 EXT_INFO / SPECIAL_FILENAMES / HIDDEN_NAMES / MIME。

/// 已知扩展名 → (category, kind)。全部小写扩展名，不含点。
pub fn ext_info(ext: &str) -> Option<(&'static str, &'static str)> {
    let v = match ext {
        // images
        "jpg" | "jpeg" => ("image", "JPEG image"),
        "png" => ("image", "PNG image"),
        "gif" => ("image", "GIF image"),
        "webp" => ("image", "WebP image"),
        "svg" => ("image", "SVG image"),
        "bmp" => ("image", "BMP image"),
        "ico" => ("image", "Icon"),
        "avif" => ("image", "AVIF image"),
        "tif" | "tiff" => ("image", "TIFF image"),
        "heic" => ("image", "HEIC image"),
        "heif" => ("image", "HEIF image"),
        "psd" => ("image", "Photoshop document"),
        // text / code
        "txt" => ("text", "Plain text"),
        "md" | "markdown" => ("text", "Markdown document"),
        "rtf" => ("text", "Rich Text document"),
        "log" => ("text", "Log file"),
        "csv" => ("text", "CSV document"),
        "tsv" => ("text", "TSV document"),
        "json" | "jsonc" => ("text", "JSON document"),
        "xml" => ("text", "XML document"),
        "yaml" | "yml" => ("text", "YAML document"),
        "ini" | "cfg" | "conf" => ("text", "Settings file"),
        "toml" => ("text", "TOML document"),
        "js" | "mjs" | "cjs" => ("text", "JavaScript source"),
        "jsx" | "tsx" => ("text", "React source"),
        "ts" => ("text", "TypeScript source"),
        "css" => ("text", "CSS stylesheet"),
        "scss" => ("text", "Sass stylesheet"),
        "less" => ("text", "Less stylesheet"),
        "html" | "htm" => ("text", "HTML document"),
        "vue" => ("text", "Vue component"),
        "svelte" => ("text", "Svelte component"),
        "py" => ("text", "Python script"),
        "rb" => ("text", "Ruby script"),
        "php" => ("text", "PHP script"),
        "java" => ("text", "Java source"),
        "c" => ("text", "C source"),
        "h" => ("text", "C header"),
        "cpp" | "cc" => ("text", "C++ source"),
        "hpp" => ("text", "C++ header"),
        "cs" => ("text", "C# source"),
        "go" => ("text", "Go source"),
        "rs" => ("text", "Rust source"),
        "swift" => ("text", "Swift source"),
        "kt" => ("text", "Kotlin source"),
        "sh" | "bash" | "zsh" => ("text", "Shell script"),
        "bat" => ("text", "Batch file"),
        "cmd" => ("text", "Command script"),
        "ps1" => ("text", "PowerShell script"),
        "sql" => ("text", "SQL script"),
        "r" => ("text", "R source"),
        "lua" => ("text", "Lua script"),
        "dart" => ("text", "Dart source"),
        "srt" | "vtt" => ("text", "Subtitle file"),
        "env" => ("text", "Environment file"),
        "tex" => ("text", "LaTeX document"),
        "properties" => ("text", "Properties file"),
        // pdf
        "pdf" => ("pdf", "PDF document"),
        // audio
        "mp3" => ("audio", "MP3 audio"),
        "wav" => ("audio", "WAV audio"),
        "flac" => ("audio", "FLAC audio"),
        "aac" => ("audio", "AAC audio"),
        "ogg" => ("audio", "Ogg audio"),
        "m4a" => ("audio", "MPEG-4 audio"),
        "wma" => ("audio", "Windows Media audio"),
        "aiff" | "aif" => ("audio", "AIFF audio"),
        "opus" => ("audio", "Opus audio"),
        "mid" | "midi" => ("audio", "MIDI audio"),
        // video
        "mp4" => ("video", "MP4 video"),
        "m4v" => ("video", "MPEG-4 video"),
        "mov" => ("video", "QuickTime movie"),
        "webm" => ("video", "WebM video"),
        "mkv" => ("video", "Matroska video"),
        "avi" => ("video", "AVI video"),
        "wmv" => ("video", "Windows Media video"),
        "flv" => ("video", "Flash video"),
        "mpg" | "mpeg" => ("video", "MPEG video"),
        "3gp" => ("video", "3GPP video"),
        // archives
        "zip" => ("archive", "ZIP archive"),
        "rar" => ("archive", "RAR archive"),
        "7z" => ("archive", "7-Zip archive"),
        "tar" => ("archive", "Tar archive"),
        "gz" | "tgz" => ("archive", "Gzip archive"),
        "bz2" => ("archive", "Bzip2 archive"),
        "xz" => ("archive", "XZ archive"),
        "zst" => ("archive", "Zstandard archive"),
        "iso" => ("archive", "Disc image"),
        "dmg" => ("archive", "Disk image"),
        "cab" => ("archive", "Cabinet archive"),
        // documents
        "doc" | "docx" => ("doc", "Microsoft Word document"),
        "odt" => ("doc", "OpenDocument text"),
        "pages" => ("doc", "Pages document"),
        "wps" => ("doc", "WPS Writer document"),
        "xls" | "xlsx" => ("sheet", "Microsoft Excel spreadsheet"),
        "ods" => ("sheet", "OpenDocument spreadsheet"),
        "numbers" => ("sheet", "Numbers spreadsheet"),
        "et" => ("sheet", "WPS Spreadsheet"),
        "ppt" | "pptx" => ("slide", "Microsoft PowerPoint presentation"),
        "odp" => ("slide", "OpenDocument presentation"),
        "key" => ("slide", "Keynote presentation"),
        "dps" => ("slide", "WPS Presentation"),
        // apps & fonts
        "exe" => ("app", "Application"),
        "lnk" => ("app", "Alias"),
        "url" => ("app", "Internet shortcut"),
        "msi" => ("app", "Installer package"),
        "appref_ms" => ("app", "ClickOnce application"),
        "app" => ("app", "Application"),
        "dll" => ("other", "Windows library"),
        "ttf" => ("font", "TrueType font"),
        "otf" => ("font", "OpenType font"),
        "woff" | "woff2" => ("font", "Web font"),
        _ => return None,
    };
    Some(v)
}

/// 特殊文件名（小写）→ (category, kind)。
pub fn special_filename(lower: &str) -> Option<(&'static str, &'static str)> {
    let v = match lower {
        "makefile" => ("text", "Makefile"),
        "dockerfile" => ("text", "Dockerfile"),
        "license" | "licence" => ("text", "License"),
        "readme" => ("text", "Readme"),
        "changelog" => ("text", "Changelog"),
        ".gitignore" => ("text", "Git ignore file"),
        ".gitattributes" => ("text", "Git attributes"),
        ".env" => ("text", "Environment file"),
        ".editorconfig" => ("text", "EditorConfig file"),
        ".npmrc" => ("text", "npm settings"),
        ".prettierrc" => ("text", "Prettier settings"),
        ".babelrc" => ("text", "Babel settings"),
        ".htaccess" => ("text", "Apache settings"),
        "hosts" => ("text", "Hosts file"),
        "robots" => ("text", "Robots file"),
        _ => return None,
    };
    Some(v)
}

const HIDDEN_NAMES: &[&str] = &[
    "$recycle.bin",
    "system volume information",
    "desktop.ini",
    "thumbs.db",
    "pagefile.sys",
    "hiberfil.sys",
    "swapfile.sys",
    "dumpstack.log",
    "dumpstack.log.tmp",
    "$windows.~bt",
    "$windows.~ws",
    "$winreagent",
    "config.msi",
    "recovery",
    "msocache",
];

/// 是否隐藏项（点开头或系统隐藏名）。
pub fn hidden_name(name: &str) -> bool {
    if name.starts_with('.') {
        return true;
    }
    let lower = name.to_lowercase();
    HIDDEN_NAMES.contains(&lower.as_str())
}

/// 结构化分类结果。
pub struct Classified {
    pub category: &'static str,
    pub kind: String,
    pub ext: String,
}

/// 对照 `classify(name, isDir)`。
pub fn classify(name: &str, is_dir: bool) -> Classified {
    if is_dir {
        return Classified {
            category: "folder",
            kind: "Folder".to_string(),
            ext: String::new(),
        };
    }
    let lower = name.to_lowercase();
    if let Some((cat, kind)) = special_filename(&lower) {
        return Classified {
            category: cat,
            kind: kind.to_string(),
            ext: String::new(),
        };
    }
    let ext = extension_of(name);
    if let Some((cat, kind)) = ext_info(&ext) {
        return Classified {
            category: cat,
            kind: kind.to_string(),
            ext,
        };
    }
    let kind = if ext.is_empty() {
        "Document".to_string()
    } else {
        format!("{} file", ext.to_uppercase())
    };
    Classified {
        category: "other",
        kind,
        ext,
    }
}

/// JS `path.extname(name).slice(1).toLowerCase()`：
/// 以最后一个 `.` 为界（跳过开头的点，例如 `.gitignore` 的 extname 为 `""`）。
pub fn extension_of(name: &str) -> String {
    let bytes = name.as_bytes();
    let mut dot: Option<usize> = None;
    for (i, b) in bytes.iter().enumerate() {
        if *b == b'.' && i > 0 {
            dot = Some(i);
        }
    }
    match dot {
        Some(i) if i + 1 <= name.len() => name[i + 1..].to_lowercase(),
        _ => String::new(),
    }
}

/// 对照 `MIME`（raw 流媒体 Content-Type 用；新内核主要用 asset 协议，这里保留供测试/回退）。
pub fn mime(ext: &str) -> &'static str {
    match ext {
        "jpg" | "jpeg" => "image/jpeg",
        "png" => "image/png",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "svg" => "image/svg+xml",
        "bmp" => "image/bmp",
        "ico" => "image/x-icon",
        "avif" => "image/avif",
        "tif" | "tiff" => "image/tiff",
        "pdf" => "application/pdf",
        "mp3" => "audio/mpeg",
        "wav" => "audio/wav",
        "flac" => "audio/flac",
        "aac" => "audio/aac",
        "ogg" => "audio/ogg",
        "m4a" => "audio/mp4",
        "opus" => "audio/ogg",
        "wma" => "audio/x-ms-wma",
        "aiff" => "audio/aiff",
        "mp4" => "video/mp4",
        "m4v" => "video/mp4",
        "webm" => "video/webm",
        "mov" => "video/quicktime",
        "mkv" => "video/x-matroska",
        "avi" => "video/x-msvideo",
        "wmv" => "video/x-ms-wmv",
        "ogv" => "video/ogg",
        "txt" | "md" | "log" => "text/plain; charset=utf-8",
        "csv" => "text/csv; charset=utf-8",
        "json" => "application/json; charset=utf-8",
        "xml" => "application/xml; charset=utf-8",
        "html" | "htm" => "text/html; charset=utf-8",
        "css" => "text/css; charset=utf-8",
        "js" | "mjs" => "text/javascript; charset=utf-8",
        "zip" => "application/zip",
        "rar" => "application/vnd.rar",
        "7z" => "application/x-7z-compressed",
        "gz" => "application/gzip",
        "tar" => "application/x-tar",
        "woff2" => "font/woff2",
        "woff" => "font/woff",
        "ttf" => "font/ttf",
        "otf" => "font/otf",
        _ => "application/octet-stream",
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn classifies_common_files() {
        let c = classify("photo.PNG", false);
        assert_eq!(c.category, "image");
        assert_eq!(c.ext, "png");
        assert_eq!(c.kind, "PNG image");

        let c = classify("folder", true);
        assert_eq!(c.category, "folder");
        assert_eq!(c.kind, "Folder");

        let c = classify("README", false);
        assert_eq!(c.category, "text");
        assert_eq!(c.kind, "Readme");
        assert_eq!(c.ext, "");

        let c = classify(".gitignore", false);
        assert_eq!(c.kind, "Git ignore file");
        assert_eq!(c.ext, "");

        let c = classify("data.unknownext", false);
        assert_eq!(c.category, "other");
        assert_eq!(c.kind, "UNKNOWNEXT file");
        assert_eq!(c.ext, "unknownext");

        let c = classify("noext", false);
        assert_eq!(c.kind, "Document");
        assert_eq!(c.ext, "");
    }

    #[test]
    fn extension_rules() {
        assert_eq!(extension_of("a.tar.gz"), "gz");
        assert_eq!(extension_of("a."), "");
        assert_eq!(extension_of("a"), "");
        assert_eq!(extension_of(".bashrc"), "");
        assert_eq!(extension_of("a.b.C"), "c");
    }

    #[test]
    fn hidden_rules() {
        assert!(hidden_name(".DS_Store"));
        assert!(hidden_name("Thumbs.db"));
        assert!(hidden_name("$RECYCLE.BIN"));
        assert!(!hidden_name("normal.txt"));
    }
}