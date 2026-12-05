import "@fontsource/press-start-2p/400.css";
import "@fontsource/ibm-plex-mono/400.css";
import "@fontsource/ibm-plex-mono/600.css";
import "./design/playground.css";
import "./app.css";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { applyChrome, type WindowState } from "./chrome";
import { device as fresh, reduce, type Device, type Input } from "./machine";
import { duration, type Config, type FeedSnapshot } from "./model";
import { DEFAULT_SHELL_ID, installShell, paintCharm, type LocalSettings } from "./shell";
import { alertKey, applyEdit, deviceView, idsFor, offlineView, type ScreenInput } from "./view";

const deviceEl = document.getElementById("device")!;
let appearance: LocalSettings = { shell: DEFAULT_SHELL_ID, characters: {}, notifications: true };
installShell(deviceEl, appearance.shell);
const root = document.getElementById("app")!;
let snap: FeedSnapshot | undefined;
let config: Config = { servers: [] };
let chrome: WindowState = {
  placement: "expanded",
  x: null,
  y: null,
  launch_at_login: true,
  width: 400,
  height: 500,
  scale: 1,
  screen: false,
  screen_scale: 2,
};
let ui: Device = fresh();
let settingsError = "";
let visible = !document.hidden;
let charmDragged = false;
const acked = new Set<string>();
const notified = new Set<string>();

const ALERT_WORD = { finished: "Finished", error: "Error", needs_you: "Needs you" } as const;

function ticking() {
  return visible && chrome.placement === "expanded" && !document.hidden;
}

function syncPause() {
  document.body.classList.toggle("paused", !ticking());
}

let shown = { mode: "", keys: "" };
let cache = new Map<string, string>();

function patch(mode: string, sections: Record<string, string>) {
  const keys = Object.keys(sections).join("|");
  if (mode !== shown.mode || keys !== shown.keys) {
    root.className = `screen ${mode}`;
    root.innerHTML = Object.entries(sections)
      .map(([key, html]) => `<div data-sec="${key}" style="display:contents">${html}</div>`)
      .join("");
    if (mode !== shown.mode) window.scrollTo(0, 0);
    shown = { mode, keys };
    cache = new Map(Object.entries(sections));
    return;
  }
  for (const [key, html] of Object.entries(sections)) {
    if (cache.get(key) === html) continue;
    const node = root.querySelector(`[data-sec="${CSS.escape(key)}"]`);
    if (!node) continue;
    node.innerHTML = html;
    cache.set(key, html);
  }
}

function screen(): ScreenInput {
  return {
    device: ui,
    appearance,
    launchAtLogin: chrome.launch_at_login,
    servers: config.servers,
    settingsError,
    acked,
    now: Date.now(),
  };
}

function render() {
  syncPause();
  paintCharm(snap, appearance.characters);
  if (!ticking() || !snap) return;
  if (ui.page === "settings") patch("settings", deviceView(snap, screen()).sections);
  else if (snap.status === "offline" || !snap.summary) patch("offline", offlineView(snap));
  else {
    const view = deviceView(snap, screen());
    patch(view.mode, view.sections);
  }
  tick();
  void announce();
}

function tick() {
  const now = Date.now();
  for (const el of root.querySelectorAll<HTMLElement>("[data-until]")) {
    const left = Number(el.dataset.until) - now;
    el.textContent = left > 0 ? duration(left) : "now";
  }
}

function ack() {
  if (!snap?.summary) return;
  for (const agent of snap.summary.agents) {
    const key = alertKey(agent);
    if (key) acked.add(key);
  }
}

async function announce() {
  if (!snap?.summary || appearance.notifications === false) return;
  for (const agent of snap.summary.agents) {
    const key = alertKey(agent);
    if (!key || notified.has(key)) continue;
    notified.add(key);
    const word = ALERT_WORD[agent.attention as keyof typeof ALERT_WORD];
    if (!word) continue;
    try {
      await invoke("notify", { title: "Grokagatchi", body: `${agent.bot}: ${word}` });
    } catch {
      // A desktop without the plugin still shows the on-screen alert.
    }
  }
}

function press(input: Input) {
  ack();
  const step = reduce(ui, input, idsFor(snap, ui, appearance));
  ui = step.device;
  if (step.edit) {
    appearance = applyEdit(appearance, snap, ui, step.edit);
    installShell(deviceEl, appearance.shell);
    void invoke<LocalSettings>("set_appearance", { settings: appearance })
      .then((saved) => {
        appearance = { ...appearance, ...saved };
      })
      .catch((err) => {
        settingsError = String(err);
        render();
      });
  }
  settingsError = input === "page" || input === "home" ? "" : settingsError;
  render();
}

function goSettings() {
  ui = { page: "settings", index: 0, drill: null };
  settingsError = "";
  render();
}

function goMain() {
  ui = { page: "main", index: 0, drill: null };
  settingsError = "";
  render();
}

