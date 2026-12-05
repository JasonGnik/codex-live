# codex-live

Live view of Codex (later Grok Build and Claude Code) agent sessions, sub-agents and token
usage. `crates/` is the read-only JSON/SSE backend. `app/` is the Mac menu-bar popup: a
pixel-character playground that consumes that feed.

```
crates/
  codex-live-types/    shared serde types + generated schema.json (reuse from Rust UIs; or codegen from the schema)
  codex-live-server/   axum + rusqlite(bundled) server: /health, /summary, /events
app/                   Tauri v2 menu-bar popup (macOS tray; plain window elsewhere)
fixtures/              sanitized Codex DB + 3 rollouts (used by tests)
samples/               committed /summary output generated from the fixtures
scripts/secret_scan.py CI scan: no secrets, emails, auth.json keys or prompt text in committed data
```

## Popup app

Tauri v2, vanilla TypeScript. On macOS it is a menu-bar app: tray icon, no Dock icon, the window
drops under the tray and hides when it loses focus. Windows and Linux get a normal window from the
same code. The webview never calls the server. Rust opens `GET /events?delta=true`, folds each
delta into a `Summary`, and sends the UI a snapshot. Sprites and state animations come from Design
Studio's `sprites.json` and keyframes, committed under `app/src/`.

```bash
cd app
npm ci
npm run tauri dev          # needs a running server; see below
node scripts/mock-server.mjs --demo     # sample cast on 127.0.0.1:8787, no real sessions
node scripts/mock-server.mjs --file ../../samples/summary.fixtures-live.json
```

Regenerate the TypeScript wire types after a schema change:

```bash
cd app && npm run gen:types    # reads crates/codex-live-types/schema.json
```

### Server list

The app stores a JSON config (`servers`: absolute `http`/`https` URLs, first one is streamed) in
the OS config dir: `~/Library/Application Support/dev.jasongnik.codexlive/config.json` on macOS.
The default is `https://codex-live-box.tail380a71.ts.net`. Edit it from the gear icon. If that
host is unreachable the window says so and shows the URL and the error; it keeps retrying.

### Install the Mac build

GitHub Actions (`.github/workflows/macos-app.yml`) builds an unsigned Apple Silicon `.app` and
`.dmg` on `macos-latest` and uploads them as artifacts, on pull requests and on tags. Download the
artifact, open the dmg, and copy `Codex Live.app` out.

macOS blocks an unsigned app downloaded from the internet. Either right-click the app, choose
**Open**, then **Open** again, or clear the quarantine flag:

```bash
xattr -dr com.apple.quarantine "/Applications/Codex Live.app"
```

The CI bundle is ad-hoc signed (`signingIdentity: "-"`), which is still not a Developer ID
signature. Expect the same Gatekeeper prompt.

## Build and run

Requires Rust 1.85 or newer (`rust-version` in `Cargo.toml`; CI builds and tests on 1.85 and
on the latest stable).

```bash
cargo build --release
./target/release/codex-live-server            # binds 127.0.0.1:8787
curl -s localhost:8787/health
curl -s localhost:8787/summary | jq .
curl -N localhost:8787/events                 # SSE: full `summary`, then only on change
curl -N 'localhost:8787/events?delta=true'    # SSE: full `summary`, then small `delta`s
```

Run against the committed fixtures (pinned clock for reproducible output):

```bash
DB_PATH=fixtures/state_fixture.sqlite SESSIONS_DIR=fixtures/sessions NOW_MS=1796421000000 \
  cargo run -p codex-live-server -- --once > /tmp/summary.json
```

### Configuration (env var or `--flag`)

| Env | Default | Notes |
|---|---|---|
| `CODEX_HOME` | `/home/box/.codex` | |
| `WORKSPACE` | `/workspace` | bot names come from the first folder below this |
| `RUNS_DIR` | `/workspace/playbooks/software-factory/runs` | only `<project>/<task>/pid` files are read |
| `BIND` | `127.0.0.1:8787` | keep it on loopback |
| `DB_PATH` | `$CODEX_HOME/state_5.sqlite` | |
| `SESSIONS_DIR` | `$CODEX_HOME/sessions` | used when a DB `rollout_path` doesn't exist as-is |
| `PROC_ROOT` | `/proc` | |
| `WINDOW_HOURS` | `24` | agents active within the window (live ones are always included) |
| `RECENT_SECS` | `600` | not-live agents active within this are `liveness: recent` |
| `IDLE_SECS` | `120` | live agents quiet longer than this are `state: idle` |
| `SUBAGENT_LIVE_SECS` | `120` | sub-agent of a live parent is live if its rollout changed within this |
| `EVENTS_INTERVAL_MS` | `2000` | SSE change-poll period |
| `EVENTS_KEEPALIVE_SECS` | `15` | SSE keepalive comment period while nothing changes |
| `NOW_MS` | unset | pin the clock (tests and samples) |

