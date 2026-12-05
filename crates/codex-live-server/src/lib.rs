//! codex-live-server: read-only JSON/SSE feed of local and cloud coding-agent sessions.
//!
//! Data flow: each `source::*` parser reads one provider's files, or one cloud API/CLI,
//! and emits [`codex_live_types::Agent`]s. `summary` merges those snapshots into one
//! [`codex_live_types::Summary`]. `api` serves it. The popup merges summaries from more
//! than one server; parsers never see that. Cloud adapters are GET-only.
//!
//! Layout: edges (`db`, `rollout`, `procfs`, `redact`, `source::{claude,gemini,grok}`) parse raw
//! inputs into typed data; core (`state`, `naming`, `source::codex::assemble`, `source::finish`,
//! `summary`) works only on typed data.

pub mod api;
pub mod config;
pub mod db;
pub mod events;
pub mod naming;
pub mod phrase;
pub mod procfs;
pub mod redact;
pub mod rollout;
pub mod source;
pub mod state;
pub mod summary;
pub mod time;
