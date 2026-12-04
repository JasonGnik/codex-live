//! codex-live-server: read-only JSON/SSE feed of local agent sessions.
//!
//! Layout: edges (`db`, `rollout`, `procfs`, `redact`) parse and sanitize raw inputs into typed
//! data; core (`state`, `naming`, `source::codex::assemble`, `summary`) works only on typed data;
//! `api` serves it.

pub mod api;
pub mod config;
pub mod db;
pub mod events;
pub mod naming;
pub mod procfs;
pub mod redact;
pub mod rollout;
pub mod source;
pub mod state;
pub mod summary;
pub mod time;
