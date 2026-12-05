// HTML renderers. Each returns a string per independently-patched section; geometry follows
// Design Studio's gen_playground.py frames (420 px wide popup, 388 px content).
import {
  bots, childrenOf, clock, commas, ctWhen, displayName, duration, esc, k, limits, totals,
  type BotView, type FeedSnapshot,
} from "./model";
import { spriteFor, type Sprite } from "./sprites";
import { character, tag, tokbar, RED, TXT } from "./states";
import type { Agent, LogKind, Summary } from "./types.gen";

const SOFT = "#a9b1c2";
const DIM = "#5a6075";

export type Sections = Record<string, string>;

/** Sub-agents first seen within this window get the one-shot spawn animation. */
export const SPAWN_MS = 4000;

export interface Ctx {
  now: number;
  /** When each agent id was first seen by this window (ms); missing on the very first render. */
  seen: Map<string, number>;
  /** Off by default. On asks the server for the last 24 hours instead of active agents. */
  recent: boolean;
}

// ---- shared chrome

function badge(snap: FeedSnapshot): string {
  const [txt, cls] = { live: ["LIVE", "badge"], connecting: ["CONNECTING", "badge dim"], offline: ["OFFLINE", "badge err"] }[snap.status];
  return `<span class="${cls}" title="${esc(snap.server)}">${txt}</span>`;
}

function topbar(snap: FeedSnapshot, back: boolean): string {
  const left = back
    ? `<button class="back" data-nav="main">◀ <span class="px">PLAYGROUND</span></button>`
    : `<span class="title"><i class="led led-blink slow" style="width:7px;height:7px;background:${TXT}"></i><span class="px">CODEX LIVE</span></span>`;
  return `<div class="topbar">${left}<span class="right">${badge(snap)}<button class="icon" data-nav="settings" title="Settings">⚙</button></span></div>`;
}

function ledStrip(pct: number, n = 40): string {
  const lit = Math.round((n * pct) / 100);
  let segs = "";
  for (let i = 0; i < n; i++) segs += i < lit ? `<i class="seg"></i>` : `<i></i>`;
  return `<div class="ledstrip">${segs}</div>`;
}

// Durations that change every second are empty spans filled by main.ts's ticker, so the
// section HTML (and its running animations) stays stable between feed events.
export const since = (ms: number) => `<span data-since="${ms}"></span>`;
export const until = (ms: number) => `<span data-until="${ms}"></span>`;

function limitRows(s: Summary): string {
  const all = limits(s);
  return all
    .map((l) => {
      const pct = l.percent === null ? "--" : `${Math.round(l.percent)}%`;
      const name = all.length > 1 ? `${l.provider.toUpperCase()} ` : "";
      const reset = l.resetsAtMs === null ? "reset time unknown" : `resets ${ctWhen(l.resetsAtMs)} · in ${until(l.resetsAtMs)}`;
      return (
        `<div class="limit"><div class="limit-head"><span class="px">${name}WEEKLY LIMIT ${pct}</span>` +
        `<span class="soft">${reset}</span></div>${ledStrip(l.percent ?? 0)}</div>`
      );
    })
    .join("");
}

// ---- main playground

type Kind = "wide" | "half" | "third";
const GEOM: Record<Kind, { h: number; S: number; top: number; slots: [number, number][] }> = {
  // slots: sub-agent centres as (dx from cell centre, y)
  wide: { h: 176, S: 60, top: 16, slots: [[-148, 40], [-86, 98], [86, 98], [148, 40]] },
  half: { h: 150, S: 48, top: 20, slots: [[-65, 46], [65, 46]] },
  third: { h: 130, S: 44, top: 16, slots: [] },
};

/** Grid spans (of 6) for n cells: one wide, up to two halves, then thirds; leftovers widen. */
export function spans(n: number): number[] {
  const out: number[] = [];
  if (n > 0) out.push(6);
  const halves = Math.min(2, n - 1);
  for (let i = 0; i < halves; i++) out.push(halves === 1 ? 6 : 3);
  const rest = Math.max(0, n - 1 - halves);
  for (let i = 0; i < rest; i++) {
    const left = rest - (i - (i % 3));
    out.push(left >= 3 ? 2 : left === 2 ? 3 : 6);
  }
  return out;
}

