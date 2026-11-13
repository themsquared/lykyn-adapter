#!/usr/bin/env node
/**
 * Run the Lykyn Socket.IO stand-in.
 *
 *   TLS_CERT=./certs/lykyn.app.crt TLS_KEY=./certs/lykyn.app.key node scripts/lykyn-standin.js
 *   ALLOW_INSECURE=1 HTTPS_PORT=8080 node scripts/lykyn-standin.js   # dry run, no device
 *
 * Control API on CONTROL_PORT (default HTTPS_PORT+1, plain HTTP, localhost only):
 *   GET  /status
 *   POST /profile   { ...settings patch... }
 *   POST /health
 */
import { createServer } from "node:http";
import { resolve } from "node:path";
import { createStandin } from "../src/standin/server.js";

const CONTROL_HOST = process.env.CONTROL_HOST || "127.0.0.1";
const CONTROL_PORT = Number(process.env.CONTROL_PORT || (Number(process.env.HTTPS_PORT || 8443) + 1));

const standin = createStandin({
  host: process.env.BIND_HOST || "0.0.0.0",
  port: Number(process.env.HTTPS_PORT || 8443),
  certPath: process.env.TLS_CERT ? resolve(process.env.TLS_CERT) : undefined,
  keyPath: process.env.TLS_KEY ? resolve(process.env.TLS_KEY) : undefined,
  telemetryPath: process.env.TELEMETRY_LOG || resolve("data/telemetry.jsonl"),
  statePath: process.env.STATE_PATH || resolve("data/state.json"),
  allowInsecure: process.env.ALLOW_INSECURE === "1",
});

await standin.listen();

const control = createServer(async (req, res) => {
  const url = new URL(req.url || "/", `http://${CONTROL_HOST}`);
  const send = (code, obj) => {
    const body = JSON.stringify(obj, null, 2);
    res.writeHead(code, { "content-type": "application/json", "content-length": Buffer.byteLength(body) });
    res.end(body);
  };
  try {
    if (req.method === "GET" && url.pathname === "/status") return send(200, standin.status());
    if (req.method === "POST" && url.pathname === "/health") return send(200, standin.requestHealth());
    if (req.method === "POST" && url.pathname === "/profile") {
      const chunks = [];
      for await (const c of req) chunks.push(c);
      const raw = Buffer.concat(chunks).toString("utf8") || "{}";
      const patch = JSON.parse(raw);
      const result = standin.setProfile(patch);
      return send(result.ok ? 200 : 400, result);
    }
    if (req.method === "GET" && url.pathname === "/") {
      return send(200, { ok: true, endpoints: ["GET /status", "POST /profile", "POST /health"] });
    }
    send(404, { error: "not found" });
  } catch (e) {
    send(500, { error: String(e?.message || e) });
  }
});

await new Promise((r) => control.listen(CONTROL_PORT, CONTROL_HOST, r));
console.log(`[standin] control API on http://${CONTROL_HOST}:${CONTROL_PORT}`);

for (const sig of ["SIGINT", "SIGTERM"]) {
  process.on(sig, async () => {
    console.log(`[standin] ${sig}, shutting down`);
    control.close();
    await standin.close();
    process.exit(0);
  });
}
