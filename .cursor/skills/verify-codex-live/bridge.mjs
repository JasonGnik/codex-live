// Feed stand-in for app/src-tauri/src/feed.rs on a machine that is not running the Tauri shell.
// Subscribes to GET /events?delta=true, folds deltas, and publishes FeedSnapshots to the webview.
// Loopback only. It does not invent summary bodies.

import { createServer } from "node:http";
import { writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { applyDelta, createSseParser, normalizeServers, pushSse, SCHEMA_VERSION } from "./domain.mjs";

const { values } = parseArgs({
  options: {
    port: { type: "string" },
    server: { type: "string" },
    config: { type: "string" },
  },
});

if (!values.port || !values.server || !values.config) {
  console.error("usage: node bridge.mjs --port <n> --server <url> --config <path>");
  process.exit(1);
}

/** @type {string[]} */
let servers = [values.server.replace(/\/+$/, "")];
writeFileSync(values.config, JSON.stringify({ servers }, null, 2) + "\n");

/** @type {import("./domain.mjs").FeedSnapshot} */
let snap = {
  server: servers[0],
  status: "connecting",
  error: null,
  retry_at_ms: null,
  summary: null,
};

const clients = new Set();
let backoff = 1000;
let wake = null;
let attempt = null;
let quit = false;
let retries = 0;

function publish(next) {
  snap = next;
  const frame = `data: ${JSON.stringify(snap)}\n\n`;
  for (const res of clients) {
    try {
      res.write(frame);
    } catch {
      clients.delete(res);
    }
  }
}

function errorMessage(error) {
  const cause = error && typeof error === "object" ? error.cause : null;
  if (cause && typeof cause === "object" && cause && "errors" in cause && Array.isArray(cause.errors) && cause.errors[0]?.message) {
    return cause.errors[0].message;
  }
  if (cause && typeof cause === "object" && "message" in cause && cause.message) return String(cause.message);
  return error instanceof Error ? error.message : String(error);
}

async function stream(server, signal) {
  const res = await fetch(`${server}/events?delta=true`, {
    headers: { accept: "text/event-stream" },
    signal,
  });
  if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  const parser = createSseParser();
  let summary = snap.server === server ? snap.summary : null;
  while (true) {
    const { value, done } = await reader.read();
    if (done) return "server closed the stream";
    for (const frame of pushSse(parser, decoder.decode(value, { stream: true }))) {
      if ("comment" in frame) continue;
      if (frame.event === "summary") {
        try {
          summary = JSON.parse(frame.data);
        } catch (error) {
          return `bad summary from server: ${error instanceof Error ? error.message : error}`;
        }
      } else if (frame.event === "delta") {
        if (!summary) return "bad delta from server";
        try {
          summary = applyDelta(summary, JSON.parse(frame.data));
        } catch {
          return "bad delta from server";
        }
      } else {
        continue;
      }
      if (summary.schema_version !== SCHEMA_VERSION) {
        return `server speaks schema v${summary.schema_version}, this app expects v${SCHEMA_VERSION}`;
      }
      backoff = 1000;
      publish({ server, status: "live", error: null, retry_at_ms: null, summary });
    }
  }
}

function failAndWait(server, message) {
  const delay = backoff;
  backoff = Math.min(backoff * 2, 30_000);
  publish({
    server,
    status: "offline",
    error: message,
    retry_at_ms: Date.now() + delay,
    summary: snap.server === server ? snap.summary : null,
  });
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, delay);
    wake = () => {
      clearTimeout(timer);
      resolve();
    };
  }).finally(() => {
    wake = null;
  });
}

async function loop() {
  for (;;) {
    const server = servers[0];
    publish({
      server,
      status: "connecting",
      error: null,
      retry_at_ms: null,
      summary: snap.server === server ? snap.summary : null,
    });
    const ctrl = new AbortController();
    attempt = ctrl;
    let failure = null;
    try {
      failure = await stream(server, ctrl.signal);
    } catch (error) {
      if (!ctrl.signal.aborted) failure = errorMessage(error);
    }
    attempt = null;
    if (ctrl.signal.aborted && failure == null) continue;
    if (failure == null) failure = "server closed the stream";
    await failAndWait(server, failure);
  }
}

const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-private-network": "true",
};

function send(res, status, body) {
  const json = JSON.stringify(body);
  res.writeHead(status, {
    "content-type": "application/json",
    ...CORS,
    "content-length": Buffer.byteLength(json),
  });
  res.end(json);
}

createServer((req, res) => {
  const url = new URL(req.url ?? "/", "http://127.0.0.1");
  if (req.method === "OPTIONS") {
    res.writeHead(204, {
      ...CORS,
      "access-control-allow-methods": "GET, POST, OPTIONS",
      "access-control-allow-headers": "content-type",
    });
    res.end();
    return;
  }
  if (req.method === "GET" && url.pathname === "/health") {
    send(res, 200, { ok: true, server: servers[0], status: snap.status, error: snap.error, quit, retries });
    return;
  }
  if (req.method === "GET" && url.pathname === "/feed") {
    res.writeHead(200, {
      "content-type": "text/event-stream",
      "cache-control": "no-cache",
      ...CORS,
    });
    res.write(`data: ${JSON.stringify(snap)}\n\n`);
    clients.add(res);
    req.on("close", () => clients.delete(res));
    return;
  }
  if (req.method === "POST" && url.pathname.startsWith("/invoke/")) {
    const cmd = url.pathname.slice("/invoke/".length);
    const chunks = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => {
      let args = {};
      try {
        args = JSON.parse(Buffer.concat(chunks).toString() || "{}");
      } catch {
        send(res, 400, { error: "bad json" });
        return;
      }
      if (cmd === "get_config") return send(res, 200, { result: { servers } });
      if (cmd === "feed_snapshot") return send(res, 200, { result: snap });
      if (cmd === "retry_now") {
        retries += 1;
        if (wake) wake();
        return send(res, 200, { result: null });
      }
      if (cmd === "quit") {
        quit = true;
        return send(res, 200, { result: null });
      }
      if (cmd === "set_servers") {
        try {
          const next = normalizeServers(Array.isArray(args.servers) ? args.servers : []);
          const changed = next[0] !== servers[0] || next.join("\n") !== servers.join("\n");
          servers = next;
          writeFileSync(values.config, JSON.stringify({ servers }, null, 2) + "\n");
          if (changed) {
            attempt?.abort();
            if (wake) wake();
          }
          return send(res, 200, { result: { servers } });
        } catch (error) {
          return send(res, 400, { error: error instanceof Error ? error.message : String(error) });
        }
      }
      send(res, 404, { error: `unknown command ${cmd}` });
    });
    return;
  }
  res.writeHead(404).end();
}).listen(Number(values.port), "127.0.0.1", () => {
  console.log(`codex-live bridge on http://127.0.0.1:${values.port}`);
  loop();
});