document.addEventListener("click", async (event) => {
  const target = event.target as HTMLElement;
  if (target.closest("#charm")) return;
  const nav = target.closest<HTMLElement>("[data-nav]")?.dataset.nav;
  if (nav === "settings") return goSettings();
  if (nav === "main") return goMain();
  const act = target.closest<HTMLElement>("[data-act]")?.dataset.act;
  if (act === "collapse" || act === "expand") return;
  if (act === "retry") return invoke("retry_now");
  if (act === "quit") return invoke("quit");
  if (act === "next") return press("next");
  if (act === "open") return press("open");
  if (act === "page") return press("page");
  if (act === "login") {
    const enabled = target.closest<HTMLElement>("[data-act=login]")?.getAttribute("aria-pressed") !== "true";
    try {
      chrome = await invoke<WindowState>("set_launch_at_login", { enabled });
      applyChrome(chrome);
      settingsError = "";
    } catch (err) {
      settingsError = String(err);
    }
    render();
    return;
  }
  if (act === "notify") {
    appearance = { ...appearance, notifications: appearance.notifications === false };
    installShell(deviceEl, appearance.shell);
    try {
      appearance = { ...appearance, ...(await invoke<LocalSettings>("set_appearance", { settings: appearance })) };
      settingsError = "";
    } catch (err) {
      settingsError = String(err);
    }
    render();
    return;
  }
  if (act === "save") {
    const text = (document.getElementById("servers") as HTMLTextAreaElement | null)?.value ?? "";
    try {
      config = await invoke<Config>("set_servers", { servers: text.split("\n") });
      goMain();
    } catch (err) {
      settingsError = String(err);
      render();
    }
    return;
  }
  const shellPick = target.closest<HTMLElement>("[data-shell-pick]")?.dataset.shellPick;
  if (shellPick) {
    appearance = { ...appearance, shell: shellPick };
    installShell(deviceEl, appearance.shell);
    ui = { ...ui, page: "settings", index: 0, drill: null };
    try {
      appearance = { ...appearance, ...(await invoke<LocalSettings>("set_appearance", { settings: appearance })) };
      settingsError = "";
    } catch (err) {
      settingsError = String(err);
    }
    render();
    return;
  }
  const picked = target.closest<HTMLElement>("[data-pick]")?.dataset.pick;
  if (picked && ui.page === "settings") {
    const ids = idsFor(snap, ui, appearance);
    const index = ids.indexOf(picked);
    if (index < 0) return;
    if (ui.index === index) press("open");
    else {
      ui = { ...ui, index };
      render();
    }
    return;
  }
  if (act) return;
  const id = target.closest<HTMLElement>("[data-id]")?.dataset.id;
  if (id && ui.page !== "settings" && snap?.summary) {
    const ids = idsFor(snap, ui, appearance);
    const index = ids.indexOf(id);
    ui = { ...ui, drill: id, index: index >= 0 ? index : ui.index };
    render();
  }
});

document.addEventListener("keydown", (event) => {
  const typing = (event.target as HTMLElement).closest("textarea, input");
  if (event.key === "Escape") {
    event.preventDefault();
    void place("collapsed");
    return;
  }
  if (typing && event.key !== "Tab") return;
  if (event.key === "ArrowRight") {
    event.preventDefault();
    press("next");
  } else if (event.key === "ArrowLeft") {
    event.preventDefault();
    press("prev");
  } else if (event.key === "Enter") {
    event.preventDefault();
    press("open");
  } else if (event.key === "Tab" || event.key === "l" || event.key === "L") {
    event.preventDefault();
    press("page");
  }
});

let holdTimer = 0;
let held = false;
document.addEventListener("pointerdown", (event) => {
  const act = (event.target as HTMLElement).closest<HTMLElement>("[data-act]")?.dataset.act;
  if (act !== "page" && act !== "open") return;
  held = false;
  window.clearTimeout(holdTimer);
  holdTimer = window.setTimeout(() => {
    held = true;
    if (act === "page") press("home");
    else press("prev");
  }, 600);
});
document.addEventListener("pointerup", () => window.clearTimeout(holdTimer));
document.addEventListener(
  "click",
  (event) => {
    if (!held) return;
    held = false;
    event.preventDefault();
    event.stopPropagation();
  },
  true,
);

document.addEventListener("visibilitychange", () => {
  visible = !document.hidden;
  render();
});

const BLOCK_DRAG = "button, a, input, textarea, select, [data-tauri-drag-region='false'], [data-id]";

document.addEventListener(
  "mousedown",
  (event) => {
    if (event.button !== 0) return;
    const target = event.target as HTMLElement;
    if (target.closest("#charm") || target.closest(".grip")) return;
    if (document.body.dataset.surface === "screen" && target.closest(".tb") && !target.closest("button, a, [data-id]")) {
      event.preventDefault();
      event.stopPropagation();
      void invoke("drag_window");
      return;
    }
    if (target.closest(BLOCK_DRAG)) return;
    if (!target.closest("[data-tauri-drag-region]")) return;
    event.preventDefault();
    event.stopPropagation();
    void invoke("drag_window");
  },
  true,
);

