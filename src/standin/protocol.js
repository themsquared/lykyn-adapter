/**
 * Lykyn device protocol, as observed from a stock MUSHROOM box running firmware 0.17.0.
 * Sources: the box's own serial log and a read-only dump of its firmware.
 * Everything marked "inferred" was read from firmware strings and has not yet been seen on the wire.
 */

/** Socket.IO path the box connects to. Engine.IO v4, TLS on port 443. */
export const SOCKET_PATH = "/socket.io/";

/** Events the box emits. */
export const DEVICE_EVENTS = Object.freeze({
  telemetry: "updateDevice",
  health: "healthCheckResult",
  sensorReset: "sensorResetResult",
});

/** Events the cloud emits to the box. */
export const CLOUD_EVENTS = Object.freeze({
  /** Settings push. The real cloud sends this name; the firmware applies any event that carries a settings object. */
  settings: "getDeviceInfo",
  requestHealth: "requestHealthCheck",
  requestSensorReset: "requestSensorReset",
  /** Never sent by this project. A new version id makes the box download firmware from lykyn.app. */
  otaCheck: "latestVersion",
});

export const CONTROL_TYPES = Object.freeze(["SMART", "MANUAL"]);
export const LIGHT_MODES = Object.freeze(["MANUAL", "EMOTIONAL", "ANIMATION"]);
export const LIGHT_ANIMATIONS = Object.freeze([
  "AURORA", "BREATH", "RGB_WAVE", "CONFETTI", "SINELON", "BPM", "FIRE", "NOISE", "PRIDE",
  "RAINBOWGLITTER", "COLORWAVES", "RAINBOWMARCH", "RANDOMCHASE", "PASTELWAVES", "SUNSETFADE",
  "PIXELMETEOR", "PULSERAINBOW", "OCEANWAVE", "RGBFADEALL", "POPCORN", "BEATCHASE",
  "SOFTWHITETWINKLE", "FIREFLYDANCE", "FROZENPULSE", "CYANMAGENTAFADE", "RAINBOWPOP", "ICECOMET",
  "POLICELIGHTS",
]);

/** The firmware turns the humidifier off at 92% RH no matter what maxHum says. */
export const FIRMWARE_RH_CEILING = 92;
/** The firmware stops any humidifier run after 2 minutes. */
export const FIRMWARE_HUMIDIFIER_MAX_SECONDS = 120;
/** Fan levels seen in telemetry: 0, 1, 3. The firmware also mentions level 2. Inferred range 0..3. */
export const FAN_LEVELS = Object.freeze([0, 1, 2, 3]);

/** Top level setting keys that are plain config. */
export const CONFIG_KEYS = Object.freeze([
  "minTemp", "maxTemp", "minHum", "maxHum", "controlType", "selectedMushroom",
  "lightMode", "lightColor", "lightBrightness", "lightAnimation",
  "lightEmotionalColorHappy", "lightEmotionalColorContent", "lightEmotionalColorExcited",
  "lightEmotionalColorSleepy", "lightEmotionalColorStressed",
]);

/** Keys inside `smart`. */
export const SMART_KEYS = Object.freeze([
  "humidifier", "light", "airinOn", "airinOff", "airoutOn", "airoutOff",
  "humidifierOnDuration", "humidifierBelowMinDuration",
]);

/** Top level keys that are live state in SMART mode and direct commands in MANUAL mode. */
export const MANUAL_KEYS = Object.freeze(["humidifier", "light", "airin", "airout"]);

/**
 * The auth object the box sends in its Socket.IO CONNECT packet.
 * Firmware builds a JSON object with the keys `token` (the device id as a decimal string, inferred
 * from the firmware) and `hardwareVersion`. The stand-in logs the real payload on first connect,
 * with the token hashed. Read that log to confirm.
 */
export function describeAuth(auth) {
  const a = auth && typeof auth === "object" ? auth : {};
  return { keys: Object.keys(a).sort(), hardwareVersion: a.hardwareVersion };
}
