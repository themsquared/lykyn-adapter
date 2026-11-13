import { test } from "node:test";
import assert from "node:assert/strict";
import { STATUS, HOST, stageSetpoints, applyStage } from "../src/adapters/lykyn.js";

test("STATUS reflects captured protocol", () => {
  assert.equal(STATUS.protocol, "socket.io-v4");
  assert.equal(HOST, "lykyn.app");
});

test("applyStage dry-run returns a plan and sends nothing", async () => {
  const r = await applyStage({
    stage: { temperature_c: 16, humidity_percent: 88, species: "OysterBlackPearl" },
    apply: false,
  });
  assert.equal(r.applied, false);
  assert.equal(r.plan.intended.minTemp, 14);
  assert.equal(r.plan.intended.selectedMushroom, "OysterBlackPearl");
});