`/summary` and `/events` accept `?window_hours=&recent_secs=&idle_secs=` to override per request.

### Keep it running

nohup:

```bash
nohup ./target/release/codex-live-server >> ~/.codex-live.log 2>&1 &
```

systemd `--user` (`~/.config/systemd/user/codex-live.service`):

```ini
[Unit]
Description=codex-live read-only session feed

[Service]
ExecStart=%h/codex-live/target/release/codex-live-server
Environment=CODEX_HOME=%h/.codex
Environment=BIND=127.0.0.1:8787
Restart=on-failure

[Install]
WantedBy=default.target
```

```bash
systemctl --user daemon-reload && systemctl --user enable --now codex-live
loginctl enable-linger "$USER"   # keep running after logout
```

### Reaching it from the Mac (private only)

The feed includes working directories, branch names and short activity lines. **Never put it
on a public URL.** Keep `BIND=127.0.0.1` and use a private tunnel:

- **Tailscale (free personal plan):** install on both machines, then on the box run
  `tailscale serve --bg 8787`. This exposes the server only inside your tailnet, at
  `https://<box>.<tailnet>.ts.net`. Do not use `tailscale funnel`, which makes it public.
- **Cloudflare Tunnel (free):** `cloudflared tunnel` to a hostname protected by a Cloudflare
  Access policy that allows only your identity. For ad-hoc use, run
  `ssh -L 8787:127.0.0.1:8787 box` from the Mac instead. Don't use unauthenticated `trycloudflare.com`
  quick tunnels, which are public.

## API

- `GET /health` returns `{ok, db_readable, sessions_dir, process_scan, now_ms, version}`.
- `GET /summary` returns a `Summary` (see `crates/codex-live-types/schema.json` and
  `samples/summary.fixtures*.json`).
- `GET /events` is Server-Sent Events. It sends `event: summary` with the same JSON right away.
  After that it polls every `EVENTS_INTERVAL_MS` and only sends when the content changed. The
  check hashes the summary minus `updated_at`, plus each agent. While nothing changes, it sends a
  `: keepalive` comment every `EVENTS_KEEPALIVE_SECS`.
  - Default: each change re-sends the full `summary`.
  - `?delta=true`: the first event is a full `summary`. Later events are `event: delta`
    (`SummaryDelta`), which carries all the small global fields plus `upserted` (new or changed
    agents, full objects) and `removed` (agent ids). To apply one, replace the globals, upsert by
    `id`, drop the removed ids, then sort by `last_activity_ms` desc. A reconnect always starts
    with a full `summary`.

The global fields are `weekly_limit_percent`, `weekly_reset_at {epoch, iso}`, `updated_at`,
`rate_limits` (weekly = the window with `window_minutes == 10080`, whatever its
primary/secondary label; five_hour = `300`), `counts`, `bots`, `processes` (pid, cwd and elapsed
only, never the command line), `agents` and `sources`.

Each agent has these fields: `id, parent_id, provider, bot, nickname, state, current_activity, recent_log[{ts,kind,text}]
(≤20, newest last), tokens{cached_input, uncached_input, output, reasoning, total, context_window,
last_turn_input, source}, model, started_at, ended_at` and also `liveness, pid, cwd, worktree,
reasoning_effort, git_branch, agent_path, depth, children, last_activity_at`.

Tokens are counts only. There are no prices. `cached_input` is listed separately because cached
input is not billed as fresh spend. `uncached_input = input_tokens - cached_input_tokens`.
`reasoning` is a subset of `output`.

### Agent state rules

All of this lives in one function, `state::derive_state`, which has table tests. The inputs are `live`, the
last state-relevant rollout event, and seconds since the last activity. The first matching rule wins:

1. not live, and the last event is an error or an aborted turn: `error`
2. not live: `done`
3. live, and the last event is an error: `error`
4. live, and a tool call or command was issued with no result yet: `working` (long builds stay working)
5. live, and quiet for more than `IDLE_SECS` (120): `idle`
6. live, and the last event is task complete or turn aborted: `idle` (waiting for the next turn)
7. live, anything else (reasoning, turn started, model call finished, tool output just returned, assistant message): `thinking`

`live` means one of:

- the thread id appears in an open fd of a running `codex exec` process (its rollout
  file or `thread-writer-locks/<id>.lock`);
