// One table drives both the footer and the buttons.
// A hint is shown only when its action exists. Pressing a hidden key does nothing.
// C order is Main, Sleeping, Friends, Settings. The bot page sits under Main:
// C from a bot goes to Sleeping, and the dots stay on Main.

import { gridFor, pageCount, sheetOf } from "./layout";

export const PAGE_ORDER = ["main", "sleeping", "friends", "settings"] as const;

export type Page = (typeof PAGE_ORDER)[number];

export interface Device {
  page: Page;
  index: number;
  drill: string | null;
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
}

export interface Action {
  key: Key;
  input: Input;
  label: string;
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
  return { page: "main", index: 0, drill: null };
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
  return { device: { page, index, drill: null }, edit: null, advanced: false, github: false };
}

/** The actions a press can take right now. The footer prints this list and nothing else. */
export function actions(device: Device, ctx: ActionContext): Action[] {
  if (device.drill) return botActions(device, ctx);
  if (device.page === "sleeping") return sleepingActions(device, ctx);
  if (device.page === "friends") return friendsActions();
  if (device.page === "settings") return settingsActions(device, ctx);
  return mainActions(device, ctx);
}

function botActions(device: Device, ctx: ActionContext): Action[] {
  const out: Action[] = [];
  const at = ctx.awake.indexOf(device.drill ?? "");
  const nextId = ctx.awake.length > 1 ? ctx.awake[wrap((at < 0 ? -1 : at) + 1, ctx.awake.length)] : undefined;
  if (nextId && nextId !== device.drill) {
    out.push({
      key: "A",
      input: "next",
      label: `Next: ${name(ctx, nextId)}`,
      apply: (current) => ({
        device: { ...current, page: "main", drill: nextId, index: Math.max(0, ctx.awake.indexOf(nextId)) },
        edit: null,
        advanced: false,
        github: false,
      }),
    });
  }
  out.push({
    key: "B",
    input: "open",
    label: "Back to Main",
    apply: (current) => ({ device: { ...current, page: "main", drill: null }, edit: null, advanced: false, github: false }),
  });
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
    out.push({
      key: "B",
      input: "open",
      label: `Open ${name(ctx, selected)}`,
      apply: (current) => ({
        device: { ...current, page: "main", drill: selected, index: Math.max(0, ctx.ids.indexOf(selected)) },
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
    out.push({
      key: "B",
      input: "open",
      label: `Open ${name(ctx, selected)}`,
      apply: (current) => ({
        device: { ...current, drill: selected, index: Math.max(0, ctx.ids.indexOf(selected)) },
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
        device: { page: "settings", index: Math.max(0, ctx.githubIndex), drill: null },
        edit: null,
        advanced: false,
        github: false,
      }),
    },
    {
      key: "C",
      input: "page",
      label: "Settings",
      apply: () => go({ page: "friends", index: 0, drill: null }, "settings"),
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
  return { ...device, drill: id, index };
}

/** Left or right pager arrow. A is the right arrow when Main is paged. */
export function turnSheet(device: Device, dir: 1 | -1, count: number): Device {
  const size = gridFor(count).pageSize;
  const pages = pageCount(count);
  if (count < 10 || size === 0) return device;
  const sheet = wrap(sheetOf(device.index, count) + dir, pages);
  return { ...device, index: sheet * size, drill: null };
}