const kindOf = (span: number): Kind => (span === 6 ? "wide" : span === 3 ? "half" : "third");

function tokread(a: Agent, color: string, w: number): string {
  return (
    `<div class="tokread" style="width:${w}px"><div><b>${k(a.tokens.total)}</b><span class="dim">TOK</span></div>` +
    `${tokbar(a.tokens, color, w - 24)}</div>`
  );
}

function cell(b: BotView, span: number, ctx: Ctx): string {
  const kind = kindOf(span);
  const g = GEOM[kind];
  const W = span === 6 ? 388 : span === 3 ? 190 : 124;
  const cx = W / 2;
  const c = b.sprite.color;
  const st = b.lead.state;
  const pcy = g.top + g.S / 2;

  const shown = g.slots.length ? b.subs.slice(-g.slots.length) : [];
  const slots = shown.length === 1 && kind === "half" ? [g.slots[1]] : g.slots;
  let tethers = "", pulses = "", minis = "";
  let spawnAge = Infinity;
  shown.forEach((sub, i) => {
    const [dx, sy] = slots[i];
    const sx = cx + dx;
    const first = ctx.seen.get(sub.id);
    const age = first === undefined ? Infinity : ctx.now - first;
    const spawn = age < SPAWN_MS;
    spawnAge = Math.min(spawnAge, age);
    const delay = spawn ? `animation-delay:-${age}ms;` : "";
    const active = sub.state !== "done" && sub.state !== "idle";
    tethers += `<line x1="${cx}" y1="${pcy}" x2="${sx}" y2="${sy}" stroke="${c}" stroke-width="1.5" ${
      spawn ? `pathLength="1" stroke-dasharray="1" class="tl-draw-once" style="${delay}"` : `stroke-dasharray="3 3" opacity=".8"${active ? ' class="tl-march"' : ""}`
    }/>`;
    if (active && !spawn)
      pulses += `<div class="pulse" style="left:${cx - 1.5}px;top:${pcy - 1.5}px;--dx:${sx - cx}px;--dy:${sy - pcy}px;animation-delay:${0.3 * i}s"></div>`;
    const S = 28;
    minis +=
      `<div class="sub${spawn ? " spawn-once" : ""}" data-id="${esc(sub.id)}" data-tauri-drag-region="false" style="left:${sx - S / 2}px;top:${sy - S / 2}px;${delay}">${character(b.sprite, S, sub.state)}</div>` +
      `<div class="sublab${spawn ? " spawn-once-lab" : ""}" style="left:${sx - 34}px;top:${sy + S / 2 + 5 + (sub.state === "working" ? 5 : 0)}px;${delay}">` +
      `<span>${esc(displayName(sub))}</span><span class="dim">${k(sub.tokens.total)}</span></div>`;
  });

  const base = g.top + g.S + (st === "working" ? 10 : 5);
  const hidden = b.subs.length - shown.length;
  const more = [
    hidden > 0 ? `+${hidden} sub-agent${hidden > 1 ? "s" : ""}` : "",
    b.sessions.length > 1 ? `${b.sessions.length} sessions` : "",
  ].filter(Boolean).join(" · ");

  return (
    `<div class="cell${st === "error" ? " cell-err" : ""}" data-id="${esc(b.lead.id)}" data-tauri-drag-region="false" style="grid-column:span ${span};height:${g.h}px">` +
    `<svg class="tethers" width="${W}" height="${g.h}">${tethers}</svg>${pulses}` +
    `<div class="parent" style="left:${cx - g.S / 2}px;top:${g.top}px">${character(b.sprite, g.S, st)}</div>` +
    minis +
    `<div class="prov px"><span class="dim">${esc(b.provider.toUpperCase())}</span>` +
    `${b.lead.server ? `<span class="dim"> ${esc(b.lead.server)}</span>` : ""}</div>` +
    `<div class="pname px" style="top:${base}px">${esc(b.bot.toUpperCase())}</div>` +
    `<div class="center" style="top:${base + 14}px">${tag(st, c)}</div>` +
    `<div class="center" style="top:${base + 36}px">${tokread(b.lead, c, 100)}</div>` +
    (spawnAge < SPAWN_MS ? `<div class="spawnbadge-once" style="color:${c};animation-delay:-${spawnAge}ms">+1 SPAWNED</div>` : "") +
    (more ? `<div class="more dim">${more}</div>` : "") +
    `</div>`
  );
}

