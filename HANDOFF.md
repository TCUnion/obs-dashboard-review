# 交接文件 — 2026-06-25（直播碼率優化 + 流量調校功能，最新）

下一賽事：**miaoli2026 / 6-28**（3 天後）。本 session 主題：**研究直播延遲(LAG) → OBS 串流碼率調優（Facebook Live）→ 建「流量調校」功能並升為頂部 Tab**。純新增功能，未動賽事場景/導播/standby 邏輯。

## TL;DR
1. **串流平台 = Facebook Live（RTMPS）**，原 OBS Simple 模式 4000 kbps / x264 veryfast / 1080p30。
2. **真因不是碼率/頻寬**：實測上傳 25–41 Mbps ≫ 4 Mbps（餘裕 10×）。LAG 風險來自 **x264 軟編在 Intel/Apple Mac 上跟 10-cam multiview + whisper + AI + overlay 搶 CPU → 編碼超載**。
3. **OBS 設定已改**（使用者在 GUI 手改，我沒碰磁碟——OBS 執行中編檔會被覆蓋）：進階輸出 + **Apple VT H264 硬體編碼** + ABR + 限制位元率（VT 無 CBR，此為等效封頂）+ 位元率 4500 / 上限 6000 + 關鍵幀 2s + Profile high + B-frame 關。截圖確認。
4. **新功能「流量調校」**：測上傳頻寬算安全碼率 + 串流中追掉幀給即時升/降建議。**僅建議，需手動套進 OBS**（obs-websocket 無設串流編碼器碼率之 API）。

## 本 session commits（main，2 個）
| commit | 內容 |
|--------|------|
| `659ded0` | 流量調校功能：頻寬測速(networkQuality) + 即時碼率自適應建議（後端 module/route + WS channel + 前端面板） |
| `5082cf3` | 流量調校 升為頂部獨立 Tab（從 dashboard grid 移出 → `pages/Network.tsx` + FB Live 設定速查） |

## 流量調校功能怎麼用
- 頂部導覽 **「流量調校」分頁** → 按 **「測速」**（串流前）→ 看建議碼率 → 手動填進 OBS。
- 串流中面板自動顯示掉幀趨勢 + verdict：`穩定 / 可提升 / 建議調降` + 具體建議 kbps。
- **串流中按測速被擋（HTTP 409）**：測速占滿上傳會自造掉幀，介面已防呆。

## 技術細節
- 後端 `backend/src/modules/network/bitrate-tuner-service.ts`：
  - `probe()` → shell out `networkQuality -c`，讀 `ul_throughput`，算安全碼率 = 上傳÷headroom(2)，FB 6000 封頂。非阻塞，結果走 `network` WS channel。
  - `observe()` → 訂閱 `stream.status.updated`，滾動視窗(30 樣本)追 dropRate；avg≥1% → lower、視窗滿且 max≤0.1% 且餘裕足 → raise，否則 healthy。
- 後端 route `routes/network.ts`：`GET /api/network`、`POST /api/network/probe`（串流中 409）。
- 前端 `components/BitrateTuner.tsx`（面板）+ `pages/Network.tsx`（分頁殼 + FB Live 速查表）。
- 接線：state-store `get/setNetworkTune`、`network` WS channel（ws-hub map + snapshot）、contracts(api/ws)、env、query、create-app、index、前端 store/hook/types/PageHeader/App。

## env / 設定改動
- `backend/.env.example` 新增 `NETWORK_*`（全有預設，免設）：`FB_MAX_KBPS=6000`、`BITRATE_MIN=2500`、`HEADROOM_MULTIPLIER=2`、`BITRATE_STEP=500`、`TUNE_WINDOW=30`、`DROP_HIGH=1`、`DROP_OK=0.1`。
- OBS profile：使用者 GUI 改（進階 + VT 硬編 + ABR+限制位元率 + 4500/6000 + 2s + high + B-frame off）。**非本 repo 檔案，不入 git。**

## 驗證
- 前後端 `tsc --noEmit` 皆綠。
- live 測 `POST /api/network/probe` → 上傳 25.8 Mbps → 建議 6000 kbps（FB 封頂正確）、responsivenessRpm 75（bufferbloat 已標紅）。
- 即時 verdict（raise/lower）路徑**未在真實串流下驗**（需實開 FB 流才觸發 observe 的非 idle 分支）。

