// Build the SEH 10-cam multiview + PGM scenes in the CURRENT collection.
//   "SEH cam play" : play-cam01..play-cam10 browser sources (miaoli2026 fixed keys),
//                    laid out as a 5×2 grid (monitor). /api/seh-cams reads these.
//   "PGM SEH"      : holds the existing SEH-PGM source (single-cam full-screen program).
// Tile click on the dashboard → POST /api/seh-cams/program swaps SEH-PGM's url + cuts to PGM SEH.
import OBSWebSocket from "obs-websocket-js";

const EXPECT_COLLECTION = "苗栗客家圓樓繞圈賽";
const PLAY_SCENE = "SEH cam play";
const PGM_SCENE = "PGM SEH";
const PGM_SRC = "SEH-PGM";
const PLAY_BASE = "https://live.seh.com.tw/play";

// miaoli2026 fixed cam keys (seh-stream-spec memory; verified valid).
const KEYS = [
  "cam01-REDACTED", "cam02-REDACTED", "cam03-REDACTED", "cam04-REDACTED",
  "cam05-REDACTED", "cam06-REDACTED", "cam07-REDACTED", "cam08-REDACTED",
  "cam09-REDACTED", "cam10-REDACTED",
];

// 5×2 grid of 384×216 tiles, vertically centred on the 1920×1080 canvas.
const COLS = 5, TILE_W = 384, TILE_H = 216;
const Y0 = Math.round((1080 - 2 * TILE_H) / 2); // 324

const url = process.env.OBS_WS_URL || "ws://127.0.0.1:4455";
const password = process.env.OBS_WS_PASSWORD;
const obs = new OBSWebSocket();
const report = [];
try {
  await obs.connect(url, password);
  const col = await obs.call("GetSceneCollectionList");
  if (col.currentSceneCollectionName !== EXPECT_COLLECTION) {
    console.error(JSON.stringify({ ok: false, error: `wrong collection: ${col.currentSceneCollectionName}` }));
    await obs.disconnect();
    process.exit(3);
  }
  const sceneNames = new Set((await obs.call("GetSceneList")).scenes.map((s) => s.sceneName));
  const inputNames = new Set((await obs.call("GetInputList")).inputs.map((i) => i.inputName));

  const ensureScene = async (name) => {
    if (!sceneNames.has(name)) {
      await obs.call("CreateScene", { sceneName: name });
      sceneNames.add(name);
      report.push(`scene "${name}" created`);
    } else report.push(`scene "${name}" exists — skip`);
  };

  // ── SEH cam play: 10 tiles ──
  await ensureScene(PLAY_SCENE);
  for (let i = 0; i < KEYS.length; i++) {
    const name = `play-cam${String(i + 1).padStart(2, "0")}`;
    const cInner = i % COLS;
    const rInner = Math.floor(i / COLS);
    const x = cInner * TILE_W;
    const y = Y0 + rInner * TILE_H;
    if (inputNames.has(name)) {
      report.push(`input "${name}" exists — skip`);
      continue;
    }
    const { sceneItemId } = await obs.call("CreateInput", {
      sceneName: PLAY_SCENE,
      inputName: name,
      inputKind: "browser_source",
      inputSettings: { url: `${PLAY_BASE}/${KEYS[i]}`, width: TILE_W, height: TILE_H },
      sceneItemEnabled: true,
    });
    await obs.call("SetSceneItemTransform", {
      sceneName: PLAY_SCENE,
      sceneItemId,
      sceneItemTransform: { positionX: x, positionY: y, alignment: 5 },
    });
    inputNames.add(name);
    report.push(`${name} → ${KEYS[i]} @ ${x},${y}`);
  }

  // ── PGM SEH: reuse the existing SEH-PGM source (created with 比賽中) ──
  await ensureScene(PGM_SCENE);
  const pgmItems = (await obs.call("GetSceneItemList", { sceneName: PGM_SCENE })).sceneItems;
  if (!pgmItems.some((s) => s.sourceName === PGM_SRC)) {
    if (!inputNames.has(PGM_SRC)) {
      report.push(`WARN: "${PGM_SRC}" source missing (建 比賽中 才會有) — skip PGM add`);
    } else {
      await obs.call("CreateSceneItem", { sceneName: PGM_SCENE, sourceName: PGM_SRC, sceneItemEnabled: true });
      report.push(`"${PGM_SRC}" added to "${PGM_SCENE}"`);
    }
  } else report.push(`"${PGM_SRC}" already in "${PGM_SCENE}" — skip`);

  console.log(JSON.stringify({ ok: true, report }, null, 2));
} catch (err) {
  console.error(JSON.stringify({ ok: false, error: err.message, report }));
  process.exit(2);
} finally {
  await obs.disconnect();
}
