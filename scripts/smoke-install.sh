#!/usr/bin/env bash
# Proof for install-server.sh. Serves a prebuilt binary on a loopback URL,
# runs the installer with --no-tunnel as an unprivileged user would, checks
# /health, checks that a second run does not restart anything, refuses a
# public bind, and checks uninstall twice.
#
#   GROKAGATCHI_PREBUILT=/path/to/codex-live-server bash scripts/smoke-install.sh
#
# The script uses a fresh HOME under /tmp. It does not log in to Tailscale.
set -euo pipefail

ROOT=$(cd "$(dirname "$0")/.." && pwd)
PREBUILT=${GROKAGATCHI_PREBUILT:?set GROKAGATCHI_PREBUILT to a codex-live-server binary}
[[ -f $PREBUILT ]] || {
  printf 'smoke: missing binary %s\n' "$PREBUILT" >&2
  exit 1
}

# shellcheck disable=SC1091
source "$ROOT/scripts/platform.sh"
detect_platform

# Login name and tailnet name only. Keys in the same document must not come out.
identity_json='{"BackendState":"Running","AuthURL":"https://login.tailscale.com/a/example","Self":{"Online":true,"DNSName":"grokagatchi.tail1234.ts.net.","UserID":7,"PublicKey":"nodekey:do-not-print","TailscaleIPs":["100.64.0.1"]},"User":{"7":{"LoginName":"ada@example.com","DisplayName":"Ada Lovelace"}},"CurrentTailnet":{"Name":"example.com"}}'
identity=$(printf '%s' "$identity_json" | bash -c 'source "$1"; parse_tailscale_status' _ "$ROOT/scripts/runtime.sh")
nth() { printf '%s\n' "$1" | sed -n "$2p"; }
[[ "$(nth "$identity" 1)" == "Running" ]]
[[ "$(nth "$identity" 2)" == "true" ]]
[[ "$(nth "$identity" 3)" == "grokagatchi.tail1234.ts.net" ]]
[[ "$(nth "$identity" 4)" == "https://login.tailscale.com/a/example" ]]
[[ "$(nth "$identity" 5)" == "ada@example.com" ]]
[[ "$(nth "$identity" 6)" == "example.com" ]]
if printf '%s\n' "$identity" | grep -E -q 'nodekey|do-not-print|100\.64\.0\.1|Lovelace|PublicKey'; then
  printf 'smoke: tailscale status leaked a field other than the login name\n' >&2
  exit 1
fi
dropped_json='{"BackendState":"NeedsLogin","AuthURL":"https://evil.example/a/x","Self":{"Online":false,"DNSName":"not-a-tailnet","UserID":1},"User":{"1":{"LoginName":"tskey-auth-abc"}},"CurrentTailnet":{"Name":"ok.example"}}'
dropped=$(printf '%s' "$dropped_json" | bash -c 'source "$1"; parse_tailscale_status' _ "$ROOT/scripts/runtime.sh")
[[ "$(nth "$dropped" 1)" == "NeedsLogin" ]]
[[ "$(nth "$dropped" 2)" == "false" ]]
[[ -z "$(nth "$dropped" 3)" ]]
[[ -z "$(nth "$dropped" 4)" ]]
[[ -z "$(nth "$dropped" 5)" ]]
[[ "$(nth "$dropped" 6)" == "ok.example" ]]

HOME=$(mktemp -d)
export HOME
export PATH="/usr/bin:/bin:${PATH}"

release_port=$(python3 -c 'import socket; s=socket.socket(); s.bind(("127.0.0.1", 0)); print(s.getsockname()[1]); s.close()')
server_port=$(python3 -c 'import socket; s=socket.socket(); s.bind(("127.0.0.1", 0)); print(s.getsockname()[1]); s.close()')
export GROK_ASSET
export GROKAGATCHI_PREBUILT="$PREBUILT"
export SMOKE_RELEASE_PORT=$release_port

cat > "${HOME}/release.py" <<'PY'
import os
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

asset = os.environ["GROK_ASSET"]
port = int(os.environ["SMOKE_RELEASE_PORT"])
blob = open(os.environ["GROKAGATCHI_PREBUILT"], "rb").read()

class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        name = self.path.split("?", 1)[0].rsplit("/", 1)[-1]
        if name == asset:
            self.send_response(200)
            self.send_header("Content-Length", str(len(blob)))
            self.end_headers()
            self.wfile.write(blob)
        else:
            self.send_response(404)
            self.end_headers()

    def log_message(self, fmt, *args):
        return

ThreadingHTTPServer(("127.0.0.1", port), Handler).serve_forever()
PY
python3 "${HOME}/release.py" &
release_pid=$!
cleanup() {
  local code=$?
  if [[ $code -ne 0 ]]; then
    printf 'smoke: failed, output kept in %s\n' "$HOME" >&2
    bash "$ROOT/scripts/uninstall.sh" >/dev/null 2>&1 || true
  fi
  kill "$release_pid" 2>/dev/null || true
}
trap cleanup EXIT

ready=0
for ((i = 0; i < 50; i++)); do
  if curl -fsS "http://127.0.0.1:${release_port}/${GROK_ASSET}" -o /dev/null 2>/dev/null; then
    ready=1
    break
  fi
  sleep 0.1
