// Build the remaining race-day scenes in the CURRENT collection via obs-websocket.
//   背板      : VLC over 素材/背板 (loop+shuffle) — technical-fault filler + shared backdrop
//   選手名單  : 背板 backdrop + /overlay/leaderboard (roster / startlist)
//   成績榜    : 背板 backdrop + /overlay/race/stage-results (results board)
//   終點衝刺  : SEH-PGM cam (operator points at finish line) + /overlay/race/lap-pill
//   頒獎      : SEH-PGM cam (operator points at podium)      + /overlay/race/podium
// SEH-PGM / 背板loop are shared sources (single program-cam + single backdrop pipeline).
import OBSWebSocket from "obs-websocket-js";
import { readdirSync } from "node:fs";
import { join } from "node:path";

const EXPECT_COLLECTION = "苗栗客家圓樓繞圈賽";
const BACKDROP_DIR = "/Users/samkhlin/Desktop/obs＿serveer/素材/背板";
const BACKDROP_SRC = "背板loop";
const PGM_SRC = "SEH-PGM";
const OV = "http://localhost:5173";
const VIDEO_RE = /\.(mp4|mov|m4v|avi|mkv|webm)$/i;
const FILL = {
  positionX: 0, positionY: 0, alignment: 5,
  boundsType: "OBS_BOUNDS_SCALE_INNER", boundsWidth: 1920, boundsHeight: 1080, boundsAlignment: 0,
};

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
  const scenes = new Set((await obs.call("GetSceneList")).scenes.map((s) => s.sceneName));
  const inputs = new Set((await obs.call("GetInputList")).inputs.map((i) => i.inputName));

  const ensureScene = async (name) => {
    if (!scenes.has(name)) { await obs.call("CreateScene", { sceneName: name }); scenes.add(name); report.push(`scene "${name}" +`); }
    else report.push(`scene "${name}" skip`);
  };
  const item = (value) => ({ hidden: false, selected: false, value });
  // Add an existing source to a scene, return its sceneItemId (or existing one).
  const addExisting = async (scene, source) => {
    const list = (await obs.call("GetSceneItemList", { sceneName: scene })).sceneItems;
    const found = list.find((s) => s.sourceName === source);
    if (found) return found.sceneItemId;
    const { sceneItemId } = await obs.call("CreateSceneItem", { sceneName: scene, sourceName: source, sceneItemEnabled: true });
    return sceneItemId;
  };
  const addBrowser = async (scene, name, url) => {
    if (inputs.has(name)) { report.push(`  ${name} skip`); return; }
    await obs.call("CreateInput", { sceneName: scene, inputName: name, inputKind: "browser_source",
      inputSettings: { url, width: 1920, height: 1080 }, sceneItemEnabled: true });
    inputs.add(name);
    report.push(`  ${name} → ${url}`);
  };
  const setFill = async (scene, sceneItemId) =>
    obs.call("SetSceneItemTransform", { sceneName: scene, sceneItemId, sceneItemTransform: FILL });

  // ── 背板 (create the shared VLC backdrop here) ──
  await ensureScene("背板");
  if (!inputs.has(BACKDROP_SRC)) {
    const files = readdirSync(BACKDROP_DIR).filter((f) => VIDEO_RE.test(f)).sort();
    const { sceneItemId } = await obs.call("CreateInput", {
      sceneName: "背板", inputName: BACKDROP_SRC, inputKind: "vlc_source",
      inputSettings: { loop: true, shuffle: true, playback_behavior: "always_play",
        playlist: files.map((f) => item(join(BACKDROP_DIR, f))) },
      sceneItemEnabled: true,
    });
    await setFill("背板", sceneItemId);
    inputs.add(BACKDROP_SRC);
    report.push(`  ${BACKDROP_SRC} (${files.length} clips, loop+shuffle)`);
  } else report.push(`  ${BACKDROP_SRC} skip`);

  // ── 選手名單 = backdrop + leaderboard ──
  await ensureScene("選手名單");
  await setFill("選手名單", await addExisting("選手名單", BACKDROP_SRC));
  await addBrowser("選手名單", "roster-overlay", `${OV}/overlay/race/full?top=50`);

  // ── 成績榜 = backdrop + stage-results ──
  await ensureScene("成績榜");
  await setFill("成績榜", await addExisting("成績榜", BACKDROP_SRC));
  await addBrowser("成績榜", "results-overlay", `${OV}/overlay/race/stage-results?top=10`);

  // ── 終點衝刺 = SEH-PGM + lap-pill ──
  await ensureScene("終點衝刺");
  if (inputs.has(PGM_SRC)) await addExisting("終點衝刺", PGM_SRC);
  else report.push("  WARN: SEH-PGM missing");
  await addBrowser("終點衝刺", "finish-overlay", `${OV}/overlay/race/lap-pill`);

  // ── 頒獎 = SEH-PGM + podium ──
  await ensureScene("頒獎");
  if (inputs.has(PGM_SRC)) await addExisting("頒獎", PGM_SRC);
  await addBrowser("頒獎", "podium-overlay", `${OV}/overlay/race/podium?top=6`);

  console.log(JSON.stringify({ ok: true, report }, null, 2));
} catch (err) {
  console.error(JSON.stringify({ ok: false, error: err.message, report }));
  process.exit(2);
} finally {
  await obs.disconnect();
}
