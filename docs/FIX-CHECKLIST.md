# 修正計劃 Checklist — 2026-06-12 全專案審查

> 給接手的 AI / 工程師：本清單由三組獨立 code review 彙整（backend / frontend / Python scripts）。
> 每項含 檔案:行號、問題、修法、驗證方式。行號為 2026-06-12 快照，動過 code 後請以符號名搜尋。
>
> **硬限制**：
> - 距離 2026-06-28 苗栗繞圈賽直播只剩 16 天。P0 → P1 → P2 順序不可顛倒。
> - 一項一個 commit，Conventional Commits 格式。
> - 每項修完必跑驗證命令，過了才打勾。
> - backend/frontend 驗證底線：`npx tsc --noEmit` 必須 exit 0（目前雙端都是 0，不可倒退）。
> - 專案無測試框架（P3-2 才補），驗證靠 tsc + 手動 curl / 瀏覽器。

## 環境

```bash
cd backend && npm run dev    # port 4000，需 OBS 開著 + obs-websocket 啟用
cd frontend && npm run dev   # port 5174
# typecheck
cd backend && npx tsc --noEmit
cd frontend && npx tsc --noEmit
```

---

## P0 — 直播會掛（必修）

- [x] **P0-1 VDO presence WebSocket 連不上（DOA）**
  - 檔案：`backend/src/server/ws/ws-hub.ts:48`、`backend/src/server/ws/vdo-presence-hub.ts:19`
  - 問題：`WsHub` 用 `new WebSocketServer({ server, path: "/ws" })`。ws 8.x 內建 upgrade listener 會對所有非 `/ws` 路徑的 upgrade 直接 `abortHandshake(socket, 400)` 並銷毀 socket（見 `node_modules/ws/lib/websocket-server.js:271`），`VdoPresenceHub` 自己掛的 `upgrade` listener 永遠輪不到 → 手機 presence WS 100% 失敗。
  - 修法：兩個 hub 都改 `new WebSocketServer({ noServer: true })`，由單一 `server.on("upgrade")` 依 `new URL(req.url).pathname` 分流：`/ws` → wsHub、`/ws/vdo-presence` → vdoPresenceHub、其他 → `socket.destroy()`。
  - 驗證：`wscat -c ws://127.0.0.1:4000/ws` 和 `wscat -c "ws://127.0.0.1:4000/ws/vdo-presence?id=test&token=xxx"` 都要能握手（後者 token 錯會被應用層拒絕，但不能是 HTTP 400）。

- [x] **P0-2 OBS 重連後狀態永遠 stale**
  - 檔案：`backend/src/modules/obs/obs-polling-service.ts:27,46`
  - 問題：`_syncAll()`（場景/音訊/studio/outputs 全量同步）只在 `start()` 跑一次，且 OBS 未連線時直接 return。OBS 開機時沒開、或直播中重啟 → 場景列表/音訊清單永遠空或 stale，只剩增量事件。
  - 修法：訂閱 ObsClient 的 `Identified`（或 state store 的 `connection.changed` → connected=true）時重跑 `_syncAll()`。
  - 驗證：backend 跑著 → 關 OBS → 重開 OBS → `curl localhost:4000/api/scenes` 場景列表完整。

- [x] **P0-3 前端雙 WebSocket（StrictMode remount）**
  - 檔案：`frontend/src/hooks/useObsWebSocket.ts:53-65,96-101`
  - 問題：共用的 `destroyed` ref 在 remount 時被重設為 `false`，舊 socket 的非同步 `onclose` 之後才觸發 → 排了 reconnect → 兩條活連線、`handleMessage` 重複派發（如 `pushRaceCrossing` 雙倍）、舊 socket 的 `onclose` 蓋掉新連線的 `wsConnected` 狀態。
  - 修法：每個 effect 用區域 `disposed` flag（不共用 ref）；所有 handler 開頭 `if (wsRef.current !== ws) return`；cleanup 時把舊 socket 的 handler 設 null 再 close。
  - 驗證：dev mode（StrictMode 開）重新整理 dashboard，backend log 只出現一條 WS 連線；race crossing 事件不重複。