## 環境現況（session 結束）
- backend :4000 `obsConnected:true`、`/api/network` 活（idle 狀態）、vite :5173、OBS WS :4455。
- OBS 串流設定 = VT 硬編 / ABR / 4500 kbps（依測速可再調）。**音訊 160 kbps 待使用者確認**（音效分頁，我沒看到）。
- gitnexus index 已重建（含新 network module）。
- 賽事場景/導播/standby/binding **完全未動**——延續下方 06-25 重開機段的狀態。

## 賽前待辦 / 下一步
1. **真實串流下驗即時 verdict**：開 FB 測試流 → 流量調校面板看 dropRate 趨勢 + 升/降建議是否合理。
2. **OBS 音訊確認** 160 kbps AAC。
3. 現場若改弱網/4G → 41 Mbps 不算數，按面板建議降碼率（最低 2500，再不行降 720p）。
4. 其餘賽前待辦見下方 06-24 / 06-25 段（overlay 實機驗、cam 對位、⌘Q 持久化）。

## 未提交（session 前既有，沒碰）
`AGENTS.md`、`CLAUDE.md`（gitnexus 自動更新區塊）、`docs/race-results-scraping.md`。

---

# 交接文件 — 2026-06-24（全新 collection 從零建置）

下一賽事：**miaoli2026 / 6-28**（4 天後）。本 session 在**全新 scene collection「苗栗客家圓樓繞圈賽」(`characters_only.json`)** 從零建好全日賽事流程。⚠️ **下方 06-23/06-22/06-13 段描述的是舊「tcu」collection；本段起改用新 collection，舊場景表作廢，衝突以本段為準。**

## ⚠️ 最重要 3 件
1. **active collection 換成「苗栗客家圓樓繞圈賽」**（OBS 左下 Scene Collection 選單；檔案 `characters_only.json`）。10 場景全走 obs-websocket 建（腳本見下），**NEVER 編 on-disk JSON**；**正常 ⌘Q 結束才寫盤**——別 crash／強關，否則整批場景與腳本註冊全丟。
2. **standby 廣告輪播重寫**：舊 segment 引擎碰多片 VLC playlist 會在 per-item `MediaInputPlaybackEnded` 重啟 source → 永遠卡第一支。改 websocket 逐片控制器 `StandbyRotationService`（被動數 ended 追 index、每圈重洗、skip、race-gate 自動凍結；VLC `always_play` 內部換片零黑屏）。見 memory `standby-rotation-service`。
3. **修 OBS overlay 全空白**：vite dev 預設只綁 IPv6 `[::1]:5173`，OBS CEF overlay 的 WS 走 IPv4 `127.0.0.1` 被拒 → 拿不到賽事資料。已 `vite.config.ts host:"127.0.0.1"`。**未實機目視驗證**（`GetSourceScreenshot` 抓不到 CEF browser source）→ 賽前請實測。見 memory `vite-ipv6-overlay-gotcha`。

## 本 session commits（main，6 個）
| commit | 內容 |
|--------|------|
| `9a7dde7` | 賽前廠商 standby 改 websocket 逐片輪播 + race-gate 自動凍結 |
| `34336c2` | 「流程表」tab（賽程/報名/導播循環） |
| `fea6635` | 賽事日全場景建置腳本 + AI 導播 catalog 更新 |
| `c3b58c6` | 開幕 cue 鈕 + 終點/頒獎 dedicated cam + 整日彩排 |
| `71df155` | 賽事模擬可選資料來源 + scene-director numPredict 收斂 |
| `98c77ca` | vite 綁 IPv4 修 overlay 空白 + 賽事場景套 RaceOverlay 範本 |

