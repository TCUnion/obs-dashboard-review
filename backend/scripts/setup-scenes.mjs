#!/usr/bin/env node
/**
 * One-shot: build the 4-Scene production layout and arrange RACE_* overlays.
 *
 * Scenes (1920×1080):
 *   開場       — title text only, no camera
 *   主播       — camera placeholder (color), bottom strip for race ticker
 *   比賽中      — camera placeholder + full race overlay (event/top3/lap)
 *   結尾       — thank-you text only
 *
 * RACE_* inputs (created earlier by create-race-sources.mjs) are referenced
 * into every scene that needs them, so backend keeps writing one place.
 *
 * Camera is a Color Source placeholder named "主機攝影機 (預留)" — replace
 * with real video device later, position/transform survives.
 */

import OBSWebSocket from "obs-websocket-js";
import "dotenv/config";

const CANVAS_W = 1920;
const CANVAS_H = 1080;

const CAMERA_NAME = "主機攝影機 (預留)";
const TITLE_NAME = "標題文字";

const SCENES = ["開場", "主播", "比賽中", "結尾"];

// Position constants (top-left origin, OBS uses positionX / positionY)
const RACE_LAYOUT = {
  RACE_EVENT:    { x: CANVAS_W / 2, y: 60,         align: 4 }, // top center (align=4 horizontal center)
  RACE_TOP1:     { x: CANVAS_W - 40, y: 720,       align: 2 }, // bottom-right; align=2 right
  RACE_TOP2:     { x: CANVAS_W - 40, y: 800,       align: 2 },
  RACE_TOP3:     { x: CANVAS_W - 40, y: 880,       align: 2 },
  RACE_LAP_INFO: { x: 40,            y: CANVAS_H - 80, align: 0 }, // bottom-left
};

async function ensureScene(ws, name) {
  try {
    await ws.call("CreateScene", { sceneName: name });
    console.log(`+ scene: ${name}`);
  } catch (e) {
    if (!/already exists/i.test(e.message)) throw e;
    console.log(`✓ scene exists: ${name}`);
  }
}

async function ensureCameraPlaceholder(ws) {
  try {
    await ws.call("CreateInput", {
      sceneName: "開場", // any scene; we'll reference into others
      inputName: CAMERA_NAME,
      inputKind: "color_source_v3",
      inputSettings: {
        color: 0xff1a1a1a, // dark grey ABGR
        width: 1920,
        height: 1080,
      },
      sceneItemEnabled: true,
    });
    console.log(`+ placeholder camera: ${CAMERA_NAME}`);
  } catch (e) {
    if (!/already exists/i.test(e.message)) throw e;
    console.log(`✓ placeholder exists: ${CAMERA_NAME}`);
  }
}

async function ensureTitleText(ws) {
  try {
    await ws.call("CreateInput", {
      sceneName: "開場",
      inputName: TITLE_NAME,
      inputKind: "text_ft2_source_v2",
      inputSettings: {
        text: "TCU 台中冬季繞圈賽",
        font: { face: "PingFang TC", size: 96, flags: 0, style: "Regular" },
        font_file: "/Library/Fonts/Arial Unicode.ttf",
        from_file: false,
        color1: 0xffffffff,
        color2: 0xffffffff,
        antialiasing: true,
      },
      sceneItemEnabled: true,
    });
    console.log(`+ title text: ${TITLE_NAME}`);
  } catch (e) {
    if (!/already exists/i.test(e.message)) throw e;
    console.log(`✓ title exists: ${TITLE_NAME}`);
  }
}

async function addItemIfMissing(ws, sceneName, sourceName) {
  const list = await ws.call("GetSceneItemList", { sceneName });
  const existing = list.sceneItems.find((it) => it.sourceName === sourceName);
  if (existing) return existing.sceneItemId;
  const r = await ws.call("CreateSceneItem", { sceneName, sourceName, sceneItemEnabled: true });
  return r.sceneItemId;
}

async function setTransform(ws, sceneName, sceneItemId, t) {
  await ws.call("SetSceneItemTransform", {
    sceneName,
    sceneItemId,
    sceneItemTransform: t,
  });
}

async function layoutCameraFull(ws, sceneName) {
  const id = await addItemIfMissing(ws, sceneName, CAMERA_NAME);
  await setTransform(ws, sceneName, id, {
    positionX: 0,
    positionY: 0,
    scaleX: 1,
    scaleY: 1,
    alignment: 5, // top-left
  });
}

async function layoutTitleCenter(ws, sceneName, text) {
  const id = await addItemIfMissing(ws, sceneName, TITLE_NAME);
  await setTransform(ws, sceneName, id, {
    positionX: CANVAS_W / 2,
    positionY: CANVAS_H / 2,
    alignment: 0, // center
  });
  // Note: text content is shared; we don't override per scene
}

async function layoutRaceOverlay(ws, sceneName) {
  for (const [name, pos] of Object.entries(RACE_LAYOUT)) {
    const id = await addItemIfMissing(ws, sceneName, name);
    await setTransform(ws, sceneName, id, {
      positionX: pos.x,
      positionY: pos.y,
      alignment: pos.align,
    });
  }
}

async function main() {
  const ws = new OBSWebSocket();
  await ws.connect(
    `ws://${process.env.OBS_WS_HOST ?? "127.0.0.1"}:${process.env.OBS_WS_PORT ?? 4455}`,
    process.env.OBS_WS_PASSWORD ?? ""
  );

  // 1. Make sure all scenes exist
  for (const s of SCENES) await ensureScene(ws, s);

  // 2. Make sure shared inputs exist (created in "開場" so referencable elsewhere)
  await ensureCameraPlaceholder(ws);
  await ensureTitleText(ws);

  // 3. Per-scene composition
  // 開場
  await layoutTitleCenter(ws, "開場");

  // 主播
  await layoutCameraFull(ws, "主播");
  await layoutRaceOverlay(ws, "主播"); // overlay also visible in talk mode

  // 比賽中
  await layoutCameraFull(ws, "比賽中");
  await layoutRaceOverlay(ws, "比賽中");

  // 結尾
  await layoutTitleCenter(ws, "結尾");

  console.log("\nDone. Open each scene to fine-tune positions.");
  console.log("Camera placeholder is dark grey 1920×1080 — replace with real");
  console.log("video device when ready; transform persists.");
  await ws.disconnect();
}

main().catch((err) => {
  console.error("Failed:", err?.message ?? err);
  process.exit(1);
});
