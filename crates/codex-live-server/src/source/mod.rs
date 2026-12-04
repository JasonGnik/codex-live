//! The one provider seam. Each provider (Codex today; Claude Code / Grok Build later) turns
//! its on-disk sessions into normalized [`Agent`]s.

pub mod codex;

use codex_live_types::{Agent, ProcessInfo, Provider, RateLimits, SourceStatus};

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct SnapshotRequest {
    pub now_ms: i64,
    /// Include agents active within this window (live agents are always included).
    pub window_ms: i64,
    /// Not-live agents active within this are `recent`.
    pub recent_ms: i64,
    /// Live agents quiet for longer than this are `idle`.
    pub idle_after_secs: i64,
    /// A sub-agent of a live parent counts as live if its rollout changed within this.
    pub subagent_live_ms: i64,
}

#[derive(Debug, Clone)]
pub struct SourceSnapshot {
    pub agents: Vec<Agent>,
    pub threads_total: u32,
    /// Newest rate-limit observation and its event time (epoch ms).
    pub rate_limits: Option<(i64, RateLimits)>,
    pub processes: Vec<ProcessInfo>,
    pub status: SourceStatus,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct SourceHealth {
    pub store_readable: bool,
    pub sessions_dir: bool,
    pub process_scan: bool,
}

pub trait SessionSource: Send + Sync {
    fn provider(&self) -> Provider;
    /// Never fails: problems are reported in `SourceSnapshot::status`.
    fn snapshot(&self, req: &SnapshotRequest) -> SourceSnapshot;
    fn health(&self) -> SourceHealth;
}
