import "@fontsource/press-start-2p/400.css";
import "@fontsource/ibm-plex-mono/400.css";
import "@fontsource/ibm-plex-mono/600.css";
import "./design/playground.css";
import "./app.css";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { applyChrome, type WindowState } from "./chrome";
import { duration, type Config, type FeedSnapshot } from "./model";
import { DEFAULT_SHELL_ID, installShell, paintCharm, resolveShell, type LocalSettings } from "./shell";
import { drillView, mainView, offlineView, settingsView, type Sections } from "./view";

type Route = { kind: "main" } | { kind: "drill"; id: string } | { kind: "settings" };

const device = document.getElementById("device")!;
let appearance: LocalSettings = { shell: DEFAULT_SHELL_ID, characters: {} };
installShell(device, resolveShell(appearance.shell));
const root = document.getElementById("app")!;
let snap: FeedSnapshot | undefined;
let config: Config = { servers: [] };
let chrome: WindowState = {
  placement: "expanded",
  x: null,
  y: null,
  launch_at_login: true,
  width: 480,
  height: 720,
};
let route: Route = { kind: "main" };
let recent = false;
let settingsError = "";
let visible = !document.hidden;
/** Set when a charm press turned into a drag, so the click does not expand it. */
let charmDragged = false;
const seen = new Map<string, number>();

function observe(s: FeedSnapshot) {
  if (!s.summary) return;
  // Agents in the first summary we ever see are not "new"; later arrivals get the spawn pop.
  const at = seen.size ? Date.now() : -Infinity;
  for (const a of s.summary.agents) if (!seen.has(a.id)) seen.set(a.id, at);
}

let shown = { mode: "", keys: "" };
let cache = new Map<string, string>();

/** Rebuilds the screen when its set of sections changes, otherwise patches changed sections only. */
function patch(mode: string, sections: Sections) {
  const keys = Object.keys(sections).join("|");
  if (mode !== shown.mode || keys !== shown.keys) {
    root.className = `screen ${mode}`;
    root.innerHTML = Object.entries(sections)
      .map(([k, html]) => `<div data-sec="${k}" style="display:contents">${html}</div>`)
      .join("");
    if (mode !== shown.mode) window.scrollTo(0, 0);
    shown = { mode, keys };
    cache = new Map(Object.entries(sections));
    return;
  }
  for (const [k, html] of Object.entries(sections)) {
    if (cache.get(k) === html) continue;
    root.querySelector(`[data-sec="${CSS.escape(k)}"]`)!.innerHTML = html;
    cache.set(k, html);
  }
}

function render() {
  if (!visible || !snap) return;
  if (route.kind === "settings") {
    patch("settings", settingsView(snap, config.servers, settingsError, chrome.launch_at_login));
  } else if (snap.status === "offline" || !snap.summary) {
    patch("offline", offlineView(snap));
  } else if (route.kind === "drill") {
    const d = drillView(snap, route.id);
    if (!d) {
      route = { kind: "main" };
      return render();
    }
    patch("drill", d);
  } else {
    patch("main", mainView(snap, { now: Date.now(), seen, recent }));
  }
  tick();
}

function tick() {
  const now = Date.now();
  for (const el of root.querySelectorAll<HTMLElement>("[data-since]"))
    el.textContent = duration(now - Number(el.dataset.since));
  for (const el of root.querySelectorAll<HTMLElement>("[data-until]")) {
    const left = Number(el.dataset.until) - now;
    el.textContent = left > 0 ? duration(left) : "now";
  }
}

function setVisible(v: boolean) {
  visible = v;
  document.body.classList.toggle("paused", !v);
  if (v) render();
}

function go(r: Route) {
  route = r;
  settingsError = "";
  render();
}

root.addEventListener("click", async (e) => {
  const t = e.target as HTMLElement;
  const nav = t.closest<HTMLElement>("[data-nav]")?.dataset.nav;
  if (nav) return go(nav === "settings" ? { kind: "settings" } : { kind: "main" });
  const act = t.closest<HTMLElement>("[data-act]")?.dataset.act;
  if (act === "retry") return invoke("retry_now");
  if (act === "quit") return invoke("quit");
  if (act === "recent") {
    recent = !recent;
    await invoke("set_recent", { recent });
    render();
    return;
  }
  if (act === "login") {
    const enabled = t.closest<HTMLElement>("[data-act=login]")?.getAttribute("aria-pressed") !== "true";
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
  if (act === "save") {
    const text = (document.getElementById("servers") as HTMLTextAreaElement).value;
    try {
      config = await invoke<Config>("set_servers", { servers: text.split("\n") });
      go({ kind: "main" });
    } catch (err) {
      settingsError = String(err);
      render();
    }
    return;
  }
  const id = t.closest<HTMLElement>("[data-id]")?.dataset.id;
  if (id && route.kind !== "settings") go({ kind: "drill", id });
});

document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && route.kind !== "main") go({ kind: "main" });
});
document.addEventListener("visibilitychange", () => setVisible(!document.hidden));

const BLOCK_DRAG = "button, a, input, textarea, select, [data-tauri-drag-region='false'], [data-id]";

document.addEventListener(
  "mousedown",
  (e) => {
    if (e.button !== 0) return;
    const target = e.target as HTMLElement;
    if (target.closest("#charm")) return;
    if (target.closest(BLOCK_DRAG)) return;
    if (!target.closest("[data-tauri-drag-region]")) return;
    e.preventDefault();
    e.stopPropagation();
    void invoke("drag_window");
  },
  true,
);

let charmPress: { x: number; y: number; moved: boolean } | null = null;
document.addEventListener("mousedown", (e) => {
  if (e.button !== 0) return;
  const target = e.target as HTMLElement;
  if (!target.closest("#charm")) return;
  charmPress = { x: e.clientX, y: e.clientY, moved: false };
});
document.addEventListener("mousemove", (e) => {
  if (!charmPress || charmPress.moved) return;
  if (Math.hypot(e.clientX - charmPress.x, e.clientY - charmPress.y) < 5) return;
  charmPress.moved = true;
  charmDragged = true;
  void invoke("drag_window");
});
document.addEventListener("mouseup", (e) => {
  const press = charmPress;
  charmPress = null;
  if (!press || press.moved) return;
  if ((e.target as HTMLElement).closest("#charm")) void place("expanded");
});
document.addEventListener(
  "click",
  (e) => {
    const target = e.target as HTMLElement;
    if (target.closest("#charm") && charmDragged) {
      e.preventDefault();
      e.stopPropagation();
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
  paintCharm(snap);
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
  applyChrome(chrome);
  await listen<FeedSnapshot>("feed", (e) => {
    snap = e.payload;
    observe(snap);
    paintCharm(snap);
    render();
  });
  await listen<boolean>("popup-visible", (e) => setVisible(e.payload));
  try {
    chrome = await invoke<WindowState>("window_state");
    applyChrome(chrome);
  } catch {
    // The shell still shows. A missing command must not leave the widget blank.
  }
  try {
    appearance = await invoke<LocalSettings>("get_settings");
    installShell(device, resolveShell(appearance.shell));
  } catch {
    // The placeholder shell stays. A missing settings file must not blank the LCD.
  }
  config = await invoke<Config>("get_config");
  if (!snap) {
    snap = await invoke<FeedSnapshot>("feed_snapshot");
    observe(snap);
  }
  paintCharm(snap);
  render();
  await fit();
  setInterval(() => visible && tick(), 1000);
}

start();