- it is a sub-agent whose parent is live and whose rollout mtime is within `SUBAGENT_LIVE_SECS`;
- an alive factory `pid` file's process has the same cwd. Then the newest top-level thread for that cwd is
  live, as long as it was active within `RECENT_SECS`.

Off Linux, or with no readable `/proc`, the process scan is reported as unavailable and an agent
counts as live if it was active within `SUBAGENT_LIVE_SECS`. `liveness` is the spec's coarse
`live | recent | inactive` bucket, separate from `state`.

## Privacy and read-only guarantees

- The DB is opened with `SQLITE_OPEN_READ_ONLY` (`file:…?mode=ro`, not `immutable`, so WAL
  data is visible) and a 2 s busy timeout. If that fails, the server copies
  db + `-wal` + `-shm` to a temp dir and reads the copy. Queries use explicit column lists;
  `title, first_user_message, preview, name, creator_user_id, creator_account_id` are never
  selected (there is a unit test for this).
- Only `rollout-*.jsonl` files are opened, and only the last 256 KB of each. `auth.json`, and the
  prompt, last, log and events files in runs dirs, are never opened. In runs dirs only files named
  `pid` are read, at most 32 bytes each.
- `recent_log` and `current_activity` never contain user, system or developer messages,
  instructions, reasoning text or tool output. Tool calls show the tool name plus the command or path
  arguments only. Free-text arguments like `prompt` and `message` are dropped, so sub-agent prompts
  don't leak. Assistant messages are cut to their first 80 chars. Everything is redacted
  before truncation: `sk-…`, `ghp_…`/`github_pat_…`, `Bearer …`, `*_KEY=…`, `*_TOKEN=…`,
  `*_SECRET=…`, `password=…`, `--token …`, emails, AWS and Slack keys (see `redact.rs` tests).
- CI runs `scripts/secret_scan.py` on fixtures, samples, the schema and this README. It checks for
  keys, emails, auth.json fields, prompt-bearing rollout types, non-empty prompt columns and
  leftover SQLite free pages. It also runs a self-test with planted secrets.

## Adding providers

`crates/codex-live-server/src/source/mod.rs` defines the single seam:

```rust
pub trait SessionSource: Send + Sync {
    fn provider(&self) -> Provider;
    fn snapshot(&self, req: &SnapshotRequest) -> SourceSnapshot; // agents, rate limits, processes, status
    fn health(&self) -> SourceHealth;
}
```

Only `CodexSource` (`source/codex.rs`) exists today. To add another provider: add a `Provider` variant in
`codex-live-types`, add `source/<provider>.rs`, and push it into the `sources` vec in `main.rs`.
Reuse `redact::clean` and `state::derive_state` by mapping the provider's events onto
`state::LastEvent`.

- **Claude Code** keeps JSONL transcripts under `~/.claude/projects/<project>/<session>.jsonl`.
  It would need its own tail parser with the same whitelist and redaction rules.
- **Grok Build:** storage format TBD.

## Development

```bash
cargo fmt --all --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
python3 scripts/secret_scan.py --selftest && python3 scripts/secret_scan.py
UPDATE_SCHEMA=1 cargo test -p codex-live-types    # regenerate schema.json
UPDATE_SAMPLES=1 cargo test -p codex-live-server  # regenerate samples/ from fixtures
```

## Verify

The project-local skill `.cursor/skills/verify-codex-live/` drives the feed and the popup the way a person would: start a server, request `/health`, `/summary`, and `/events`, and open the popup. The feature map in `.cursor/skills/verify-codex-live/features/` lists every user-visible behavior and the check that covers it.

From the repo root:

```bash
node .cursor/skills/verify-codex-live/verify.mjs run
```

That launches the real server against `samples/` (quiet fixtures, then the live-process sample) and `app/scripts/mock-server.mjs` (the demo cast, then a server that returns 503). It writes screenshots and logs under `artifacts/verify-codex-live/`. A skip is not a pass: the run fails if any check id never passed.

One feature at a time:

```bash
node .cursor/skills/verify-codex-live/verify.mjs launch --server mock --sample demo
node .cursor/skills/verify-codex-live/verify.mjs doctor
node .cursor/skills/verify-codex-live/verify.mjs drive playground
node .cursor/skills/verify-codex-live/verify.mjs cleanup
```

`launch` accepts `--server mock|binary` and `--sample demo|down|fixtures|fixtures-live`. `map` checks the feature files against the script without starting the app. The skill's own notes are in `.cursor/skills/verify-codex-live/SKILL.md`. On Linux the popup is the Vite webview plus a loopback stand-in for the Tauri feed subscription. The menu-bar tray itself is not part of this drive.
