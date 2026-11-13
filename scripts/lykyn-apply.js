#!/usr/bin/env node
/**
 * Dry-run or apply a Lykyn settings patch from a Shroom Labs grow-profile stage
 * or from an examples/*.json file.
 *
 *   node scripts/lykyn-apply.js
 *   node scripts/lykyn-apply.js --stage-file examples/black-oyster-fruiting.json
 *   node scripts/lykyn-apply.js --stage-file path/to/stage.json --apply
 *
 * Dry run is the default. --apply POSTs to the local stand-in (CONTROL_URL).
 */
import { readFileSync } from "node:fs";
import {
  STATUS,
  applyStage,
  configFromEnv,
  LykynComingSoonError,
  LykynError,
  stageSetpoints,
} from "../src/adapters/lykyn.js";

export function parseArgs(argv) {
  const flag = (n) => argv.includes(`--${n}`);
  const opt = (n) => {
    const i = argv.indexOf(`--${n}`);
    return i >= 0 ? argv[i + 1] : undefined;
  };
  return {
    apply: flag("apply"),
    help: flag("help") || flag("h"),
    stageFile: opt("stage-file"),
    stageId: opt("stage"),
  };
}

function loadStage(stageFile, stageId) {
  if (!stageFile) return undefined;
  const raw = JSON.parse(readFileSync(stageFile, "utf8"));
  // Lykyn settings JSON from examples/ already looks like a patch.
  if (raw.minHum != null || raw.selectedMushroom != null) {
    return { __lykynPatch: raw };
  }
  if (Array.isArray(raw.stages)) {
    if (stageId) {
      const hit = raw.stages.find((s) => s.id === stageId);
      if (!hit) throw new LykynError(`no stage named ${stageId}`);
      return hit;
    }
    return raw.stages[raw.stages.length - 1];
  }
  return raw;
}

function printHelp(out) {
  out.write(`lykyn-apply: Shroom Labs outside-control CLI for the Lykyn box.

  node scripts/lykyn-apply.js
  node scripts/lykyn-apply.js --stage-file examples/black-oyster-fruiting.json
  node scripts/lykyn-apply.js --stage-file path/to/profile.json --stage fruiting
  node scripts/lykyn-apply.js --stage-file examples/black-oyster-fruiting.json --apply

Dry run is the default. --apply sends the patch to the local stand-in (CONTROL_URL).
See docs/protocol.md and docs/dns-override.md.
`);
}

export async function run(argv = process.argv.slice(2), io = {}) {
  const out = io.stdout || process.stdout;
  const err = io.stderr || process.stderr;
  const env = io.env || process.env;
  const args = parseArgs(argv);

  if (args.help) {
    printHelp(out);
    return 0;
  }

  out.write(JSON.stringify({ status: STATUS, env: configFromEnv(env) }, null, 2) + "\n");

  try {
    const stage = loadStage(args.stageFile, args.stageId);
    if (stage?.__lykynPatch) {
      const plan = { source: "lykyn-settings-json", note: "Raw Lykyn settings patch.", intended: stage.__lykynPatch };
      if (!args.apply) {
        out.write(JSON.stringify({ applied: false, blocked: false, reason: "dry-run", plan }, null, 2) + "\n");
        return 0;
      }
      const { createLykynClient } = await import("../src/adapters/lykyn.js");
      const client = createLykynClient(configFromEnv(env));
      const result = await client.setSetpoints(stage.__lykynPatch);
      out.write(JSON.stringify({ applied: true, plan, result }, null, 2) + "\n");
      return 0;
    }
    const result = await applyStage({ stage, apply: args.apply, controlUrl: env.CONTROL_URL });
    out.write(JSON.stringify(result, null, 2) + "\n");
    return 0;
  } catch (e) {
    err.write(String(e?.stack || e) + "\n");
    if (e instanceof LykynComingSoonError || e instanceof LykynError) return 2;
    return 1;
  }
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith("lykyn-apply.js")) {
  process.exit(await run());
}
