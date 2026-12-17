//! Maps a file path to the kind of viewer that should open it. Pure logic.

use serde::Serialize;
use std::path::Path;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum FileKind {
    Markdown,
    Pdf,
    Image,
    Csv,
    Html,
    Code,
    Text,
    Unknown,
}

const MARKDOWN: &[&str] = &["md", "markdown", "mdown", "mkd", "mdx"];
const IMAGES: &[&str] = &["png", "jpg", "jpeg", "gif", "webp", "bmp", "svg", "ico", "avif"];
const CSV: &[&str] = &["csv", "tsv"];
const HTML: &[&str] = &["html", "htm"];
const TEXT: &[&str] = &["txt", "log", "text"];
const CODE: &[&str] = &[
    "json", "jsonc", "js", "mjs", "cjs", "ts", "tsx", "jsx", "rs", "py", "toml", "yaml", "yml",
    "css", "scss", "xml", "ini", "cfg", "conf", "sh", "ps1", "bat", "c", "h", "cpp", "hpp", "cs",
    "java", "go", "rb", "php", "sql", "lua", "kt", "swift", "vue", "svelte", "env", "gitignore",
];

pub fn extension_of(path: &Path) -> String {
    path.extension()
        .and_then(|e| e.to_str())
        .map(|e| e.to_ascii_lowercase())
        .unwrap_or_default()
}

pub fn detect(path: &Path) -> FileKind {
    let ext = extension_of(path);
    let ext = ext.as_str();
    if ext == "pdf" {
        FileKind::Pdf
    } else if MARKDOWN.contains(&ext) {
        FileKind::Markdown
    } else if IMAGES.contains(&ext) {
        FileKind::Image
    } else if CSV.contains(&ext) {
        FileKind::Csv
    } else if HTML.contains(&ext) {
        FileKind::Html
    } else if CODE.contains(&ext) {
        FileKind::Code
    } else if TEXT.contains(&ext) {
        FileKind::Text
    } else {
        FileKind::Unknown
    }
}

pub fn is_supported(path: &Path) -> bool {
    detect(path) != FileKind::Unknown
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn detects_by_extension_case_insensitively() {
        assert_eq!(detect(Path::new("a/B.PDF")), FileKind::Pdf);
        assert_eq!(detect(Path::new("notes.md")), FileKind::Markdown);
        assert_eq!(detect(Path::new("pic.JPEG")), FileKind::Image);
        assert_eq!(detect(Path::new("t.tsv")), FileKind::Csv);
        assert_eq!(detect(Path::new("i.htm")), FileKind::Html);
        assert_eq!(detect(Path::new("main.rs")), FileKind::Code);
        assert_eq!(detect(Path::new("readme.txt")), FileKind::Text);
    }

    #[test]
    fn unknown_for_missing_or_odd_extensions() {
        assert_eq!(detect(Path::new("noext")), FileKind::Unknown);
        assert_eq!(detect(Path::new("a.zzz")), FileKind::Unknown);
        assert!(!is_supported(Path::new("a.zzz")));
    }
}
