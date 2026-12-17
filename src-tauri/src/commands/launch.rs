use crate::state::AppState;
use tauri::State;

/// Files the app was started with. Returned once, then cleared.
#[tauri::command]
pub fn take_launch_files(state: State<'_, AppState>) -> Vec<String> {
    std::mem::take(&mut *state.launch_files.lock().unwrap())
}