function clampScale(scale: number, screen: boolean) {
  const min = screen ? 1.25 : 0.8;
  const max = screen ? 3 : 1.75;
  if (!Number.isFinite(scale)) return screen ? 2 : 1;
  return Math.min(max, Math.max(min, Math.round(scale * 100) / 100));
}

let grip: { x: number; y: number; start: number; baseW: number; baseH: number; corner: string; screen: boolean; next: number } | null = null;

document.addEventListener("pointerdown", (event) => {
  const handle = (event.target as HTMLElement).closest<HTMLElement>(".grip");
  if (!handle || event.button !== 0 || document.body.dataset.placement === "collapsed") return;
  event.preventDefault();
  event.stopPropagation();
  const screen = document.body.dataset.surface === "screen";
  const start = screen ? chrome.screen_scale : chrome.scale;
  grip = {
    x: event.clientX,
    y: event.clientY,
    start,
    baseW: screen ? 260 : 400,
    baseH: screen ? 248 : 500,
    corner: handle.dataset.corner ?? "se",
    screen,
    next: start,
  };
});

document.addEventListener("pointermove", (event) => {
  if (!grip) return;
  const dx = event.clientX - grip.x;
  const dy = event.clientY - grip.y;
  const growX = grip.corner.includes("e") ? dx : -dx;
  const growY = grip.corner.includes("s") ? dy : -dy;
  const sx = (grip.baseW * grip.start + growX) / grip.baseW;
  const sy = (grip.baseH * grip.start + growY) / grip.baseH;
  grip.next = clampScale(Math.abs(growX) >= Math.abs(growY) ? sx : sy, grip.screen);
  document.documentElement.style.setProperty("--ui-scale", String(grip.next));
});

document.addEventListener("pointerup", () => {
  if (!grip) return;
  const next = grip.next;
  grip = null;
  void invoke<WindowState>("set_scale", { scale: next }).then(async (state) => {
    chrome = state;
    applyChrome(chrome);
    await fit();
  });
});

document.addEventListener("dblclick", (event) => {
  const target = event.target as HTMLElement;
  if (!target.closest(".lcd")) return;
  if (target.closest("button, a, input, textarea, select, .row, .cot, .cr, .tile, .grip")) return;
  event.preventDefault();
  const enabled = document.body.dataset.surface !== "screen";
  void invoke<WindowState>("set_screen", { enabled }).then(async (state) => {
    chrome = state;
    applyChrome(chrome);
    render();
    await fit();
  });
});

let charmPress: { x: number; y: number; moved: boolean } | null = null;
document.addEventListener("mousedown", (event) => {
  if (event.button !== 0) return;
  if (!(event.target as HTMLElement).closest("#charm")) return;
  charmPress = { x: event.clientX, y: event.clientY, moved: false };
});
document.addEventListener("mousemove", (event) => {
  if (!charmPress || charmPress.moved) return;
  if (Math.hypot(event.clientX - charmPress.x, event.clientY - charmPress.y) < 5) return;
  charmPress.moved = true;
  charmDragged = true;
  void invoke("drag_window");
});
document.addEventListener("mouseup", (event) => {
  const pressAt = charmPress;
  charmPress = null;
  if (!pressAt || pressAt.moved) return;
  if ((event.target as HTMLElement).closest("#charm")) void place("expanded");
});
document.addEventListener(
  "click",
  (event) => {
    const target = event.target as HTMLElement;
    if (target.closest("#charm") && charmDragged) {
      event.preventDefault();
      event.stopPropagation();
      charmDragged = false;
      return;
    }
    if (target.closest<HTMLElement>("[data-act]")?.dataset.act === "collapse") void place("collapsed");
  },
  true,
);

async function place(placement: WindowState["placement"]) {
  chrome = await invoke<WindowState>("set_placement", { placement });
  applyChrome(chrome);
  render();
  await fit();
}

async function fit() {
  const el = document.getElementById(chrome.placement === "collapsed" ? "charm" : "shell");
  if (!el) return;
  const box = el.getBoundingClientRect();
  await invoke("fit_window", { width: box.width, height: box.height });
}

async function start() {
  document.title = "Grokagatchi";
  applyChrome(chrome);
  await listen<FeedSnapshot>("feed", (event) => {
    snap = event.payload;
    render();
  });
  await listen<boolean>("popup-visible", (event) => {
    visible = event.payload;
    render();
  });
  try {
    chrome = await invoke<WindowState>("window_state");
    applyChrome(chrome);
  } catch {
    // The shell still shows. A missing command must not leave the widget blank.
  }
  try {
    const saved = await invoke<LocalSettings>("get_settings");
    appearance = { ...saved, notifications: saved.notifications ?? true, characters: saved.characters ?? {} };
    installShell(deviceEl, appearance.shell);
  } catch {
    // Lemon Pop stays. A missing settings file must not blank the LCD.
  }
  config = await invoke<Config>("get_config");
  if (!snap) snap = await invoke<FeedSnapshot>("feed_snapshot");
  render();
  await fit();
  window.setInterval(() => {
    if (ticking()) tick();
  }, 1000);
}

start();
