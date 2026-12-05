//! App config (`<app config dir>/config.json`): the list of codex-live servers.

use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Manager};

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Config {
    /// One URL per line. Empty until someone pastes an address. A saved list is kept.
    pub servers: Vec<String>,
}

impl Default for Config {
    fn default() -> Self {
        Self {
            servers: Vec::new(),
        }
    }
}

fn path(app: &AppHandle) -> Option<PathBuf> {
    app.path()
        .app_config_dir()
        .ok()
        .map(|d| d.join("config.json"))
}

pub fn load(app: &AppHandle) -> Config {
    path(app).map(|p| load_path(&p)).unwrap_or_default()
}

/// A missing file is the empty default. A file that already has URLs is returned as saved.
/// This does not write, so the empty default cannot replace a list that is already on disk.
pub fn load_path(path: &Path) -> Config {
    std::fs::read_to_string(path)
        .ok()
        .and_then(|s| serde_json::from_str::<Config>(&s).ok())
        .and_then(|c| normalize(c.servers).ok())
        .map(|servers| Config { servers })
        .unwrap_or_default()
}

pub fn save(app: &AppHandle, config: &Config) -> Result<(), String> {
    let p = path(app).ok_or("no app config dir")?;
    write(&p, config).map_err(|e| format!("can't write {}: {e}", p.display()))
}

fn write(p: &Path, config: &Config) -> std::io::Result<()> {
    if let Some(dir) = p.parent() {
        std::fs::create_dir_all(dir)?;
    }
    let json = serde_json::to_string_pretty(config).expect("config serializes");
    std::fs::write(p, json + "\n")
}

/// Trims, drops blanks and duplicates, and requires absolute http(s) URLs.
pub fn normalize(servers: Vec<String>) -> Result<Vec<String>, String> {
    let mut out: Vec<String> = Vec::new();
    for s in servers {
        let s = s.trim().trim_end_matches('/').to_string();
        if s.is_empty() || out.contains(&s) {
            continue;
        }
        let u = url::Url::parse(&s).map_err(|e| format!("{s}: {e}"))?;
        if !matches!(u.scheme(), "http" | "https") || u.host().is_none() {
            return Err(format!("{s}: must be an http:// or https:// URL"));
        }
        out.push(s);
    }
    if out.is_empty() {
        return Err("add at least one server URL".into());
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalize_trims_dedups_and_validates() {
        let got = normalize(vec![
            " http://127.0.0.1:8787/ ".into(),
            "".into(),
            "http://127.0.0.1:8787".into(),
            "https://box.ts.net".into(),
        ])
        .unwrap();
        assert_eq!(got, vec!["http://127.0.0.1:8787", "https://box.ts.net"]);
        assert!(normalize(vec!["ftp://x".into()]).is_err());
        assert!(normalize(vec!["box.ts.net".into()]).is_err());
        assert!(normalize(vec!["  ".into()]).is_err());
    }

    #[test]
    fn fresh_config_has_no_host() {
        let fresh = Config::default();
        assert!(fresh.servers.is_empty());
        let dumped = format!("{fresh:?}");
        assert!(!dumped.contains("http"));
        assert!(!dumped.contains("ts.net"));
        assert!(!dumped.contains("tail"));
        let dir = std::env::temp_dir().join(format!("grokagatchi-cfg-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("config.json");
        let missing = load_path(&path);
        assert!(missing.servers.is_empty(), "{missing:?}");
        let saved = Config {
            servers: vec!["https://bots.example".into()],
        };
        write(&path, &saved).unwrap();
        let loaded = load_path(&path);
        assert_eq!(loaded, saved);
        let on_disk = std::fs::read_to_string(&path).unwrap();
        assert!(on_disk.contains("https://bots.example"));
        assert!(!on_disk.contains("ts.net"));
        let _ = std::fs::remove_dir_all(&dir);
    }
}