- [x] **P0-4 Python 從背景執行緒直接呼叫 OBS API**
  - 檔案：`ai_chat_assistant.py:472-484`（機制在 444-455）
  - 問題：`_set_text` 在 AI worker thread 和 WebSocket thread 直接呼叫 `_set_text_direct`（`obs_source_update` 等）。OBS Python binding 非 thread-safe（code 內註解寫「是線程安全的」是錯的）。已寫好的 `_main_queue` + `_poll_ai_queue` timer 機制從未被餵資料 → 隨機 crash / 資料毀損。
  - 修法：`_set_text` 在非主執行緒分支改成 `_main_queue.put({"type": "set_text", "source": source_name, "text": text})`，由既有 timer 在主執行緒 drain。
  - 驗證：OBS 載入 script，連續問 5 個問題 + Twitch 訊息進來，OBS 不 crash、text source 正常更新。

- [x] **P0-5 Twitch 聊天室撐不過 ~5 分鐘**
  - 檔案：`ai_chat_assistant.py:326-346`、`459-461`、`301-306`
  - 問題（三件）：
    1. IRC 層 `PING :tmi.twitch.tv` 沒回 PONG（websocket-client 只自動回 WS 協定層 ping）→ Twitch 每 ~5 分鐘斷線。
    2. `for line in raw.split("\r\n")` 迴圈內三處 `return`（:327,:336,:346）→ 同一 WS frame 內 PING 後面的 PRIVMSG 被整批丟掉。
    3. `_disconnect` 只 set `_stop_event`，`ws_app.run_forever()` 沒被 close → socket + thread 洩漏到 OBS 退出。
  - 修法：(1) 收到 PING 行回 `ws.send("PONG :tmi.twitch.tv")`（把 `ws` 傳進 `_handle_irc_message`）；(2) 三處 `return` 改 `continue`；(3) 保留 module-level `_ws_app` 引用，`_disconnect` 時呼叫 `_ws_app.close()`。
  - 驗證：連 Twitch 頻道掛 15 分鐘以上不斷線；同 frame 多訊息都收到。

- [x] **P0-6 導播台熱鍵衝突（一鍵雙動作）**
  - 檔案：`frontend/src/pages/Multiview.tsx:95,103`、`MultiCamGrid.tsx:151`、`SehCamMultiView.tsx:83`
  - 問題：Multiview 頁兩個子元件都註冊 window 級 `1-9/0` keydown → 按一個數字鍵同時「切 SEH cam 到 program」又「切 OBS scene」。直播中誤觸災難。
  - 修法：`MultiCamGrid` 加 `enableHotkeys` prop，Multiview 頁傳 `false`（保留 SehCamMultiView 為熱鍵唯一 owner）。
  - 驗證：Multiview 頁按數字鍵只切 cam 不切 scene；單獨 MultiCamGrid 頁熱鍵照常。

---

## P1 — 高風險（賽前修完）

- [x] **P1-1 Graceful shutdown 不完整**
  - 檔案：`backend/src/index.ts:68-79`
  - 問題：`obsClient.destroy()`、`alertService.destroy()`、`athleteDb.close()` 從未被呼叫；`vdoPresenceHub.close()`（noServer 模式 `wss.close()`）不會斷已連線 client，upgraded socket 讓 `server.close()` 永遠不 callback；無 force-exit timeout、無第二次 SIGINT 防護。
  - 修法：shutdown 時逐一 terminate 兩個 hub 的 client socket、補齊三個 destroy/close、加 `setTimeout(() => process.exit(1), 5000).unref()`。
  - 驗證：`npm run dev` 後 Ctrl+C，5 秒內進程退出、無殘留 node。

