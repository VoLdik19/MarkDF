use crate::error::{AppError, AppResult};
use crate::services::fs_ops::{self, DirEntry, FileInfo};
use std::path::PathBuf;
use tauri::ipc::{InvokeBody, Request, Response};

#[tauri::command]
pub fn read_file_bytes(path: String) -> AppResult<Response> {
    Ok(Response::new(fs_ops::read_bytes(&PathBuf::from(path))?))
}

#[tauri::command]
pub fn read_file_text(path: String) -> AppResult<String> {
    fs_ops::read_text(&PathBuf::from(path))
}

#[tauri::command]
pub fn write_file_text(path: String, content: String) -> AppResult<()> {
    fs_ops::write_atomic(&PathBuf::from(path), content.as_bytes())
}

/// Raw binary upload: body is the file content, the target path travels in the
/// `x-path` header (percent-encoded) so no base64 round trip is needed.
#[tauri::command]
pub fn write_file_bytes(request: Request<'_>) -> AppResult<()> {
    let InvokeBody::Raw(data) = request.body() else {
        return Err(AppError::Invalid("Expected a raw binary body".into()));
    };
    let header = request
        .headers()
        .get("x-path")
        .and_then(|v| v.to_str().ok())
        .ok_or_else(|| AppError::Invalid("Missing x-path header".into()))?;
    let path = percent_decode(header);
    fs_ops::write_atomic(&PathBuf::from(path), data)
}

#[tauri::command]
pub fn file_info(path: String) -> AppResult<FileInfo> {
    fs_ops::file_info(&PathBuf::from(path))
}

#[tauri::command]
pub fn list_dir(path: String) -> AppResult<Vec<DirEntry>> {
    fs_ops::list_dir(&PathBuf::from(path))
}

fn percent_decode(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 3 <= bytes.len() {
            if let Some(v) = input.get(i + 1..i + 3).and_then(|h| u8::from_str_radix(h, 16).ok()) {
                out.push(v);
                i += 3;
                continue;
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

#[cfg(test)]
mod tests {
    use super::percent_decode;

    #[test]
    fn decodes_utf8_and_spaces() {
        assert_eq!(percent_decode("C%3A%5CUsers%5Cj%C3%AD%20r.pdf"), "C:\\Users\\jí r.pdf");
        assert_eq!(percent_decode("plain"), "plain");
        assert_eq!(percent_decode("100%"), "100%");
    }
}
