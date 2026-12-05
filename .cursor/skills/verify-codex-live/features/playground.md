# Playground

The playground is the popup's first screen: one cell per bot, a pixel character for what that bot is doing, sub-agents under the lead, and the weekly limit above the cells.

## Sub-features

- `playground-states` shows working, thinking, and idle leads. Done and error leads stay off this screen.
- `playground-sprites` draws working, thinking, idle, and done (a finished sub-agent) as 12×12 sprites.
- `playground-subs` puts sub-agent nicknames, and a token count, under the minis.
- `playground-limit` shows the weekly percent, an America/Chicago reset time, and a countdown.
- `playground-live` changes the footer when the next `/events` summary arrives, and the badge stays LIVE.

## How to get to it (user POV)

- Open the popup. On macOS that is the menu-bar icon. On other systems it is the app window.
- This drive opens the webview URL printed by `doctor`.

## Driving it with verify-codex-live

Preconditions:

- `node .cursor/skills/verify-codex-live/verify.mjs launch --server mock --sample demo`
- `node .cursor/skills/verify-codex-live/verify.mjs doctor` reports bridge status `live`.
- The demo cast includes every state and the nicknames explorer, worker-1, and worker-2.

- **States and sprites.** Run `node .cursor/skills/verify-codex-live/verify.mjs drive playground`. The screen shows the tags WORKING, THINKING, and IDLE, and no DONE or ERROR lead tag. Every `svg.spr` has `viewBox` `0 0 12 12`. The classes on screen are `st-working`, `st-thinking`, `st-idle`, and `st-done`. `st-error` is not on this screen.
- **Sub-agents.** The same drive finds explorer, worker-1, and worker-2 in `.sublab`, matching nicknames in `GET /summary`. The count under each name has no `$`.
- **Weekly limit.** The limit row shows `WEEKLY LIMIT` plus the rounded percent from the summary, the reset formatted in America/Chicago with a `CT` suffix, and a countdown that matches the reset epoch. The lit segments are 40 times that percent.
- **Live update.** The footer text changes without a reload, the badge still reads LIVE, and the evidence gains `playground.png` and `playground.txt`.

## Gotchas

- Done and error leads are older than the active window in the demo, so they appear after SHOW RECENT. That toggle is `active-recent`, not this drive.
- `samples/summary.fixtures.json` is every agent `done`. Driving the playground against it does not cover the states. The drive SKIP lines say to launch `--sample demo`.
- The footer clock is the observable that a new summary arrived. Wait for the text to change. Do not sleep a fixed three seconds and assume the demo ticked.
- The Linux drive renders the Vite webview. The macOS tray, the missing Dock icon, and hide-on-blur are a different entry point and this map does not cover them.
