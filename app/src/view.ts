// The LCD. It renders a snapshot. It does not read provider events.
// An empty plain_activity, steps, attention, or started_at hides that element.
import type { Device, Page } from "./machine";
import { SHOWN } from "./machine";
import {
  childrenOf,
  clock,
  commas,
  ctWhen,
  displayName,
  duration,
  esc,
  k,
  limits,
  onTask,
  splitBots,
  totals,
  type BotView,
  type FeedSnapshot,
} from "./model";
import { cycleShell, shellLabel, type LocalSettings } from "./shell";
import { character, visualOf, type VisualState } from "./states";
import { POOL, characterKey, characterLabel, cycleKey, spriteByKey, spriteFor, type Sprite } from "./sprites";
import type { Agent, Attention } from "./types.gen";

export type Sections = Record<string, string>;

const PROV: Record<string, string> = { codex: "CODEX", claude: "CLAUDE", gemini: "GEMINI", grok: "GROK" };
const STATE_COL: Record<VisualState, string> = {
  working: "#b6ff3b",
  thinking: "#ffe14a",
  idle: "#a9b1c2",
  done: "#828999",
  error: "#ff3b3b",
  worried: "#ff7ab4",
};

const ALERT = {
  finished: { kind: "fin", label: "Finished", color: "#b6ff3b" },
  error: { kind: "err", label: "Error", color: "#ff3b3b" },
  needs_you: { kind: "ask", label: "Needs you", color: "#ff2e88" },
} as const;

export interface ScreenInput {
  device: Device;
  appearance: LocalSettings;
  launchAtLogin: boolean;
  servers: string[];
  settingsError: string;
  acked: ReadonlySet<string>;
  now: number;
}

export function alertKey(agent: Agent): string | null {
  if (!agent.attention || agent.attention === "none") return null;
  return `${agent.id}:${agent.attention}`;
}

function face(bot: BotView, characters: Record<string, string>): Sprite {
  return spriteByKey(characterKey(bot.bot, characters)) ?? bot.sprite;
}

function phrase(agent: Agent): string {
  return (agent.plain_activity ?? "").trim();
}

function stepSentence(agent: Agent): string {
  const steps = agent.steps ?? [];
  if (!steps.length) return "";
  const current = steps.findIndex((step) => step.status === "current");
  const at = current >= 0 ? current : Math.max(0, steps.filter((step) => step.status === "done").length - 1);
  const label = steps[at]?.label?.trim() ?? "";
  if (!label) return "";
  return `Step ${at + 1} of ${steps.length}: ${label}`;
}

function alertHtml(agent: Agent, acked: ReadonlySet<string>, small = false): string {
  const key = alertKey(agent);
  if (!key || acked.has(key)) return "";
  const spec = ALERT[agent.attention as Exclude<Attention, "none">];
  if (!spec) return "";
  const icon =
    spec.kind === "err"
      ? `<svg viewBox="0 0 2 7" width="3" height="10"><rect width="2" height="4" fill="${spec.color}"/><rect y="5" width="2" height="2" fill="${spec.color}"/></svg>`
      : spec.kind === "ask"
        ? `<svg viewBox="0 0 5 7" width="8" height="11">${[[1, 0], [2, 0], [3, 0], [0, 1], [4, 1], [4, 2], [3, 3], [2, 4], [2, 6]].map(([x, y]) => `<rect x="${x}" y="${y}" width="1" height="1" fill="${spec.color}"/>`).join("")}</svg>`
        : `<svg viewBox="0 0 7 6" width="11" height="9">${[[0, 3], [1, 3], [1, 4], [2, 4], [2, 5], [3, 4], [3, 3], [4, 3], [4, 2], [5, 2], [5, 1], [6, 1], [6, 0]].map(([x, y]) => `<rect x="${x}" y="${y}" width="1" height="1" fill="${spec.color}"/>`).join("")}</svg>`;
  return `<span class="alert ${spec.kind}${small ? " sm" : ""}" role="img" aria-label="${spec.label}" style="--ac:${spec.color}">${icon}</span>`;
}

function pellets(used: number | null): string {
  if (used == null) return "";
  const left = Math.round(100 - used);
  const full = Math.round(left / 10);
  const cells = Array.from({ length: 10 }, (_, i) => {
    const on = i < full;
    const edge = i === full - 1 && on;
    const col = on ? (left <= 15 ? "#ff3b3b" : "#b6ff3b") : "#22262f";
    return `<i class="pel${on ? " on" : ""}${edge ? " pel-edge" : ""}" style="background:${col}"></i>`;
  }).join("");
  return `<span class="pels" role="img" aria-label="Energy ${left}% of weekly usage left">${cells}</span>`;
}