## 新 collection 10 場景（全 obs-websocket 建，已 commit 腳本）
| 場景 | ON 來源 | overlay 範本 | 觸發 |
|------|---------|-------------|------|
| 廠商片 | VLC `桌面廠商`(26 廠商×KeyVisual 交錯,52 entry) | — | standby，`StandbyRotationService` 驅動 + race-gate |
| 開幕 | VLC `開幕序列`(憲動24s→black2s→開幕97s, stop_restart) | — | 手動 cue（前端鈕／切場景即從憲動重播） |
| 選手名單 | `背板loop` bg | `/overlay/race/full?top=50` | 手動 |
| 比賽中 | browser `SEH-PGM`(cam01) | `ticker?top=10` + 圈數 `lap-pill` | **race live 自動切**(SCENE_DIRECTOR_RACE_LIVE_SCENE) |
| SEH cam play | `play-cam01~10`(miaoli2026 固定 key, 5×2 grid) | — | 多機位監看 |
| PGM SEH | `SEH-PGM`(共用單路全屏) | — | 點 tile 切(/api/seh-cams/program) |
| 終點衝刺 | browser `FINISH-CAM`(預設 cam10*) | `lap-pill` | 手動 |
| 成績榜 | `背板loop` bg | `stage-results?top=10` | 完賽自動/手動 |
| 頒獎 | browser `PODIUM-CAM`(預設 cam09*) | `podium?top=6` | 手動 |
| 背板 | VLC `背板loop`(素材/背板 7 支 loop+shuffle) | — | 技術中斷墊檔 + 共用 bg |

> \* `FINISH-CAM=cam10`、`PODIUM-CAM=cam09` 是**預設佔位**，實體終點/頒獎台 cam 對位待定（`SetInputSettings` 改 url 即可）。選手名單借 `full` 範本（無專屬 roster 頁）。

## 建置/工具腳本（`backend/scripts/`，冪等，已 commit）
`build-prerace`(廠商片+開幕) · `build-race-scene`(比賽中) · `build-seh-cams`(10 路+PGM) · `build-rest-scenes`(背板/選手名單/成績榜/終點/頒獎) · `build-finish-podium-cams`(FINISH/PODIUM dedicated) · `create-scene` · `verify-prerace` · `rehearse-day`(**整日彩排 10/10 PASS**)。

## 控制 + 驗證
- 前端 `StandbyControl`（賽前廠商輪播面板）：▶播開幕、⏭跳下一支、⏸暫停、🏁賽事自動凍結 toggle、現正播出/段次。`RaceResults` 加「模擬資料來源」選單（選過去賽事如 19267 重播彩排）。新「流程表」tab。
- API：`/api/standby {skip,pause,resume,race-gate}`；開幕 cue = `POST /api/scenes/current {sceneName:"開幕"}`。
- **整日彩排** `node scripts/rehearse-day.mjs`：race-live(sim 19267) 自動切「比賽中」+ standby 凍結 → idle un-gate → 開幕/選手名單/終點/成績/頒獎 手動 cue → 回 standby，**10/10 PASS**。彩排把自動切擺最前避開 90s override。
- **AI 導播確認正常**：Ollama `qwen2.5:3b` connected、LLM 挑場景正確、無 error。延遲 ~24–40s 是 **Intel Mac CPU 硬體地板**（無 GPU，7b 1.9 tok/s 不可用）→ 計時關鍵切換靠確定性 trigger（go-live/完賽即時），LLM 當慢速 nuance。

## env / 設定改動
- `.env`（gitignored，local）：`SCENE_DIRECTOR_OVERRIDE_HOLD_MS=30000`（原 90s，**下次重啟生效**）
- `vite.config.ts`：`server.host:"127.0.0.1"`（IPv4 fix，已 commit）
- `scene-director-service.ts`：eval `numPredict` 200→80（已 commit；對延遲影響有限，瓶頸是 prompt+CPU）
- `obs-config/scene-catalog.json`：開場→開幕、+SEH cam play（**backend 重啟才重載**）

## 環境現況（session 結束）
- active collection = **苗栗客家圓樓繞圈賽**、OBS program = **廠商片**(standby 輪播中)、sim 關、raceGated false
- backend :4000 `obsConnected:true`、vite :5173(**127.0.0.1**)、OBS WS :4455、Ollama :11434
- runtime：race binding **19554**、autopilot=true、raceGate=true
- memory 新增：`standby-rotation-service`、`miaoli-collection-scenes`、`vite-ipv6-overlay-gotcha`
- gitnexus index 仍 stale（analyze 因 DB read-only 失敗，環境問題，非程式碼）

## 賽前待辦 / 下一步
1. **實機驗 overlay**（最關鍵）：Race Live 面板選 19267 fixture → 🧪啟動模擬 → OBS 切「比賽中/成績榜」看 overlay 出資料；沒出再查（我無法截 CEF 圖）。
2. **終點/頒獎實體 cam 對位**：定實際 cam 改 FINISH-CAM/PODIUM-CAM url。
3. **正常 ⌘Q 一次**讓新 collection + 腳本註冊 + 全場景寫盤持久化（現在全在 OBS live 記憶體）。
4. 選手名單若要專屬 roster overlay 再做。
5. 6/28 全程約 5hr（08:00–13:05）確認 backend/OBS/Ollama 不中斷。

