#!/usr/bin/env node
/**
 * One-shot: creates the 5 RACE_* Text Sources in OBS's current program scene
 * via obs-websocket. Writes the source names back into backend/.env.
 *
 * Run:  node scripts/create-race-sources.mjs
 */

import { readFileSync, writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import OBSWebSocket from "obs-websocket-js";
import "dotenv/config";

const __dirname = dirname(fileURLToPath(import.meta.url));
const envPath = resolve(__dirname, "..", ".env");

const SOURCES = [
  { name: "RACE_EVENT", envKey: "OBS_RACE_EVENT_SOURCE", text: "—" },
  { name: "RACE_TOP1", envKey: "OBS_RACE_TOP1_SOURCE", text: "1. —" },
  { name: "RACE_TOP2", envKey: "OBS_RACE_TOP2_SOURCE", text: "2. —" },
  { name: "RACE_TOP3", envKey: "OBS_RACE_TOP3_SOURCE", text: "3. —" },
  { name: "RACE_LAP_INFO", envKey: "OBS_RACE_LAP_INFO_SOURCE", text: "—" },
];

// macOS / Linux uses freetype2; Windows uses GDI+
const INPUT_KIND =
  process.platform === "win32" ? "text_gdiplus_v2" : "text_ft2_source_v2";

async function main() {
  const url = `ws://${process.env.OBS_WS_HOST ?? "127.0.0.1"}:${process.env.OBS_WS_PORT ?? 4455}`;
  const password = process.env.OBS_WS_PASSWORD ?? "";
  const ws = new OBSWebSocket();
  await ws.connect(url, password);
  console.log("Connected to OBS at", url);

  const scene = await ws.call("GetCurrentProgramScene");
  const sceneName = scene.currentProgramSceneName;
  console.log("Target scene:", sceneName);

  // List existing inputs to skip ones already there
  const existing = await ws.call("GetInputList");
  const existingNames = new Set(existing.inputs.map((i) => i.inputName));

  for (const src of SOURCES) {
    if (existingNames.has(src.name)) {
      console.log(`✓ already exists: ${src.name}`);
      continue;
    }
    await ws.call("CreateInput", {
      sceneName,
      inputName: src.name,
      inputKind: INPUT_KIND,
      inputSettings: { text: src.text },
      sceneItemEnabled: true,
    });
    console.log(`+ created: ${src.name} (${INPUT_KIND})`);
  }

  await ws.disconnect();

  // Patch .env: ensure each envKey points at the source name
  let envText = readFileSync(envPath, "utf8");
  for (const src of SOURCES) {
    const re = new RegExp(`^${src.envKey}=.*$`, "m");
    if (re.test(envText)) {
      envText = envText.replace(re, `${src.envKey}=${src.name}`);
    } else {
      envText += `\n${src.envKey}=${src.name}`;
    }
  }
  writeFileSync(envPath, envText);
  console.log("Patched backend/.env with RACE source names");
}

main().catch((err) => {
  console.error("Failed:", err?.message ?? err);
  process.exit(1);
});
