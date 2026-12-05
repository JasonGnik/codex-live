# Grokagatchi

Grokagatchi is one live view of every coding agent a Grok Bot is running. Codex, Claude Code, Gemini CLI, and Grok Build show up in the same tree, including more than one account at once. The desktop app is Grokagatchi. The Rust crates stay `codex-live-server` and `codex-live-types`.

Grok Bot users are the audience. Those agents run on Grok Bot's computer, a remote Linux box, so the usual setup is: run this server on that box, and open the popup on your desktop over a private tunnel. Remote access is the default, not an extra.

The server is read-only. It binds `127.0.0.1:8787` and never writes a session. A missing provider directory means that provider is absent. It is not an error.

## Set up with your Grok Bot

On the computer where your agents run, send this to your Grok Bot, or to any coding agent:

```
Set up Grokagatchi for me: follow https://github.com/JasonGnik/grokagatchi/blob/main/docs/SETUP-FOR-AGENTS.md and send me the links it tells you to.
```

The agent installs the server and starts a private Tailscale address. It then walks you through Tailscale on your laptop: install it, sign in, open the one-time login for the server with that same account, and paste the tailnet URL into the app (Settings, then Advanced, then Test). Open that login link yourself and do not forward it. It is a one-time bearer link. Until a `v*` release exists, the bot builds the server from source and needs Rust 1.85 or newer (`curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh`). The port stays off the public internet. The manual steps are below if you want to do it yourself.

## Five minutes on a Grok Bot computer

On the box where the agents run:

```bash
# Rust 1.85 or newer. No Docker.
cargo install --path crates/codex-live-server --locked
codex-live-server
```

That listens on `127.0.0.1:8787` and reads, when the directories exist:

| Provider | Where the sessions are | What the header can show |
| --- | --- | --- |
| Codex | `$CODEX_HOME` (default `~/.codex`) | Weekly limit, only from a recorded `token_count` window |
| Claude Code | `$CLAUDE_DIR` (default `~/.claude`, sessions in `projects/`) | Token counts. Claude does not store a limit window in these files |
| Gemini CLI | `$GEMINI_DIR` (default `~/.gemini`, chats in `tmp/`) | Token counts. `input` includes cached tokens; cached is split out |
| Grok Build | `$GROK_HOME` (default `~/.grok`, sessions in `sessions/`) | Token counts from `usage.json`. `costUsdTicks` is ignored. The TUI `/usage` limit is not a file |

Leave the server on loopback. The desktop reaches it through Tailscale. Do not use Tailscale Funnel, and do not put the port on the public internet.

**Tailscale Serve** (private to your tailnet):

```bash
sudo tailscale serve --bg 8787
# then the desktop popup uses https://<machine>.<tailnet>.ts.net
```

Anyone on that same tailnet can read the feed. Serve answers on the tailnet over HTTPS (port 443) and forwards to the loopback port. A new tailnet lets every device connect. To tighten that later, edit the policy at https://login.tailscale.com/admin/acls so this machine is not covered by an allow-everyone grant, then grant port 443 only to the people who should see it. A narrower grant does not cancel a broader one that is still in the file. The tailnet port is 443, not 8787.

```json
{
  "grants": [
    {
      "src": ["group:you"],
      "dst": ["tag:grokagatchi"],
      "ip": ["tcp:443"]
    }
  ]
}
```

Tag the server `tag:grokagatchi` and put the laptop's user in `group:you`. Grant syntax is https://tailscale.com/docs/reference/syntax/grants .

## Desktop widget

The desktop app is a frameless transparent window shaped like the shell. Lemon Pop is the default. Smoke and Pearl are the other two, and each one is the same LCD with a different shell drawing and color tokens. It opens on launch, stays above other windows, and on macOS it is an NSPanel on every Space, including over a full-screen app (`canJoinAllSpaces | stationary | fullScreenAuxiliary`, status window level). There is no Dock icon. Drag the shell. The nub or the keychain ring collapses it to a 72×92 charm; click the charm to open the shell. The tray icon still shows, hides, and quits, and it does not move the window. Launch at login is on until you turn it off in settings.

Button A moves to the next bot or item. Button B opens a bot, goes back, or changes the selected settings value. Button C cycles Main, Sleeping, Friends, and Settings. Hold C to return to Main. Friends is shown and stays locked until GitHub is connected. The activity log sits under a bot and is not a stop on that cycle. The main screen lists the awake bots. Sleeping lists every bot that is not awake. An empty phrase, step list, attention value, or start time is left off the LCD.

