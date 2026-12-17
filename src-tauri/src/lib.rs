//! MarkDF backend. Layout:
//! - `domain`: pure rules (file kinds, recent list)
//! - `services`: filesystem / OS operations without Tauri types
//! - `infrastructure`: persistence behind a trait
//! - `commands`: thin IPC adapters
//! - `lib.rs` (this file): composition root

mod commands;
mod domain;
mod error;
mod infrastructure;
mod services;
mod state;

use infrastructure::json_store::JsonFileStore;
use services::launch::extract_file_args;
use state::AppState;
use std::path::Path;
use std::sync::Mutex;
use tauri::{Emitter, Manager};

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, argv, cwd| {
            let files = extract_file_args(&argv, Some(Path::new(&cwd)));
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.show();
                let _ = window.set_focus();
            }
            let _ = app.emit("open-files", files);
        }))
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            let dir = app.path().app_config_dir()?;
            let args: Vec<String> = std::env::args().collect();
            let cwd = std::env::current_dir().ok();
            app.manage(AppState {
                settings: Box::new(JsonFileStore::new(dir.join("settings.json"))),
                recent: Box::new(JsonFileStore::new(dir.join("recent.json"))),
                launch_files: Mutex::new(extract_file_args(&args, cwd.as_deref())),
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::fs::read_file_bytes,
            commands::fs::read_file_text,
            commands::fs::write_file_text,
            commands::fs::write_file_bytes,
            commands::fs::file_info,
            commands::fs::list_dir,
            commands::store::load_settings,
            commands::store::save_settings,
            commands::store::get_recent,
            commands::store::push_recent,
            commands::store::remove_recent,
            commands::store::clear_recent,
            commands::shell::open_external,
            commands::shell::reveal_in_folder,
            commands::launch::take_launch_files,
        ])
        .run(tauri::generate_context!())
        .expect("error while running MarkDF");
}
