//! Codex Live popup. On macOS: a menu-bar tray app (no Dock icon) whose window drops below the
//! tray icon and hides on blur. Elsewhere: a normal window. The webview only renders the
//! [`feed::FeedSnapshot`] it is sent; all networking is in `feed.rs`.

mod config;
mod feed;

use config::Config;
use std::sync::{Arc, Mutex};
use std::time::Instant;
use tauri::{AppHandle, Emitter, Manager, State, WebviewWindow, WindowEvent};
use tokio::sync::{watch, Notify};

/// Whether the window is a tray popup (hide on blur) or a normal window.
const MENU_BAR: bool = cfg!(target_os = "macos");

struct AppState {
    config: Mutex<Config>,
    servers: watch::Sender<Vec<String>>,
    /// `false` asks the server for active agents only. `true` is the last 24 hours.
    recent: watch::Sender<bool>,
    retry: Arc<Notify>,
    feed: feed::Shared,
    /// Set when blur hides the popup, so the tray click that caused the blur doesn't reopen it.
    hidden_at: Mutex<Option<Instant>>,
}

#[tauri::command]
fn get_config(state: State<AppState>) -> Config {
    state.config.lock().unwrap().clone()
}

#[tauri::command]
fn set_servers(
    app: AppHandle,
    state: State<AppState>,
    servers: Vec<String>,
) -> Result<Config, String> {
    let config = Config {
        servers: config::normalize(servers)?,
    };
    config::save(&app, &config)?;
    *state.config.lock().unwrap() = config.clone();
    state.servers.send_replace(config.servers.clone());
    Ok(config)
}

#[tauri::command]
fn feed_snapshot(state: State<AppState>) -> feed::FeedSnapshot {
    state.feed.lock().unwrap().clone()
}

#[tauri::command]
fn retry_now(state: State<AppState>) {
    state.retry.notify_waiters();
}

#[tauri::command]
fn set_recent(state: State<AppState>, recent: bool) {
    state.recent.send_replace(recent);
}

#[tauri::command]
fn quit(app: AppHandle) {
    app.exit(0);
}

fn set_visible(window: &WebviewWindow, visible: bool) {
    if visible {
        let _ = window.show();
        let _ = window.set_focus();
    } else {
        let _ = window.hide();
    }
    // The UI pauses animations and skips rendering while hidden.
    let _ = window.emit("popup-visible", visible);
}

#[cfg(target_os = "macos")]
fn build_tray(app: &tauri::App) -> tauri::Result<()> {
    use tauri::menu::{Menu, MenuItem};
    use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
    use tauri_plugin_positioner::{Position, WindowExt};

    let quit = MenuItem::with_id(app, "quit", "Quit Codex Live", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&quit])?;
    TrayIconBuilder::with_id("main")
        .icon(tauri::image::Image::from_bytes(include_bytes!(
            "../icons/tray-template.png"
        ))?)
        .icon_as_template(true)
        .tooltip("Codex Live")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| {
            if event.id() == "quit" {
                app.exit(0);
            }
        })
        .on_tray_icon_event(|tray, event| {
            tauri_plugin_positioner::on_tray_event(tray.app_handle(), &event);
            let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            else {
                return;
            };
            let app = tray.app_handle();
            let Some(window) = app.get_webview_window("main") else {
                return;
            };
            let just_hidden = app
                .state::<AppState>()
                .hidden_at
                .lock()
                .unwrap()
                .is_some_and(|t| t.elapsed().as_millis() < 300);
            if window.is_visible().unwrap_or(false) || just_hidden {
                set_visible(&window, false);
            } else {
                let _ = window.move_window(Position::TrayBottomCenter);
                set_visible(&window, true);
            }
        })
        .build(app)?;
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_positioner::init())
        .invoke_handler(tauri::generate_handler![
            get_config,
            set_servers,
            feed_snapshot,
            retry_now,
            set_recent,
            quit
        ])
        .setup(|app| {
            let config = config::load(app.handle());
            let (servers, rx) = watch::channel(config.servers.clone());
            let (recent_tx, recent_rx) = watch::channel(false);
            let shared: feed::Shared = Arc::new(Mutex::new(feed::initial(&config.servers[0])));
            let retry = Arc::new(Notify::new());
            app.manage(AppState {
                config: Mutex::new(config),
                servers,
                recent: recent_tx,
                retry: retry.clone(),
                feed: shared.clone(),
                hidden_at: Mutex::new(None),
            });
            tauri::async_runtime::spawn(feed::run(
                app.handle().clone(),
                rx,
                recent_rx,
                retry,
                shared,
            ));

            #[cfg(target_os = "macos")]
            {
                app.set_activation_policy(tauri::ActivationPolicy::Accessory);
                build_tray(app)?;
            }
            if !MENU_BAR {
                let window = app.get_webview_window("main").expect("main window");
                window.set_decorations(true)?;
                window.set_always_on_top(false)?;
                window.set_skip_taskbar(false)?;
                window.set_resizable(true)?;
                set_visible(&window, true);
            }
            Ok(())
        })
        .on_window_event(|window, event| {
            if MENU_BAR && matches!(event, WindowEvent::Focused(false)) {
                if let Some(w) = window.app_handle().get_webview_window(window.label()) {
                    *window.state::<AppState>().hidden_at.lock().unwrap() = Some(Instant::now());
                    set_visible(&w, false);
                }
            }
        })
        .run(tauri::generate_context!())
        .expect("error while running Codex Live");
}
