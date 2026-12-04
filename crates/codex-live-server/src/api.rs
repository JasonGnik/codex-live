//! HTTP layer: `/health`, `/summary`, `/events` (SSE). All handlers are read-only.

use crate::config::{Config, Overrides};
use crate::source::SessionSource;
use crate::summary::build_summary;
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
        tokio::task::spawn_blocking(move || build_summary(&state.sources, &state.config.request(o)))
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
    let all =
        |f: fn(&crate::source::SourceHealth) -> bool| !checks.is_empty() && checks.iter().all(f);
    let db_readable = all(|h| h.store_readable);
    Json(Health {
        ok: db_readable,
        db_readable,
        sessions_dir: all(|h| h.sessions_dir),
        process_scan: all(|h| h.process_scan),
        now_ms: state.config.now_ms.unwrap_or_else(crate::time::now_ms),
        version: env!("CARGO_PKG_VERSION").to_string(),
    })
}

async fn summary(State(state): State<AppState>, Query(o): Query<Overrides>) -> Json<Summary> {
    Json(state.summary(o).await)
}

/// Emits a `summary` event immediately and then every `EVENTS_INTERVAL_MS`.
async fn events(
    State(state): State<AppState>,
    Query(o): Query<Overrides>,
) -> Sse<impl Stream<Item = Result<Event, Infallible>>> {
    let period = Duration::from_millis(state.config.events_interval_ms.max(250));
    let mut interval = tokio::time::interval(period);
    interval.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
    let stream = stream::unfold((state, interval), move |(state, mut interval)| async move {
        interval.tick().await;
        let summary = state.summary(o).await;
        let event = Event::default()
            .event("summary")
            .json_data(&summary)
            .unwrap_or_else(|_| Event::default().event("error").data("serialize failed"));
        Some((Ok(event), (state, interval)))
    });
    Sse::new(stream).keep_alive(KeepAlive::default())
}
