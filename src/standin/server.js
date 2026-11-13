/**
 * Local Socket.IO stand-in for a stock Lykyn box.
 *
 * The box connects to host:443 with path /socket.io/ (EIO4) over TLS.
 * Point only lykyn.app at this process with a DNS override, then put a TLS cert
 * for lykyn.app on HTTPS_PORT (default 443). See docs/dns-override.md.
 *
 * This process never talks to the real Lykyn cloud and never writes flash.
 */
import { createServer as createHttps } from "node:https";
import { createServer as createHttp } from "node:http";
import { createHash } from "node:crypto";
import { appendFileSync, mkdirSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { Server } from "socket.io";
import { CLOUD_EVENTS, DEVICE_EVENTS, SOCKET_PATH, describeAuth } from "./protocol.js";
import { diffSettings, mergeSettings, validatePatch, warnPatch } from "./settings.js";

function nowIso() { return new Date().toISOString(); }

function hashToken(token) {
  if (token == null || token === "") return null;
  return createHash("sha256").update(String(token)).digest("hex").slice(0, 16);
}

function redactInfo(info) {
  if (!info || typeof info !== "object") return info;
  const copy = { ...info };
  // Keep telemetry; nothing secret lives in info. Device id is not in info.
  return copy;
}

export function createStandin(opts = {}) {
  const {
    host = "0.0.0.0",
    port = Number(process.env.HTTPS_PORT || 8443),
    httpPort = Number(process.env.HTTP_PORT || 0),
    certPath = process.env.TLS_CERT,
    keyPath = process.env.TLS_KEY,
    telemetryPath = process.env.TELEMETRY_LOG || "data/telemetry.jsonl",
    statePath = process.env.STATE_PATH || "data/state.json",
    allowInsecure = process.env.ALLOW_INSECURE === "1",
  } = opts;

  mkdirSync(dirname(resolve(telemetryPath)), { recursive: true });
  mkdirSync(dirname(resolve(statePath)), { recursive: true });

  const state = {
    startedAt: nowIso(),
    devices: new Map(), // socketId -> { deviceHint, connectedAt, lastInfo, lastSpecs, lastAuth }
    pending: null, // { clean, sentAt, eventName }
    lastApplied: null,
  };

  if (existsSync(statePath)) {
    try {
      const saved = JSON.parse(readFileSync(statePath, "utf8"));
      if (saved.lastApplied) state.lastApplied = saved.lastApplied;
      if (saved.pending) state.pending = saved.pending;
    } catch { /* ignore */ }
  }

  function persist() {
    writeFileSync(statePath, JSON.stringify({
      startedAt: state.startedAt,
      lastApplied: state.lastApplied,
      pending: state.pending,
      lastInfo: latestInfo(),
    }, null, 2));
  }

  function latestInfo() {
    let best = null;
    for (const d of state.devices.values()) {
      if (d.lastInfo && (!best || d.lastAt > best.lastAt)) best = d;
    }
    return best?.lastInfo || state.lastApplied?.info || null;
  }

  function logLine(obj) {
    const line = JSON.stringify({ ts: nowIso(), ...obj });
    appendFileSync(telemetryPath, line + "\n");
    return line;
  }

  let server;
  if (certPath && keyPath) {
    server = createHttps({
      cert: readFileSync(certPath),
      key: readFileSync(keyPath),
    });
  } else if (allowInsecure) {
    server = createHttp();
    console.warn("[standin] ALLOW_INSECURE=1: listening without TLS. A stock Lykyn will not connect.");
  } else {
    throw new Error("Set TLS_CERT and TLS_KEY (or ALLOW_INSECURE=1 for a local dry run without a device).");
  }

  const io = new Server(server, {
    path: SOCKET_PATH,
    cors: { origin: "*" },
    // The Arduino client talks websocket after the polling handshake.
    transports: ["polling", "websocket"],
    allowEIO3: false,
  });

  io.use((socket, next) => {
    // Auth is optional at the Socket.IO layer. The box may send auth in handshake.auth.
    socket.data.auth = socket.handshake.auth || {};
    next();
  });

  io.on("connection", (socket) => {
    const authDesc = describeAuth(socket.data.auth);
    const tokenHash = hashToken(socket.data.auth?.token);
    const entry = {
      connectedAt: nowIso(),
      lastAt: Date.now(),
      lastInfo: null,
      lastSpecs: null,
      authKeys: authDesc.keys,
      tokenHash,
      hardwareVersion: authDesc.hardwareVersion ?? null,
      remote: socket.handshake.address,
    };
    state.devices.set(socket.id, entry);
    logLine({ type: "connect", socketId: socket.id, authKeys: authDesc.keys, tokenHash, remote: entry.remote });
    console.log(`[standin] device connected ${socket.id} authKeys=${authDesc.keys.join(",") || "(none)"} tokenHash=${tokenHash || "-"}`);

    // If we have a pending or last-applied settings object, push it on connect so a reboot still gets our profile.
    const toPush = state.pending?.info || state.lastApplied?.info;
    if (toPush) {
      socket.emit(CLOUD_EVENTS.settings, toPush);
      logLine({ type: "push_on_connect", event: CLOUD_EVENTS.settings, keys: Object.keys(toPush) });
    }

    for (const name of Object.values(DEVICE_EVENTS)) {
      socket.on(name, (payload) => onDeviceEvent(socket, name, payload));
    }
    // Also catch any other event so we can log unknowns.
    socket.onAny((event, ...args) => {
      if (Object.values(DEVICE_EVENTS).includes(event)) return;
      logLine({ type: "unknown_device_event", event, argc: args.length });
    });

    socket.on("disconnect", (reason) => {
      logLine({ type: "disconnect", socketId: socket.id, reason });
      state.devices.delete(socket.id);
      console.log(`[standin] device disconnected ${socket.id} (${reason})`);
    });
  });

  function onDeviceEvent(socket, name, payload) {
    const entry = state.devices.get(socket.id);
    if (!entry) return;
    entry.lastAt = Date.now();

    if (name === DEVICE_EVENTS.telemetry) {
      const info = payload?.info || payload;
      const specs = payload?.specs;
      entry.lastInfo = info;
      entry.lastSpecs = specs;
      logLine({ type: "telemetry", info: redactInfo(info), specs });
      if (state.pending) {
        const diffs = diffSettings(info, state.pending.clean);
        if (diffs.length === 0) {
          state.lastApplied = { at: nowIso(), clean: state.pending.clean, info };
          logLine({ type: "applied", clean: state.pending.clean });
          console.log(`[standin] device adopted pending settings`);
          state.pending = null;
          persist();
        } else {
          logLine({ type: "pending_diff", diffs });
        }
      } else {
        persist();
      }
      return;
    }
    logLine({ type: name, payload });
  }

  /**
   * Push a settings patch to every connected device.
   * Returns { ok, errors, warnings, pending, connected }.
   */
  function setProfile(patch) {
    const current = latestInfo() || {};
    const { ok, errors, clean } = validatePatch(patch, current);
    if (!ok) return { ok: false, errors, warnings: [], pending: null, connected: state.devices.size };
    const warnings = warnPatch(clean);
    const info = mergeSettings(current, clean);
    // Drop live-only fields that confuse SMART mode if the caller didn't ask for MANUAL.
    if ((clean.controlType ?? current.controlType) !== "MANUAL") {
      for (const k of ["humidifier", "light", "airin", "airout"]) {
        // Keep them in the payload: the real cloud includes them, and the firmware reads them as current state.
      }
    }
    state.pending = { clean, info, sentAt: nowIso(), eventName: CLOUD_EVENTS.settings };
    persist();
    let sent = 0;
    for (const [, sock] of io.of("/").sockets) {
      sock.emit(CLOUD_EVENTS.settings, info);
      sent += 1;
    }
    logLine({ type: "push", event: CLOUD_EVENTS.settings, clean, sent, warnings });
    console.log(`[standin] pushed settings to ${sent} device(s): ${Object.keys(clean).join(", ")}`);
    return { ok: true, errors: [], warnings, pending: state.pending, connected: state.devices.size, sent };
  }

  function status() {
    const devices = [...state.devices.entries()].map(([id, d]) => ({
      socketId: id,
      connectedAt: d.connectedAt,
      tokenHash: d.tokenHash,
      authKeys: d.authKeys,
      hasInfo: Boolean(d.lastInfo),
      selectedMushroom: d.lastInfo?.selectedMushroom,
      minHum: d.lastInfo?.minHum,
      maxHum: d.lastInfo?.maxHum,
      minTemp: d.lastInfo?.minTemp,
      maxTemp: d.lastInfo?.maxTemp,
      controlType: d.lastInfo?.controlType,
      temp: d.lastInfo?.temp,
      hum: d.lastInfo?.hum,
    }));
    return {
      startedAt: state.startedAt,
      connected: devices.length,
      devices,
      pending: state.pending ? { clean: state.pending.clean, sentAt: state.pending.sentAt } : null,
      lastApplied: state.lastApplied,
      lastInfo: latestInfo(),
    };
  }

  function requestHealth() {
    let n = 0;
    for (const [, sock] of io.of("/").sockets) { sock.emit(CLOUD_EVENTS.requestHealth); n += 1; }
    return { sent: n };
  }

  return {
    io, server,
    setProfile, status, requestHealth, persist,
    listen() {
      return new Promise((resolvePromise, reject) => {
        server.once("error", reject);
        server.listen(port, host, () => {
          console.log(`[standin] listening on ${host}:${port} path=${SOCKET_PATH} tls=${Boolean(certPath)}`);
          resolvePromise({ host, port, path: SOCKET_PATH });
        });
        if (httpPort) {
          // Optional plaintext for local unit tests only.
        }
      });
    },
    async close() {
      await new Promise((r) => io.close(r));
      await new Promise((r) => server.close(r));
    },
  };
}

export default createStandin;
