//! Opening things with the operating system: web links and "show in folder".

use crate::error::{AppError, AppResult};
use std::path::Path;
use std::process::Command;

/// Only these schemes may be handed to the OS; anything else could launch programs.
pub fn is_safe_url(url: &str) -> bool {
    let lower = url.trim().to_ascii_lowercase();
    (lower.starts_with("http://") || lower.starts_with("https://") || lower.starts_with("mailto:"))
        && !lower.contains(['\n', '\r', '"', ' '])
}

pub fn open_url(url: &str) -> AppResult<()> {
    if !is_safe_url(url) {
        return Err(AppError::Invalid("Refusing to open this link".into()));
    }
    #[cfg(windows)]
    {
        Command::new("rundll32").args(["url.dll,FileProtocolHandler", url.trim()]).spawn()?;
    }
    #[cfg(not(windows))]
    {
        Command::new("xdg-open").arg(url.trim()).spawn()?;
    }
    Ok(())
}

pub fn reveal(path: &Path) -> AppResult<()> {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        // raw_arg avoids Rust quoting the `/select,` argument in a way Explorer rejects.
        Command::new("explorer")
            .raw_arg(format!("/select,\"{}\"", path.display()))
            .spawn()?;
    }
    #[cfg(not(windows))]
    {
        let dir = path.parent().unwrap_or(path);
        Command::new("xdg-open").arg(dir).spawn()?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn url_whitelist() {
        assert!(is_safe_url("https://example.com/a?b=1"));
        assert!(is_safe_url("mailto:x@y.z"));
        assert!(!is_safe_url("file:///c:/windows/system32/calc.exe"));
        assert!(!is_safe_url("javascript:alert(1)"));
        assert!(!is_safe_url("https://a.com/ b"));
        assert!(!is_safe_url("calc.exe"));
    }
}