## 未提交（session 前既有，沒碰）
`AGENTS.md`、`CLAUDE.md`、`docs/race-results-scraping.md`。

---

# 交接文件 — 2026-06-23（場景重整，**舊 tcu collection，已被 06-24 新 collection 取代**）

下一賽事：**miaoli2026 / 6-28**（5 天後）。本段記錄 06-23 第二 session：**全 OBS 場景重整 + 修兩個 sceneItemId 撞號損壞**。衝突處以本段為準。

## TL;DR
1. 12 場景全部按 scene-catalog + 腳本重整完成（刪 `苗栗繞圈賽`、留 `SEH cam play`）。全走 obs-websocket，未編 on-disk JSON。
2. 抓到並修掉 OBS 資料損壞：`選手名單`、`頒獎` 場景內 **sceneItemId 撞號**（clobber 後遺症，見 memory `obs-dup-sceneitemid`）。撞號讓 `頒獎畫面.mp4` 被擠成 125×59 角落小框、`名單榜` 開不起來。已全部修正，全場景掃 0 dup。
3. **`頒獎` 場景整個重建**（temp scene→重掛 input→刪舊→改回名）拿乾淨 id 空間；RACE_TOP1/2/3 input 保留（race-overlay-writer 在寫）。已驗證 program 時頒獎影片 1920×1080 PLAYING 滿版。

## 重整後各場景 ON 來源（已驗證）

| 場景 | ON 來源 | 說明 |
|------|---------|------|
| 開場 | FlywheelSeal1080 + KeyVisualLoop | 待機背景（loop on） |
| 選手名單 | black + **名單榜**(/race/full top50) | 賽前點名；原誤開的 魷魚遊戲/wift20 關掉、戰績卡移除 |
| 比賽中 | **SEH-PGM(cam02) + Zwift10 ticker** | 主賽道：cam 後 + 透明前10 ticker；原本只有魷魚遊戲、缺 cam/名次 |
| PGM SEH | SEH-PGM + 排行榜 + 狀態 + 戰績卡 | 多機位特寫；**移除混入的 桌面廠商廣告片** |
| 終點衝刺 | SEH-PGM + 排行榜 | |
| 成績榜 | 狀態 + 排行榜 | |
| 頒獎 | **頒獎畫面.mp4 滿版** | 場景已重建，clean id |
| 廠商片 / 串場 / 贊助影片 / 背板 | 各 vlc/media 正片 | 3-block 輪播 + 背板，未動 |
| SEH cam play | play-cam01~10 | 多機位 grid，保留 |

> `wift 20` input 已改名 `Zwift 20`（命名修正）。

## 備份（rollback 兩道）
- on-disk 基線：`~/Library/.../scenes/tcu.json.bak.before-reorg.20260623`（可重匯入）
- runtime 完整 dump：`obs-config/backup-runtime-20260623.json`（含所有 transform/enabled/browser URL）

## 賽前注意（仍待現場驗）
- `比賽中`/`PGM SEH`/`終點衝刺` 的 cam（`live.seh.com.tw`）賽前離線→白畫面，賽當天上線才有；非設定問題。
- overlay（名單榜/排行榜/狀態/Zwift）賽前 timing feed 未灌資料→顯示「等待參賽者/等待成績」，正常。賽當天綁 19554 有資料才會填。
- `比賽中` 已按你選的「cam + Zwift10 ticker」配置（**無 排行榜大面板**，名次走 ticker）；PGM SEH 才有完整 排行榜+狀態。

---

# 交接文件 — 2026-06-23（影片設定 + raceId）

下一賽事：**miaoli2026 / 6-28**（5 天後）。本段記錄 06-23 session：影片/OBS 設定修正 + SportSplits raceId 校正 + 缺口③修補確認。衝突處以本段為準。

## TL;DR 賽前必看

