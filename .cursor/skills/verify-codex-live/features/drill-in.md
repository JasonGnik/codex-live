# Drill-in

Drill-in is the screen behind one character: what it is doing, and the token split for that session. The log is not a page. The message line stays on the summary. B back leaves the drill.

## Sub-features

- `drill-activity` shows the current tool, ellipsizes the argument, and puts the full argument on the tooltip.
- `drill-log` leaves the log off the LCD. Button C goes to Sleeping, then Settings, and the summary still has the message line.
- `drill-model` puts the model and reasoning effort on the TOKENS line.
- `drill-tokens` shows cached, fresh, output, and reasoning bars for a rollout session, and says a database-total session has no breakdown and no prices.

## How to get to it (user POV)

- On the playground, choose a bot's name.
- Choose Night Owl for a session that only has a database total.
- Press Escape to return to the playground.

## Driving it with verify-codex-live

Preconditions:

- `node .cursor/skills/verify-codex-live/verify.mjs launch --server mock --sample demo`
- `node .cursor/skills/verify-codex-live/verify.mjs doctor` reports bridge status `live`.
- IBM Plex Mono has loaded. The activity check fails if it has not, because a fallback font can hide the ellipsis.

- **Activity.** Run `node .cursor/skills/verify-codex-live/verify.mjs drive drill-in`. Choose DYSON SWARM. The NOW line's tool name and argument come from that agent's `current_activity`. The argument's `title` is the full text, `text-overflow` is `ellipsis`, and the element is wider than its box. Evidence gains `drill.png` and `drill.txt`.
- **Log.** From the drill, one press of C shows SLEEPING and the next shows the server box. The LCD has no LOG heading. One more press and a click on DYSON SWARM return to the drill. The agent's message line is still in the summary.
- **Model.** The TOKENS heading contains the agent's model and reasoning effort.
- **Bars.** The four rows are uncached in, output, reasoning, and cached, with the counts from the summary. The note says counts only, no prices, and that cached input is not fresh spend. B back, then C, then NIGHT OWL: the note says DB total only and Counts only, no prices.

## Gotchas

- CSS ellipsis does not change the element's text. Assert the tooltip, the overflow style, and that `scrollWidth` exceeds `clientWidth`.
- A short activity such as `waiting on model` does not ellipsize. The demo lead of Dyson Swarm is the activity this check uses.
- Night Owl is the database-total session. Do not expect four bars there.