done
[[ $ready -eq 1 ]] || {
  printf 'smoke: fake release server did not start\n' >&2
  exit 1
}

install=(bash "$ROOT/scripts/install-server.sh" --no-tunnel --bind "127.0.0.1:${server_port}" --release-base "http://127.0.0.1:${release_port}")

mkdir -p "${HOME}/.codex"
printf 'keep\n' > "${HOME}/.codex/keep"

"${install[@]}" >"${HOME}/first.out" 2>"${HOME}/first.err"
grep -q 'health=ok' "${HOME}/first.out"
grep -q 'tunnel=skipped' "${HOME}/first.out"
if grep -q 'RELAY_TO_HUMAN' "${HOME}/first.out"; then
  printf 'smoke: --no-tunnel printed a relay line\n' >&2
  cat "${HOME}/first.out" >&2
  exit 1
fi
grep -q 'installed release binary' "${HOME}/first.err"
if grep -q 'building with cargo' "${HOME}/first.err"; then
  printf 'smoke: download fell through to cargo\n' >&2
  exit 1
fi

state="${HOME}/.grokagatchi"
curl -fsS "http://127.0.0.1:${server_port}/health" | grep -q '"ok":true'
pid1=$(tr -cd '0-9' < "${state}/run/server.pid")
wd1=$(tr -cd '0-9' < "${state}/run/watchdog.pid")
kill -0 "$pid1"
kill -0 "$wd1"
tr '\0' ' ' < "/proc/${pid1}/cmdline" | grep -q 'codex-live-server'
tr '\0' ' ' < "/proc/${wd1}/cmdline" | grep -q 'watchdog.sh'

start_of() {
  local stat
  stat=$(cat "/proc/$1/stat")
  stat=${stat#*) }
  awk '{print $20}' <<<"$stat"
}
start1=$(start_of "$pid1")
wd_start1=$(start_of "$wd1")
mtime1=$(stat -c %Y "${state}/bin/codex-live-server${GROK_BIN_EXT}")
sum_pre=$(sha256sum "$PREBUILT" | awk '{print $1}')
sum_got=$(sha256sum "${state}/bin/codex-live-server${GROK_BIN_EXT}" | awk '{print $1}')
[[ $sum_pre == "$sum_got" ]]

"${install[@]}" >"${HOME}/second.out" 2>"${HOME}/second.err"
pid2=$(tr -cd '0-9' < "${state}/run/server.pid")
wd2=$(tr -cd '0-9' < "${state}/run/watchdog.pid")
[[ $pid1 == "$pid2" ]]
[[ $wd1 == "$wd2" ]]
[[ $start1 == "$(start_of "$pid2")" ]]
[[ $wd_start1 == "$(start_of "$wd2")" ]]
[[ $mtime1 == "$(stat -c %Y "${state}/bin/codex-live-server${GROK_BIN_EXT}")" ]]
grep -q 'server binary already installed' "${HOME}/second.err"
grep -q 'server already healthy' "${HOME}/second.err"
grep -q 'watchdog already running' "${HOME}/second.err"
if grep -q 'downloading ' "${HOME}/second.err"; then
  printf 'smoke: rerun downloaded again\n' >&2
  exit 1
fi
if grep -q 'starting server' "${HOME}/second.err"; then
  printf 'smoke: rerun started the server again\n' >&2
  exit 1
fi
if grep -q 'starting watchdog' "${HOME}/second.err"; then
  printf 'smoke: rerun started the watchdog again\n' >&2
  exit 1
fi
curl -fsS "http://127.0.0.1:${server_port}/health" | grep -q '"ok":true'

bash "$ROOT/scripts/status.sh" >"${HOME}/status.out"
grep -q 'health=ok' "${HOME}/status.out"
grep -q 'tunnel=skipped' "${HOME}/status.out"
grep -q "server_pid=${pid1}" "${HOME}/status.out"
if grep -q '^account=' "${HOME}/status.out"; then
  printf 'smoke: --no-tunnel printed an account\n' >&2
  exit 1
fi

set +e
bash "$ROOT/scripts/install-server.sh" --no-tunnel --bind "0.0.0.0:${server_port}" >"${HOME}/bad.out" 2>"${HOME}/bad.err"
code=$?
set -e
[[ $code -ne 0 ]]
grep -q 'refusing bind' "${HOME}/bad.err"
[[ $pid1 == "$(tr -cd '0-9' < "${state}/run/server.pid")" ]]
curl -fsS "http://127.0.0.1:${server_port}/health" | grep -q '"ok":true'

bash "$ROOT/scripts/uninstall.sh"
[[ ! -d $state ]]
[[ -f ${HOME}/.codex/keep ]]
bash "$ROOT/scripts/uninstall.sh"
if curl -fsS --max-time 2 "http://127.0.0.1:${server_port}/health" >/dev/null 2>&1; then
  printf 'smoke: server still answering after uninstall\n' >&2
  exit 1
fi

printf 'smoke: health ok, rerun was a no-op, public bind refused\n'
rm -rf "$HOME"