- [x] **P1-2 ws-hub 非空斷言 + 無全域錯誤 handler → 進程死**
  - 檔案：`backend/src/server/ws/ws-hub.ts:145`、`backend/src/index.ts`
  - 問題：`this.clients.get(ws)!` — client 被 `error` handler 刪除後才到達的 message 會 throw；全專案無 `process.on("uncaughtException"/"unhandledRejection")` → 直播中整個 backend 死。
  - 修法：null-guard 該 lookup；index.ts 加全域 handler（log error，不退出）。
  - 驗證：tsc 過；手動測 WS 快速連斷不殺進程。

- [x] **P1-3 Supabase TLS 驗證關閉（安全）**
  - 檔案：`backend/src/modules/athletes/athlete-db.ts:58`
  - 問題：`ssl: { rejectUnauthorized: false }` 停用憑證驗證 → MITM 可截 DB 憑證。
  - 修法：改用 Supabase CA bundle 或 `ssl: true`（系統 CA）。Supabase 連線字串用 `sslmode=require` + 正確 CA。
  - 驗證：backend 啟動後 `curl localhost:4000/api/athletes/search?q=test` 正常回資料。

- [x] **P1-4 Whisper 無界 queue → 記憶體漲 + 字幕越來越延遲**
  - 檔案：`whisper_worker.py:62-64`、`whisper_worker.py:151-159`
  - 問題：audio stream 在模型載入（30s+）前就開始餵 unbounded `queue.Queue`；轉錄慢於即時時 queue 永遠追不回來。
  - 修法：`queue.Queue(maxsize=N)` 滿了 drop-oldest；模型載入完成後才開 audio stream。
  - 驗證：掛 10 分鐘字幕延遲不遞增。

- [x] **P1-5 start_backend.py 殭屍進程 / port 衝突**
  - 檔案：`start_backend.py:44-67`
  - 問題：OBS crash 時 `script_unload` 不會跑，`setsid` detach 的 npm/node 樹存活 → 下次開 OBS 新 backend 綁不到 :4000/:5173，錯誤只在 log 裡。
  - 修法：`_start` 前先探測 port（或讀舊 pgid pidfile），殺掉殘留 process group 再 spawn。
  - 驗證：`kill -9` OBS → 重開 OBS → `curl localhost:4000/api/health` 回 200。

- [x] **P1-6 Sponsor 模組收尾（新 code，未 commit）**
  - 檔案：`backend/src/index.ts:37`、`backend/.env.example`
  - 問題：(1) `SPONSOR_SCENE_NAMES.split(",")` 沒 trim，`"廠商片, 廠商片2"` 第二個永遠 match 不到；(2) `SPONSOR_SCENE_NAMES` 沒加進 `.env.example`。
  - 修法：`.split(",").map(s => s.trim())`；`.env.example` 補 key + 註解。
  - 驗證：env 設 `"A, B"` 兩場景都計時；`curl localhost:4000/api/sponsor-stats` 回正確 JSON。

- [x] **P1-7 前端 WS 訊息無 runtime 驗證**
  - 檔案：`frontend/src/hooks/useObsWebSocket.ts:120-210`
  - 問題：所有 payload 盲目 `as` cast。後端 `backend/src/contracts/ws.ts` 已有 Zod schema 但前端沒共用 → 欄位改名/壞訊息靜默毀 store。
  - 修法：抽共用 Zod discriminated union（shared package 或複製 contract 檔到前端），dispatch 前 `safeParse`，失敗 log + 丟棄。
  - 驗證：tsc 過；手動發畸形 WS 訊息 → console warn 不 crash。

- [x] **P1-8 AudioMixer pointer listener 洩漏**
  - 檔案：`frontend/src/components/AudioMixer.tsx:65-76`
  - 問題：window pointermove/pointerup 只在 `pointerup` 移除；`pointercancel`（觸控）或拖曳中 unmount → listener 洩漏 + fader 卡在拖曳態。
  - 修法：補 `pointercancel` 處理 + effect cleanup 移除；或改 element-level `onPointerMove` + pointer capture。
  - 驗證：觸控拖 fader 中斷後不卡；切頁不留 listener。

---

## P2 — 效能 / 行為（賽前有餘裕再修）

