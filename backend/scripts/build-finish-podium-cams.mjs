// Give 終點衝刺 / 頒獎 dedicated fixed cams (instead of the roving SEH-PGM program cam),
// so cutting to them always shows the finish line / podium regardless of where the
// operator has pointed the program cam.
//   FINISH-CAM  → 終點衝刺 (default cam10) — under the lap-pill overlay
//   PODIUM-CAM  → 頒獎     (default cam09) — under the podium overlay
// DEFAULT cam assignment is a placeholder; re-point with SetInputSettings url when the
// physical camera layout is fixed on race day.
import OBSWebSocket from "obs-websocket-js";

const EXPECT_COLLECTION = "苗栗客家圓樓繞圈賽";
const PLAY_BASE = "https://live.seh.com.tw/play";
const PGM_SRC = "SEH-PGM";
// [scene, dedicated source name, cam key]
const MAP = [
  ["終點衝刺", "FINISH-CAM", "cam10-REDACTED"],
  ["頒獎", "PODIUM-CAM", "cam09-REDACTED"],
];

const obs = new OBSWebSocket();
const report = [];
try {
  await obs.connect(process.env.OBS_WS_URL || "ws://127.0.0.1:4455", process.env.OBS_WS_PASSWORD);
  const col = await obs.call("GetSceneCollectionList");
  if (col.currentSceneCollectionName !== EXPECT_COLLECTION) {
    console.error(JSON.stringify({ ok: false, error: `wrong collection: ${col.currentSceneCollectionName}` }));
    await obs.disconnect();
    process.exit(3);
  }
  const inputs = new Set((await obs.call("GetInputList")).inputs.map((i) => i.inputName));

  for (const [scene, src, key] of MAP) {
    // 1. dedicated cam source
    if (!inputs.has(src)) {
      await obs.call("CreateInput", {
        sceneName: scene, inputName: src, inputKind: "browser_source",
        inputSettings: { url: `${PLAY_BASE}/${key}`, width: 1920, height: 1080 },
        sceneItemEnabled: true,
      });
      inputs.add(src);
      report.push(`${src} created → ${key}`);
    } else report.push(`${src} exists — skip create`);

    // 2. drop the shared SEH-PGM from this scene (still used by 比賽中 / PGM SEH)
    const items = (await obs.call("GetSceneItemList", { sceneName: scene })).sceneItems;
    const pgm = items.find((s) => s.sourceName === PGM_SRC);
    if (pgm) {
      await obs.call("RemoveSceneItem", { sceneName: scene, sceneItemId: pgm.sceneItemId });
      report.push(`  removed ${PGM_SRC} from ${scene}`);
    }

    // 3. push the dedicated cam to the bottom (index 0) so the overlay stays on top
    const after = (await obs.call("GetSceneItemList", { sceneName: scene })).sceneItems;
    const camItem = after.find((s) => s.sourceName === src);
    if (camItem) {
      await obs.call("SetSceneItemIndex", { sceneName: scene, sceneItemId: camItem.sceneItemId, sceneItemIndex: 0 });
    }
    const layers = (await obs.call("GetSceneItemList", { sceneName: scene })).sceneItems
      .sort((a, b) => a.sceneItemIndex - b.sceneItemIndex)
      .map((s) => `[${s.sceneItemIndex}]${s.sourceName}`);
    report.push(`  ${scene} layers: ${layers.join(" ")}`);
  }

  console.log(JSON.stringify({ ok: true, report }, null, 2));
} catch (err) {
  console.error(JSON.stringify({ ok: false, error: err.message, report }));
  process.exit(2);
} finally {
  await obs.disconnect();
}
