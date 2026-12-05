# Active agents

The playground shows bots that are working right now. A bot with no active agent is absent, including one that is only sleeping or done. An agent is active when its process is alive, or its session was updated within 120 seconds, or it is a sub-agent of an active parent. SHOW RECENT, off by default, asks for the last 24 hours. The footer counts the agents on screen. The weekly limit stays in the header. When nothing is active, the playground scene says "No bots working right now".

## Sub-features

- `active-only` shows the live Career Agent tree and hides stale bots such as Redwood RAG.
- `active-empty` shows the playground scene and "No bots working right now" when every agent is stale, and keeps the weekly limit.
- `active-recent` starts with Music Makers hidden, and SHOW RECENT brings back the last 24 hours, including done and error leads.

## How to get to it (user POV)

- Open the popup. The cells are the bots working right now.
- The footer has SHOW RECENT. It is off until you press it.
- Press it again to return to the active bots.
- When no bot is working, the floor of the playground is there and the line reads "No bots working right now". The weekly limit row is still above it.

## Driving it with verify-codex-live

Preconditions:

- `active-only` needs `node .cursor/skills/verify-codex-live/verify.mjs launch --server binary --sample fixtures-live`.
- `active-empty` needs `node .cursor/skills/verify-codex-live/verify.mjs launch --server binary --sample stale`. That sample is the Codex fixtures with the clock moved forward one hour and no live process.
- `active-recent` needs `node .cursor/skills/verify-codex-live/verify.mjs launch --server mock --sample demo`.
- `node .cursor/skills/verify-codex-live/verify.mjs doctor` reports bridge status `live`.

- **Active only.** Run `node .cursor/skills/verify-codex-live/verify.mjs drive active` on `fixtures-live`. `GET /summary` includes Redwood RAG. `GET /summary?active=true` keeps Career Agent and its sub-agents, drops Redwood RAG, and keeps the same weekly percent. The popup has one `CAREER AGENT` cell, no `REDWOOD`, a `WEEKLY LIMIT` row, and a footer count of the active agents. Evidence gains `active.png`.
- **Empty.** Run the same drive on `stale`. `GET /summary` still has agents. `GET /summary?active=true` has none and still has a weekly percent. The popup shows "No bots working right now", `WEEKLY LIMIT`, `0 AGENTS`, and no bot name. Evidence gains `empty.png`.
- **Show recent.** Run the same drive on `demo`. Music Makers and SMB Outreach are absent, and SHOW RECENT is not pressed. Click SHOW RECENT. Music Makers appears, with DONE and ERROR tags. Click it again and Music Makers leaves. Evidence gains `recent.png`.

## Gotchas

- `GET /summary` without `active=true` is the full window. The popup and the bridge request `active=true` until SHOW RECENT is on. Comparing the popup to an unfiltered summary will show bots the screen is supposed to hide.
- A done sub-agent of a live parent stays on the default screen. A done lead whose process is gone and whose session is older than 120 seconds does not.
- `stale` moves `NOW_MS` forward by one hour. Do not compare that server to `samples/summary.fixtures.json`.
