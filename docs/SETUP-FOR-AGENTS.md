# Set up Grokagatchi

You are an agent setting up Grokagatchi on the computer where this person's coding agents already run. Do the steps below yourself. Ask the human only for the one Tailscale login. When you finish, send them the messages in [What to send the human](#what-to-send-the-human).

The server is `codex-live-server`. It is read-only. It binds `127.0.0.1:8787` and never writes a session. The desktop app is Grokagatchi. It runs on the human's own Mac, Windows, or Linux machine and talks to this server over the tailnet.

## Hard rules

- Stay on the tailnet. Do not run Tailscale Funnel. Do not bind `0.0.0.0`. Do not open a public port, a firewall rule, or an SSH reverse tunnel to the internet.
- Do not pass `--no-tunnel`. That flag is only for the automated smoke test. A setup is finished when `scripts/status.sh` prints `tunnel=online` and a `tailnet_url`.
- Do not run `codex login`. Do not log in to Claude, Gemini, or Grok. The sessions are already on disk.
- Do not read or print credential files or auth material. That includes `auth.json`, `.credentials.json`, `oauth_creds.json`, `settings.json`, `.claude.json`, `google_accounts.json`, anything under `~/.codex` whose name looks like a secret, and `~/.grokagatchi/tailscale/tailscaled.state`. Do not cat log files from `~/.grokagatchi/log`.
- Do not ask the human for a Tailscale auth key. The login URL is the one-time step.
- Root is not required. Do not use sudo. systemd is not required.

## Steps

1. Confirm you are on the Linux computer where the agents run. `curl`, `python3`, and `tar` need to be on `PATH`. Rust is not required when a release binary exists.
2. Clone the repo if you are not already in it:

```bash
git clone https://github.com/JasonGnik/grokagatchi.git
cd grokagatchi
```

3. Install and start the server, userspace tailscaled, tailnet serve, and the watchdog:

```bash
bash scripts/install-server.sh
```

The script is safe to run again. A second run does not restart a healthy server.

4. Read stdout. It is the status. stderr is progress and is not what you send the human.

```
health=ok
server_pid=...
watchdog_pid=...
tailscaled_pid=...
bind=127.0.0.1:8787
tunnel=needs_login
RELAY_TO_HUMAN login_url https://login.tailscale.com/a/...
```

or, when this machine was already logged in:

```
tunnel=online
RELAY_TO_HUMAN tailnet_url https://<host>.<tailnet>.ts.net
```

5. If you got a `login_url`, send it to the human and wait. They open it once in a browser. Then run:

```bash
bash scripts/status.sh
```

Repeat until `tunnel=online` and a `tailnet_url` line is present. Give the human a minute after they say they finished. The watchdog applies serve within about 15 seconds of the node coming online. If `tunnel=online` and there is still no `tailnet_url`, run `bash scripts/install-server.sh` once more and read stdout again.

6. Send the human the tailnet URL, the app download, and the unsigned-app note. The app URL is not printed by the script. It is in the next section. You always send it.

Useful flags, all optional:

| Flag | Meaning |
| --- | --- |
| `--hostname NAME` | Tailnet machine name. Default `grokagatchi`. |
| `--bind 127.0.0.1:PORT` | Loopback port. Anything except `127.0.0.1` is refused. |
| `--state-dir DIR` | State directory. Default `~/.grokagatchi`. |
| `--version vX.Y.Z` | Download that tag instead of the latest release. |

`scripts/status.sh` only reads. `scripts/uninstall.sh` stops the processes and deletes `~/.grokagatchi`. It does not delete `~/.codex` or the repo. Running uninstall twice is fine.

## What to send the human

Send only these, in this order, and only the ones that apply.