- [x] **P2-1** `backend/src/modules/state/dashboard-state-store.ts:101-113` — 每事件/每讀取全量 `structuredClone`；`onEvent` 無 off。1Hz poll + 每個音量 tick 都深拷貝整個 snapshot（`obs-event-subscriber.ts:58`、`scene-director-service.ts:69,212`）。修：加 `offEvent`、只 clone 需要的 slice。
- [x] **P2-2** `backend/src/server/routes/seh-cams.ts:52-87` — 每請求 10 次序列 OBS round-trip + 10 路 FLV probe（各 2.5s timeout）無快取。修：~2s cache + `Promise.all`。
- [x] **P2-3** `backend/src/modules/race/race-service.ts:125-129` + `race-overlay-writer.ts` — 1Hz 把相同 leaderboard 重寫進 5 個 text source。修：`board.fetchedAt` 沒變就 skip。
- [x] **P2-4** `backend/src/modules/ai/scene-director-service.ts:256-257` — LLM 失敗無 backoff，1Hz 字幕觸發連環 45s-timeout 呼叫。修：記 `lastAttemptAt` 不分成敗。
- [x] **P2-5** `backend/src/modules/ai/scene-director-service.ts:147,457` — `expectedSelfScene` 切換失敗時殘留 → 操作員手動切被誤判為自動切，manual-override 不啟動。修：catch 清 flag + timestamp 過期。
- [x] **P2-6** `backend/src/modules/race/simulation/sim-service.ts:57-111` — `update()` 無 in-flight guard，連按兩下 PUT 會雙重 `loadFixture()`（數百個 SportSplits 請求）。修：promise latch。
- [x] **P2-7** `frontend/src/components/AudioMixer.tsx:19` — 訂閱整個 `s.audio` → 每 meter tick 全 mixer re-render，破壞 RAF/CSS-var 設計。修：只訂 input 名單（shallow），channel 各自 select。
- [x] **P2-8** `frontend/src/components/SceneDirector.tsx:28-32` — override 過期後 1s countdown interval 永遠跑。修：tick 內到期就 clear。
- [x] **P2-9** `frontend/src/pages/OverlayStatus.tsx:64-220` — ~150 行 inline `<style>` 每秒重建。修：靜態 CSS hoist 一次，動態值走 CSS variables。
- [x] **P2-10** `frontend/src/overlay/DirectorOverlay.tsx:44-49` — approve/reject 後 hide timer 被 cleanup 清掉 → toast 卡在畫面直到下次切場景。修：hide timer 改由 `toast` state 自己的 effect 驅動。
- [x] **P2-11** `frontend/src/components/SehCamMultiView.tsx:69-76` — optimistic PGM highlight 失敗不回滾（`if (!ok)` 分支是 dead code）。修：失敗還原前值。
- [x] **P2-12** `frontend/src/components/AthleteHistory.tsx:23-44` — 並發搜尋 race，慢的舊回應蓋新結果。修：AbortController 或遞增序號 guard。
- [x] **P2-13** `frontend/src/hooks/useObsWebSocket.ts:25,68` — `new WebSocket("/ws")` 相對 URL 需 Chromium ≥125，舊 OBS CEF 直接 throw。修：用 `location.host` 組絕對 URL。
- [x] **P2-14** `whisper_subtitle.py:131` + `whisper_worker.py:99-102` — UI 選 `zh-TW` 但 Whisper 不認 → 每段都辨識錯誤。修：`zh-TW` → `zh` 映射。
- [x] **P2-15** `whisper_subtitle.py:213-228,264-265` — `_stop_worker` 在 UI thread 阻塞 5s、terminate 後不 wait 留 zombie；worker 死後每 500ms 永遠印「Worker 意外結束」。修：縮短 wait、terminate 後補 wait/kill、log 一次後清 `_worker_proc`。
- [x] **P2-16** `ai_chat_assistant.py:301-306,399-402` — 斷線重連無 backoff 上限且在垂死 thread 裡 spawn 新 thread；cooldown `time.sleep` 不理 `_stop_event`。修：OBS timer 排程重連 + capped backoff；`_stop_event.wait(wait)`。
- [x] **P2-17** `start_backend.py:54-87` — Popen/open 無 try/except（npm 路徑寫死 `/usr/local/bin/npm`，Apple Silicon 是 `/opt/homebrew`）；`_stop` 阻塞 OBS 主執行緒 ~10s、SIGKILL 後不 reap。修：per-server try/except、SIGTERM 先發再共用 wait loop。

