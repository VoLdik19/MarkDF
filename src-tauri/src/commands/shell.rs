use crate::error::AppResult;
use crate::services::external;
use std::path::PathBuf;

#[tauri::command]
pub fn open_external(url: String) -> AppResult<()> {
    external::open_url(&url)
}

#[tauri::command]
pub fn reveal_in_folder(path: String) -> AppResult<()> {
    external::reveal(&PathBuf::from(path))
}