1. If stdout has `RELAY_TO_HUMAN login_url`, send: `Open this once to connect the private tunnel: <url>`
2. When you have `RELAY_TO_HUMAN tailnet_url`, send: `Paste this server URL into Grokagatchi: <url>`
3. Always send: `Download the app from https://github.com/JasonGnik/grokagatchi/releases/latest (macOS .dmg, Windows .msi or .exe, Linux .AppImage or .deb).`
4. If they use a Mac, always send: `macOS will refuse an unsigned app from the internet until you right-click it, choose Open, then Open again, or run: xattr -dr com.apple.quarantine "/Applications/Grokagatchi.app"`

Do not send the loopback URL as the server to paste into the app. The app is on another computer. The tailnet URL is the one that works from there.

On the Settings page of the app, the server list is one URL per line. Paste the `https://...ts.net` URL there.

## Verify

From the repo:

```bash
bash scripts/status.sh
curl -fsS http://127.0.0.1:8787/health
```

`health=ok` and a JSON body with `"ok":true` means the server is up. `tunnel=online` plus a `tailnet_url` means the desktop app can use it. `tunnel=needs_login` means you are still waiting on the human.

State lives in `~/.grokagatchi`:

| Path | What it is |
| --- | --- |
| `bin/codex-live-server` | The server binary |
| `bin/tailscale`, `bin/tailscaled` | Official static Tailscale binaries |
| `env` | Bind, paths, hostname. Not a secret file. |
| `run/*.pid` | Server, tailscaled, watchdog |
| `tailscale/` | Tailscale state. Do not read it. |

The server is started with `CODEX_HOME=$HOME/.codex`, `WORKSPACE=/workspace`, and `BIND=127.0.0.1:8787`. A missing provider directory is normal. It is not a failed setup.

## After the box is replaced

Run `bash scripts/install-server.sh` again.

- If the home directory survived, Tailscale state is still there. A logged-in node comes back without a new login URL, and the script does not restart a server that is already healthy.
- If the home directory is new, the script installs everything again and prints a new login URL. Send that to the human. One login is still the only thing they do.

## Troubleshooting

### Offline after sleep

The machine going to sleep drops the Tailscale control connection. The watchdog checks every 15 seconds. If `Self.Online` is false twice in a row, and the node is not waiting for login, it restarts tailscaled. Wait about half a minute, then run `bash scripts/status.sh`. If `tunnel` is still `offline` or `down`, run `bash scripts/install-server.sh` again. Do not switch to Funnel or a public port.

### Schema mismatch

The app shows `server speaks schema vN, this app expects vM` when the server and the app are from different builds. The current schema is 5. Download the app and use a server binary from the same GitHub release. `bash scripts/install-server.sh --update` fetches the latest server asset. Do not edit the feed to paper over the mismatch.

### Port in use

If something else is already bound to `127.0.0.1:8787`, the script stops and says so. It does not kill that process. Re-run with a different loopback port:

```bash
bash scripts/install-server.sh --bind 127.0.0.1:8799
```

The address has to stay on `127.0.0.1`. The tailnet hostname stays the same. Serve is updated to the new port.

### No release binary

If no `v*` tag has been published yet, the script builds with `cargo` (Rust 1.85 or newer) instead of downloading. Publishing binaries is a tag push, described in the repo README's release section. Do not invent a tag yourself unless the human asked you to publish a release.

## How the script decides

OS and CPU detection is only in `scripts/platform.sh`. The release asset name is `codex-live-server-<rust-target>`, for example `codex-live-server-x86_64-unknown-linux-gnu` and `codex-live-server-aarch64-unknown-linux-gnu`.

Tailscale is the official static tarball from `pkgs.tailscale.com`, run as the current user:

```bash
tailscaled --tun=userspace-networking --state=... --socket=... --statedir=...
tailscale up --hostname=<name>
tailscale serve --bg http://127.0.0.1:8787
```

`tailscale up` runs only when the node is not already logged in. An existing login URL is printed again and not replaced. `serve --bg` runs only when serve is not already pointed at this port.
