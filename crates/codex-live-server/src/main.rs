use clap::Parser;
use codex_live_server::api::{router, AppState};
use codex_live_server::config::{Config, Overrides};
use codex_live_server::source::SessionSource;

#[tokio::main]
async fn main() -> std::io::Result<()> {
    let config = Config::parse();
    let sources: Vec<Box<dyn SessionSource>> = vec![Box::new(config.codex_source())];
    let state = AppState::new(config.clone(), sources);

    if config.once {
        let summary = state.summary(Overrides::default()).await;
        println!(
            "{}",
            serde_json::to_string_pretty(&summary).expect("summary serializes")
        );
        return Ok(());
    }

    if !config.bind.ip().is_loopback() {
        eprintln!(
            "warning: binding to {} (not loopback). Keep this behind a private tunnel; never expose it publicly.",
            config.bind
        );
    }
    let listener = tokio::net::TcpListener::bind(config.bind).await?;
    eprintln!("codex-live-server listening on http://{}", config.bind);
    axum::serve(listener, router(state))
        .with_graceful_shutdown(async {
            let _ = tokio::signal::ctrl_c().await;
        })
        .await
}