1. **SportSplits raceId 從 19267 改成 19554**（19267 是舊賽事）。已寫進 `backend/.env`，重啟生效。runtime binding 已確認 `raceId=19554`。
2. **缺口③（race-gate 不交棒）已修並接進 code**：賽事轉 live 瞬間自動切 `比賽中`，不再等 LLM trigger。**此 code 變更尚未 commit。**
3. 改 OBS 場景設定**一律走 obs-websocket**，NEVER 編 on-disk scene JSON（OBS 結束會覆蓋）— 本次踩過，已記 memory。

## 1. 最新苗栗賽報名現況（SportSplits 即時查）

`TCU Miaoli Criterium`，2026-06-28，**raceId 19554**，7 組 **共 507 人**全部已配號碼布（`bib_allocated`）、狀態 `nys`（未出發）：

| 組別 | event_id | 報名 |
|---|---|---|
| 男子A組 | 4 | 66 |
| 男子B組 | 6 | 98 |
| 男子C組 | 7 | 119 |
| 男子D組 | 9 | 131 |
| 男子E組 | 10 | 50 |
| 女子A組 | 5 | 23 |
| 女子D, Y12組 | 8 | 20 |

> API 雷：races 的 id 欄位是大寫 `Id`；events 用 `event_id`；event_id 非連號（4/5/6/7/8/9/10）；報名數看 `stats.total`/`bib_allocated`。

## 2. 影片 / OBS 設定修正（live 套用，已驗證）

| # | 改動 | 方式 |
|---|------|------|
| 1 | `廠商片` scene → `排行榜` overlay 隱藏（廣告時段不再被名次卡蓋住） | obs-websocket `SetSceneItemEnabled` |
| 2 | `頒獎畫面.mp4` → `looping=true`（頒獎典禮比片長，避免凍最後一格） | obs-websocket `SetInputSettings` |
| 3 | 刪 `素材/廠商影片/ZIPP 202 .mp4 的副本.mp4`（127MB Finder 重複檔），29→28 支 | rm |

> **雷（已記 memory `obs-disk-edit-clobber`）**：先編 on-disk `tcu.json` 改 #1#2，OBS 重開後全被回退 — 編檔時 OBS 仍在跑（`pgrep` 只抓到 bash snapshot 誤判沒跑），OBS 結束時把記憶體舊狀態寫回 disk 蓋掉。改走 obs-websocket 即時改才生效。on-disk 備份：`~/Library/.../scenes/tcu.bak-20260623.json`。

> 待你判斷（#4，未動）：`背板loop` loop=OFF — 當「會發 ended 的正片來源」是對的；當待機/故障填補會播完 7 張凍住。看角色決定要不要開 loop。

## 3. 缺口③修補：賽事轉 live 主動切場景（code 變更，未 commit）

`scene-director-sim-findings` 記的缺口③「race-gate 只凍廣告、不交棒」**已實作**：

- `backend/src/config/env.ts:76` 新增 `SCENE_DIRECTOR_RACE_LIVE_SCENE`（預設 `比賽中`，空=停用）
- `backend/src/modules/ai/scene-director-service.ts:392` `handleRaceWentLive()`：賽事 live（最近 split 落在 `MEDIA_PLAYLIST_RACE_IDLE_MS` 內，與 media race-gate 同門檻）瞬間 deterministic 切 `比賽中`；autopilot 下 `autoApplied`，否則留 pending；場景不存在/已在該場景則 no-op；**LLM trigger 路徑仍是安全網**。
- `.env` 已加 `SCENE_DIRECTOR_RACE_LIVE_SCENE=比賽中`

→ 補掉「開賽到首個 LLM trigger 之間卡凍結廣告」的空窗。**這兩個 .ts 與 env 變更尚未進 git，賽前請決定 commit。**

## 環境現況（2026-06-23 session 結束）

- backend :4000（`obsConnected:true`、自啟隨 OBS）、OBS WS :4455、Ollama :11434
- runtime：race binding **19554** ✓、autoSwitch on、autopilot=true、raceGate=true、sim 關
- OBS program 由 3-block 媒體輪播管理（運轉中，program 在 `贊助影片`，media cursor 在動）
- **未提交**：`backend/src/config/env.ts`、`backend/src/modules/ai/scene-director-service.ts`（缺口③）、`AGENTS.md`、`CLAUDE.md`（session 前既有）、新檔 `docs/race-results-scraping.md`、`賽程-miaoli2026-0628.md`、`腳本-miaoli2026-0628-場景切換.md`
- memory 新增：`obs-disk-edit-clobber`；更新 `miaoli2026-race-schedule`（raceId 19554 + event_id 對照 + 報名數）

