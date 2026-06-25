import OBSWebSocket from "obs-websocket-js";

const name = process.argv[2];
if (!name) {
  console.error("usage: node create-scene.mjs <sceneName>");
  process.exit(1);
}

const url = process.env.OBS_WS_URL || "ws://127.0.0.1:4455";
const password = process.env.OBS_WS_PASSWORD;

const obs = new OBSWebSocket();
try {
  await obs.connect(url, password);
  const { scenes } = await obs.call("GetSceneList");
  if (scenes.some((s) => s.sceneName === name)) {
    console.log(JSON.stringify({ ok: false, reason: "already-exists", name }));
  } else {
    await obs.call("CreateScene", { sceneName: name });
    console.log(JSON.stringify({ ok: true, created: name }));
  }
  const after = await obs.call("GetSceneList");
  console.log(
    JSON.stringify({
      total: after.scenes.length,
      scenes: after.scenes.map((s) => s.sceneName),
    })
  );
} catch (err) {
  console.error(JSON.stringify({ ok: false, error: err.message }));
  process.exit(2);
} finally {
  await obs.disconnect();
}
