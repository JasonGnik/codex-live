// Pure derivations from the typed feed. No DOM, no IPC.
import { spriteFor, type Sprite } from "./sprites";
import { PRIORITY } from "./states";
import type { Agent, Provider, Summary } from "./types.gen";

/** Mirrors `feed::FeedSnapshot` in src-tauri/src/feed.rs. */
export interface FeedSnapshot {
  server: string;
  status: "connecting" | "live" | "offline";
  error: string | null;
  retry_at_ms: number | null;
  summary: Summary | null;
}

/** Mirrors `config::Config` in src-tauri/src/config.rs. */
export interface Config {
  servers: string[];
}

export interface BotView {
  bot: string;
  sprite: Sprite;
  /** The session the playground shows: newest live top-level session, else newest. */
  lead: Agent;
  /** The lead's sub-agents, oldest first so positions stay put as they update. */
  subs: Agent[];
  /** Every top-level session of this bot in the window, newest first. */
  sessions: Agent[];
}

export interface Limit {
  provider: Provider;
  percent: number | null;
  resetsAtMs: number | null;
}

const byStart = (a: Agent, b: Agent) => a.started_at.localeCompare(b.started_at) || a.id.localeCompare(b.id);

export function childrenOf(s: Summary, id: string): Agent[] {
  return s.agents.filter((a) => a.parent_id === id).sort(byStart);
}

export function bots(s: Summary): BotView[] {
  const ids = new Set(s.agents.map((a) => a.id));
  const tops = s.agents.filter((a) => !a.parent_id || !ids.has(a.parent_id));
  const groups = new Map<string, Agent[]>();
  for (const a of tops) groups.set(a.bot, [...(groups.get(a.bot) ?? []), a]);
  const out: BotView[] = [];
  for (const [bot, sessions] of groups) {
    const lead = sessions.find((a) => a.liveness === "live") ?? sessions[0];
    out.push({ bot, sprite: spriteFor(bot), lead, subs: childrenOf(s, lead.id), sessions });
  }
  return out.sort(
    (a, b) => PRIORITY[a.lead.state] - PRIORITY[b.lead.state] || b.lead.last_activity_ms - a.lead.last_activity_ms,
  );
}

/** One entry per provider; only Codex reports limits today. */
export function limits(s: Summary): Limit[] {
  const rl = s.rate_limits;
  const weekly = rl?.weekly;
  const percent = weekly?.used_percent ?? s.weekly_limit_percent ?? null;
  const resets = weekly?.resets_at ?? s.weekly_reset_at ?? null;
  return [{ provider: rl?.provider ?? "codex", percent, resetsAtMs: resets ? resets.epoch * 1000 : null }];
}

export function totals(s: Summary) {
  const subs = s.agents.filter((a) => a.parent_id).length;
  return {
    agents: s.agents.length - subs,
    subs,
    tokens: s.agents.reduce((n, a) => n + a.tokens.total, 0),
  };
}

export function displayName(a: Agent): string {
  return a.nickname ?? a.agent_path?.split("/").pop() ?? a.worktree ?? a.id.slice(0, 8);
}

// ---- formatting

export function k(n: number): string {
  if (n >= 1e6) return `${(n / 1e6).toFixed(2)}M`;
  if (n >= 1e5) return `${(n / 1e3).toFixed(0)}K`;
  if (n >= 1e3) return `${(n / 1e3).toFixed(1)}K`;
  return String(n);
}

export const commas = (n: number) => n.toLocaleString("en-US");

export function duration(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60);
  if (d) return `${d}d ${h}h`;
  if (h) return `${h}h ${m}m`;
  if (m) return `${m}m ${s % 60}s`;
  return `${s}s`;
}

const CT = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/Chicago",
  weekday: "short",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/** "Mon 09:00 CT": limit resets are shown in America/Chicago. */
export function ctWhen(ms: number): string {
  const p = Object.fromEntries(CT.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return `${p.weekday} ${p.hour}:${p.minute} CT`;
}

export function clock(iso: string | number): string {
  return new Date(iso).toLocaleTimeString("en-GB", { hour12: false });
}

export function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}