## 下一步建議

1. **commit 缺口③ code 變更**（env.ts + scene-director-service.ts）+ 新增的賽程/腳本 .md
2. 真實 1× 或低速 sim 重跑一次，確認 `handleRaceWentLive` 在 gate-close 真的切到 `比賽中`
3. 賽前最後檢查：raceId 19554 binding、3-block 輪播跑著、overlay 隨組別變色、autopilot 自動切順暢
4. 6/28 全程（08:00–13:05，約 5hr）確認 backend/OBS/Ollama 不中斷

---

# 交接文件 — 2026-06-22

下一賽事：**miaoli2026 / 6-28**。本段記錄 06-22 session：素材重整 + 3-block 輪播 + AI 導播模擬驗證。**06-13 段（下方）部分已被取代**，衝突處以本段為準。

## 本次 commit（main）

| commit | 內容 |
|--------|------|
| `ba81e1f` | 素材 reorg → 3-block VLC 輪播 + 文件更新（media-playlist.json、system-overview.html） |

> 影片素材（`*.mp4`/`*.mov`）gitignored，不入庫。`.env` gitignored，不入庫。

## 1. 素材重整（取代舊路徑）

- 所有影片移到 **`素材/`** 4 夾：`廠商影片`(21支) · `串場影片`(4) · `背板`(7) · `頒獎畫面`(1)
- 搬檔後 OBS 5 個 media source 路徑全斷，已用 obs-websocket 重指到 `素材/`：`桌面廠商`(vlc 整夾 廠商影片)、`背板loop`(vlc 整夾 背板)、`FlywheelSeal1080.mp4`、`KeyVisualLoop.mp4 (2)`、`sponsor-wall-1080p.mp4`
- 廠商影片去重 3 個 byte 相同 `(1)` 檔 → 剩 21 支

## 2. 媒體輪播改 3-block（取代 06-13 的 2 段清單）

`obs-config/media-playlist.json`，loop=on，**race-gate ON**：

| 段 | 場景 / 來源 | 內容 |
|----|-----------|------|
| 廠商影片 | 廠商片 / `桌面廠商` | vlc 整夾 `素材/廠商影片`、loop關、shuffle開（新片丟資料夾自動納入） |
| 串場品牌 | 串場 / `串場輪播` | vlc 整夾 `素材/串場影片`、loop關（**串場 scene 本次新建**） |
| 贊助牆 | 贊助影片 / `sponsor-wall-1080p.mp4` | loop關 |

> 三段皆「整夾 VLC 當一段正片」，**刻意不逐支拆 21 場景**（會汙染 scene-director catalog + 多機位）。要支間插串場 → VLC playlist 交錯檔案，別拆場景。

## 3. AI 導播模擬驗證（race sim 全流程）

跑 `PUT /api/race/simulation {enabled:true,speedMultiplier,restart}`（raceId 19267，fixture 從 SportSplits 即時抓）。**結論：AI 導播執行正確** — 領先變更觸發、Ollama(`qwen2.5:3b`,~7s)選 `比賽中`@0.95、≥0.85 自動切、不抖動、無 error；race-gate live 關閘凍廣告、賽事 binding 自動切組皆正常。

**判讀陷阱**：`scene-director.history` **只記自動切(autoApplied)或 operator approve/reject**；低信心/同場景 suggested 只更新 `pending` 不進 history。history 不動 ≠ AI 沒跑（看 `backend.log` 的 `Scene suggested`/`Scene auto-switched` 才準）。

**3 個營運缺口（非 bug，未修）**：
1. **busy 單飛丟 trigger**：eval 在跑時其餘 trigger 跳過；高速模擬(5~12×)明顯，真實 1× 不會。
2. **autopilot 關 → 邊緣判斷(0.6~0.8)不動作** → 本次**已開 autopilot 並寫進 .env**。
3. **race-gate 只凍廣告、不交棒**：賽事 live 時把輪播凍在當前廣告場景，**不主動切到 比賽中**；切賽事畫面全靠導播 AI 拿 trigger。開賽到首個 trigger 之間可能卡凍結廣告。**建議增強**：scene-director 在賽事轉 live(gate-close)時主動觸發一次評估（未做）。

