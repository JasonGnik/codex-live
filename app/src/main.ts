import "@fontsource/press-start-2p/400.css";
import "@fontsource/ibm-plex-mono/400.css";
import "@fontsource/ibm-plex-mono/600.css";
import "./design/playground.css";
import "./app.css";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { duration, type Config, type FeedSnapshot } from "./model";
import { drillView, mainView, offlineView, settingsView, type Sections } from "./view";

type Route = { kind: "main" } | { kind: "drill"; id: string } | { kind: "settings" };

const root = document.getElementById("app")!;
let snap: FeedSnapshot | undefined;
let config: Config = { servers: [] };
let route: Route = { kind: "main" };
let recent = false;
let settingsError = "";
let visible = !document.hidden;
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
    patch("settings", settingsView(snap, config.servers, settingsError));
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

async function start() {
  await listen<FeedSnapshot>("feed", (e) => {
    snap = e.payload;
    observe(snap);
    render();
  });
  await listen<boolean>("popup-visible", (e) => setVisible(e.payload));
  config = await invoke<Config>("get_config");
  if (!snap) {
    snap = await invoke<FeedSnapshot>("feed_snapshot");
    observe(snap);
  }
  render();
  setInterval(() => visible && tick(), 1000);
}

start();
