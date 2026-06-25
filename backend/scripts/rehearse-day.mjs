// 整日流程彩排 — drives the full race-day scene flow and asserts each transition.
// Order matters: the AUTO-switch test runs FIRST, because a manual scene switch arms a
// 90s scene-director override that would otherwise block the race-live auto-switch.
//   1. auto: race live (sim 19267) → scene-director cuts to 比賽中 + standby race-gates
//   2. un-gate: sim off → standby resumes
//   3. manual cue walk: 開幕 → 選手名單 → 終點衝刺 → 成績榜 → 頒獎 → 廠商片
// Leaves OBS on 廠商片 standby. Read-only-ish: only switches scenes + toggles the sim.
const WS = "ws://127.0.0.1:4455";
const API = "http://127.0.0.1:4000";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const check = (label, ok, detail = "") => {
  results.push({ label, ok, detail });
  console.log(`${ok ? "✅" : "❌"} ${label}${detail ? "  — " + detail : ""}`);
};

const OBS = (await import("obs-websocket-js")).default;
const obs = new OBS();
const program = async () => (await obs.call("GetCurrentProgramScene")).currentProgramSceneName;
const setScene = (s) => obs.call("SetCurrentProgramScene", { sceneName: s });
const media = (n) => obs.call("GetMediaInputStatus", { inputName: n }).catch(() => null);
const standby = async () => (await fetch(`${API}/api/standby`).then((r) => r.json()));
const items = async (s) => (await obs.call("GetSceneItemList", { sceneName: s })).sceneItems.map((i) => i.sourceName);

try {
  await obs.connect(WS, process.env.OBS_WS_PASSWORD);
  console.log("=== 整日流程彩排 開始 ===  start program:", await program(), "\n");

  // ── 1. AUTO: race live → 比賽中 + race-gate ──────────────────────────────────
  console.log("【1】賽事 live 自動切 + race-gate");
  await fetch(`${API}/api/race/simulation`, { method: "PUT", headers: { "content-type": "application/json" },
    body: JSON.stringify({ enabled: true, restart: true, speedMultiplier: 10, raceId: "19267" }) });
  let switched = false, gated = false;
  for (let i = 0; i < 9; i++) {
    await sleep(2000);
    if ((await program()) === "比賽中") switched = true;
    if ((await standby()).raceGated) gated = true;
    if (switched && gated) break;
  }
  check("race live → 自動切「比賽中」", switched, `program=${await program()}`);
  check("race live → standby 自動凍結廣告", gated);

  // ── 2. un-gate: sim off → standby resumes ───────────────────────────────────
  console.log("\n【2】賽事 idle 自動恢復");
  await fetch(`${API}/api/race/simulation`, { method: "PUT", headers: { "content-type": "application/json" },
    body: JSON.stringify({ enabled: false }) });
  let ungated = false;
  for (let i = 0; i < 12; i++) { await sleep(3000); if (!(await standby()).raceGated) { ungated = true; break; } }
  check("賽事 idle → standby 自動 un-gate", ungated, `paused=${(await standby()).paused}`);

  // ── 3. manual cue walk ──────────────────────────────────────────────────────
  console.log("\n【3】手動 cue 走查");
  // 開幕
  await setScene("開幕"); await sleep(1500);
  const op = await media("開幕序列");
  check("cue 開幕 → program=開幕", (await program()) === "開幕");
  check("開幕序列 從頭播 (憲動 24384)", !!op && op.mediaState === "OBS_MEDIA_STATE_PLAYING" && op.mediaDuration === 24384,
    op ? `state=${op.mediaState} dur=${op.mediaDuration}` : "no media");
  // 選手名單
  await setScene("選手名單"); await sleep(800);
  check("cue 選手名單", (await program()) === "選手名單", `items=${(await items("選手名單")).join("+")}`);
  // 終點衝刺
  await setScene("終點衝刺"); await sleep(800);
  check("cue 終點衝刺 (FINISH-CAM + lap-pill)", (await program()) === "終點衝刺" && (await items("終點衝刺")).includes("FINISH-CAM"),
    (await items("終點衝刺")).join("+"));
  // 成績榜
  await setScene("成績榜"); await sleep(800);
  check("cue 成績榜 (背板 bg + stage-results)", (await program()) === "成績榜", (await items("成績榜")).join("+"));
  // 頒獎
  await setScene("頒獎"); await sleep(800);
  check("cue 頒獎 (PODIUM-CAM + podium)", (await program()) === "頒獎" && (await items("頒獎")).includes("PODIUM-CAM"),
    (await items("頒獎")).join("+"));

  // ── 4. back to standby ──────────────────────────────────────────────────────
  console.log("\n【4】回 standby");
  await setScene("廠商片"); await sleep(1500);
  const sb = await standby();
  check("回廠商片 standby 播放中", (await program()) === "廠商片" && !sb.paused && !sb.raceGated,
    `nowPlaying=${sb.nowPlaying}`);

  const pass = results.filter((r) => r.ok).length;
  console.log(`\n=== 彩排結束: ${pass}/${results.length} PASS ===`);
  if (pass < results.length) console.log("FAIL:", results.filter((r) => !r.ok).map((r) => r.label).join("; "));
  await obs.disconnect();
  process.exit(pass === results.length ? 0 : 1);
} catch (err) {
  console.error("REHEARSAL ERROR:", err.message);
  try { await obs.disconnect(); } catch {}
  process.exit(2);
}