## 4. .env 持久化（本次新增，重啟仍生效）

```
SCENE_DIRECTOR_AUTOPILOT=true     # 無人值守自動切場景（floor 0.5）
MEDIA_PLAYLIST_RACE_GATE=true     # 賽事 live 自動停廣告
```
> 編 `.env` **不會**觸發 tsx watch 重啟（非 import 模組）；runtime 已透過 API 開好，無空窗，下次重啟由 .env 接手。

## 環境現況（2026-06-22 session 結束）

- backend :4000（`obsConnected:true`、uptime~49min、PID 24816、起於 18:48）、frontend Vite :5173、OBS WS :4455、Ollama :11434
- runtime：`autopilot=true`、`raceGateEnabled=true`、sim **已關**
- OBS program 交還媒體輪播管理（3-block 跑著）
- commit `ba81e1f` 已進 main；`AGENTS.md`/`CLAUDE.md`/`docs/race-results-scraping.md` 是 session 前未提交改動，**沒碰**
- gitnexus index 已重建

## 下一步建議（未做）

1. 缺口③增強：scene-director 賽事轉 live 主動觸發評估，補開賽卡廣告的洞
2. 真實 1× 重跑一次 sim 確認 autopilot 自動切場景順暢（高速模擬有 busy 假象）
3. 賽前照下方 06-13 checklist，但「正片場景/來源」改用本段 3-block 表

---

# 交接文件 — 2026-06-13

下一賽事：**miaoli2026 / 6-28**。本文件記錄 06-13 這次 session 的變更、已驗證狀態、操作雷、賽前 checklist。

## 本次 commits（main）

| commit | 內容 |
|--------|------|
| `594c9fc` | 媒體輪播：操作員 skip/pause/resume/restart + 賽事自動連動 gate |
| `17ee5d8` | 網頁 playlist 編輯器（dashboard 直接編，免改 JSON、免重啟） |
| `0764f58` | overlay 統一：leaderboard 改成 athlete 紫玻璃族 + 修字體模糊 |
| `a48a4c9` | overlay 依組別變色（hashTint）+ leaderboard 預設 top 10 |

> 之前 `2fa7d5d` 已有多段 playlist sequencer，本次在其上加操控 + 編輯器。

## 新功能 + 怎麼用

### 1. 媒體輪播操控（dashboard `媒體輪播` 面板）
- ⏸暫停 / ▶繼續 / ⏭跳過 / ⏮重頭 / 🏁賽事連動 ON/OFF
- **✎編輯** → modal 編 playlist：循環開關、新增/刪除/上下移片段、場景+來源下拉（從 live OBS 抓，loop 開的 source 標 ⚠）、過場(無/影片/背板停留+holdMs)→ **儲存並套用**即生效
- REST：`GET/PUT /api/media-playlist/config`、`POST /api/media-playlist/{pause,resume,skip,restart,race-gate}`、`GET /api/media-playlist/obs-sources`
- WS channel：`media`

### 2. 賽事自動連動（只在空檔插廣告）
- env `MEDIA_PLAYLIST_RACE_GATE=true` 或面板 🏁 開啟
- 比賽進行中（最近有 timing crossing）→ 暫停插播；空檔（超 `MEDIA_PLAYLIST_RACE_IDLE_MS`，預設 120000）→ 自動接手
- 操作員手動 pause 優先（賽事結束也不自動恢復，要按繼續）

### 3. Overlay 依組別變色
- `/overlay/leaderboard`、`/overlay/athlete` 依當前組名 `hashTint()` 取穩定色（8 色盤）
- 兩者用同一 `--accent`，**同組同色、換組一起換**
- 覆寫：`?accent=<hex>`、`?tint=off`(回品牌紫)
- leaderboard 列數：`?top=N`（預設 10，上限 20）

## 已驗證（真 OBS，2026-06-13）

- 媒體引擎起跑→切場景→restart source ✓
- content→過場 由真 `MediaInputPlaybackEnded` 驅動、背板 holdMs→loop ✓（OBS CEF 實測完整循環）
- 5 控制端點 + 編輯器存檔→引擎重載→切 seg0 場景 ✓
- 兩 overlay 同步變色、字體清晰、10 列 ✓（OBS GetSourceScreenshot 驗）

## ⚠ 操作雷（賽前必檢）