function energy(snap: FeedSnapshot): string {
  const summary = snap.summary;
  const row = summary ? limits(summary)[0] : undefined;
  const used = row?.percent ?? null;
  const left = used == null ? "" : `<b>${Math.round(100 - used)}% LEFT</b>`;
  const when = row?.resetsAtMs ? ctWhen(row.resetsAtMs) : "";
  const countdown = row?.resetsAtMs ? `<span data-until="${row.resetsAtMs}">${duration(Math.max(0, row.resetsAtMs - Date.now()))}</span>` : "";
  const line = used == null ? "" : `<div class="tb2">${Math.round(used)}% used${when ? ` · resets ${when}` : ""}${countdown ? " · " : ""}${countdown}</div>`;
  const live = snap.status === "live";
  return (
    `<div class="tb topbar limit"><div class="tb1">${pellets(used)}${left}` +
    `<span class="badge" title="${esc(snap.server)}">${live ? "LIVE" : snap.status === "offline" ? "OFF" : "..."}</span></div>${line}</div>`
  );
}

function dots(page: Page): string {
  const marks = SHOWN.map((name) => `<i class="${name === page ? "on" : ""}"></i>`).join("");
  return `<span class="dots" role="img" aria-label="Page ${SHOWN.indexOf(page) + 1} of ${SHOWN.length}">${marks}</span>`;
}

function footer(text: string, page: Page): string {
  return `<div class="bb footer"><span>${text}</span>${dots(page)}</div>`;
}

function hosts(snap: FeedSnapshot): string {
  return (snap.links ?? []).map((link) => link.label).filter(Boolean).join(" ");
}

function subs(bot: BotView, sprite: Sprite, now: number): string {
  const shown = bot.subs.slice(0, 2);
  const extra = bot.subs.length - shown.length;
  return shown
    .map((agent, index) => {
      const more = index === shown.length - 1 && extra > 0 ? `<span class="more">+${extra}</span>` : "";
      const name = displayName(agent);
      return (
        `<div class="mini"><span class="sublab"><span>${esc(name)}</span></span>` +
        `${character(sprite, 24, visualOf(agent, now), "", false)}${more}</div>`
      );
    })
    .join("");
}

function row(bot: BotView, sprite: Sprite, selected: boolean, input: ScreenInput): string {
  const lead = bot.lead;
  const state = visualOf(lead, input.now);
  const line = phrase(lead);
  const steps = stepSentence(lead);
  const mins = onTask(lead.started_at, input.now);
  const act = line
    ? `<div class="act"><i class="sd${state === "working" ? " led-blink" : ""}" style="background:${STATE_COL[state]}"></i>${esc(line)}</div>`
    : "";
  const step = steps || mins != null
    ? `<div class="stp">${steps ? `<span class="step-line">${esc(steps)}</span>` : ""}${mins != null ? `<span class="mins">${mins}m</span>` : ""}</div>`
    : "";
  return (
    `<div class="row cell${selected ? " sel" : ""}" data-id="${esc(lead.id)}" data-bot="${esc(bot.bot)}" data-tauri-drag-region="false" style="--c:${sprite.color}">` +
    `<div class="par">${character(sprite, 36, state, "", false)}${alertHtml(lead, input.acked)}</div>` +
    `<div class="meta"><div class="nm pname">${esc(bot.bot.toUpperCase())}</div>` +
    `<span class="prov">${PROV[bot.provider] ?? ""}</span>${act}${step}</div>` +
    `<div class="minis">${subs(bot, sprite, input.now)}</div></div>`
  );
}

function napStrip(asleep: BotView[], characters: Record<string, string>, input: ScreenInput): string {
  if (!asleep.length) return "";
  const icons = asleep
    .map((bot) => {
      const sprite = face(bot, characters);
      const state = visualOf(bot.lead, input.now);
      return `<span class="ns">${character(sprite, 16, state === "error" ? "done" : state, "", false)}${alertHtml(bot.lead, input.acked, true)}</span>`;
    })
    .join("");
  return (
    `<div class="napbar"><div class="bed">${icons}<i class="blk"></i></div>` +
    `<span class="nt1"><b>${asleep.length}</b> napping</span><span class="nt2">C: nap zone</span></div>`
  );
}

function cotLine(line: string, mins: number | null): string {
  const bits = [];
  if (line) bits.push(esc(line));
  if (mins != null) bits.push(`${mins}m`);
  return bits.length ? `<div class="ci">${bits.join(" · ")}</div>` : "";
}

