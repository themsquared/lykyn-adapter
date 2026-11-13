# DNS override for a LAN proof

A stock Lykyn box always opens a TLS Socket.IO connection to `lykyn.app` on port 443. To make it talk to the stand-in instead, only that one name needs to resolve to the machine running the stand-in. Nothing else on the network should change.

## What the stand-in needs

1. A TLS certificate whose Common Name or SAN includes `lykyn.app`.
2. The stand-in listening on port 443 (or whatever port TLS uses; the box hardcodes HTTPS).
3. DNS for `lykyn.app` answering with the stand-in's LAN IP, for the box only.

The box ships with the ESP-IDF / mbedtls default CA bundle. A self-signed cert will fail TLS. You need either:

- a real Let's Encrypt cert for a name you control, plus a second DNS entry that maps `lykyn.app` to your box while leaving the public name alone for everyone else, or
- a private CA installed into a custom firmware (out of scope: we do not flash), or
- a TLS-terminating proxy that presents a trusted cert and forwards to the stand-in.

For a first LAN proof without flashing, the practical options are:

### Option A: router / Pi-hole local DNS (Mike does this himself)

On a Pi-hole, AdGuard Home, or a router that supports local DNS overrides, add:

```
lykyn.app    ->   <stand-in LAN IP>
```

Then put a certificate the box will trust on the stand-in. Because the public CA for `lykyn.app` is Let's Encrypt (or similar), a self-signed cert will not work. Ways to get a trusted cert without owning `lykyn.app`:

- Use a TLS interceptor on the LAN that the *network* trusts (for example a router that does HTTPS inspection with its own CA pushed to clients). Consumer gear rarely does this for IoT, and IoT devices do not install your CA. **Usually not available.**
- Own a domain, get a real cert, and have the stand-in serve that cert while you also spoof SNI. The box verifies the cert against the hostname `lykyn.app`, so a cert for `yourdomain.com` fails hostname check. **Does not work.**
- Temporarily point the whole LAN's `lykyn.app` at the stand-in **and** run a reverse proxy that presents a cert you somehow obtained for `lykyn.app`. Obtaining such a cert requires control of the public DNS for `lykyn.app`, which you do not have. **Does not work.**

**Conclusion:** a stock box will not accept a self-signed or foreign-name cert for `lykyn.app`. A pure DNS override alone is not enough for a TLS handshake.

### Option B: capture through the owner's Lykyn account (no DNS change)

1. Log into https://lykyn.app with the account that claimed the box.
2. Change a setpoint in the official app or web UI.
3. Confirm on the serial log that the box received `getDeviceInfo` and saved the new settings.
4. Automate that same cloud session (cookie / token) from the adapter.

This uses their servers. It does not need a DNS override. It does need the owner's login.

### Option C: future custom firmware with a private CA (not this project)

A reflash could trust a private CA and a local host. That is out of scope for outside control. Keep the stock firmware.

## What this repo still does without a DNS proof

- Speaks the real Socket.IO protocol the box uses.
- Validates and merges settings the way the firmware expects.
- Logs telemetry and pending/applied state.
- Ships a Black Oyster fruiting profile tuned to Shroom Labs numbers.
- Accepts a connection from any Socket.IO client, so you can dry-run the control API and unit tests without a box.

## When Mike is ready for a permanent path

Pick one:

1. **Cloud path:** give the adapter a Lykyn account session and drive setpoints through `lykyn.app` (Option B).
2. **Local path:** only after a way to terminate TLS that the stock box trusts is available on the LAN. Do not reconfigure the router until that TLS story exists. Ask before any router change.

## Stand-in ports

| Port | Purpose |
|------|---------|
| `HTTPS_PORT` (default 8443, use 443 in production LAN) | Socket.IO for the box |
| `CONTROL_PORT` (default HTTPS_PORT+1) | Localhost JSON API for humans and Coach |

Control API stays on `127.0.0.1` by default. Do not expose it to the internet.
