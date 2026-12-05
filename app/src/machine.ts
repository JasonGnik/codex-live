// One table drives both the footer and the buttons.
// A hint is shown only when its action exists. Pressing a hidden key does nothing.
// C order is Main, Sleeping, Friends, Settings. The bot page sits under Main.
// The activity log sits under the bot page. It is not a C stop, and the dots stay on Main.

import { gridFor, pageCount, sheetOf } from "./layout";

export const PAGE_ORDER = ["main", "sleeping", "friends", "settings"] as const;

export type Page = (typeof PAGE_ORDER)[number];

export interface Device {
  page: Page;
  index: number;
  drill: string | null;
  /** Which row is selected on the bot page. 0 is the main agent. */
  row: number;
  /** Agent whose log is open. Null on every other screen. */
  log: string | null;
  /** Zero-based page of that log. Screen-only stays on 0. */
  logPage: number;
}

export type Input = "next" | "open" | "page" | "home";

export type Key = "A" | "B" | "C";

export interface ActionContext {
  /** Ids the current page moves through. On the bot page these are the working bots. */
  ids: string[];
  /** Working bots, used so the bot page can step to the next one. */
  awake: string[];
  /** Parallel to `awake` and to settings ids: the words a hint may print. */
  nameOf: (id: string) => string;
  /** What B does to the selected settings row. */
  settingsVerb: string;
  /** Settings index of the GitHub row. Friends uses it. */
  githubIndex: number;
  /** True when Main has 10 or more working bots. */
  paged: boolean;
  /** Lead id, then the helpers A can reach. Empty off the bot page. */
  rows: string[];
  /** The name a hint may print for a bot-page row. */
  rowName: (id: string) => string;
  /** The bot the log belongs to. Back names this, including from a helper. */
  botName: string;
  /** Pages in the open log. 1 hides A, including the screen-only log. */
  logPages: number;
}

export interface Action {
  key: Key;
  input: Input;
  label: string;
  /** The name inside `label`. The footer ellipsizes this part and leaves the rest whole. */
  hintName?: string;
  apply: (device: Device, ctx: ActionContext) => Step;
}

export interface Step {
  device: Device;
  /** Settings values only. +1 is B, -1 is hold B. */
  edit: 1 | -1 | null;
  advanced: boolean;
  github: boolean;
}

const noop = (device: Device): Step => ({ device, edit: null, advanced: false, github: false });

export function device(): Device {
  return freshDevice("main", 0);
}

function freshDevice(page: Page, index: number): Device {
  return { page, index, drill: null, row: 0, log: null, logPage: 0 };
}

function wrap(index: number, count: number): number {
  if (count <= 0) return 0;
  return ((index % count) + count) % count;
}

function name(ctx: ActionContext, id: string | undefined): string {
  if (!id) return "";
  return ctx.nameOf(id) || "bot";
}

function go(_device: Device, page: Page, index = 0): Step {
  return { device: freshDevice(page, index), edit: null, advanced: false, github: false };
}

/** The actions a press can take right now. The footer prints this list and nothing else. */
export function actions(device: Device, ctx: ActionContext): Action[] {
  if (device.log) return logActions(device, ctx);
  if (device.drill) return botActions(device, ctx);
  if (device.page === "sleeping") return sleepingActions(device, ctx);
  if (device.page === "friends") return friendsActions();
  if (device.page === "settings") return settingsActions(device, ctx);
  return mainActions(device, ctx);
}

function logActions(device: Device, ctx: ActionContext): Action[] {
  const pages = Math.max(1, ctx.logPages);
  const out: Action[] = [];
  if (pages > 1) {
    const next = wrap(device.logPage + 1, pages);
    out.push({
      key: "A",
      input: "next",
      label: `Next page (${next + 1}/${pages})`,
      apply: (current) => ({
        device: { ...current, logPage: wrap(current.logPage + 1, pages) },
        edit: null,
        advanced: false,
        github: false,
      }),
    });
  }
  const backName = ctx.botName || "Main";
  out.push({
    key: "B",
    input: "open",
    label: `Back to ${backName}`,
    hintName: backName,
    apply: (current) => ({
      device: { ...current, log: null, logPage: 0 },
      edit: null,
      advanced: false,
      github: false,
    }),
  });
  out.push({
    key: "C",
    input: "page",
    label: "Sleeping",
    apply: () => go(device, "sleeping"),
  });
  return out;
}

function botActions(device: Device, ctx: ActionContext): Action[] {
  const rows = ctx.rows.length ? ctx.rows : device.drill ? [device.drill] : [];
  const at = wrap(device.row, Math.max(rows.length, 1));
  const selected = rows[at] ?? device.drill ?? "";
  const out: Action[] = [];
  if (rows.length > 1) {
    const nextAt = wrap(at + 1, rows.length);
    const next = rows[nextAt];
    // The last helper wraps to this bot. That is not a next step, so A stays hidden.
    if (next && next !== device.drill) {
      const nextName = ctx.rowName(next) || "bot";
      out.push({
        key: "A",
        input: "next",
        label: `Next: ${nextName}`,
        hintName: nextName,
        apply: (current) => ({
          device: { ...current, row: wrap(current.row + 1, rows.length) },
          edit: null,
          advanced: false,
          github: false,
        }),
      });
    }
  }
  if (selected) {
    const openName = ctx.rowName(selected) || "bot";
    out.push({
      key: "B",
      input: "open",
      label: `Open ${openName} log`,
      hintName: openName,
      apply: (current) => ({
        device: { ...current, log: selected, logPage: 0 },
        edit: null,
        advanced: false,
        github: false,
      }),
    });
  }
  out.push({
    key: "C",
    input: "page",
    label: "Sleeping",
    apply: () => go(device, "sleeping"),
  });
  return out;
}

