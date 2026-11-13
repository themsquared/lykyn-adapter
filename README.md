# lykyn-adapter

Shroom Labs outside-control adapter for the Lykyn Smart Mushroom Grow Box.

This repo talks to the box through a local Socket.IO stand-in that speaks the same protocol as Lykyn's cloud. It does not reflash firmware. It is a client, not a firmware project.

Shroom Labs is not affiliated with Lykyn.

Site: https://shroomlabs.io

Grow log: https://shroomlabs.io/grow-log

## Status

Protocol captured from a stock MUSHROOM box on firmware 0.17.0 (ESP32-C3). The stand-in, CLI, and Black Oyster example profiles are implemented and unit-tested.

A live LAN proof against a stock box still needs a TLS certificate the box trusts for the hostname `lykyn.app`. A DNS override alone is not enough. See [docs/dns-override.md](docs/dns-override.md). Until that exists, use the official app / cloud with the owner's account, or dry-run the stand-in locally.

## What it does

- Speaks Engine.IO v4 / Socket.IO to the box on path `/socket.io/`
- Accepts `updateDevice` telemetry and writes it to a local JSONL log
- Pushes settings as a `getDeviceInfo`-shaped event (any non-special event name with a settings object works)
- Maps Shroom Labs profile stages onto Lykyn setpoints
- Ships example Black Oyster pinning and fruiting profiles

## What it does not do

- Reflash or replace Lykyn firmware
- Claim a partnership with Lykyn
- Commit Wi-Fi names, device ids, tokens, or captures

## Layout

- `src/standin/`: Socket.IO stand-in server, protocol constants, settings validation
- `src/adapters/lykyn.js`: adapter used by Coach / CLI
- `scripts/lykyn-standin.js`: run the stand-in
- `scripts/lykyn-set.js`: push a patch to a running stand-in
- `scripts/lykyn-apply.js`: dry-run or apply a profile stage
- `examples/`: Black Oyster pinning and fruiting JSON
- `docs/protocol.md`: observed protocol
- `docs/dns-override.md`: why DNS alone is not enough, and what Mike must do for a permanent path

## Run

```
npm install
npm test
```

Dry-run a profile (no device needed):

```
node scripts/lykyn-apply.js --stage-file examples/black-oyster-fruiting.json
```

Run the stand-in without TLS (local tests only; a stock box will not connect):

```
ALLOW_INSECURE=1 HTTPS_PORT=8080 CONTROL_PORT=8081 npm run standin
node scripts/lykyn-set.js --status
node scripts/lykyn-set.js --profile examples/black-oyster-fruiting.json
```

Run the stand-in with TLS (what a real box needs):

```
TLS_CERT=./certs/lykyn.app.crt TLS_KEY=./certs/lykyn.app.key HTTPS_PORT=443 sudo -E npm run standin
```

Copy `.env.example` to `.env` locally. Real values stay on your machine.

## Protocol short form

| Direction | Event | Purpose |
|-----------|-------|---------|
| Device → stand-in | `updateDevice` | Telemetry + current settings |
| Device → stand-in | `healthCheckResult` | Health reply |
| Device → stand-in | `sensorResetResult` | Sensor reset reply |
| Stand-in → device | `getDeviceInfo` | Push full settings object |
| Stand-in → device | `requestHealthCheck` | Ask for health |
| Stand-in → device | `requestSensorReset` | Ask for sensor reset |

Do not send `latestVersion` unless you intend an OTA from Lykyn's servers.

## Effort and debug access

USB-C native USB-Serial/JTAG (Espressif). esptool can dump or flash without opening the case. Secure boot and flash encryption are off. Reflash effort is low. This project leaves stock firmware on the box.

## License

MIT. See [LICENSE](LICENSE).