1. **正片來源兩條件**：① 在它的正片場景裡 scene item = **enabled(可見)** ② OBS **loop 關**。任一不符 → 不發 `MediaInputPlaybackEnded` → sequencer 卡死該段。
2. **編輯器的 ⚠ 不可信**：`listObsSources` 只讀 input 的 loop 設定，**不檢查 scene item enabled、也抓不到 VLC source 的 playlist loop** → 該標 ⚠ 卻沒標。沒 ⚠ ≠ 安全，仍要照第 1 點自己確認。
3. **`sponsor-wall-1080p.mp4` 非壞 source（前次交接判斷錯誤，已更正）**：cursor 凍 33ms 的真因是它在 `背板`/`成績榜` 場景 scene item = **disabled(隱藏)**，OBS 不渲染就不解碼。**本次已修**：新建獨立場景 **「贊助影片」** 放它、設可見、`looping=false` → 實測 ~33s 自然播完並發結束事件。
4. OBS 內 loop=ON 的可見 media（`桌面廠商`/`FlywheelSeal1080.mp4`/`KeyVisualLoop.mp4 (2)`）**只能當「背板停留」過場畫面**（計時推進，不需結束事件），不可當正片來源。
5. 真機可當正片的來源：`背板loop`（背板/成績榜場景）、`sponsor-wall-1080p.mp4`（新場景「贊助影片」）。
6. `MEDIA_PLAYLIST_PATH` 未設時，編輯器存到 `obs-config/media-playlist.json`（跨重啟保留）。

## 新增 env（backend/.env.example）

```
MEDIA_PLAYLIST_RACE_GATE=false
MEDIA_PLAYLIST_RACE_IDLE_MS=120000
```

## 賽前 checklist

1. OBS 擺好 scene/source，**每個 content/過場 source 關 loop**
2. 修好 `sponsor-wall-1080p.mp4`
3. dashboard → 媒體輪播 → ✎編輯 拼出 廠商片→開場→背板 流程 → 儲存
4. 確認照順序跳、影片播完才換、背板停對秒數、末段 loop
5. 測 OBS WS 斷線重連不跳回第一片
6. 需要的話開 🏁 賽事連動，調 `MEDIA_PLAYLIST_RACE_IDLE_MS`（>單圈時間）
7. overlay browser source 確認顏色隨組別變、字清晰

## 環境現況（session 結束時，2026-06-13 第二段）

- backend `tsx watch` 跑在 :4000（`obsConnected:true`），frontend Vite :5173，OBS WS :4455
- backend 改 `.env`（如 MEDIA_PLAYLIST_PATH）需 **內容變更觸發重啟**（純 `touch` 無效，tsx watch 忽略 mtime-only）
- gitnexus index 已重建（看到 stale 通知直接 `npx gitnexus analyze`）

### 本次 session 留下的真實狀態（未還原，刻意保留）

- **OBS 新增場景「贊助影片」**（sponsor-wall-1080p.mp4，可見、loop off）。要還原就刪此場景。
- **media-playlist.json 已存一份運行中的 2 段清單**（非測試殘留，是給賽事用的）：

  | 段 | 正片場景/來源 | 過場 |
  |----|--------------|------|
  | 贊助影片 | 贊助影片 / sponsor-wall-1080p.mp4 | 背板停留→成績榜 10s |
  | 背板輪播 | 背板 / 背板loop | 背板停留→廠商片 8s |

  loop=on，已實測自動循環（贊助影片自然播完→成績榜→背板loop→廠商片→繞回）。
- **playlist 目前 active 運行中**，program scene 停在輪播當前段（非 `PGM SEH`）。賽前要正式導播時，先在 dashboard 按暫停或開賽事連動，再切回 `PGM SEH`。
- **賽事連動目前 OFF**（`raceGateEnabled=false`）→ 現在會無視比賽一直播。要它只在空檔播：`POST /api/media-playlist/race-gate {"enabled":true}` 或面板 🏁。

### 診斷工具備忘

OBS 媒體疑難排查：用 backend/node_modules 的 obs-websocket-js 寫一次性 `.mjs`，從 `.env` 讀 `OBS_WS_PASSWORD` 連 `ws://127.0.0.1:4455`，呼叫 `GetMediaInputStatus`（看 cursor 是否在動）+ `GetSceneItemList`（看 `sceneItemEnabled`）。本次靠這個抓出隱藏 scene item 卡死。