---

## P3 — 衛生（賽後）

- [x] **P3-1** 雙端 `package.json` 依賴 pin 精確版本（去 `^`）；`@types/pg` 移到 devDependencies。
- [x] **P3-2** 補 ESLint（`eslint-plugin-react-hooks` 必裝 — 會抓到 P2-8/P2-10 這類 bug）+ vitest smoke test + `lint`/`test` scripts。現有 code 有 `eslint-disable` 註解但 ESLint 根本沒裝。
- [x] **P3-3** `backend/src/server/create-app.ts:30-40` — 9 個位置參數改單一 `AppDeps` object；4 份重複 `ObsRequestMapper` 實例（scene-director / ai-bridge / polling / race）共用一份。
- [x] **P3-4** 文件漂移：`CLAUDE.md` 說「CORS locked to localhost」但根本沒裝 cors middleware（helmet only）；文件寫 `OBS_QUESTION_SOURCE` 實際是 `OBS_AI_QUESTION_SOURCE`（`env.ts:12-13`）。改文件對齊 code。
- [ ] **P3-5** Root 三份 scene collection（`tcu.json`、`tcu aakll.json`、`繞圈賽OBS設定.json`）vs `obs-config/TCU-Live.json` — 與使用者確認 canonical 後刪其餘（DRY）。**刪除前必先問使用者。**
- [x] **P3-6** `ai_chat_assistant.py:93,135-139` — Claude API key 明文存 OBS scene/script settings JSON。改 env var 或 keychain 讀取。
- [x] **P3-7** `backend/src/server/routes/vdo.ts:78` — `replace(/^https?/, "ws")` 把 https 變 ws://（mixed content）。修：http→ws、https→wss。
- [x] **P3-8** `backend/src/server/routes/vdo.ts:90` + `vdo-presence-registry.ts:57` — token 比對改 `crypto.timingSafeEqual`（LAN + UUIDv4，實際風險低）。
- [ ] **P3-9** `backend/src/config/env.ts:4,25` — `APP_HOST` 鎖 127.0.0.1 但 `VDO_BASE_URL` 文件說要 LAN 可達 → 手機連不到 `/mobile/:id`。決策：文件註明需 reverse proxy，或加 opt-in LAN bind。**需使用者決定。**
- [x] **P3-10** `backend/src/server/routes/race.ts:50-61` — `POST /race/ass-test` 無 Zod、無長度上限。修：`z.object({ message: z.string().min(1).max(200) })`。
- [x] **P3-11** `backend/src/modules/state/dashboard-state-store.ts:153-155` — `removeAudioInput()` 不發事件，前端殘留已刪 input 的 meter。修：加 `audio.input.removed` 事件（contracts + channel map 同步加）。
- [x] **P3-12** 前端小項：`RaceResults.tsx:88` freshness badge 不會動（加 1s ticker）；`MultiCamGrid.tsx:136`/`SceneSelector.tsx:24` 訂整個 scenes slice；`useAudioMeter.ts:29` RAF 永不停（到底就 park）；`ControlHub.tsx:21` unmount 後 setState；`AiChat.tsx:42`/`AthleteHistory.tsx:96` index 當 key。

---

## 已確認沒問題（不用重查）

- backend/frontend `npx tsc --noEmit` 均 0 錯誤
- 所有 dashboard POST/PUT 路由有 Zod 驗證
- athlete DB 查詢全參數化（無 SQL injection）
- RaceService / AiBridge 的 interval 在 `stop()` 都有 clear
- OBS 斷線中的 request 有處理（mapper throw → 路由回 502）
- `ai_chat_assistant.py:431` 的 model id `claude-sonnet-4-6` 有效
