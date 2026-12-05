// Pixel characters. Grids, palette, eyes and leg frames come verbatim from Design Studio's
// sprites.json; SVG structure mirrors their gen_playground.py so playground.css applies as-is.
import spec from "./sprites.json";
import type { AgentState } from "./types.gen";

type Grid = string[];
type Eye = [number, number];

export interface Sprite {
  key: string;
  color: string;
  dark: string;
  eyes: Eye[];
  eyeStyle: "light" | "dark";
  body: Grid;
  legsA: Grid;
  legsB: Grid;
  /** Legs are a thruster: hidden while asleep, flicker while hovering. */
  hover: boolean;
  /** Draws ticking clock hands on the face. */
  clock: boolean;
}

// Not in sprites.json: behaviour flags from gen_playground.py's BOTS table.
const EXTRAS: Record<string, Partial<Sprite>> = { dyson: { hover: true }, kc: { clock: true } };

// Fallback for bots Design Studio hasn't drawn yet; coloured by a hash of the bot name.
const GENERIC = {
  eyes: [[3, 3], [7, 3]] as Eye[],
  body: [
    ".....WW.....",
    ".....DD.....",
    ".BBBBBBBBBB.",
    ".BBBBBBBBBB.",
    ".BBBBBBBBBB.",
    ".BBBBBBBBBB.",
    ".BBBBBBBBBB.",
    ".BDDDDDDDDB.",
    ".BBBBBBBBBB.",
    ".DDDDDDDDDD.",
  ],
  legsA: ["...DD..DD...", "...DD..DD..."],
  legsB: ["...DD..DD...", "..DD....DD.."],
};

const KNOWN: Map<string, Sprite> = new Map(
  Object.entries(spec.bots).map(([key, b]) => [
    b.name.toLowerCase(),
    {
      key,
      color: b.color,
      dark: b.dark,
      eyes: b.eyes as Eye[],
      eyeStyle: b.eye_style as Sprite["eyeStyle"],
      body: b.body,
      legsA: b.legs_a,
      legsB: b.legs_b,
      hover: false,
      clock: false,
      ...EXTRAS[key],
    },
  ]),
);

export function spriteFor(bot: string): Sprite {
  const known = KNOWN.get(bot.trim().toLowerCase());
  if (known) return known;
  let h = 0;
  for (const ch of bot) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const hue = h % 360;
  return {
    key: "generic",
    color: `hsl(${hue} 100% 62%)`,
    dark: `hsl(${hue} 75% 40%)`,
    eyeStyle: "light",
    hover: false,
    clock: false,
    ...GENERIC,
  };
}

function rects(rows: Grid, y0 = 0): string {
  let out = "";
  rows.forEach((row, ry) => {
    for (let x = 0; x < row.length; ) {
      const ch = row[x];
      let x2 = x + 1;
      while (x2 < row.length && row[x2] === ch) x2++;
      if (ch !== ".") out += `<rect class="p${ch}" x="${x}" y="${y0 + ry}" width="${x2 - x}" height="1"/>`;
      x = x2;
    }
  });
  return out;
}

const px = (pts: Eye[], ch: string) =>
  pts.map(([x, y]) => `<rect class="p${ch}" x="${x}" y="${y}" width="1" height="1"/>`).join("");

// All four eye variants are drawn; playground.css shows the one matching the st-* class.
function eyes(s: Sprite): string {
  const v = { eo: "", et: "", ec: "", ex: "" };
  for (const [x, y] of s.eyes) {
    if (s.eyeStyle === "light") {
      v.eo += px([[x, y], [x + 1, y], [x, y + 1]], "W") + px([[x + 1, y + 1]], "K");
      v.et += px([[x, y], [x, y + 1], [x + 1, y + 1]], "W") + px([[x + 1, y]], "K");
    } else {
      v.eo += px([[x, y], [x + 1, y], [x, y + 1], [x + 1, y + 1]], "K");
      v.et += px([[x, y], [x + 1, y]], "K");
    }
    v.ec += px([[x, y + 1], [x + 1, y + 1]], "K");
    v.ex += px([[x, y], [x + 1, y], [x, y + 1], [x + 1, y + 1]], "R");
  }
  return Object.entries(v).map(([k, inner]) => `<g class="${k}">${inner}</g>`).join("");
}

const HANDS =
  '<g class="hand hm"><rect class="pK" x="5.75" y="3.7" width=".5" height="1.8"/></g>' +
  '<g class="hand hh"><rect class="pK" x="5.75" y="4.5" width=".5" height="1"/></g>' +
  '<rect class="pK" x="5.6" y="5.4" width=".8" height=".2"/>';

const inner = new Map<Sprite, string>();

export function spriteSvg(s: Sprite, size: number, state: AgentState): string {
  let g = inner.get(s);
  if (g === undefined) {
    g =
      rects(s.body) +
      `<g class="la">${rects(s.legsA, 10)}</g><g class="lb">${rects(s.legsB, 10)}</g>` +
      eyes(s) +
      (s.clock ? HANDS : "");
    inner.set(s, g);
  }
  const cls = `spr st-${state}${s.hover ? " hover" : ""}${s.clock ? " clk" : ""}`;
  return (
    `<svg class="${cls}" width="${size}" height="${size}" viewBox="0 0 12 12" shape-rendering="crispEdges" ` +
    `style="--c:${s.color};--d:${s.dark};overflow:visible;display:block"><g class="sb">${g}</g></svg>`
  );
}
