import {
  CONFIG_KEYS, CONTROL_TYPES, FAN_LEVELS, FIRMWARE_HUMIDIFIER_MAX_SECONDS, FIRMWARE_RH_CEILING,
  LIGHT_ANIMATIONS, LIGHT_MODES, MANUAL_KEYS, SMART_KEYS,
} from "./protocol.js";

const HEX = /^#[0-9A-Fa-f]{6}$/;
const COLOR_KEYS = new Set([
  "lightColor", "lightEmotionalColorHappy", "lightEmotionalColorContent",
  "lightEmotionalColorExcited", "lightEmotionalColorSleepy", "lightEmotionalColorStressed",
]);

function isNum(v) { return typeof v === "number" && Number.isFinite(v); }

/**
 * Validate a patch. A patch looks like the device `info` object but every key is optional.
 * Returns { ok, errors, clean }. `clean` only contains known keys.
 */
export function validatePatch(patch, current = {}) {
  const errors = [];
  const clean = {};
  if (!patch || typeof patch !== "object" || Array.isArray(patch)) {
    return { ok: false, errors: ["patch must be an object"], clean };
  }
  const known = new Set([...CONFIG_KEYS, ...MANUAL_KEYS, "smart"]);
  for (const k of Object.keys(patch)) if (!known.has(k)) errors.push(`unknown key ${k}`);

  const num = (k, lo, hi) => {
    if (!(k in patch)) return;
    const v = patch[k];
    if (!isNum(v) || v < lo || v > hi) errors.push(`${k} must be a number from ${lo} to ${hi}`);
    else clean[k] = v;
  };
  num("minTemp", 0, 40); num("maxTemp", 0, 40);
  num("minHum", 0, 100); num("maxHum", 0, 100);
  num("lightBrightness", 0, 100);

  if ("controlType" in patch) {
    if (!CONTROL_TYPES.includes(patch.controlType)) errors.push("controlType must be SMART or MANUAL");
    else clean.controlType = patch.controlType;
  }
  if ("lightMode" in patch) {
    if (!LIGHT_MODES.includes(patch.lightMode)) errors.push(`lightMode must be one of ${LIGHT_MODES.join(", ")}`);
    else clean.lightMode = patch.lightMode;
  }
  if ("lightAnimation" in patch) {
    if (!LIGHT_ANIMATIONS.includes(patch.lightAnimation)) errors.push("lightAnimation is not a known animation");
    else clean.lightAnimation = patch.lightAnimation;
  }
  if ("selectedMushroom" in patch) {
    if (typeof patch.selectedMushroom !== "string" || !/^[A-Za-z0-9_-]{1,64}$/.test(patch.selectedMushroom)) {
      errors.push("selectedMushroom must be a short name with letters, digits, - or _");
    } else clean.selectedMushroom = patch.selectedMushroom;
  }
  for (const k of COLOR_KEYS) {
    if (!(k in patch)) continue;
    if (typeof patch[k] !== "string" || !HEX.test(patch[k])) errors.push(`${k} must look like #RRGGBB`);
    else clean[k] = patch[k].toUpperCase();
  }
  for (const k of ["humidifier", "light"]) {
    if (!(k in patch)) continue;
    if (typeof patch[k] !== "boolean") errors.push(`${k} must be true or false`);
    else clean[k] = patch[k];
  }
  for (const k of ["airin", "airout"]) {
    if (!(k in patch)) continue;
    if (!FAN_LEVELS.includes(patch[k])) errors.push(`${k} must be one of ${FAN_LEVELS.join(", ")}`);
    else clean[k] = patch[k];
  }
  if ("smart" in patch) {
    const s = patch.smart;
    if (!s || typeof s !== "object" || Array.isArray(s)) errors.push("smart must be an object");
    else {
      const sc = {};
      for (const k of Object.keys(s)) if (!SMART_KEYS.includes(k)) errors.push(`unknown smart key ${k}`);
      for (const k of ["humidifier", "light"]) {
        if (!(k in s)) continue;
        if (typeof s[k] !== "boolean") errors.push(`smart.${k} must be true or false`);
        else sc[k] = s[k];
      }
      for (const k of ["airinOn", "airinOff", "airoutOn", "airoutOff"]) {
        if (!(k in s)) continue;
        if (!FAN_LEVELS.includes(s[k])) errors.push(`smart.${k} must be one of ${FAN_LEVELS.join(", ")}`);
        else sc[k] = s[k];
      }
      for (const k of ["humidifierOnDuration", "humidifierBelowMinDuration"]) {
        if (!(k in s)) continue;
        if (!Number.isInteger(s[k]) || s[k] < 1 || s[k] > FIRMWARE_HUMIDIFIER_MAX_SECONDS) {
          errors.push(`smart.${k} must be a whole number of seconds from 1 to ${FIRMWARE_HUMIDIFIER_MAX_SECONDS}`);
        } else sc[k] = s[k];
      }
      if (Object.keys(sc).length) clean.smart = sc;
    }
  }

  const eff = (k) => (k in clean ? clean[k] : current[k]);
  if (isNum(eff("minTemp")) && isNum(eff("maxTemp")) && eff("minTemp") >= eff("maxTemp")) {
    errors.push("minTemp must be below maxTemp");
  }
  if (isNum(eff("minHum")) && isNum(eff("maxHum")) && eff("minHum") >= eff("maxHum")) {
    errors.push("minHum must be below maxHum");
  }
  return { ok: errors.length === 0, errors, clean };
}

/** Warnings that are not errors. */
export function warnPatch(clean) {
  const w = [];
  if (isNum(clean.maxHum) && clean.maxHum > FIRMWARE_RH_CEILING) {
    w.push(`maxHum above ${FIRMWARE_RH_CEILING} has no effect on the humidifier: the firmware stops it at ${FIRMWARE_RH_CEILING}% RH`);
  }
  if (isNum(clean.minHum) && clean.minHum > FIRMWARE_RH_CEILING) {
    w.push(`minHum above ${FIRMWARE_RH_CEILING} cannot be reached: the firmware stops the humidifier at ${FIRMWARE_RH_CEILING}% RH`);
  }
  return w;
}

/** Deep merge a clean patch onto the last reported info. Returns the full settings object to send. */
export function mergeSettings(info, clean) {
  const out = JSON.parse(JSON.stringify(info || {}));
  for (const [k, v] of Object.entries(clean)) {
    if (k === "smart") out.smart = { ...(out.smart || {}), ...v };
    else out[k] = v;
  }
  return out;
}

function same(a, b) {
  if (isNum(a) && isNum(b)) return Math.abs(a - b) < 0.051;
  return a === b;
}

/**
 * Keys in `clean` that the device has not yet adopted, judged from its latest `info`.
 * In SMART mode, humidifier/light/airin/airout at the top level are live state, so they are not compared.
 */
export function diffSettings(info, clean) {
  const diffs = [];
  const ct = clean.controlType ?? info?.controlType;
  for (const [k, v] of Object.entries(clean)) {
    if (k === "smart") {
      for (const [sk, sv] of Object.entries(v)) if (!same(info?.smart?.[sk], sv)) diffs.push(`smart.${sk}`);
    } else if (MANUAL_KEYS.includes(k)) {
      if (ct === "MANUAL" && !same(info?.[k], v)) diffs.push(k);
    } else if (!same(info?.[k], v)) diffs.push(k);
  }
  return diffs;
}