function mainSections(snap: FeedSnapshot, input: ScreenInput): Sections {
  const summary = snap.summary!;
  const { awake, asleep } = splitBots(summary);
  const sections: Sections = { energy: energy(snap) };
  if (!awake.length) {
    const last = asleep[0];
    const ago = last ? onTask(last.lead.last_activity_at, input.now) : null;
    sections.scene =
      `<div class="scene emp"><div class="et">No bots working right now</div>` +
      `<div class="es">${asleep.length} napping${last ? ` · last: ${esc(last.bot)}` : ""}${ago != null ? ` · ${ago}m ago` : ""}</div></div>`;
  } else {
    const index = input.device.index % awake.length;
    for (const [i, bot] of awake.entries()) {
      sections[`row-${bot.lead.id}`] = row(bot, face(bot, input.appearance.characters), i === index, input);
    }
  }
  sections.nap = napStrip(asleep, input.appearance.characters, input);
  const sum = totals(summary);
  sections.foot = footer(awake.length ? `${k(sum.tokens)} tok · ${hosts(snap)}` : `0 awake · ${hosts(snap)}`, "main");
  return sections;
}

function napPage(snap: FeedSnapshot, input: ScreenInput): string {
  const { awake, asleep } = splitBots(snap.summary!);
  const index = asleep.length ? input.device.index % asleep.length : 0;
  const cots = asleep
    .map((bot, i) => {
      const sprite = face(bot, input.appearance.characters);
      const mins = onTask(bot.lead.started_at, input.now);
      const line = phrase(bot.lead);
      return (
        `<div class="cot cell${i === index ? " sel" : ""}" data-id="${esc(bot.lead.id)}" data-tauri-drag-region="false" style="--c:${sprite.color}">` +
        `<div class="cs">${character(sprite, 48, "done", "", false)}${alertHtml(bot.lead, input.acked)}<i class="z z1">z</i><i class="z z2">z</i></div>` +
        `<div class="blk"></div><div class="cn pname">${esc(bot.bot.toUpperCase())}</div>` +
        `<span class="prov">${PROV[bot.provider] ?? ""}</span>` +
        cotLine(line, mins) +
        `</div>`
      );
    })
    .join("");
  return (
    energy(snap) +
    `<div class="nh"><span class="nt">NAP ZONE</span><span>${asleep.length} asleep</span></div>` +
    `<div class="cots">${cots || `<div class="es">Nobody is sleeping.</div>`}</div>` +
    `<div class="hint">A pick · B peek · C page</div>` +
    footer(`${awake.length} awake · ${asleep.length} napping`, "nap")
  );
}

function logPage(snap: FeedSnapshot, _input: ScreenInput): string {
  const { awake, asleep } = splitBots(snap.summary!);
  const lines = [...awake, ...asleep].flatMap((bot) =>
    bot.lead.recent_log.map((entry) => ({ ...entry, bot: bot.bot })),
  );
  lines.sort((a, b) => b.ts.localeCompare(a.ts) || a.bot.localeCompare(b.bot));
  const rows = lines
    .map(
      (entry) =>
        `<div class="logrow"><span class="dim">${esc(clock(entry.ts))}</span> <span class="soft">${esc(entry.bot)}</span> ${esc(entry.text)}</div>`,
    )
    .join("");
  return (
    energy(snap) +
    `<div class="sechead"><span class="px">LOG</span><span class="dim small">${lines.length} lines · newest first</span></div>` +
    `<div class="log">${rows || `<div class="logrow dim">No log lines recorded.</div>`}</div>` +
    footer(hosts(snap), "log")
  );
}

function nowLine(activity: string): string {
  if (!activity.trim()) return "";
  const match = /^running ([\w.-]+): (.*)$/.exec(activity);
  if (!match) return `<div class="now kv"><span>NOW</span><span class="ell" title="${esc(activity)}">${esc(activity)}</span></div>`;
  return `<div class="now kv"><span>NOW</span><b>${esc(match[1])}</b> <span class="ell" title="${esc(match[2])}">${esc(match[2])}</span></div>`;
}

