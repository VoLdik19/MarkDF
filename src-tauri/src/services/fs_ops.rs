//! Plain filesystem operations with no Tauri dependency.

use crate::domain::file_kind::{self, FileKind};
use crate::error::{AppError, AppResult};
use serde::Serialize;
use std::path::Path;
use std::time::UNIX_EPOCH;

#[derive(Debug, Serialize)]
pub struct FileInfo {
    pub path: String,
    pub name: String,
    pub dir: String,
    pub ext: String,
    pub kind: FileKind,
    pub size: u64,
    pub modified_ms: u64,
}

#[derive(Debug, Serialize)]
pub struct DirEntry {
    pub name: String,
    pub path: String,
    pub is_dir: bool,
    pub kind: FileKind,
}

pub fn read_bytes(path: &Path) -> AppResult<Vec<u8>> {
    Ok(std::fs::read(path)?)
}

/// Reads text, replacing invalid UTF-8 and stripping a UTF-8 BOM.
pub fn read_text(path: &Path) -> AppResult<String> {
    let bytes = read_bytes(path)?;
    let bytes = bytes.strip_prefix(&[0xEF, 0xBB, 0xBF][..]).unwrap_or(&bytes);
    Ok(String::from_utf8_lossy(bytes).into_owned())
}

/// Writes via a temp file + rename so a crash never leaves a half-written file.
pub fn write_atomic(path: &Path, data: &[u8]) -> AppResult<()> {
    if let Some(parent) = path.parent() {
        if !parent.as_os_str().is_empty() {
            std::fs::create_dir_all(parent)?;
        }
    }
    let mut tmp = path.as_os_str().to_owned();
    tmp.push(".markdf-tmp");
    let tmp = std::path::PathBuf::from(tmp);
    std::fs::write(&tmp, data)?;
    if let Err(e) = std::fs::rename(&tmp, path) {
        let _ = std::fs::remove_file(&tmp);
        return Err(e.into());
    }
    Ok(())
}

pub fn file_info(path: &Path) -> AppResult<FileInfo> {
    let meta = std::fs::metadata(path)?;
    if !meta.is_file() {
        return Err(AppError::Invalid(format!("Not a file: {}", path.display())));
    }
    let modified_ms = meta
        .modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0);
    Ok(FileInfo {
        path: path.to_string_lossy().into_owned(),
        name: path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default(),
        dir: path.parent().map(|p| p.to_string_lossy().into_owned()).unwrap_or_default(),
        ext: file_kind::extension_of(path),
        kind: file_kind::detect(path),
        size: meta.len(),
        modified_ms,
    })
}

/// Lists a folder: directories first, then supported files, each sorted by name.
pub fn list_dir(path: &Path) -> AppResult<Vec<DirEntry>> {
    let mut entries = Vec::new();
    for item in std::fs::read_dir(path)? {
        let item = item?;
        let p = item.path();
        let name = item.file_name().to_string_lossy().into_owned();
        if name.starts_with('.') {
            continue;
        }
        let is_dir = item.file_type().map(|t| t.is_dir()).unwrap_or(false);
        let kind = if is_dir { FileKind::Unknown } else { file_kind::detect(&p) };
        if !is_dir && kind == FileKind::Unknown {
            continue;
        }
        entries.push(DirEntry { name, path: p.to_string_lossy().into_owned(), is_dir, kind });
    }
    entries.sort_by(|a, b| {
        b.is_dir.cmp(&a.is_dir).then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
    });
    Ok(entries)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn atomic_write_then_read_text_strips_bom() {
        let dir = tempfile::tempdir().unwrap();
        let p = dir.path().join("a").join("f.md");
        write_atomic(&p, b"\xEF\xBB\xBF# hi").unwrap();
        assert_eq!(read_text(&p).unwrap(), "# hi");
        assert!(!dir.path().join("a").join("f.md.markdf-tmp").exists());
    }

    #[test]
    fn info_reports_kind_and_size() {
        let dir = tempfile::tempdir().unwrap();
        let p = dir.path().join("x.pdf");
        std::fs::write(&p, b"12345").unwrap();
        let i = file_info(&p).unwrap();
        assert_eq!(i.size, 5);
        assert_eq!(i.kind, FileKind::Pdf);
        assert_eq!(i.name, "x.pdf");
        assert!(file_info(dir.path()).is_err());
    }

    #[test]
    fn list_dir_sorts_dirs_first_and_filters() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::create_dir(dir.path().join("zdir")).unwrap();
        std::fs::write(dir.path().join("b.md"), "").unwrap();
        std::fs::write(dir.path().join("a.pdf"), "").unwrap();
        std::fs::write(dir.path().join("skip.zzz"), "").unwrap();
        std::fs::write(dir.path().join(".hidden.md"), "").unwrap();
        let names: Vec<_> = list_dir(dir.path()).unwrap().into_iter().map(|e| e.name).collect();
        assert_eq!(names, vec!["zdir", "a.pdf", "b.md"]);
    }
}
