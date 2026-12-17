//! Persists one JSON document to disk. The backend does not know the shape of
//! the data (the frontend owns the schema), so it stays a generic key-less store.

use crate::error::AppResult;
use serde_json::Value;
use std::path::PathBuf;

/// Abstraction so storage can be swapped (or faked in tests).
pub trait DocumentStore: Send + Sync {
    fn load(&self) -> AppResult<Option<Value>>;
    fn save(&self, value: &Value) -> AppResult<()>;
}

pub struct JsonFileStore {
    path: PathBuf,
}

impl JsonFileStore {
    pub fn new(path: PathBuf) -> Self {
        Self { path }
    }
}

impl DocumentStore for JsonFileStore {
    fn load(&self) -> AppResult<Option<Value>> {
        match std::fs::read_to_string(&self.path) {
            Ok(text) => match serde_json::from_str(&text) {
                Ok(v) => Ok(Some(v)),
                // A corrupt file must never brick the app: behave as if empty.
                Err(_) => Ok(None),
            },
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
            Err(e) => Err(e.into()),
        }
    }

    fn save(&self, value: &Value) -> AppResult<()> {
        crate::services::fs_ops::write_atomic(&self.path, serde_json::to_string_pretty(value)?.as_bytes())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn roundtrip_and_missing_and_corrupt() {
        let dir = tempfile::tempdir().unwrap();
        let p = dir.path().join("sub").join("s.json");
        let store = JsonFileStore::new(p.clone());
        assert!(store.load().unwrap().is_none());
        store.save(&serde_json::json!({"a": 1})).unwrap();
        assert_eq!(store.load().unwrap().unwrap()["a"], 1);
        std::fs::write(&p, "{not json").unwrap();
        assert!(store.load().unwrap().is_none());
    }
}