export function mainView(snap: FeedSnapshot, ctx: Ctx): Sections {
  const s = snap.summary!;
  const list = bots(s);
  const sp = spans(list.length);
  const t = totals(s);
  const arena: Sections = {};
  list.forEach((b, i) => (arena[`cell:${b.provider}:${b.bot}:${sp[i]}`] = cell(b, sp[i], ctx)));
  const hosts = [...new Set(s.agents.map((a) => a.server).filter((host): host is string => !!host))];
  return {
    top: topbar(snap, false),
    ...(hosts.length > 1 ? { hosts: `<div class="servers dim small">${hosts.map((host) => esc(host)).join(" · ")}</div>` } : {}),
    limits: limitRows(s),
    ...(list.length ? arena : { empty: emptyScene(ctx.recent) }),
    footer:
      `<div class="footer"><span class="soft">${t.agents} AGENT${t.agents === 1 ? "" : "S"} · ${t.subs} SUB-AGENT${t.subs === 1 ? "" : "S"} · ${commas(t.tokens)} TOK` +
      `<span class="dim"> · updated ${clock(s.updated_at)}</span></span>` +
      `<button type="button" class="recent${ctx.recent ? " on" : ""}" data-act="recent" aria-pressed="${ctx.recent}">SHOW RECENT</button></div>`,
  };
}

function emptyScene(recent: boolean): string {
  if (recent) return `<div class="empty dim">No agents in the last 24 hours.</div>`;
  return `<div class="scene"><div class="ground"></div><p class="calm px">No bots working right now</p></div>`;
}

// ---- drill-in

const KIND: Record<LogKind, [string, string | null]> = {
  session_start: ["start", SOFT],
  turn: ["turn", SOFT],
  tool: ["tool", null], // agent colour
  tool_result: ["←", DIM],
  reasoning: ["think", SOFT],
  message: ["msg", TXT],
  tokens: ["tok", DIM],
  complete: ["done", null],
  aborted: ["abort", RED],
  error: ["error", RED],
};

function stage(a: Agent, sprite: Sprite, subs: Agent[], title: string): string {
  const c = sprite.color;
  const pcx = 72, pcy = 62;
  const slots: [number, number][] = [[150, 26], [170, 70], [150, 114], [112, 126]];
  const shown = subs.slice(-slots.length);
  let lines = "", minis = "";
  shown.forEach((sub, i) => {
    const [sx, sy] = slots[i];
    const active = sub.state !== "done" && sub.state !== "idle";
    lines += `<line x1="${pcx}" y1="${pcy}" x2="${sx}" y2="${sy}" stroke="${c}" stroke-width="1.5" stroke-dasharray="3 3" opacity=".8"${active ? ' class="tl-march"' : ""}/>`;
    minis += `<div class="sub" data-id="${esc(sub.id)}" style="left:${sx - 11}px;top:${sy - 11}px">${character(sprite, 22, sub.state)}</div>`;
  });
  // Working activity is "running <tool>: <args>" (see the server's state::current_activity).
  const m = /^running ([\w.-]+): (.*)$/.exec(a.current_activity);
  const now =
    a.state === "working" && m
      ? `<b style="color:${c}">${esc(m[1])}</b><span class="ell" title="${esc(m[2])}">${esc(m[2])}</span>`
      : `<span class="ell" title="${esc(a.current_activity)}">${esc(a.current_activity)}</span>`;
  const busy = a.state === "working" || a.state === "thinking";
  const started = Date.parse(a.started_at);
  const when = a.ended_at
    ? `ran ${duration(Date.parse(a.ended_at) - started)} · ended ${clock(a.ended_at)}`
    : `started ${clock(a.started_at)} · up ${since(started)}`;
  const where = [a.worktree, a.git_branch].filter(Boolean).map((x) => esc(x!)).join(" · ");
  return (
    `<div class="stage"><div class="ground"></div><svg class="tethers" width="388" height="152">${lines}</svg>` +
    `<div class="parent" style="left:${pcx - 46}px;top:${pcy - 46}px">${character(sprite, 92, a.state)}</div>${minis}` +
    `<div class="stage-info"><div class="px big">${esc(title)}</div>${tag(a.state, c)}` +
    `<div class="label dim">NOW</div><div class="now">${now}${busy ? `<i class="cursor" style="background:${c}"></i>` : ""}</div>` +
    `<div class="soft small">${when}</div>${where ? `<div class="dim small ell">${where}</div>` : ""}</div></div>`
  );
}

