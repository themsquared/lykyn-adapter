/**
 * Lykyn adapter: maps a Shroom Labs grow-profile stage onto a Lykyn box
 * through the Socket.IO stand-in (local outside control) or, later, the
 * owner's Lykyn cloud session.
 *
 * Status: protocol captured from a stock MUSHROOM box on firmware 0.17.0.
 * Live LAN control needs a TLS cert the stock box trusts for lykyn.app,
 * or a logged-in cloud session. See docs/dns-override.md.
 *
 * This is outside control. It does not reflash the box.
 * Shroom Labs is not affiliated with Lykyn.
 *
 * Credentials come only from the caller (see configFromEnv). Nothing here stores or logs them.
 */

import { CLOUD_EVENTS, DEVICE_EVENTS } from "../standin/protocol.js";
import { diffSettings, mergeSettings, validatePatch, warnPatch } from "../standin/settings.js";

export const STATUS = Object.freeze({
  hardware: "on-bench",
  protocol: "socket.io-v4",
  adapter: "standin",
});

/** Cloud host the stock box dials. Override only for a documented DNS proof. */
export const HOST = "lykyn.app";

export const PROTOCOL_PENDING = null;

export { CLOUD_EVENTS, DEVICE_EVENTS, validatePatch, warnPatch, mergeSettings, diffSettings };

export class LykynError extends Error {
  constructor(message, { code } = {}) {
    super(message);
    this.name = "LykynError";
    this.code = code;
  }
}

export class LykynNotImplementedError extends LykynError {
  constructor(message) {
    super(message, { code: "not_implemented" });
    this.name = "LykynNotImplementedError";
  }
}

export class LykynComingSoonError extends LykynError {
  constructor(action) {
    const detail = action
      ? `${action} needs a running stand-in (CONTROL_URL) or a cloud session. See README.`
      : "Needs a running stand-in or a cloud session. See README.";
    super(detail, { code: "coming_soon" });
    this.name = "LykynComingSoonError";
  }
}

/**
 * Map a Shroom Labs profile stage onto a Lykyn settings patch.
 * Field names on the left are profile fields. Field names on the right are Lykyn `info` keys.
 */
export function stageSetpoints(stage) {
  if (!stage || typeof stage !== "object") throw new LykynError("stage is required");
  const intended = {
    controlType: "SMART",
  };
  if (typeof stage.species === "string") {
    // Keep the Lykyn mushroom id stable when the caller already set one.
    intended.selectedMushroom = stage.lykyn_mushroom || stage.species;
  }
  if (Number.isFinite(stage.temperature_c)) {
    const t = stage.temperature_c;
    const span = Number.isFinite(stage.temperature_span_c) ? stage.temperature_span_c : 2;
    intended.minTemp = t - span;
    intended.maxTemp = t + span;
  }
  if (Number.isFinite(stage.humidity_percent)) {
    const h = stage.humidity_percent;
    // Firmware humidifier ceiling is 92%.
    intended.minHum = Math.min(h, 90);
    intended.maxHum = Math.min(Math.max(h + 2, intended.minHum + 1), 92);
  }
  if (stage.fan && typeof stage.fan === "object") {
    const on = Number.isFinite(stage.fan.speed_percent)
      ? (stage.fan.speed_percent >= 66 ? 3 : stage.fan.speed_percent >= 33 ? 2 : 1)
      : 2;
    intended.smart = {
      humidifier: true,
      light: true,
      airinOn: on,
      airinOff: 1,
      airoutOn: Math.max(1, on - 1),
      airoutOff: 1,
      humidifierOnDuration: 5,
      humidifierBelowMinDuration: 10,
    };
  }
  return {
    source: "shroom-labs-profile",
    note: "Mapped onto Lykyn getDeviceInfo / settings fields. See docs/protocol.md.",
    intended,
  };
}

/**
 * Client aimed at a running local stand-in control API (default http://127.0.0.1:8444).
 * Cloud-account login is not implemented yet.
 */
export function createLykynClient({ controlUrl, email, password, token } = {}) {
  const base = controlUrl || process.env.CONTROL_URL || "http://127.0.0.1:8444";
  return {
    credentials: {
      hasEmail: Boolean(email),
      hasPassword: Boolean(password),
      hasToken: Boolean(token),
      controlUrl: base,
    },
    isLoggedIn: () => true,
    async login() {
      throw new LykynNotImplementedError(
        "Cloud login is not implemented yet. Run the stand-in and set CONTROL_URL, or use the official app.",
      );
    },
    async devices() {
      const r = await fetch(`${base}/status`);
      if (!r.ok) throw new LykynError(`stand-in status ${r.status}`);
      const s = await r.json();
      return s.devices || [];
    },
    async readSensors() {
      const r = await fetch(`${base}/status`);
      if (!r.ok) throw new LykynError(`stand-in status ${r.status}`);
      const s = await r.json();
      return s.lastInfo || null;
    },
    async setSetpoints(patch) {
      const r = await fetch(`${base}/profile`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(patch),
      });
      const body = await r.json();
      if (!body.ok) throw new LykynError(body.errors?.join("; ") || "setpoints rejected");
      return body;
    },
  };
}

/**
 * Apply a stage. Dry run by default: returns the plan and sends nothing.
 * With apply: true, POSTs the mapped patch to the local stand-in.
 */
export async function applyStage({ stage, apply = false, controlUrl } = {}) {
  const plan = stage
    ? stageSetpoints(stage)
    : { source: "none", note: "No stage given.", intended: {} };
  if (!apply) return { applied: false, blocked: false, reason: "dry-run", plan };
  const client = createLykynClient({ controlUrl });
  const result = await client.setSetpoints(plan.intended);
  return { applied: true, blocked: false, plan, result };
}

/**
 * Config from environment variables. Keep them in a local .env or your shell, never in git.
 */
export function configFromEnv(env = process.env) {
  return {
    email: env.LYKYN_EMAIL,
    password: env.LYKYN_PASSWORD,
    token: env.LYKYN_TOKEN,
    deviceId: env.LYKYN_DEVICE_ID,
    controlUrl: env.CONTROL_URL,
  };
}
