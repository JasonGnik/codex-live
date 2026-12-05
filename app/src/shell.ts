// One swappable shell. A shell is an id, an SVG body, color tokens, the LCD rect
// the playground renders into, and button slots. settings.json picks the id.
// Lemon Pop is the default. This drawing is a placeholder egg until Design
// Studio's file replaces `svg` and `tokens`. Smoke and Bubble are not here yet.
import { character } from "./states";
import { spriteFor, type Sprite } from "./sprites";
import { bots, type FeedSnapshot } from "./model";
import type { AgentState } from "./types.gen";

export interface CharmFace {
  sprite: Sprite;
  state: AgentState;
  /** Agents in the summary the playground is showing. */
  count: number;
}

export interface ShellTokens {
  body: string;
  stroke: string;
  screen: string;
  bezel: string;
  button: string;
  buttonInk: string;
}

export interface ShellRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ButtonSlot {
  id: string;
  label: string;
  act: string;
  rect: ShellRect;
}

/** Body path is in a 480×720 viewBox. The LCD hole is the rect, not the path. */
export interface Shell {
  id: string;
  svg: string;
  tokens: ShellTokens;
  lcd: ShellRect;
  buttons: ButtonSlot[];
}

/** Saved in settings.json. `characters` is bot id to pixel character id. */
export interface LocalSettings {
  shell: string;
  characters: Record<string, string>;
}

export const DEFAULT_SHELL_ID = "lemon-pop";

const LCD: ShellRect = { x: 31, y: 50, width: 418, height: 572 };

/** The only drawing shipped today. The id is the default the next skins share. */
export const SHELLS: readonly Shell[] = [
  {
    id: DEFAULT_SHELL_ID,
    svg: `<path fill="var(--shell-body)" stroke="var(--shell-stroke)" stroke-width="14" d="M240 18c152 0 216 128 216 314 0 198-80 370-216 370S24 530 24 332C24 146 88 18 240 18z"/>`,
    tokens: {
      body: "#f4d2a8",
      stroke: "#8a5a32",
      screen: "#16140f",
      bezel: "#6b4a2e",
      button: "#e7b888",
      buttonInk: "#4a2c12",
    },
    lcd: LCD,
    buttons: [
      {
        id: "min",
        label: "MIN",
        act: "collapse",
        rect: { x: 208, y: 656, width: 64, height: 28 },
      },
    ],
  },
];

export function resolveShell(id: string | undefined): Shell {
  return SHELLS.find((shell) => shell.id === id) ?? SHELLS[0];
}

function paintTokens(shell: Shell) {
  const root = document.documentElement;
  const tokens = shell.tokens;
  root.style.setProperty("--shell-body", tokens.body);
  root.style.setProperty("--shell-stroke", tokens.stroke);
  root.style.setProperty("--shell-screen", tokens.screen);
  root.style.setProperty("--shell-bezel", tokens.bezel);
  root.style.setProperty("--shell-button", tokens.button);
  root.style.setProperty("--shell-button-ink", tokens.buttonInk);
  root.style.setProperty("--lcd-x", `${shell.lcd.x}px`);
  root.style.setProperty("--lcd-y", `${shell.lcd.y}px`);
  root.style.setProperty("--lcd-w", `${shell.lcd.width}px`);
  root.style.setProperty("--lcd-h", `${shell.lcd.height}px`);
}

/**
 * Draw `shell` into the device. A second call swaps the drawing and the buttons
 * and leaves the LCD's `#app` node in place, so listeners on the playground stay.
 */
export function installShell(device: HTMLElement, shell: Shell = resolveShell(DEFAULT_SHELL_ID)) {
  paintTokens(shell);
  let host = device.querySelector<HTMLElement>("#shell");
  if (!host) {
    device.insertAdjacentHTML(
      "beforeend",
      `<div id="shell" class="shell" data-tauri-drag-region="deep">
        <svg class="egg" viewBox="0 0 480 720" aria-hidden="true"></svg>
        <div class="lcd" data-region="lcd"><main id="app" class="screen"></main></div>
        <div class="slot" data-slot="buttons"></div>
      </div>`,
    );
    host = device.querySelector<HTMLElement>("#shell");
  }
  if (!device.querySelector("#charm")) {
    device.insertAdjacentHTML(
      "beforeend",
      `<button type="button" id="charm" class="charm" data-shell="charm" data-act="expand" hidden>
        <span class="charm-face"></span>
        <span class="charm-badge" data-badge>0</span>
      </button>`,
    );
  }
  if (!host) return;
  host.dataset.shell = shell.id;
  const svg = host.querySelector(".egg");
  if (svg) {
    const { x, y, width, height } = shell.lcd;
    svg.innerHTML =
      shell.svg +
      `<rect class="egg-screen" x="${x}" y="${y}" width="${width}" height="${height}" rx="18" fill="${shell.tokens.screen}" stroke="${shell.tokens.bezel}" stroke-width="6"/>`;
  }
  const slot = host.querySelector(".slot");
  if (slot) {
    slot.innerHTML = shell.buttons
      .map((button) => {
        const { x, y, width, height } = button.rect;
        return `<button type="button" class="shell-btn" data-slot="${button.id}" data-act="${button.act}" data-tauri-drag-region="false" title="Minimize" style="left:${x}px;top:${y}px;width:${width}px;height:${height}px">${button.label}</button>`;
      })
      .join("");
  }
}

/**
 * The busiest bot is the one the playground already sorts first: working, then
 * thinking, then error, then idle, then done, and the most recently active within
 * a state. The badge is how many agents are in that same summary.
 */
export function busiest(snap: FeedSnapshot | undefined): CharmFace {
  const summary = snap?.summary;
  if (!summary?.agents.length) {
    return { sprite: spriteFor("Codex Live"), state: "idle", count: 0 };
  }
  const lead = bots(summary)[0];
  return { sprite: lead.sprite, state: lead.lead.state, count: summary.agents.length };
}

export function paintCharm(snap: FeedSnapshot | undefined) {
  const face = document.querySelector(".charm-face");
  const badge = document.querySelector("[data-badge]");
  if (!face || !badge) return;
  const busy = busiest(snap);
  const html = character(busy.sprite, 32, busy.state, "", false);
  if (face.innerHTML !== html) face.innerHTML = html;
  const count = String(busy.count);
  if (badge.textContent !== count) badge.textContent = count;
}
