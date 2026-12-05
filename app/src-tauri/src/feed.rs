//! The network edge: one SSE connection to `<server>/events?delta=true`, parsed into
//! `codex_live_types`, folded into a full `Summary`, and emitted to the webview as a
//! [`FeedSnapshot`]. The UI never talks HTTP and never sees a delta.

use codex_live_types::{Summary, SummaryDelta, SCHEMA_VERSION};
use futures_util::StreamExt;
use serde::Serialize;
use std::sync::{Arc, Mutex};
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter};
use tokio::sync::{watch, Notify};

pub const EVENT: &str = "feed";

#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Status {
    Connecting,
    Live,
    Offline,
}

#[derive(Debug, Clone, Serialize)]
pub struct FeedSnapshot {
    pub server: String,
    pub status: Status,
    pub error: Option<String>,
    /// When the next reconnect attempt happens (epoch ms), while offline.
    pub retry_at_ms: Option<i64>,
    /// Last good summary from this server; kept while offline so the UI can say how stale it is.
    pub summary: Option<Summary>,
}

pub type Shared = Arc<Mutex<FeedSnapshot>>;

pub fn initial(server: &str) -> FeedSnapshot {
    FeedSnapshot {
        server: server.into(),
        status: Status::Connecting,
        error: None,
        retry_at_ms: None,
        summary: None,
    }
}

/// Splits an SSE byte stream into `(event, data)` pairs. Comments (keepalives) are dropped.
#[derive(Default)]
pub struct SseParser {
    buf: Vec<u8>,
    event: String,
    data: String,
}

impl SseParser {
    pub fn push(&mut self, chunk: &[u8]) -> Vec<(String, String)> {
        self.buf.extend_from_slice(chunk);
        let mut out = Vec::new();
        while let Some(nl) = self.buf.iter().position(|&b| b == b'\n') {
            let raw: Vec<u8> = self.buf.drain(..=nl).collect();
            let line = String::from_utf8_lossy(&raw);
            let line = line.trim_end_matches(['\n', '\r']);
            if line.is_empty() {
                if !self.data.is_empty() {
                    let event = std::mem::take(&mut self.event);
                    let event = if event.is_empty() { "message".into() } else { event };
                    out.push((event, std::mem::take(&mut self.data)));
                }
                self.event.clear();
            } else if let Some(v) = line.strip_prefix("event:") {
                self.event = v.trim_start().to_string();
            } else if let Some(v) = line.strip_prefix("data:") {
                if !self.data.is_empty() {
                    self.data.push('\n');
                }
                self.data.push_str(v.strip_prefix(' ').unwrap_or(v));
            }
        }
        out
    }
}

/// Folds a delta into the summary per the server's contract (see `SummaryDelta` docs).
pub fn apply_delta(s: &mut Summary, d: SummaryDelta) {
    s.schema_version = d.schema_version;
    s.updated_at = d.updated_at;
    s.updated_at_ms = d.updated_at_ms;
    s.weekly_limit_percent = d.weekly_limit_percent;
    s.weekly_reset_at = d.weekly_reset_at;
    s.rate_limits = d.rate_limits;
    s.counts = d.counts;
    s.bots = d.bots;
    s.processes = d.processes;
    s.sources = d.sources;
    s.agents
        .retain(|a| !d.removed.contains(&a.id) && !d.upserted.iter().any(|u| u.id == a.id));
    s.agents.extend(d.upserted);
    s.agents.sort_by(|a, b| {
        b.last_activity_ms
            .cmp(&a.last_activity_ms)
            .then_with(|| a.id.cmp(&b.id))
    });
}

fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

fn error_chain(e: &dyn std::error::Error) -> String {
    let mut msg = e.to_string();
    let mut src = e.source();
    while let Some(s) = src {
        let t = s.to_string();
        if !msg.contains(&t) {
            msg = format!("{msg}: {t}");
        }
        src = s.source();
    }
    msg
}

fn publish(app: &AppHandle, shared: &Shared, snap: FeedSnapshot) {
    let _ = app.emit(EVENT, &snap);
    *shared.lock().unwrap() = snap;
}

