use crate::domain::recent;
use crate::error::AppResult;
use crate::state::AppState;
use serde_json::Value;
use tauri::State;

#[tauri::command]
pub fn load_settings(state: State<'_, AppState>) -> AppResult<Option<Value>> {
    state.settings.load()
}

#[tauri::command]
pub fn save_settings(state: State<'_, AppState>, settings: Value) -> AppResult<()> {
    state.settings.save(&settings)
}

fn load_recent_list(state: &AppState) -> AppResult<Vec<String>> {
    let value = state.recent.load()?.unwrap_or(Value::Null);
    Ok(serde_json::from_value(value).unwrap_or_default())
}

fn save_recent_list(state: &AppState, list: &[String]) -> AppResult<()> {
    state.recent.save(&serde_json::to_value(list)?)
}

#[tauri::command]
pub fn get_recent(state: State<'_, AppState>) -> AppResult<Vec<String>> {
    load_recent_list(&state)
}

#[tauri::command]
pub fn push_recent(state: State<'_, AppState>, path: String) -> AppResult<Vec<String>> {
    let updated = recent::push(&load_recent_list(&state)?, &path);
    save_recent_list(&state, &updated)?;
    Ok(updated)
}

#[tauri::command]
pub fn remove_recent(state: State<'_, AppState>, path: String) -> AppResult<Vec<String>> {
    let updated = recent::remove(&load_recent_list(&state)?, &path);
    save_recent_list(&state, &updated)?;
    Ok(updated)
}

#[tauri::command]
pub fn clear_recent(state: State<'_, AppState>) -> AppResult<()> {
    save_recent_list(&state, &[])
}
