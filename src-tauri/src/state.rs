//! Shared application state, built once at startup and injected into commands.

use crate::infrastructure::json_store::DocumentStore;
use std::sync::Mutex;

pub struct AppState {
    pub settings: Box<dyn DocumentStore>,
    pub recent: Box<dyn DocumentStore>,
    /// Files passed on the command line, handed to the UI exactly once.
    pub launch_files: Mutex<Vec<String>>,
}
