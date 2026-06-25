#!/usr/bin/env node
/**
 * Bypass OBS 32.1.2 font picker crash on macOS 26 + freetype2 .ttc lookup fail.
 * Strategy: direct font_file path to a single-file .ttf with CJK coverage
 * (Arial Unicode at /Library/Fonts/Arial Unicode.ttf), via from_file=true.
 */

import OBSWebSocket from "obs-websocket-js";
import { existsSync } from "node:fs";
import "dotenv/config";

const NAMES = ["RACE_EVENT", "RACE_TOP1", "RACE_TOP2", "RACE_TOP3", "RACE_LAP_INFO"];

// Prefer single-file .ttf > .ttc collections (freetype2 face index issues)
const CANDIDATES = [
  "/Library/Fonts/Arial Unicode.ttf",
  "/System/Library/Fonts/Supplemental/Songti.ttc",
  "/System/Library/Fonts/PingFang.ttc",
  "/System/Library/Fonts/STHeiti Medium.ttc",
];

const fontFile = CANDIDATES.find(existsSync);
if (!fontFile) {
  console.error("No CJK font file found");
  process.exit(1);
}
console.log("Using font_file:", fontFile);

async function main() {
  const ws = new OBSWebSocket();
  await ws.connect(
    `ws://${process.env.OBS_WS_HOST ?? "127.0.0.1"}:${process.env.OBS_WS_PORT ?? 4455}`,
    process.env.OBS_WS_PASSWORD ?? ""
  );

  for (const name of NAMES) {
    try {
      const cur = await ws.call("GetInputSettings", { inputName: name });
      const text = cur.inputSettings.text ?? "—";

      const settings = {
        text,
        from_file: false, // keep text mode (not file mode), but force font_file
        font: { face: "Arial Unicode MS", size: 56, flags: 0, style: "Regular" },
        font_file: fontFile,
        antialiasing: true,
        color1: 0xffffffff,
        color2: 0xffffffff,
        outline: true,
        drop_shadow: true,
        word_wrap: false,
      };

      await ws.call("SetInputSettings", {
        inputName: name,
        inputSettings: settings,
        overlay: false,
      });
      const after = await ws.call("GetInputSettings", { inputName: name });
      console.log(`✓ ${name} font_file=${after.inputSettings?.font_file ?? "(none)"}`);
    } catch (err) {
      console.warn(`✗ ${name}: ${err?.message ?? err}`);
    }
  }
  await ws.disconnect();
}

main().catch((err) => {
  console.error("Failed:", err?.message ?? err);
  process.exit(1);
});
