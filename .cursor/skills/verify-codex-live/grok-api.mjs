// Local stand-in for GET https://api.cursor.com. Serves the redacted fixtures and
// records the method and path. It never reads or writes an Authorization header.
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

const skill = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(skill, "../../..");
const fixtures = path.join(repo, "fixtures", "cloud", "grok");
const port = Number(process.argv.find((arg, i) => process.argv[i - 1] === "--port") ?? "9");
const logPath = process.env.GROK_API_LOG;

const files = {
  "/v1/agents": "list.json",
  "/v1/agents/bc-working": "agent-working.json",
  "/v1/agents/bc-working/runs": "runs-working.json",
  "/v1/agents/bc-done/runs": "runs-done.json",
  "/v1/agents/bc-error/runs": "runs-error.json",
  "/v1/agents/bc-working/runs/run-working": "run-working.json",
  "/v1/agents/bc-done/runs/run-done": "run-done.json",
  "/v1/agents/bc-error/runs/run-error": "run-error.json",
  "/v1/agents/bc-working/usage": "usage-working.json",
};

const server = http.createServer((req, res) => {
  const method = req.method ?? "GET";
  const url = new URL(req.url ?? "/", "http://127.0.0.1");
  if (logPath) fs.appendFileSync(logPath, `${method} ${url.pathname}\n`);
  const file = method === "GET" ? files[url.pathname] : undefined;
  if (!file) {
    res.writeHead(method === "GET" ? 404 : 405, { "content-type": "application/json" });
    res.end("{}");
    return;
  }
  res.writeHead(200, { "content-type": "application/json" });
  res.end(fs.readFileSync(path.join(fixtures, file)));
});

server.listen(port, "127.0.0.1");