function mainActions(device: Device, ctx: ActionContext): Action[] {
  const count = ctx.ids.length;
  const out: Action[] = [];
  const selected = ctx.ids[device.index] ?? ctx.ids[0];
  if (count >= 10 && ctx.paged) {
    const pages = pageCount(count);
    const sheet = sheetOf(device.index, count);
    const nextSheet = (sheet + 1) % pages;
    out.push({
      key: "A",
      input: "next",
      label: `Next page (${nextSheet + 1}/${pages})`,
      apply: (current) => ({
        device: { ...current, index: nextSheet * gridFor(count).pageSize, drill: null },
        edit: null,
        advanced: false,
        github: false,
      }),
    });
  } else if (count >= 2) {
    out.push({
      key: "A",
      input: "next",
      label: "Next bot",
      apply: (current) => ({
        device: { ...current, index: wrap(current.index + 1, count), drill: null },
        edit: null,
        advanced: false,
        github: false,
      }),
    });
  }
  if (count >= 1 && selected) {
    const openName = name(ctx, selected);
    out.push({
      key: "B",
      input: "open",
      label: `Open ${openName}`,
      hintName: openName,
      apply: (current) => ({
        device: { ...current, page: "main", drill: selected, index: Math.max(0, ctx.ids.indexOf(selected)), row: 0, log: null, logPage: 0 },
        edit: null,
        advanced: false,
        github: false,
      }),
    });
  }
  out.push({
    key: "C",
    input: "page",
    label: count === 0 ? "See who is sleeping" : "Sleeping",
    apply: () => go(device, "sleeping"),
  });
  return out;
}

function sleepingActions(device: Device, ctx: ActionContext): Action[] {
  const count = ctx.ids.length;
  const out: Action[] = [];
  const selected = ctx.ids[wrap(device.index, Math.max(count, 1))] ?? ctx.ids[0];
  if (count >= 2) {
    out.push({
      key: "A",
      input: "next",
      label: "Next bot",
      apply: (current) => ({
        device: { ...current, index: wrap(current.index + 1, count), drill: null },
        edit: null,
        advanced: false,
        github: false,
      }),
    });
  }
  if (selected) {
    const openName = name(ctx, selected);
    out.push({
      key: "B",
      input: "open",
      label: `Open ${openName}`,
      hintName: openName,
      apply: (current) => ({
        device: { ...current, drill: selected, index: Math.max(0, ctx.ids.indexOf(selected)), row: 0, log: null, logPage: 0 },
        edit: null,
        advanced: false,
        github: false,
      }),
    });
  }
  out.push({
    key: "C",
    input: "page",
    label: "Friends",
    apply: () => go(device, "friends"),
  });
  return out;
}

function friendsActions(): Action[] {
  return [
    {
      key: "B",
      input: "open",
      label: "Go to Connect GitHub",
      apply: (_current, ctx) => ({
        device: freshDevice("settings", Math.max(0, ctx.githubIndex)),
        edit: null,
        advanced: false,
        github: false,
      }),
    },
    {
      key: "C",
      input: "page",
      label: "Settings",
      apply: () => go(device(), "settings"),
    },
  ];
}

function settingsActions(device: Device, ctx: ActionContext): Action[] {
  const count = ctx.ids.length;
  const selected = ctx.ids[wrap(device.index, Math.max(count, 1))] ?? "__shell__";
  return [
    {
      key: "A",
      input: "next",
      label: "Next row",
      apply: (current) => ({
        device: { ...current, index: wrap(current.index + 1, count), drill: null },
        edit: null,
        advanced: false,
        github: false,
      }),
    },
    {
      key: "B",
      input: "open",
      label: ctx.settingsVerb,
      apply: (current) => {
        if (selected === "__github__") return { device: current, edit: null, advanced: false, github: true };
        if (selected === "__advanced__") return { device: current, edit: null, advanced: true, github: false };
        return { device: current, edit: 1, advanced: false, github: false };
      },
    },
    {
      key: "C",
      input: "page",
      label: "Main",
      apply: () => go(device, "main"),
    },
  ];
}

export function reduce(device: Device, input: Input, ctx: ActionContext): Step {
  if (input === "home") return go(device, "main");
  const action = actions(device, ctx).find((item) => item.input === input);
  if (!action) return noop(device);
  return action.apply(device, ctx);
}

/** Hold B steps a settings value backward. It is not a footer hint. */
export function holdOpen(device: Device): Step {
  if (device.page === "settings" && !device.drill) return { device, edit: -1, advanced: false, github: false };
  return noop(device);
}

export function openBot(device: Device, id: string, index: number): Device {
  return { ...device, drill: id, index, row: 0, log: null, logPage: 0 };
}

/** Select a bot-page row without opening it. */
export function selectRow(device: Device, row: number): Device {
  return { ...device, row, log: null, logPage: 0 };
}

/** Open the log for the row that is already selected. */
export function openLog(device: Device, id: string): Device {
  return { ...device, log: id, logPage: 0 };
}

/** Header pager on a log. Wraps. One page does not move. */
export function turnLog(device: Device, dir: 1 | -1, pages: number): Device {
  if (!device.log || pages <= 1) return device;
  return { ...device, logPage: wrap(device.logPage + dir, pages) };
}

/** Left or right pager arrow. A is the right arrow when Main is paged. */
export function turnSheet(device: Device, dir: 1 | -1, count: number): Device {
  const size = gridFor(count).pageSize;
  const pages = pageCount(count);
  if (count < 10 || size === 0) return device;
  const sheet = wrap(sheetOf(device.index, count) + dir, pages);
  return { ...device, index: sheet * size, drill: null };
}