The window remembers its logical position and whether it was the shell or the charm in `window.json`, next to the server list. `settings.json` stores the shell id, the bot-to-character map, and the notification toggle. The shell record in `app/src/shell.ts` is an id, an SVG body, and color tokens. The window is sized to whichever of the shell (400×500) or the charm (72×92) is showing, so the corners outside the drawing stay transparent.

It does not talk to the agents. It subscribes to one or more codex-live servers and merges them. Each row shows the provider. When two servers are connected, the footer shows the host each feed came from (a Grok Bot box plus a laptop, for example).

The server list starts empty. On a first run the app asks you to paste your server URL. Open Settings, then Advanced, paste the tailnet URL, press Save, then Test. The app stores that list in the OS config directory (`dirs`), for example `~/Library/Application Support/dev.jasongnik.grokagatchi/config.json` on macOS.

The widget asks for the full 24-hour window (`/events?delta=true`) so Sleeping can list sleepers. The main LCD stays awake-only. `GET /summary?active=true` still returns the active set: a process that is alive, a session updated within 120 seconds (`ACTIVE_SECS`), or a sub-agent of an active parent. The weekly limit stays in the header either way. When nothing is awake the LCD says "No bots working right now".

## Releases

Tag releases (`.github/workflows/release.yml`) publish unsigned builds:

| Desktop | Popup | Server binary |
| --- | --- | --- |
| macOS Apple Silicon | `.dmg` | `aarch64-apple-darwin` |
| macOS Intel | `.dmg` | `x86_64-apple-darwin` |
| Windows | `.msi` and `.exe` | `x86_64-pc-windows-msvc` |
| Linux | `.AppImage` and `.deb` | `x86_64-unknown-linux-gnu` |
| Linux ARM64 | (server only) | `aarch64-unknown-linux-gnu` |

Each server asset is named `codex-live-server-<target>`, for example `codex-live-server-x86_64-unknown-linux-gnu`. The release also includes `SHA256SUMS`. The installer checks the server asset against that file before it runs the binary.

macOS will refuse an unsigned app from the internet until you right-click it, choose Open, then Open again, or run:

```bash
xattr -dr com.apple.quarantine "/Applications/Grokagatchi.app"
```

## Bot names

Names come from the first folder under `WORKSPACE` (default `/workspace`). The built-in map is the default:

| Folder | Name |
| --- | --- |
| `career-agent` | Career Agent |
| `redwood-rag-work` | Redwood RAG |
| `dyson-swarm` | Dyson Swarm |
| `music-makers` | Music Makers |
| `smb-outreach` | SMB Outreach |
| `kardashev-clock` | Kardashev Clock |

Anything else uses the folder name. A file at `$BOTS_PATH` (default the OS config dir `codex-live/bots.json`) overlays `{ "folder": { "name": "Bot Name", "color": "#11aa77" } }`. A missing file, invalid JSON, or a color that is not `#rgb` / `#rrggbb` keeps the defaults. Unknown folders stay as the folder name.

## What the feed will not show

The server never opens credential files (`auth.json`, `.credentials.json`, `oauth_creds.json`, `settings.json`, `.claude.json`, `google_accounts.json`) or prompt stores (`system_prompt.txt`, `prompt_context.json`, `chat_history.jsonl`, Gemini `logs.json`, Grok `tool_definitions.json`). Recent log lines are tool names and redacted commands, capped the same way as the Codex feed. Token fields are counts. Cached input is not shown as spend, and no price is computed.

## Develop

```bash
cargo test --workspace          # Rust 1.85+. CI also runs this on macOS and Windows
cd app && npm ci && npm run gen:types
```

Regenerate committed artifacts after a wire change:

```bash
UPDATE_SCHEMA=1 cargo test -p codex-live-types
UPDATE_SAMPLES=1 cargo test -p codex-live-server --test fixtures
```

Run the popup against a local server or the mock:

```bash
cargo run -p codex-live-server
cd app && npm run tauri dev
node app/scripts/mock-server.mjs --demo
```

`GET /health`, `GET /summary`, and `GET /events` are the whole API. `?delta=true` sends a full summary, then small deltas. Schema version is 5 (`crates/codex-live-types/schema.json`). Each agent carries `plain_activity`, `steps`, `attention`, and `status`, including sub-agents. `tokens.new_tokens` is this run's uncached input plus output; cached input is not included. Those lines are filled by a rule table in the server, never by a model call. An empty field is omitted on the LCD.

Provider fixtures live in `fixtures/claude`, `fixtures/gemini`, and `fixtures/grok`. They are redacted. `scripts/secret_scan.py` rejects prompts and secrets in the tree.
