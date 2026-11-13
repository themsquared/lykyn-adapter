import { test } from "node:test";
import assert from "node:assert/strict";
import { validatePatch, mergeSettings, diffSettings, warnPatch } from "../src/standin/settings.js";
import { stageSetpoints } from "../src/adapters/lykyn.js";

test("validatePatch accepts a Black Oyster fruiting patch", () => {
  const patch = {
    selectedMushroom: "OysterBlackPearl",
    controlType: "SMART",
    minTemp: 14,
    maxTemp: 18,
    minHum: 85,
    maxHum: 92,
    smart: { humidifier: true, airinOn: 3, airoutOn: 2, humidifierOnDuration: 5, humidifierBelowMinDuration: 10 },
  };
  const r = validatePatch(patch);
  assert.equal(r.ok, true);
  assert.equal(r.clean.minHum, 85);
  assert.equal(r.clean.smart.airinOn, 3);
});

test("validatePatch rejects inverted ranges and bad colors", () => {
  const r = validatePatch({ minTemp: 20, maxTemp: 10, lightColor: "red" });
  assert.equal(r.ok, false);
  assert.ok(r.errors.some((e) => e.includes("minTemp")));
  assert.ok(r.errors.some((e) => e.includes("lightColor")));
});

test("warnPatch flags RH above firmware ceiling", () => {
  const w = warnPatch({ maxHum: 95 });
  assert.ok(w.some((x) => x.includes("92")));
});

test("mergeSettings and diffSettings round trip", () => {
  const base = { minHum: 80, maxHum: 90, controlType: "SMART", smart: { airinOn: 1 } };
  const clean = { minHum: 85, smart: { airinOn: 3 } };
  const merged = mergeSettings(base, clean);
  assert.equal(merged.minHum, 85);
  assert.equal(merged.maxHum, 90);
  assert.equal(merged.smart.airinOn, 3);
  assert.deepEqual(diffSettings(merged, clean), []);
  assert.deepEqual(diffSettings(base, clean), ["minHum", "smart.airinOn"]);
});

test("stageSetpoints maps a Shroom Labs fruiting stage", () => {
  const plan = stageSetpoints({
    id: "fruiting",
    temperature_c: 16,
    humidity_percent: 88,
    fan: { speed_percent: 70, period_min: 10, run_duration_s: 40 },
    species: "OysterBlackPearl",
  });
  assert.equal(plan.intended.selectedMushroom, "OysterBlackPearl");
  assert.equal(plan.intended.minTemp, 14);
  assert.equal(plan.intended.maxTemp, 18);
  assert.equal(plan.intended.minHum, 88);
  assert.equal(plan.intended.maxHum, 90);
  assert.equal(plan.intended.smart.airinOn, 3);
});