function tokenBlock(agent: Agent, sprite: Sprite): string {
  const t = agent.tokens;
  const model = [agent.model, agent.reasoning_effort].filter(Boolean).join(" · ");
  const head = `<div class="sechead"><span class="px">TOKENS</span><span class="mdl dim small">${esc(model)}</span></div>`;
  if (t.source !== "rollout") {
    return (
      head +
      `<div class="tokrow"><span class="soft">Total</span><b>${commas(t.total)}</b></div>` +
      `<div class="note dim">No breakdown recorded for this session (${t.source === "db_total" ? "DB total only" : "no token events"}). Counts only, no prices.</div>`
    );
  }
  const fresh = t.uncached_input + t.output;
  const rows: [string, number, string][] = [
    ["uncached in", t.uncached_input, ""],
    ["output", t.output, ""],
    ["↳ reasoning", t.reasoning, "sub"],
  ];
  const max = Math.max(t.uncached_input, t.output, 1);
  return (
    head +
    `<div class="th"><span>NEW TOKENS (cached not counted)</span><span>${k(fresh)}</span></div>` +
    rows
      .map(
        ([label, value, cls]) =>
          `<div class="tokrow tr ${cls}"><span class="tl soft">${label}</span><span class="tbar"><i style="width:${Math.max(2, Math.round((90 * value) / max))}px;background:${sprite.color}"></i></span><b>${commas(value)}</b></div>`,
      )
      .join("") +
    `<div class="tokrow tr cached"><span class="tl">cached · reused</span><b>${commas(t.cached_input)}</b></div>` +
    `<div class="note dim">counts only, no prices · cached input isn't fresh spend</div>`
  );
}

function drillPage(snap: FeedSnapshot, agent: Agent, input: ScreenInput): string {
  const summary = snap.summary!;
  const sprite = spriteByKey(characterKey(agent.bot, input.appearance.characters)) ?? spriteFor(agent.bot);
  const state = visualOf(agent, input.now);
  const line = phrase(agent);
  const steps = stepSentence(agent);
  const mins = onTask(agent.started_at, input.now);
  const kids = childrenOf(summary, agent.id).slice(0, 2);
  const minis = kids
    .map((kid) => {
      const name = displayName(kid);
      return `<div class="mini sublab"><span>${esc(name)}</span>${character(sprite, 24, visualOf(kid, input.now), "", false)}</div>`;
    })
    .join("");
  const chip = line ? `<span class="chip${state === "worried" ? " stuck" : ""}">${esc(line)}</span>` : "";
  const time = mins != null ? `<span class="up">${mins} min on task</span>` : "";
  return (
    `<div class="lcd-in drill" style="--c:${sprite.color}">` +
    `<div class="dh"><div class="par">${character(sprite, 36, state, "", false)}${alertHtml(agent, input.acked)}</div>` +
    `<div class="dht"><div class="nm pname big">${esc(agent.bot.toUpperCase())}</div>` +
    `<div class="r2">${chip}${time}</div><div class="mdl">${esc([agent.model, agent.reasoning_effort].filter(Boolean).join(" · "))}</div></div></div>` +
    nowLine(agent.current_activity) +
    (steps ? `<div class="steps"><div class="sh"><span>${esc(steps.toUpperCase())}</span></div></div>` : "") +
    (minis ? `<div class="dsubs"><span>SUBS</span>${minis}</div>` : "") +
    `<div class="toks">${tokenBlock(agent, sprite)}</div>` +
    `<button type="button" class="hint" data-nav="main" data-tauri-drag-region="false">B back</button></div>`
  );
}