function log(a: Agent, color: string): string {
  const rows = a.recent_log
    .map((e, i) => {
      const [label, col] = KIND[e.kind];
      const last = i === a.recent_log.length - 1;
      return (
        `<div class="logrow${last ? " lastrow" : ""}"${last ? ` style="background:${color}1f"` : ""}>` +
        `<span class="dim ts">${clock(e.ts)}</span><b style="color:${col ?? color}">${label}</b>` +
        `<span class="${e.kind === "tool_result" ? "dim" : ""} ell">${esc(e.text)}</span></div>`
      );
    })
    .join("");
  const live = a.liveness === "live";
  return (
    `<div class="sechead"><span class="px">LIVE LOG</span><span class="dim small">` +
    `${live ? `<i class="led led-blink" style="width:5px;height:5px;background:${color}"></i> ` : ""}` +
    `${a.recent_log.length} recent lines · newest last</span></div>` +
    `<div class="log">${rows || `<div class="logrow dim">No log lines recorded for this session.</div>`}</div>`
  );
}

function agentRows(title: string, list: Agent[], sprite: Sprite, label: (a: Agent) => string): string {
  if (!list.length) return "";
  return (
    `<div class="sechead"><span class="px">${title} ${list.length}</span></div>` +
    list
      .map(
        (a) =>
          `<div class="row" data-id="${esc(a.id)}" data-tauri-drag-region="false"><span class="rowspr">${character(sprite, 18, a.state, "", false)}</span>` +
          `<span class="rowname ell">${esc(label(a))}</span>${tag(a.state, sprite.color, true)}<span class="flex"></span><b>${k(a.tokens.total)}</b></div>`,
      )
      .join("")
  );
}

function tokens(a: Agent, s: Summary, color: string): string {
  const t = a.tokens;
  const all = s.agents.reduce((n, x) => n + x.tokens.total, 0);
  const share = all ? `${Math.round((100 * t.total) / all)}% of all tokens` : "";
  const model = [a.model, a.reasoning_effort].filter(Boolean).join(" · ");
  const head =
    `<div class="sechead"><span class="px">TOKENS</span><span class="dim small">` +
    `${[model && `<span class="soft">${esc(model)}</span>`, share].filter(Boolean).join(" · ")}</span></div>`;
  if (t.source !== "rollout") {
    return (
      head +
      `<div class="tokrow"><span class="soft">Total</span><span class="flex"></span><b>${commas(t.total)}</b></div>` +
      `<div class="note dim">No breakdown recorded for this session (${t.source === "db_total" ? "DB total only" : "no token events"}). Counts only, no prices.</div>`
    );
  }
  // Cached input dwarfs everything else, so non-cached rows are scaled 6x (as in the design).
  const base = t.cached_input || Math.max(t.uncached_input, t.output) || 1;
  const scale = t.cached_input ? 6 : 1;
  const rows: [string, number, string, number][] = [
    ["Cached in", t.cached_input, color, 1],
    ["Fresh in", t.uncached_input, TXT, scale],
    ["Output", t.output, SOFT, scale],
    ["↳ reasoning", t.reasoning, DIM, scale],
  ];
  const ctxFill =
    t.context_window && t.last_turn_input ? ` · context ${k(t.last_turn_input)} / ${k(t.context_window)}` : "";
  return (
    head +
    rows
      .map(
        ([label, v, col, sc]) =>
          `<div class="tokrow"><span class="soft lab">${label}</span><span class="bar"><i class="barfill" style="width:${Math.min(190, Math.max(v ? 3 : 0, Math.round((190 * v * sc) / base)))}px;background:${col}"></i></span><b>${commas(v)}</b></div>`,
      )
      .join("") +
    `<div class="note dim">counts only, no prices · cached input isn't fresh spend${scale > 1 ? " · non-cached bars scaled 6x" : ""}${ctxFill}</div>`
  );
}

