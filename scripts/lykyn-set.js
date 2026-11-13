#!/usr/bin/env node
/**
 * Push a settings patch to a running stand-in (localhost control API).
 *
 *   node scripts/lykyn-set.js --profile examples/black-oyster-fruiting.json
 *   node scripts/lykyn-set.js --min-hum 88 --max-hum 92 --min-temp 14 --max-temp 18
 *   node scripts/lykyn-set.js --status
 */
import { readFileSync } from "node:fs";

function arg(name, argv) {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 ? argv[i + 1] : undefined;
}
function flag(name, argv) { return argv.includes(`--${name}`); }

const argv = process.argv.slice(2);
const base = process.env.CONTROL_URL || `http://127.0.0.1:${process.env.CONTROL_PORT || 8444}`;

if (flag("help", argv) || flag("h", argv)) {
  process.stdout.write(`lykyn-set: push settings to a running stand-in.

  node scripts/lykyn-set.js --status
  node scripts/lykyn-set.js --profile examples/black-oyster-fruiting.json
  node scripts/lykyn-set.js --min-hum 88 --max-hum 92 --min-temp 14 --max-temp 18 \\
    --mushroom OysterBlackPearl --control SMART
`);
  process.exit(0);
}

async function main() {
  if (flag("status", argv)) {
    const r = await fetch(`${base}/status`);
    process.stdout.write(JSON.stringify(await r.json(), null, 2) + "\n");
    return r.ok ? 0 : 1;
  }
  let patch = {};
  const profile = arg("profile", argv);
  if (profile) patch = { ...patch, ...JSON.parse(readFileSync(profile, "utf8")) };
  const map = {
    "min-hum": "minHum", "max-hum": "maxHum", "min-temp": "minTemp", "max-temp": "maxTemp",
    mushroom: "selectedMushroom", control: "controlType",
    "light-mode": "lightMode", "light-color": "lightColor", "light-brightness": "lightBrightness",
    "light-anim": "lightAnimation",
  };
  for (const [cli, key] of Object.entries(map)) {
    const v = arg(cli, argv);
    if (v == null) continue;
    patch[key] = ["minHum", "maxHum", "minTemp", "maxTemp", "lightBrightness"].includes(key) ? Number(v) : v;
  }
  if (!Object.keys(patch).length) {
    process.stderr.write("Nothing to send. Pass --profile or setpoint flags. See --help.\n");
    return 2;
  }
  const r = await fetch(`${base}/profile`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(patch),
  });
  const body = await r.json();
  process.stdout.write(JSON.stringify(body, null, 2) + "\n");
  return body.ok ? 0 : 1;
}

process.exit(await main());
