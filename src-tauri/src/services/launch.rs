//! Turns command-line arguments (from a double-click / "Open with") into file paths.

use crate::domain::file_kind::is_supported;
use std::path::{Path, PathBuf};

/// `args` includes the executable as the first element. Relative paths are
/// resolved against `cwd`. Only existing, supported files are returned.
pub fn extract_file_args(args: &[String], cwd: Option<&Path>) -> Vec<String> {
    args.iter()
        .skip(1)
        .filter(|a| !a.starts_with('-'))
        .map(|a| {
            let p = PathBuf::from(a);
            match cwd {
                Some(base) if p.is_relative() => base.join(p),
                _ => p,
            }
        })
        .filter(|p| p.is_file() && is_supported(p))
        .map(|p| p.to_string_lossy().into_owned())
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keeps_only_existing_supported_files() {
        let dir = tempfile::tempdir().unwrap();
        let md = dir.path().join("a.md");
        std::fs::write(&md, "x").unwrap();
        std::fs::write(dir.path().join("b.zzz"), "x").unwrap();
        let args = vec![
            "markdf.exe".to_string(),
            "--flag".to_string(),
            "a.md".to_string(),
            "b.zzz".to_string(),
            "missing.md".to_string(),
        ];
        let out = extract_file_args(&args, Some(dir.path()));
        assert_eq!(out, vec![md.to_string_lossy().into_owned()]);
    }
}
