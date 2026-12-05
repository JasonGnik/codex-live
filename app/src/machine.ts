// One page and button state machine. The UI asks this what changed, then renders.
//
// Page order leaves a slot for Friends (the social layer, not in this build).
// Cycling uses SHOWN, so inserting Friends later is one list change.
// A moves to the next item. B opens or goes back, and on Settings it changes the
// selected value. Hold B is the previous item, or the previous value on Settings.
// C advances a page, including out of a drill. Hold C returns to Main.

export const PAGE_ORDER = ["main", "nap", "log", "friends", "settings"] as const;

export type Slot = (typeof PAGE_ORDER)[number];

/** Pages the shell actually shows. `friends` stays in PAGE_ORDER and out of this list. */
export const SHOWN = ["main", "nap", "log", "settings"] as const;

export type Page = (typeof SHOWN)[number];

export interface Device {
  page: Page;
  index: number;
  drill: string | null;
}

export type Input = "next" | "prev" | "open" | "page" | "home";

export interface Step {
  device: Device;
  /** Settings only: B is +1, hold B is -1. Every other press is null. */
  edit: 1 | -1 | null;
}

const wrap = (index: number, count: number) => (count <= 0 ? 0 : ((index % count) + count) % count);

export function device(): Device {
  return { page: "main", index: 0, drill: null };
}

export function reduce(device: Device, input: Input, ids: readonly string[]): Step {
  if (input === "home") return { device: { page: "main", index: 0, drill: null }, edit: null };
  if (input === "page") {
    const at = SHOWN.indexOf(device.page);
    const page = SHOWN[(at + 1) % SHOWN.length];
    return { device: { page, index: 0, drill: null }, edit: null };
  }
  if (input === "next") {
    const index = wrap(device.index + 1, ids.length);
    return { device: { ...device, index, drill: device.drill ? (ids[index] ?? null) : null }, edit: null };
  }
  if (input === "prev") {
    if (device.page === "settings") return { device, edit: -1 };
    const index = wrap(device.index - 1, ids.length);
    return { device: { ...device, index, drill: device.drill ? (ids[index] ?? null) : null }, edit: null };
  }
  if (device.page === "settings") return { device, edit: 1 };
  if (device.drill) return { device: { ...device, drill: null }, edit: null };
  if (device.page === "log") return { device: { page: "main", index: 0, drill: null }, edit: null };
  const id = ids[device.index];
  if (!id) return { device, edit: null };
  return { device: { ...device, drill: id }, edit: null };
}
