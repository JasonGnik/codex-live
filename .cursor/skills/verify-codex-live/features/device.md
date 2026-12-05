# Grokagatchi device

The popup is the Grokagatchi shell. One table in `app/src/machine.ts` decides the page, the selection, and the footer hint for A, B, and C. Button C cycles Main, Sleeping, Friends, and Settings. Friends is shown and locked until GitHub is connected. The activity log sits under the bot page and is not a C stop. The main LCD lays bots out from `app/src/layout.ts`: one big card, two columns, a stack of three, a 2×2, a 3×3, then pages of nine. Needs-you and error bots sort to the top and never sleep. An empty phrase, step list, token line, or start time is left off the screen. Tiles, cots, and settings controls are clickable, and A, B, and C stay keyboard shortcuts. The shell stays transparent, motion follows the system setting, and a minimized charm pauses animation.

## Sub-features

- `device-buttons` moves the selection with A and with the footer hint, opens a bot with B, opens Sleeping with C, and returns to Main when C is held.
- `device-nap` keeps finished bots off Main, keeps an error bot on Main, and lists the sleepers without that error.
- `device-activity` shows the plain-English phrase and hides the raw command on the row.
- `device-steps` shows the current plan step as a count and a label.
- `device-time` shows how long the task has been running. A minute under one reads just now or idle now, and a missing last activity hides the line.
- `device-stuck` shows the worried face when a bot has been quiet.
- `device-alerts` bounces a needs-you alert, acknowledges it from a button, and sends a notification that comes back after a reload.
- `device-shells` cycles Lemon Pop, Smoke, and Pearl, and the choice survives a reload.
- `device-pickers` cycles a bot's character through the pool of 13, and the choice survives a reload. The B hint says Next character.
- `device-rename` titles the window Grokagatchi, prints that wordmark, and offers QUIT GROKAGATCHI.
- `device-friends` shows Friends locked, and B opens Settings on the Connect GitHub row.
- `device-omit` hides a phrase, a step line, an alert, and a time when those fields are empty.
- `device-sprites` uses the six original sprites and the seven new ones, in that pool order.
- `device-still` leaves an unchanged row in place and keeps the working idle loop.
- `device-pause` pauses animation while the window is the charm, and resumes it when the shell opens.
- `device-cycle` walks Main, Sleeping, Friends, and Settings with button C, the footer, and the keyboard, and never shows a log page or a hostname.
- `device-click` opens a bot from its tile, a sleeper from its cot, and a shell or character from Settings, and the arrow, Enter, and Tab keys do the same jobs as A, B, and C.
- `device-layout` checks the 1, 2, 3, 4, 9, and 12 bot grids, the page control, the empty main, a hidden scrollbar, no hostname, no raw event, and that an error bot is not on Sleeping.
- `device-keys` checks every A/B/C row: Main with 2–9, 1, 10+, and nobody; the bot page, where A moves the helper and B names that log; Sleeping; Friends locked; and Settings. Each shown hint is fired from the footer, the key, or the button. A hidden hint is absent, and that key and button do nothing.
- `device-log` opens a log from the selected bot or helper. One page hides A. Two pages show Next page and wrap. A raw kind stays off the LCD, filler text stays off, a line stops at 80 characters, and screen-only shows 15 lines with no pager. B names the parent bot. C opens Sleeping, and the dots stay on Main. The error header has no mark prefix, and the icon slot uses a pixel badge. On the bot page, nothing overlaps ◂ Main, and the C hint stays whole beside the longest bot name in the needs-you and error states. An error Now line is the plain reason, and it is hidden when that reason is missing. The token line keeps a space before the middle dot, and the step count sits 6px after the pips. A is hidden when the next row would wrap back to this bot, including when only one bot is working. A tight helper row shows the activity in full and swaps the status word for a colored dot.

## How to get to it (user POV)

- Open Grokagatchi. The Lemon Pop shell is already on the desktop.
- Press A to move between the awake bots. Press B to open the selected one. Press C for Sleeping, then Friends, then Settings, then Main. Hold C to come back to Main. Click a tile, a cot, a footer hint, or a settings row to do the same thing.
- Sleeping is its own page. Idle and finished bots are there. An error or a needs-you bot stays on Main.
- A tile shows a sentence such as "Running tests" and, when the feed has them, the current step and the minutes on task. A missing field is left off.
- A bot that has been quiet wears the worried face. A needs-you bot has a pink border and a question mark. An error bot has a red border and an exclamation mark.
- On Settings, B cycles the shell and then each bot's character. Connect GitHub and Advanced are the last two rows. The server URL is only in the Advanced window.
- Minimize with the nub or the keychain ring. The charm stops moving until you open the shell.

## Driving it with verify-codex-live

Preconditions:

- `node .cursor/skills/verify-codex-live/verify.mjs launch --server mock --sample demo`
- `node .cursor/skills/verify-codex-live/verify.mjs doctor` reports bridge status `live`.

- **Buttons.** Run `node .cursor/skills/verify-codex-live/verify.mjs drive device`. A changes the selected name. B opens the drill. C shows SLEEPING. Holding C returns to the rows.
- **Nap.** Main does not contain MUSIC MAKERS or SMB OUTREACH. The nap strip shows an Error alert. One press of C shows both names. Two more presses return to Main.
- **Activity.** The Dyson row's phrase includes "Running tests" and does not include the cargo command.
- **Steps.** The same row reads "Step 3 of 5: Run the tests".
- **Time.** The Dyson row includes "14m". Night Owl's cot reads idle now and has no minute count.
- **Stuck.** Career Agent's sprite is `st-worried` and the row reads "Waiting for approval".
- **Alerts.** A Needs you icon is visible. Button A clears it. After a reload the icon is back and the bridge `notes` include a body containing "Needs you".
- **Shells.** Settings starts on Lemon Pop. B selects Smoke, a reload keeps Smoke, and two more presses return to Lemon Pop. The bridge `settings.shell` matches.
- **Pickers.** A selects the first bot and B changes its character label. A reload keeps the new label. Twelve more presses return to the first label. NOTIFY turns off and back on, and `settings.notifications` follows.
- **Rename.** The document title is Grokagatchi, the shell SVG text includes GROKAGATCHI, and the quit button reads QUIT GROKAGATCHI.
- **Friends.** `app/src/machine.ts` lists `["main", "sleeping", "friends", "settings"]`. The shell `data-pages` is `main sleeping friends settings`, four dots are drawn, and the LCD says Friends is locked. B selects the Connect GitHub row.
- **Keys.** `device-keys` reads the footer on each A/B/C row and fires the shown hint from the footer, the keyboard, and the button. A hidden row has no hint, and A or B does not change the page.
- **Cycle.** From Main, C shows SLEEPING, C shows the server box, and C returns to the rows. The LCD never shows a LOG heading.
- **Clicks.** Clicking the second row opens its drill, and ◂ Main returns. ArrowRight, ArrowLeft, and Enter match A and B. Tab opens Sleeping, a cot opens that sleeper, and Tab opens Settings. A shell tile and a character row change the saved choice, and the character returns to where it started. Button A is not fully transparent.
- **Log.** On Career Agent, B reads Open Career Agent log and the log hides A. The drafter row opens Open drafter log and B reads Back to Career Agent. C shows SLEEPING. Dyson's log shows 10 lines, Next page (2/2), then page 2, and A wraps to 1/2. The LCD has no raw kind, no hostname, no run of eight of the same character, and no 81st character of a capped line. Screen-only shows 15 lines and no pager. Music Makers reads Finished, and Night Owl reads Starting up…. SMB Outreach's header reads Step 4 of 4 · Error with no leading mark, and the error and needs-you rows use a pixel badge. A cast named Kardashev Clock, in needs-you and in error, is the only working bot, so Main hides A. On its page, A reads Next: scout and is hidden once scout is selected, because that would wrap back to Kardashev Clock. ◂ Main stays clear, and Sleeping stays whole beside Open Kardashev Clock log. The error Now line reads Login failed on the CRM, and it is absent when the reason is missing. The token line reads this run · with a space, the step count sits 6px after the pips, and scout's row shows Writing the draft without clipping it. A longer activity on that row hides the status word and shows a colored dot instead.
- **Omit.** Night Owl's cot does not say asleep, Idle, Thinking, or show an invented phrase. A recent last activity reads idle now.
- **Sprites.** `app/src/sprites.json` has the 13 keys in pool order. On this machine they match `design/sprites/sprites.json` and `design/tamagotchi/characters/sprites.json`.
- **Still.** The Redwood RAG sprite element is still connected after 1500ms. A working sprite's body animation is `bobw`.
- **Pause.** Collapsing adds `paused` on the body and the charm sprite's animation play state is `paused`. Opening the charm removes `paused`.

## Gotchas

- Friends is in the cycle and stays locked until the feed says GitHub is connected. Connect GitHub does not unlock it. The log is not a C-cycle page. The server URL is only in the Advanced window.
- An empty string from the feed is hidden. Do not substitute "asleep", "Idle", or an em dash.
- The working bob, the worried tremble, and the alert bounce are idle loops. Every other animation waits for a data change. The charm pauses all of them, including the idle loops.
- Shell ids are `lemon-pop`, `smoke`, and `bubble`. The Pearl label is the display name of `bubble`.
- ◂ Main is its own row. The needs-you and error badges sit on the pet, inside the selection, and do not cover that row. The C hint does not shrink; only the name inside an A or B hint ellipsizes.