export function drillView(snap: FeedSnapshot, id: string): Sections | null {
  const s = snap.summary!;
  const a = s.agents.find((x) => x.id === id);
  if (!a) return null;
  const sprite = spriteFor(a.bot);
  const subs = childrenOf(s, a.id);
  const sessions = a.parent_id
    ? []
    : bots(s).find((b) => b.bot === a.bot && b.provider === a.provider)?.sessions ?? [];
  const title = a.parent_id ? `${a.bot} / ${displayName(a)}` : a.bot;
  return {
    top: topbar(snap, true),
    stage: stage(a, sprite, subs, title.toUpperCase()),
    log: log(a, sprite.color),
    subs: agentRows("SUB-AGENTS", subs, sprite, displayName),
    sessions:
      sessions.length > 1
        ? agentRows("SESSIONS", sessions, sprite, (x) => `${x.worktree ?? displayName(x)} · ${clock(x.started_at)}`)
        : "",
    tokens: tokens(a, s, sprite.color),
  };
}

// ---- connection states and settings

export function offlineView(snap: FeedSnapshot): Sections {
  const offline = snap.status === "offline";
  const sprite = spriteFor("Codex Live");
  const stale = snap.summary ? `<div class="dim small">last update ${clock(snap.summary.updated_at)} (${since(snap.summary.updated_at_ms)} ago)</div>` : "";
  return {
    top: topbar(snap, false),
    body:
      `<div class="offline${offline ? " cell-err" : ""}"><div class="offline-spr">${character(sprite, 72, offline ? "error" : "thinking")}</div>` +
      `<div class="px big" style="color:${offline ? RED : TXT}">${offline ? "CAN'T REACH SERVER" : "CONNECTING"}</div>` +
      `<div class="url">${esc(snap.server)}</div>` +
      (offline ? `<div class="err small">${esc(snap.error ?? "unknown error")}</div><div class="soft small">retrying in ${until(snap.retry_at_ms ?? 0)}</div>` : "") +
      stale +
      `<div class="buttons">${offline ? `<button class="btn" data-act="retry">RETRY NOW</button>` : ""}<button class="btn" data-nav="settings">SETTINGS</button></div>` +
      `<div class="dim small hint">Reach the box over Tailscale (tailscale serve), an SSH tunnel, or a protected Cloudflare Tunnel. Never a public URL.</div></div>`,
  };
}

export function settingsView(snap: FeedSnapshot, servers: string[], error: string, launchAtLogin: boolean): Sections {
  const pressed = launchAtLogin ? "true" : "false";
  return {
    top: topbar(snap, true),
    // Separate sections so feed updates never reset the textarea while it's being edited.
    form:
      `<div class="settings"><div class="sechead"><span class="px">SERVERS</span><span class="dim small">one URL per line · merged into one view</span></div>` +
      `<textarea id="servers" spellcheck="false" rows="4">${esc(servers.join("\n"))}</textarea></div>`,
    error: `<div class="settings err small">${esc(error)}</div>`,
    login:
      `<div class="settings"><div class="sechead"><span class="px">STARTUP</span></div>` +
      `<button type="button" class="recent${launchAtLogin ? " on" : ""}" data-act="login" data-tauri-drag-region="false" aria-pressed="${pressed}">LAUNCH AT LOGIN</button></div>`,
    status:
      `<div class="settings"><div class="buttons"><button class="btn" data-act="save">SAVE</button></div>` +
      `<div class="sechead"><span class="px">STATUS</span></div>` +
      `<div class="small soft">${esc(snap.server)} · ${snap.status}${snap.error ? ` · ${esc(snap.error)}` : ""}</div>` +
      `<div class="buttons" style="margin-top:28px"><button class="btn err" data-act="quit">QUIT CODEX LIVE</button></div></div>`,
  };
}