function settingsPage(snap: FeedSnapshot, input: ScreenInput): Sections {
  const summary = snap.summary;
  const names = summary
    ? [...new Set(summary.agents.filter((agent) => !agent.parent_id).map((agent) => agent.bot))].sort()
    : [];
  const rows = ["__shell__", ...names];
  const index = rows.length ? input.device.index % rows.length : 0;
  const shell = input.appearance.shell || "lemon-pop";
  const tiles = ["lemon-pop", "smoke", "bubble"]
    .map((id) => `<div class="tile${id === shell ? " on" : ""}"><span>${shellLabel(id)}</span></div>`)
    .join("");
  const characters = names
    .map((bot, i) => {
      const key = characterKey(bot, input.appearance.characters);
      const sprite = spriteByKey(key) ?? spriteFor(bot);
      const on = index === i + 1;
      return (
        `<div class="cr${on ? " sel" : ""}" style="--c:${sprite.color}" data-tauri-drag-region="false">` +
        `<span class="cs2">${character(sprite, 16, "idle", "", false)}</span>` +
        `<span class="cb">${esc(bot)}</span>` +
        `<span class="cv"><span class="cvn">${esc(characterLabel(key))}</span><span class="ix">${POOL.indexOf(key as (typeof POOL)[number]) + 1}/${POOL.length}</span></span></div>`
      );
    })
    .join("");
  const pressed = input.launchAtLogin ? "true" : "false";
  const notify = input.appearance.notifications !== false ? "true" : "false";
  return {
    energy: energy(snap),
    head: `<div class="sth"><span class="nt">SETTINGS</span><span class="dim">${index === 0 ? "B cycles the shell" : "B cycles the character"}</span></div>`,
    shell: `<div class="sec"><span class="px">SHELL</span></div><div class="tiles${index === 0 ? " sel" : ""}">${tiles}</div>`,
    cast: `<div class="sec"><span class="px">CHARACTERS</span><em>${POOL.length}</em></div><div class="crs">${characters}</div>`,
    form:
      `<div class="settings"><div class="sechead"><span class="px">SERVERS</span><span class="dim small">one URL per line</span></div>` +
      `<textarea id="servers" spellcheck="false" rows="3" data-tauri-drag-region="false">${esc(input.servers.join("\n"))}</textarea></div>`,
    error: `<div class="settings err small">${esc(input.settingsError)}</div>`,
    actions:
      `<div class="settings buttons">` +
      `<button class="btn" data-act="save" data-tauri-drag-region="false">SAVE</button>` +
      `<button type="button" class="recent${input.launchAtLogin ? " on" : ""}" data-act="login" data-tauri-drag-region="false" aria-pressed="${pressed}">LAUNCH AT LOGIN</button>` +
      `<button type="button" class="recent${notify === "true" ? " on" : ""}" data-act="notify" data-tauri-drag-region="false" aria-pressed="${notify}">NOTIFY</button>` +
      `<button class="btn" data-act="quit" data-tauri-drag-region="false">QUIT GROKAGATCHI</button></div>`,
    foot: footer("A move · B change · C page", "settings"),
  };
}

export function idsFor(snap: FeedSnapshot | undefined, device: Device, _appearance: LocalSettings): string[] {
  if (device.page === "settings") {
    const names = snap?.summary
      ? [...new Set(snap.summary.agents.filter((agent) => !agent.parent_id).map((agent) => agent.bot))].sort()
      : [];
    return ["__shell__", ...names];
  }
  if (!snap?.summary || device.page === "log") return [];
  const { awake, asleep } = splitBots(snap.summary);
  const list = device.page === "nap" ? asleep : awake;
  return list.map((bot) => bot.lead.id);
}

export function deviceView(snap: FeedSnapshot, input: ScreenInput): { mode: string; sections: Sections } {
  if (input.device.page === "settings") return { mode: "settings", sections: settingsPage(snap, input) };
  const summary = snap.summary;
  if (input.device.drill && summary) {
    const agent = summary.agents.find((item) => item.id === input.device.drill);
    if (agent) return { mode: "drill", sections: { body: drillPage(snap, agent, input) } };
  }
  if (input.device.page === "nap") return { mode: "nap", sections: { body: napPage(snap, input) } };
  if (input.device.page === "log") return { mode: "log", sections: { body: logPage(snap, input) } };
  return { mode: "main", sections: mainSections(snap, input) };
}

export function applyEdit(appearance: LocalSettings, snap: FeedSnapshot | undefined, device: Device, dir: 1 | -1): LocalSettings {
  const ids = idsFor(snap, device, appearance);
  const target = ids[device.index] ?? ids[0];
  if (!target || target === "__shell__") {
    return { ...appearance, shell: cycleShell(appearance.shell, dir) };
  }
  const next = cycleKey(characterKey(target, appearance.characters), dir);
  return { ...appearance, characters: { ...appearance.characters, [target]: next } };
}

export function offlineView(snap: FeedSnapshot): Sections {
  const offline = snap.status === "offline";
  const sprite = spriteFor("Grokagatchi");
  return {
    top: energy(snap),
    body:
      `<div class="offline${offline ? " cell-err" : ""}"><div class="offline-spr">${character(sprite, 72, offline ? "error" : "thinking")}</div>` +
      `<div class="px big" style="color:${offline ? "#ff3b3b" : "#f4f1e8"}">${offline ? "CAN'T REACH SERVER" : "CONNECTING"}</div>` +
      `<div class="url">${esc(snap.server)}</div>` +
      (offline && snap.error ? `<div class="err">${esc(snap.error)}</div>` : "") +
      `<div class="buttons">${offline ? `<button class="btn" data-act="retry" data-tauri-drag-region="false">RETRY</button>` : ""}` +
      `<button class="btn" data-nav="settings" data-tauri-drag-region="false">SETTINGS</button></div></div>`,
  };
}

