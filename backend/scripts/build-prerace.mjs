// Build the pre-race standby + opening scenes in the CURRENT OBS scene collection
// via obs-websocket (never edits on-disk scene JSON — OBS would clobber on exit).
//
//   廠商片 / 桌面廠商   = VLC source, playlist interleaves 廠商影片[i] → KeyVisual, loop OFF
//   開幕   / 開幕序列   = VLC source, [憲動工作室 → black → 開幕], loop OFF
//
// Idempotent-ish: skips a scene/input that already exists.
import OBSWebSocket from "obs-websocket-js";
import { readdirSync, existsSync } from "node:fs";
import { join } from "node:path";

const ROOT = "/Users/samkhlin/Desktop/obs＿serveer/素材";
const VENDOR_DIR = join(ROOT, "廠商影片");
const KEYVISUAL = join(ROOT, "間隔", "KeyVisual.mp4");
const OPENING = ["開幕/憲動工作室.mp4", "開幕/black.mp4", "開幕/開幕.mp4"].map((p) => join(ROOT, p));

const VIDEO_RE = /\.(mp4|mov|m4v|avi|mkv|webm)$/i;
const EXPECT_COLLECTION = "苗栗客家圓樓繞圈賽";

const url = process.env.OBS_WS_URL || "ws://127.0.0.1:4455";
const password = process.env.OBS_WS_PASSWORD;

// VLC playlist entry shape obs-websocket expects.
const item = (value) => ({ hidden: false, selected: false, value });

function vendorInterleave() {
  if (!existsSync(KEYVISUAL)) throw new Error(`KeyVisual missing: ${KEYVISUAL}`);
  const vendors = readdirSync(VENDOR_DIR)
    .filter((f) => VIDEO_RE.test(f))
    .sort((a, b) => a.localeCompare(b, "zh-Hant"));
  if (vendors.length === 0) throw new Error("no vendor clips found");
  const list = [];
  for (const v of vendors) {
    list.push(item(join(VENDOR_DIR, v)));
    list.push(item(KEYVISUAL)); // spacer after every vendor clip
  }
  return { list, vendorCount: vendors.length };
}

const obs = new OBSWebSocket();
const report = [];
try {
  await obs.connect(url, password);

  const prof = await obs.call("GetSceneCollectionList");
  if (prof.currentSceneCollectionName !== EXPECT_COLLECTION) {
    console.error(
      JSON.stringify({
        ok: false,
        error: `current collection is "${prof.currentSceneCollectionName}", expected "${EXPECT_COLLECTION}". Aborting so we don't build into the wrong collection.`,
      })
    );
    await obs.disconnect();
    process.exit(3);
  }

  const sceneNames = new Set((await obs.call("GetSceneList")).scenes.map((s) => s.sceneName));
  const inputNames = new Set((await obs.call("GetInputList")).inputs.map((i) => i.inputName));

  const ensureScene = async (name) => {
    if (sceneNames.has(name)) {
      report.push(`scene "${name}" exists — skip`);
      return false;
    }
    await obs.call("CreateScene", { sceneName: name });
    sceneNames.add(name);
    report.push(`scene "${name}" created`);
    return true;
  };

  const ensureVlc = async (sceneName, inputName, playlist) => {
    if (inputNames.has(inputName)) {
      report.push(`input "${inputName}" exists — skip`);
      return;
    }
    await obs.call("CreateInput", {
      sceneName,
      inputName,
      inputKind: "vlc_source",
      inputSettings: {
        loop: false, // OFF → emits MediaInputPlaybackEnded so the engine can advance
        shuffle: false, // interleave needs fixed positions; shuffle would scatter the spacers
        playback_behavior: "stop_restart", // restart from clip 0 each time the scene is shown
        playlist,
      },
      sceneItemEnabled: true, // visible → OBS decodes → cursor advances → fires ended
    });
    inputNames.add(inputName);
    report.push(`input "${inputName}" created in "${sceneName}" (${playlist.length} entries)`);
  };

  // ① 廠商片 standby
  const { list, vendorCount } = vendorInterleave();
  await ensureScene("廠商片");
  await ensureVlc("廠商片", "桌面廠商", list);
  report.push(`vendor clips=${vendorCount}, interleaved entries=${list.length}`);

  // ② 開幕 sequence
  for (const p of OPENING) if (!existsSync(p)) throw new Error(`opening clip missing: ${p}`);
  await ensureScene("開幕");
  await ensureVlc("開幕", "開幕序列", OPENING.map(item));

  console.log(JSON.stringify({ ok: true, collection: EXPECT_COLLECTION, report }, null, 2));
} catch (err) {
  console.error(JSON.stringify({ ok: false, error: err.message, report }));
  process.exit(2);
} finally {
  await obs.disconnect();
}
