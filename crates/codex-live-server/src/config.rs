use crate::source::codex::CodexSource;
use crate::source::SnapshotRequest;
use clap::Parser;
use std::net::SocketAddr;
use std::path::PathBuf;

#[derive(Debug, Clone, Parser)]
#[command(
    name = "codex-live-server",
    version,
    about = "Read-only JSON/SSE feed of local Codex sessions"
)]
pub struct Config {
    #[arg(long, env = "CODEX_HOME", default_value = "/home/box/.codex")]
    pub codex_home: PathBuf,
    #[arg(long, env = "WORKSPACE", default_value = "/workspace")]
    pub workspace: PathBuf,
    #[arg(
        long,
        env = "RUNS_DIR",
        default_value = "/workspace/playbooks/software-factory/runs"
    )]
    pub runs_dir: PathBuf,
    #[arg(long, env = "BIND", default_value = "127.0.0.1:8787")]
    pub bind: SocketAddr,
    /// Defaults to $CODEX_HOME/state_5.sqlite.
    #[arg(long, env = "DB_PATH")]
    pub db_path: Option<PathBuf>,
    /// Defaults to $CODEX_HOME/sessions.
    #[arg(long, env = "SESSIONS_DIR")]
    pub sessions_dir: Option<PathBuf>,
    #[arg(long, env = "PROC_ROOT", default_value = "/proc")]
    pub proc_root: PathBuf,
    #[arg(long, env = "WINDOW_HOURS", default_value_t = 24.0)]
    pub window_hours: f64,
    #[arg(long, env = "RECENT_SECS", default_value_t = 600)]
    pub recent_secs: i64,
    #[arg(long, env = "IDLE_SECS", default_value_t = 120)]
    pub idle_secs: i64,
    #[arg(long, env = "SUBAGENT_LIVE_SECS", default_value_t = 120)]
    pub subagent_live_secs: i64,
    #[arg(long, env = "EVENTS_INTERVAL_MS", default_value_t = 2000)]
    pub events_interval_ms: u64,
    /// SSE keepalive comment period while nothing changes.
    #[arg(long, env = "EVENTS_KEEPALIVE_SECS", default_value_t = 15)]
    pub events_keepalive_secs: u64,
    /// Pin "now" (epoch ms) for reproducible output against fixtures.
    #[arg(long, env = "NOW_MS")]
    pub now_ms: Option<i64>,
    /// Print one /summary JSON document to stdout and exit.
    #[arg(long)]
    pub once: bool,
}

#[derive(Debug, Clone, Copy, Default, serde::Deserialize)]
pub struct Overrides {
    pub window_hours: Option<f64>,
    pub recent_secs: Option<i64>,
    pub idle_secs: Option<i64>,
    /// `/events` only: send `delta` events after the first full `summary`.
    pub delta: Option<bool>,
}

impl Config {
    pub fn codex_source(&self) -> CodexSource {
        CodexSource {
            db_path: self
                .db_path
                .clone()
                .unwrap_or_else(|| self.codex_home.join("state_5.sqlite")),
            sessions_dir: self
                .sessions_dir
                .clone()
                .unwrap_or_else(|| self.codex_home.join("sessions")),
            workspace: self.workspace.clone(),
            runs_dir: self.runs_dir.clone(),
            proc_root: Some(self.proc_root.clone()),
        }
    }

    pub fn request(&self, o: Overrides) -> SnapshotRequest {
        let hours = o
            .window_hours
            .unwrap_or(self.window_hours)
            .clamp(0.0, 24.0 * 365.0);
        SnapshotRequest {
            now_ms: self.now_ms.unwrap_or_else(crate::time::now_ms),
            window_ms: (hours * 3_600_000.0) as i64,
            recent_ms: o.recent_secs.unwrap_or(self.recent_secs).max(0) * 1000,
            idle_after_secs: o.idle_secs.unwrap_or(self.idle_secs).max(0),
            subagent_live_ms: self.subagent_live_secs.max(0) * 1000,
        }
    }
}
