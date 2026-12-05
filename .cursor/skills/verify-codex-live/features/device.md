# Grokagatchi device

The popup is the Grokagatchi shell. Button A moves, button B opens or changes a value, and button C cycles Main, Sleeping, and Settings. Friends is a reserved page and is not shown. There is no Log page. The main LCD lists up to three awake bots. Sleeping lists the rest. An empty phrase, step list, attention value, or start time is left off the screen. Rows, cots, and settings controls are clickable, and A, B, and C stay keyboard shortcuts. The shell stays transparent, motion follows the system setting, and a minimized charm pauses animation.

## Sub-features

- `device-buttons` moves the selection with A, opens a bot with B, opens the nap zone with C, and returns to Main when C is held.
- `device-nap` keeps sleeping bots off the main LCD and lists them, including an error alert, on the nap zone.
- `device-activity` shows the plain-English phrase and hides the raw command on the row.
- `device-steps` shows the current plan step as a count and a label.
- `device-time` shows how long the task has been running, and hides the time when the start field is empty.
- `device-stuck` shows the worried face when a bot has been quiet.
- `device-alerts` bounces a needs-you alert, acknowledges it from a button, and sends a notification that comes back after a reload.
- `device-shells` cycles Lemon Pop, Smoke, and Pearl, and the choice survives a reload.
- `device-pickers` cycles a bot's character through the pool of 13 and toggles notifications, and both survive a reload.
- `device-rename` titles the window Grokagatchi, prints that wordmark, and offers QUIT GROKAGATCHI.
- `device-friends` keeps Friends in the page list and out of the shell.
- `device-omit` hides a phrase, a step line, an alert, and a time when those fields are empty.
- `device-sprites` uses the six original sprites and the seven new ones, in that pool order.
- `device-still` leaves an unchanged row in place and keeps the working idle loop.
- `device-pause` pauses animation while the window is the charm, and resumes it when the shell opens.
- `device-cycle` walks Main, Sleeping, and Settings with button C, and never shows a log page.
- `device-click` opens a bot from its row, a sleeper from its cot, and a shell or character from Settings, and the arrow, Enter, and Tab keys do the same jobs as A, B, and C.

## How to get to it (user POV)

- Open Grokagatchi. The Lemon Pop shell is already on the desktop.
- Press A to move between the awake bots. Press B to open the selected one. Press C for Sleeping, then Settings, then Main. Hold C to come back to Main. Click a row, a cot, or a settings control to do the same thing.
- Sleeping bots are a strip on Main and a full page on the nap zone. Their names are not on Main.
- A row shows a sentence such as "Running tests" and, when the feed has them, the current step and the minutes on task. A missing field is blank.
- A bot that has been quiet wears the worried face. A finished, failed, or needs-you bot shows an icon. Press any button to acknowledge it.
- On Settings, B cycles the shell and then each bot's character. NOTIFY turns system notifications off.
- Minimize with the nub or the keychain ring. The charm stops moving until you open the shell.

## Driving it with verify-codex-live

Preconditions:

- `node .cursor/skills/verify-codex-live/verify.mjs launch --server mock --sample demo`
- `node .cursor/skills/verify-codex-live/verify.mjs doctor` reports bridge status `live`.

- **Buttons.** Run `node .cursor/skills/verify-codex-live/verify.mjs drive device`. A changes the selected name. B opens the drill. C shows SLEEPING. Holding C returns to the rows.
- **Nap.** Main does not contain MUSIC MAKERS or SMB OUTREACH. The nap strip shows an Error alert. One press of C shows both names. Two more presses return to Main.
- **Activity.** The Dyson row's phrase includes "Running tests" and does not include the cargo command.
- **Steps.** The same row reads "Step 3 of 5: Run the tests".
- **Time.** The Dyson row includes "14m". Night Owl's cot has no minute count.
- **Stuck.** Career Agent's sprite is `st-worried` and the row reads "Waiting for approval".
- **Alerts.** A Needs you icon is visible. Button A clears it. After a reload the icon is back and the bridge `notes` include a body containing "Needs you".
- **Shells.** Settings starts on Lemon Pop. B selects Smoke, a reload keeps Smoke, and two more presses return to Lemon Pop. The bridge `settings.shell` matches.
- **Pickers.** A selects the first bot and B changes its character label. A reload keeps the new label. Twelve more presses return to the first label. NOTIFY turns off and back on, and `settings.notifications` follows.
- **Rename.** The document title is Grokagatchi, the shell SVG text includes GROKAGATCHI, and the quit button reads QUIT GROKAGATCHI.
- **Friends.** `app/src/machine.ts` lists `friends` inside `PAGE_ORDER` and leaves it out of `SHOWN`. The shell `data-pages` is `main nap settings`, three dots are drawn, and the LCD does not say friend.
- **Cycle.** From Main, C shows SLEEPING, C shows the server box, and C returns to the rows. The LCD never shows a LOG heading.
- **Clicks.** Clicking the second row opens its drill, and B back returns. ArrowRight, ArrowLeft, and Enter match A and B. Tab opens Sleeping, a cot opens that sleeper, and Tab opens Settings. A shell tile and a character row change the saved choice, and the character returns to where it started. Button A is not fully transparent.
- **Omit.** Night Owl's cot does not say asleep, Idle, Thinking, or show a phrase, a time, or an alert.
- **Sprites.** `app/src/sprites.json` has the 13 keys in pool order. On this machine they match `design/sprites/sprites.json` and `design/tamagotchi/characters/sprites.json`.
- **Still.** The Redwood RAG sprite element is still connected after 1500ms. A working sprite's body animation is `bobw`.
- **Pause.** Collapsing adds `paused` on the body and the charm sprite's animation play state is `paused`. Opening the charm removes `paused`.

## Gotchas

- Friends is not a page in this build. Do not add a fourth dot or a FRIENDS label. There is no Log page.
- An empty string from the feed is hidden. Do not substitute "asleep", "Idle", or an em dash.
- The working bob, the worried tremble, and the alert bounce are idle loops. Every other animation waits for a data change. The charm pauses all of them, including the idle loops.
- Shell ids are `lemon-pop`, `smoke`, and `bubble`. The Pearl label is the display name of `bubble`.