/// Streams until the connection fails. Returns whether any summary arrived, plus the error.
async fn stream(
    client: &reqwest::Client,
    server: &str,
    app: &AppHandle,
    shared: &Shared,
) -> (bool, String) {
    let url = format!("{server}/events?delta=true");
    let resp = match client
        .get(&url)
        .header("accept", "text/event-stream")
        .send()
        .await
    {
        Ok(r) if r.status().is_success() => r,
        Ok(r) => return (false, format!("HTTP {}", r.status())),
        Err(e) => return (false, error_chain(&e)),
    };
    let mut body = resp.bytes_stream();
    let mut parser = SseParser::default();
    let mut summary: Option<Summary> = None;
    while let Some(chunk) = body.next().await {
        let chunk = match chunk {
            Ok(c) => c,
            Err(e) => return (summary.is_some(), error_chain(&e)),
        };
        for (event, data) in parser.push(&chunk) {
            match event.as_str() {
                "summary" => match serde_json::from_str::<Summary>(&data) {
                    Ok(s) => summary = Some(s),
                    Err(e) => return (summary.is_some(), format!("bad summary from server: {e}")),
                },
                "delta" => {
                    let (Some(s), Ok(d)) = (summary.as_mut(), serde_json::from_str(&data)) else {
                        return (summary.is_some(), "bad delta from server".into());
                    };
                    apply_delta(s, d);
                }
                _ => continue,
            }
            let s = summary.as_ref().expect("set above");
            if s.schema_version != SCHEMA_VERSION {
                return (
                    false,
                    format!(
                        "server speaks schema v{}, this app expects v{SCHEMA_VERSION}",
                        s.schema_version
                    ),
                );
            }
            publish(
                app,
                shared,
                FeedSnapshot {
                    server: server.into(),
                    status: Status::Live,
                    error: None,
                    retry_at_ms: None,
                    summary: summary.clone(),
                },
            );
        }
    }
    (summary.is_some(), "server closed the stream".into())
}

/// Connects to the first configured server and keeps reconnecting with backoff (1 s to 30 s).
/// A config change or `retry` wakes it immediately.
pub async fn run(
    app: AppHandle,
    mut servers: watch::Receiver<Vec<String>>,
    retry: Arc<Notify>,
    shared: Shared,
) {
    let client = reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(10))
        // The server sends a keepalive every 15 s; three missed means the link is dead.
        .read_timeout(Duration::from_secs(45))
        .user_agent(concat!("codex-live-app/", env!("CARGO_PKG_VERSION")))
        .build()
        .expect("http client");
    let mut backoff = Duration::from_secs(1);
    loop {
        let server = servers.borrow_and_update().first().cloned().unwrap_or_default();
        let snap = {
            let cur = shared.lock().unwrap();
            FeedSnapshot {
                summary: (cur.server == server).then(|| cur.summary.clone()).flatten(),
                ..initial(&server)
            }
        };
        publish(&app, &shared, snap);

        let (got_data, error) = tokio::select! {
            r = stream(&client, &server, &app, &shared) => r,
            _ = servers.changed() => continue,
        };
        if got_data {
            backoff = Duration::from_secs(1);
        }
        let mut snap = shared.lock().unwrap().clone();
        snap.status = Status::Offline;
        snap.error = Some(error);
        snap.retry_at_ms = Some(now_ms() + backoff.as_millis() as i64);
        publish(&app, &shared, snap);

        tokio::select! {
            _ = tokio::time::sleep(backoff) => backoff = (backoff * 2).min(Duration::from_secs(30)),
            _ = servers.changed() => backoff = Duration::from_secs(1),
            _ = retry.notified() => {}
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const LIVE: &str = include_str!("../../../samples/summary.fixtures-live.json");

    #[test]
    fn parser_handles_split_chunks_comments_and_crlf() {
        let mut p = SseParser::default();
        assert!(p.push(b": keepalive\n\nevent: sum").is_empty());
        let got = p.push(b"mary\r\ndata: {\"a\":\r\ndata: 1}\r\n\r\nevent: delta\ndata: x\n");
        assert_eq!(got, vec![("summary".into(), "{\"a\":\n1}".into())]);
        assert_eq!(p.push(b"\n"), vec![("delta".into(), "x".into())]);
    }

    #[test]
    fn sample_summary_parses() {
        let s: Summary = serde_json::from_str(LIVE).unwrap();
        assert_eq!(s.schema_version, SCHEMA_VERSION);
        assert!(!s.agents.is_empty());
    }

    #[test]
    fn delta_upserts_removes_and_resorts() {
        let mut s: Summary = serde_json::from_str(LIVE).unwrap();
        let n = s.agents.len();
        let mut changed = s.agents[n - 1].clone();
        changed.last_activity_ms = i64::MAX;
        let removed = s.agents[0].id.clone();
        let d = SummaryDelta {
            schema_version: s.schema_version,
            updated_at: "later".into(),
            updated_at_ms: s.updated_at_ms + 1,
            weekly_limit_percent: Some(95.0),
            weekly_reset_at: s.weekly_reset_at.clone(),
            rate_limits: s.rate_limits.clone(),
            counts: s.counts.clone(),
            bots: s.bots.clone(),
            processes: s.processes.clone(),
            sources: s.sources.clone(),
            upserted: vec![changed.clone()],
            removed: vec![removed.clone()],
        };
        apply_delta(&mut s, d);
        assert_eq!(s.agents.len(), n - 1);
        assert_eq!(s.agents[0].id, changed.id);
        assert!(s.agents.iter().all(|a| a.id != removed));
        assert_eq!(s.weekly_limit_percent, Some(95.0));
        assert_eq!(s.updated_at, "later");
    }
}
