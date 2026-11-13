import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { io as ioc } from "socket.io-client";
import { createStandin } from "../src/standin/server.js";
import { CLOUD_EVENTS, DEVICE_EVENTS } from "../src/standin/protocol.js";

test("stand-in accepts a fake device and applies a settings push", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "lykyn-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));

  const standin = createStandin({
    host: "127.0.0.1",
    port: 0,
    allowInsecure: true,
    telemetryPath: join(dir, "telemetry.jsonl"),
    statePath: join(dir, "state.json"),
  });
  // listen on ephemeral port
  await new Promise((resolve, reject) => {
    standin.server.listen(0, "127.0.0.1", resolve);
    standin.server.once("error", reject);
  });
  const port = standin.server.address().port;
  t.after(async () => { await standin.close(); });

  const client = ioc(`http://127.0.0.1:${port}`, {
    path: "/socket.io/",
    transports: ["websocket"],
    auth: { token: "test-device", hardwareVersion: 1 },
  });
  t.after(() => client.close());

  await new Promise((resolve, reject) => {
    client.on("connect", resolve);
    client.on("connect_error", reject);
    setTimeout(() => reject(new Error("connect timeout")), 3000);
  });

  let pushed = null;
  client.on(CLOUD_EVENTS.settings, (payload) => { pushed = payload; });

  // Device reports current state
  client.emit(DEVICE_EVENTS.telemetry, {
    info: {
      temp: 18.5, hum: 60, humidifier: false, light: true, airin: 1, airout: 1,
      minTemp: 15, maxTemp: 21, minHum: 85, maxHum: 92,
      controlType: "SMART", selectedMushroom: "OysterBlackPearl",
      smart: { humidifier: true, light: true, airinOn: 3, airoutOn: 0, airinOff: 1, airoutOff: 1,
        humidifierOnDuration: 5, humidifierBelowMinDuration: 10 },
    },
    specs: "{\"model\":\"MUSHROOM\"}",
  });
  await new Promise((r) => setTimeout(r, 50));

  const result = standin.setProfile({ minTemp: 14, maxTemp: 18, minHum: 88, maxHum: 92 });
  assert.equal(result.ok, true);
  assert.equal(result.sent, 1);
  await new Promise((r) => setTimeout(r, 50));
  assert.ok(pushed);
  assert.equal(pushed.minTemp, 14);
  assert.equal(pushed.minHum, 88);

  // Device echoes the new settings back
  client.emit(DEVICE_EVENTS.telemetry, { info: { ...pushed, temp: 17, hum: 70 } });
  await new Promise((r) => setTimeout(r, 50));
  const st = standin.status();
  assert.ok(st.lastApplied);
  assert.equal(st.pending, null);
  assert.equal(st.lastInfo.minHum, 88);
});
