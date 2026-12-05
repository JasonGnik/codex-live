//! HTTP layer: `/health`, `/summary`, `/events` (SSE). All handlers are read-only.

use crate::config::{Config, Overrides};
use crate::events::{ChangeTracker, FeedEvent};
use crate::source::SessionSource;
use crate::summary::{build_summary, restrict_active};
use axum::extract::{Query, State};
use axum::response::sse::{Event, KeepAlive, Sse};
use axum::routing::get;
use axum::{Json, Router};
use codex_live_types::{Health, Summary};
use futures_util::stream::{self, Stream};
use std::convert::Infallible;
use std::sync::Arc;
use std::time::Duration;

#[derive(Clone)]
pub struct AppState {
    pub config: Arc<Config>,
    pub sources: Arc<Vec<Box<dyn SessionSource>>>,
}

impl AppState {
    pub fn new(config: Config, sources: Vec<Box<dyn SessionSource>>) -> Self {
        Self {
            config: Arc::new(config),
            sources: Arc::new(sources),
        }
    }

    pub async fn summary(&self, o: Overrides) -> Summary {
        let state = self.clone();
        tokio::task::spawn_blocking(move || {
            let req = state.config.request(o);
            let summary = build_summary(&state.sources, &req);
            if o.active == Some(true) {
                let window = o.active_secs.unwrap_or(state.config.active_secs).max(0) * 1000;
                restrict_active(summary, req.now_ms, window)
            } else {
                summary
            }
        })
        .await
        .expect("summary task panicked")
    }
}

pub fn router(state: AppState) -> Router {
    Router::new()
        .route("/health", get(health))
        .route("/summary", get(summary))
        .route("/events", get(events))
        .with_state(state)
}

async fn health(State(state): State<AppState>) -> Json<Health> {
    let sources = state.sources.clone();
    let checks =
        tokio::task::spawn_blocking(move || sources.iter().map(|s| s.health()).collect::<Vec<_>>())
            .await
            .unwrap_or_default();
    let present: Vec<_> = checks.iter().filter(|h| h.present).collect();
    let all = |f: fn(&crate::source::SourceHealth) -> bool| present.iter().all(|h| f(h));
    let db_readable = all(|h| h.store_readable);
    let warnings = checks.iter().filter_map(|h| h.warning.clone()).collect();
    Json(Health {
        ok: db_readable,
        db_readable,
        sessions_dir: all(|h| h.sessions_dir),
        process_scan: all(|h| h.process_scan),
        now_ms: state.config.now_ms.unwrap_or_else(crate::time::now_ms),
        version: env!("CARGO_PKG_VERSION").to_string(),
        warnings,
    })
}

async fn summary(State(state): State<AppState>, Query(o): Query<Overrides>) -> Json<Summary> {
    Json(state.summary(o).await)
}

/// Sends a full `summary` immediately, then polls every `EVENTS_INTERVAL_MS` and sends only
/// when the content changed: a full `summary`, or a `delta` with `?delta=true`. While nothing
/// changes, a `: keepalive` comment goes out every `EVENTS_KEEPALIVE_SECS`.
async fn events(
    State(state): State<AppState>,
    Query(o): Query<Overrides>,
) -> Sse<impl Stream<Item = Result<Event, Infallible>>> {
    let period = Duration::from_millis(state.config.events_interval_ms.max(250));
    let keepalive = Duration::from_secs(state.config.events_keepalive_secs.max(1));
    let mut interval = tokio::time::interval(period);
    interval.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
    let tracker = ChangeTracker::new(o.delta.unwrap_or(false));
    let stream = stream::unfold(
        (state, interval, tracker),
        move |(state, mut interval, mut tracker)| async move {
            loop {
                interval.tick().await;
                if let Some(feed) = tracker.observe(state.summary(o).await) {
                    let event = Event::default().event(feed.name());
                    let event = match &feed {
                        FeedEvent::Summary(s) => event.json_data(s),
                        FeedEvent::Delta(d) => event.json_data(d),
                    }
                    .unwrap_or_else(|_| Event::default().event("error").data("serialize failed"));
                    return Some((Ok(event), (state, interval, tracker)));
                }
            }
        },
    );
    Sse::new(stream).keep_alive(KeepAlive::new().interval(keepalive).text("keepalive"))
}
