// Build the "比賽中" race-live scene in the CURRENT collection via obs-websocket.
//   SEH-PGM     browser source — program cam (miaoli2026 cam01 key), 1920×1080, bottom layer
//   比賽中-ticker browser source — /overlay/ticker (bottom strip, doesn't cover cam), top layer
// SCENE_DIRECTOR_RACE_LIVE_SCENE=比賽中 → scene-director auto-cuts here when the race goes live.
import OBSWebSocket from "obs-websocket-js";

const EXPECT_COLLECTION = "苗栗客家圓樓繞圈賽";
const SCENE = "比賽中";
// miaoli2026 fixed cam keys (see seh-stream-spec memory). cam01 = program default.
const PGM_URL = "https://live.seh.com.tw/play/cam01-REDACTED";
const OVERLAY_URL = "http://localhost:5173/overlay/race/ticker?top=10";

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

  if (!sceneNames.has(SCENE)) {
    await obs.call("CreateScene", { sceneName: SCENE });
    report.push(`scene "${SCENE}" created`);
  } else {
    report.push(`scene "${SCENE}" exists — skip`);
  }

  const ensureBrowser = async (inputName, pageUrl) => {
    if (inputNames.has(inputName)) {
      report.push(`input "${inputName}" exists — skip`);
      return;
    }
    await obs.call("CreateInput", {
      sceneName: SCENE,
      inputName,
      inputKind: "browser_source",
      inputSettings: { url: pageUrl, width: 1920, height: 1080 },
      sceneItemEnabled: true,
    });
    inputNames.add(inputName);
    report.push(`input "${inputName}" created → ${pageUrl}`);
  };

  // Cam first (bottom layer), overlay second (new items land on top → over the cam).
  await ensureBrowser("SEH-PGM", PGM_URL);
  await ensureBrowser("比賽中-ticker", OVERLAY_URL);

  // Report final layering (index 0 = top).
  const { sceneItems } = await obs.call("GetSceneItemList", { sceneName: SCENE });
  const layers = sceneItems
    .sort((a, b) => a.sceneItemIndex - b.sceneItemIndex)
    .map((s) => `[${s.sceneItemIndex}] ${s.sourceName} (on:${s.sceneItemEnabled})`);

  console.log(JSON.stringify({ ok: true, collection: EXPECT_COLLECTION, report, layers }, null, 2));
} catch (err) {
  console.error(JSON.stringify({ ok: false, error: err.message, report }));
  process.exit(2);
} finally {
  await obs.disconnect();
}
