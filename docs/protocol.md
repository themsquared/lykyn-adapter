# Lykyn protocol notes

Filled from a read-only dump of a stock MUSHROOM box on firmware 0.17.0 and from its live serial log. No endpoints were invented beyond what the dump and the log showed.

Captures, HAR files, tokens, Wi-Fi names, device ids, and `.env` stay local. They are gitignored. Do not commit them.

## Status

Protocol for outside control is known. The adapter and Socket.IO stand-in implement it. A live LAN proof against a stock box still needs a TLS certificate the box trusts for the name `lykyn.app` (see [dns-override.md](dns-override.md)).

Hardware: ESP32-C3, 4MB flash, dual OTA slots. Security fuses off (no secure boot, no flash encryption, JTAG open). Effort to reflash is low, but this project does not reflash.

## Auth

Socket.IO Engine.IO v4 handshake to `lykyn.app`.

- Method: Socket.IO `auth` object on CONNECT. Firmware strings include the keys `token` and `hardwareVersion`, plus the literal `arduino`.
- The stand-in logs the auth key names and a short hash of `token` on first connect. Confirm the live shape from that log.
- Claim: `POST https://lykyn.app/api/device/add` (JSON). Seen in firmware. Used once when the box is added to an account.
- SoftAP / BLE provisioning also carry a `userId` / `user_id` into that claim.

## Base URL

- Cloud host: `lykyn.app` (TLS, port 443)
- Socket path: `/socket.io/?EIO=4`
- SoftAP (provisioning only): `192.168.4.1`, routes `/connect` and `/data`
- Local API while on home Wi-Fi: none. Common ports were closed in RUNNING mode.

Related hosts seen in the website CSP (not confirmed on the device itself): `deeplearn.akillievotomasyon.com.tr`, `lykyn.app.n8n.cloud`.

## Devices list

Not used by the box. Account-side only, through the website / app.

## Read sensors

The box pushes telemetry on its own. There is no poll endpoint on the device.

- Event: `updateDevice`
- Payload: `{ info: { temp, hum, humidifier, light, airin, airout, minTemp, maxTemp, minHum, maxHum, controlType, selectedMushroom, light*, appVersion, hardwareVersion, smart: {...} }, specs: "<factory json string>" }`
- Units: temperature °C, humidity %
- Interval: every few seconds while connected

Sensor hardware: Sensirion SHT3x on I2C address 0x44 (temp + RH).

## Set setpoints

Cloud → device event. The real cloud sends:

```
["getDeviceInfo", { ...settings object same shape as info... }]
```

The firmware does not hardcode the name `getDeviceInfo`. Any Socket.IO event that is not one of the special commands (`latestVersion`, `reset`, `error`, `requestHealthCheck`, `requestSensorReset`) and that carries a settings JSON is applied and saved to NVS.

Writable fields (observed):

- `minTemp`, `maxTemp`, `minHum`, `maxHum`
- `controlType`: `SMART` or `MANUAL`
- `selectedMushroom` (string, e.g. `OysterBlackPearl`)
- `lightMode`, `lightColor`, `lightBrightness`, `lightAnimation`, emotional colors
- `smart.humidifier`, `smart.light`, `smart.airinOn`, `smart.airinOff`, `smart.airoutOn`, `smart.airoutOff`, `smart.humidifierOnDuration`, `smart.humidifierBelowMinDuration`

Firmware clamps:

- Humidifier hard-stops at 92% RH
- Humidifier hard-stops after 2 minutes ON
- Fan levels in telemetry: 0, 1, 3 (0..3 accepted)

A write is a full settings object the box merges into NVS, not a REST patch.

## Other cloud → device events

- `latestVersion` + version id: OTA check against `https://lykyn.app/versions/` and `https://lykyn.app/api/firmware/latest/MUSHROOM/`
- `reset`: config reset
- `error`: error path
- `requestHealthCheck` → device replies `healthCheckResult`
- `requestSensorReset` → device replies `sensorResetResult`

## Rate limits

Unknown. The box emits `updateDevice` every few seconds without complaint.

## Observed headers

Arduino Socket.IO / HTTP client. User-Agent includes `arduino-WebSocket-Client` / `ESP32HTTPClient`.

## Debug access

- USB-C native USB-Serial/JTAG (Espressif VID 303A / PID 1001)
- esptool read/write over the same cable
- Serial log at 115200
- No case opening required for dump or flash
- Effort to reflash: low. This project leaves stock firmware on the box.

## GPIO (confirmed)

| Pin | Role |
|-----|------|
| 3 | Air inlet fan |
| 1 | Air outlet fan |
| 9 | Reset button (INPUT_PULLUP) |
| 0, 6, 10 | OUTPUT: humidifier, FastLED strip data, and one aux (exact split TBD) |

## BLE (provisioning only)

- Service `4fafc201-1fb5-459e-8fcc-c5c9c331914b`
- Characteristic `beb5483e-36e1-4688-b7f5-ea07361b26a8`
- Nordic UART-style notify `6E400003-B5A3-F393-E0A9-E50E24DCCA9E`
- JSON commands for Wi-Fi scan and credentials. Not used for day-to-day climate control.
