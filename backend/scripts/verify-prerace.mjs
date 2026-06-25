import OBSWebSocket from "obs-websocket-js";
const obs = new OBSWebSocket();
await obs.connect(process.env.OBS_WS_URL || "ws://127.0.0.1:4455", process.env.OBS_WS_PASSWORD);
for (const [scene, input] of [["廠商片", "桌面廠商"], ["開幕", "開幕序列"]]) {
  const { sceneItems } = await obs.call("GetSceneItemList", { sceneName: scene });
  const it = sceneItems.find((s) => s.sourceName === input);
  const { inputSettings: s } = await obs.call("GetInputSettings", { inputName: input });
  const pl = s.playlist || [];
  console.log(`\n=== ${scene} / ${input} ===`);
  console.log(`  enabled: ${it?.sceneItemEnabled}`);
  console.log(`  loop: ${s.loop}  shuffle: ${s.shuffle}  behavior: ${s.playback_behavior}`);
  console.log(`  playlist entries: ${pl.length}`);
  console.log(`  first: ${pl[0]?.value?.split("/").pop()}`);
  console.log(`  [1]:   ${pl[1]?.value?.split("/").pop()}`);
  console.log(`  last:  ${pl[pl.length - 1]?.value?.split("/").pop()}`);
}
await obs.disconnect();
