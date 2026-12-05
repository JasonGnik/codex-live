# Offline

When the server does not answer, the popup says so. It shows the URL it tried, the error, Retry, and Settings. It does not show an empty playground.

## Sub-features

- `offline-screen` shows CAN'T REACH SERVER, the server URL, `HTTP 503`, Retry, Settings, and the error sprite.
- `offline-retry` keeps the error while the server is down, then replaces it with the playground after Retry and the server answers.

## How to get to it (user POV)

- Open the popup while the configured server is refusing the feed.
- Choose SETTINGS to see the same URL in the list, then return.
- Choose RETRY NOW once the server is back.

## Driving it with verify-codex-live

Preconditions:

- `node .cursor/skills/verify-codex-live/verify.mjs launch --server mock --sample down`
- `node .cursor/skills/verify-codex-live/verify.mjs doctor` reports HTTP 503 and bridge status `offline`.

- **Screen.** Run `node .cursor/skills/verify-codex-live/verify.mjs drive offline`. The heading reads CAN'T REACH SERVER, `.url` is the launched server, the error reads `HTTP 503`, and both Retry and Settings are visible. Settings opens with that URL in the list. Escape returns to the error. Evidence gains `offline.png` and `offline.txt`.
- **Retry.** Choose RETRY NOW while the server is still down. The error remains. The drive then starts the demo server on the same URL and chooses RETRY NOW again. The badge reads LIVE and a playground cell is visible. Evidence gains `offline-recovered.png`.

## Gotchas

- The down server returns 503 on every route, including `/health` and `/events`. The error text is `HTTP 503`, which is the status the popup reports for a non-2xx stream.
- A connection refused by a closed port uses the client's own message. This drive uses 503 so the sentence is stable.
- CONNECTING is the screen before the first byte. This check starts from a finished 503, so it does not claim to have caught CONNECTING.
- Retry recovery replaces the down process with `mock-server.mjs --demo` on the same port. Cleanup still stops that process, because launch's pid record is updated.
