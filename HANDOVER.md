# HANDOVER — OBS Studio AI + Race Live Timing

最後更新：2026-06-12
Repo：<https://github.com/TCUnion/OBS>
作業主機：macOS 26 (Macmini9,1)，OBS 32.1.2

---

## 1. 系統長什麼樣

```
┌── OBS Studio ────────────────────┐
│  Scenes (4):                     │   ┌─ backend (Node 20 + Express + ws)
│   開場 / 主播 / 比賽中 / 結尾      │←─ │   port 4000
│                                  │   │   - SportSplits poller (15s)
│  Text Sources:                   │   │   - SimulationService (replay 真實 splits)
│   字幕 / 聊天問題 / AI 回應         │←─ │   - RaceOverlayWriter → SetInputSettings
│   RACE_EVENT / TOP1/2/3 /         │   │   - WS hub broadcasts race.* + ai.* + ...
│   LAP_INFO                       │   │   - AlertService (drop_rate hysteresis)
│                                  │   └────────────────────────────────────
│  Browser Source:                 │
│   http://localhost:5174/         │←──┐
│   overlay/leaderboard            │   │
│                                  │   ├─ frontend (Vite + React + Zustand + Tailwind)
│  Python Scripts (Tools → Scripts)│   │   port 5174
│   whisper_subtitle.py            │   │   - DashboardLayout (Bento)
│   ai_chat_assistant.py           │   │   - RaceResults panel (control)
│                                  │   │   - OverlayLeaderboard (Zwift-style，OBS browser source)
└──────────────────────────────────┘   └────────────────────────────────────
```

外部資料：**SportSplits v2 API** (`api.sportsplits.com/v2`)，X-API-Key auth。
預設賽事：**19267 TCU 台中冬季繞圈賽**（可在 dashboard 切）。

---

## 2. 新機器從零起手（一鍵）

```bash
git clone https://github.com/TCUnion/OBS.git OBS-studio
cd OBS-studio
./scripts/bootstrap.sh
```

`bootstrap.sh` 自動：

- `git pull` (已裝機升級時)
- `npm install` backend + frontend
- pip install Python deps (whisper / anthropic 等)
- 建 `backend/.env`（從 committed `.env.bootstrap`），只互動問 OBS WS 密碼
- 啟 backend + frontend dev server (詢問後)

腳本是 idempotent — 已裝機重跑會更新 deps + 補缺的 env keys，不覆寫你已設的值。

啟動後一次性手動步驟（每台機只做一次）：

1. OBS → **File → Scene Collection → Import** → `obs-config/TCU-Live.json`
2. OBS → **Tools → WebSocket Server Settings** → Enable + 密碼對齊 `.env`
3. `node backend/scripts/fix-race-fonts.mjs` （patch CJK 字型）
4. OBS → **Tools → Scripts** → `ai_chat_assistant.py` → 貼自己的 Anthropic API key
   （scene JSON 的 api_key 已清空避免外洩）

---

## 3. OBS 一次性設定

### 3.1 啟用 WebSocket
`Tools → WebSocket Server Settings` → Enable → 設密碼 → 抄到 `backend/.env` 的 `OBS_WS_PASSWORD` → backend 自動重連。

### 3.2 建 Text Sources
**不要手動建**，跑腳本：
```bash
cd backend && node scripts/create-race-sources.mjs
```
會在當前 program scene 建 5 個 RACE_* + patch `.env`。

### 3.3 修字型（中文 tofu）
```bash
node scripts/fix-race-fonts.mjs
```
會把 5 個 RACE_* 的 `font_file` 設成 `/Library/Fonts/Arial Unicode.ttf`。
⚠️ **千萬不要在 OBS 內打開 Text source 的 Properties 視窗** — OBS 32.1.2 + macOS 26 + Qt 6.8 字型選擇器有 segfault bug，會閃退。任何修改都用腳本走 SetInputSettings。

### 3.4 建 Scene 骨架
```bash
node scripts/setup-scenes.mjs
```
4 個 Scene 建好 + RACE_* 排版 + 主機攝影機 placeholder（深灰）。位置可在 OBS 內拖（拖不會觸發 Properties → 安全）。

### 3.5 (選) Zwift-style overlay
1. 比賽中 Scene → ＋ 瀏覽器
2. URL: `http://localhost:5174/overlay/leaderboard`
3. Width 400 / Height 900
4. ☐ Shutdown when not visible
5. 把舊的 RACE_TOP1/2/3/LAP_INFO 在這個 Scene 隱藏

### 3.6 (選) Status overlay (棋盤格全榜)
1. 比賽中 Scene → ＋ 瀏覽器
2. URL: `http://localhost:5174/overlay/status`
3. Width × Height 自訂：1500×1080 / 1500×1920 / 1800×1080 都 OK
4. ☐ Shutdown when not visible
5. tile 自動依參賽人數 + viewport 比例計算最佳欄數；字體跟著 tile 大小縮放
6. 顏色：RAC 橘 / FIN 綠 / DNF 紅 / DSQ 黃 / DNS 灰 (未起跑)

---

## 4. 操作手冊（直播當天）

### 開始前
1. OBS 開好，確認 `Connected to OBS` 在 backend log
2. dashboard `http://localhost:5174`
3. 上方「Connection」綠 + Stream 預覽正常
4. 確認 race binding：dashboard Race Live 區塊選 raceId + eventId
5. 預設 race 19267；要換場改 SPORTSPLITS_DEFAULT_RACE_ID 或 dashboard 下拉

### 直播中
- **Scene 切換**：dashboard 左上 SceneSelector 或 OBS 直接點 / hotkey
- **即時成績**：自動 push 進 OBS Text Sources + Browser Overlay
- **AI 自動切組**：dashboard「AI 自動切組」勾起 → 偵測活躍 event 自動切
- **手動切組**：dashboard event dropdown 選 → 2 分鐘內鎖住 auto-switch

### 沒人騎時／演練／彩排
- dashboard「🧪 啟動模擬」→ 速度 5x/10x/20x → OBS 即看真實 race replay
- 用 19267 的歷史 splits 一比一還原（彭源堂 lap 4=P1, lap 6=P24, lap 14=P2 那種真實漲落）
- 「↻ 重來」歸零

### 結束
- dashboard 按「⏹ 停止模擬」（如果在用）
- OBS 停止串流
- `pkill -f "tsx watch"`、`pkill -f "vite"`

---

## 5. 關鍵端點 / 通道

### REST `/api/...`
| 路徑 | 用途 |
|------|------|
| `GET /race/races` | SportSplits 上 TCU 所有賽事 |
| `GET /race/events` | 當前 race 的組別 |
| `GET /race/binding` | 目前 race + event + autoSwitch |
| `PUT /race/binding` | `{raceId?,eventId?,autoSwitch?}` |
| `GET /race/leaderboard` | 當前綁定 event 的排行榜 |
| `GET /race/simulation` | 模擬狀態 |
| `PUT /race/simulation` | `{enabled?,speedMultiplier?,restart?,raceId?}` |

### WS `ws://localhost:4000/ws`
Channels: `connection / scenes / audio / stream / ai.subtitle / ai.chat / ai.scene / alerts / vdo.presence / race`
Race events: `race.races.changed / race.events.changed / race.binding.changed / race.leaderboard.updated / race.simulation.changed`
Scene events: `scenes.list.changed / scenes.current.changed / scenes.preview.changed / scenes.studio.changed / scenes.transition.changed`
Output events: `stream.outputs.changed`（streaming/recording/+timecode/virtualCam/replayBuffer）

### REST 控制端點（2026-06 新增）
| 路徑 | 用途 |
|------|------|
| `POST /api/scenes/current` `{sceneName}` | 直接切 program (cut) |
| `POST /api/scenes/preview` `{sceneName}` | Studio mode 設 preview |
| `POST /api/scenes/transition` | TAKE（preview→program） |
| `POST /api/scenes/studio-mode` `{enabled}` | 開關 Studio Mode |
| `POST /api/scenes/transition-type` `{transitionName}` | 選轉場（Fade/Cut…） |
| `GET /api/scenes/thumbnail/:name?w=480` | 場景即時縮圖 base64 |
| `GET /api/scenes/:name/items` | 場景 source 清單 + enabled |
| `POST /api/scenes/:name/items/:itemId/enabled` `{enabled}` | source 顯示/隱藏 |
| `GET /api/outputs` | 串流/錄影/虛擬鏡頭/Replay 狀態 |
| `POST /api/outputs/stream/toggle` | 開始/停止 串流 |
| `POST /api/outputs/record/toggle` `/record/pause` | 錄影 開關 / 暫停 |
| `POST /api/outputs/virtualcam/toggle` | 虛擬攝影機 |
| `POST /api/outputs/replay/toggle` `/replay/save` | Replay Buffer 開關 / 存檔 |
| `PATCH /api/audio/:name/volume` `{inputVolumeMul}` | 音量 |
| `PATCH /api/audio/:name/mute` `{inputMuted}` | 靜音 |

---

## 5b. 網頁控制台（2026-06 新增）

整個 dashboard 現在是**遠端 OBS 控制面板**（透過 obs-websocket v5）。

**頁面**（上方 tab）：
- **Dashboard** — Switcher + Multi-cam 監看 + Outputs + Sources + Audio + AI + Race
- **Multiview** — 全螢幕 cam 監看牆（點選切換、1-9 快捷鍵）
- **Control Hub** — VDO.Ninja 手機訊號源管理

**Switcher（左側）**：場景列表點選切換。Studio Mode 開→點進 Preview(綠)、按 TAKE/Enter 套轉場上 Program(紅)；關→直接 cut。轉場類型可選。快捷鍵 1-9 / 0。
**Multi-cam（中間）**：所有場景即時縮圖格牆，點任一格切換。縮圖走 `GetSourceScreenshot` 輪詢（Dashboard 1.5s/320px、Multiview 頁 1s/480px）。
**Outputs（右欄）**：串流/錄影(+計時)/虛擬鏡頭/Replay 一鍵開關。狀態雙向同步（OBS 手動操作網頁也亮）。
**Sources（右欄）**：當前 program 場景的 source 顯示/隱藏勾選，切場景自動換清單。
**Audio（整列）**：VU 表兼推桿（上下拖拉設音量、白線=現值）、點下方切靜音。軸名直書（`vertical-rl`）。

**共用元件**：`MultiCamGrid.tsx`（Multiview 頁 + Dashboard 中間共用，`enableHotkeys` 控制誰綁快捷鍵，避免雙觸發）。

**遠端**：已有 Tailscale。情境 A（遠端直連 OBS 4455）零改動，連 `ws://macbook-pro.tail8532b4.ts.net:4455`。情境 B（遠端連 dashboard）需把 `env.ts` 的 `APP_HOST` literal 放寬 + CORS 放行 Tailscale IP（**尚未做**）。

⚠️ **obs-websocket 不能做**：改 OBS 設定檔/輸出編碼、裝 plugin、讀 Python script 內部變數、控制 OBS 視窗本身。

---

## 6. 已知問題 / 雷區

| 問題 | 對策 |
|------|------|
| OBS 32.1.2 macOS 26 Properties 字型選擇器閃退 | 永遠用 `scripts/fix-race-fonts.mjs`，不要點 Properties |
| OBS-websocket-js 把 `font` 物件吃掉 | 用 `overlay: false` 整包替換 SetInputSettings，或用 `font_file` |
| `.env` 改完 tsx watch 不會 reload | 手動 `pkill -f "tsx watch" && npm run dev` |
| SportSplits list endpoint 不會回 splits | 每個 athlete 走 `/results/individuals/{race_no}?splits=1`（concurrency 16） |
| `RACE_AUTO_SWITCH_DEFAULT=false` 被 `z.coerce.boolean()` 變 true | 已修，用 enum transform |
| frontend 5173 被占 | vite 自動跳 5174，記得 OBS Browser Source URL 也要改 |
| Browser Source 變空白 | 「Shutdown source when not visible」要關 |

---

## 7. 未做完 / 下一步

- [ ] AI 自動切組目前只看「活躍人數最多」event；可接 Whisper 字幕關鍵字（「青少年男子」→ 切過去）
- [ ] OverlayLeaderboard 還沒做 lap 變動的「上升 / 下降」箭頭 icon
- [ ] 開場 / 結尾 Scene 標題文字目前是「TCU 台中冬季繞圈賽」固定值 — 需寫個小腳本快速改
- [ ] Whisper Python script 沒實測（需主機接麥克風 + 安裝 whisper model）
- [ ] AI chat assistant 需 OBS Tools → Scripts UI 填 Anthropic API key
- [ ] 賽日 SOP 文件（檢查表 + 故障排除）

---

## 8. 重要檔案速查

```
backend/
├── .env                          # 機密！不入 git
├── src/
│   ├── config/env.ts             # 加環境變數從這
│   ├── modules/race/
│   │   ├── sportsplits-client.ts # SportSplits API wrapper
│   │   ├── race-service.ts       # poller + auto-switcher orchestrator
│   │   ├── race-overlay-writer.ts # 寫 OBS Text Source
│   │   └── simulation/
│   │       ├── sim-engine.ts     # pure replay engine (per-lap splits)
│   │       └── sim-service.ts    # fixture loader + tick driver
│   └── server/routes/race.ts     # REST endpoints
└── scripts/
    ├── create-race-sources.mjs   # 一次性建 5 個 RACE_* sources
    ├── fix-race-fonts.mjs        # patch CJK 字型
    └── setup-scenes.mjs          # 一次性建 4 Scene + 排版

frontend/
├── src/
│   ├── App.tsx                   # 頁面分流（dashboard/multiview/control-hub/overlay）
│   ├── components/
│   │   ├── SceneSelector.tsx     # Switcher（切換/Studio/TAKE/轉場/快捷鍵）
│   │   ├── MultiCamGrid.tsx      # 共用 cam 格牆（Multiview + Dashboard）
│   │   ├── OutputControls.tsx    # 串流/錄影/虛擬鏡頭/Replay 按鈕
│   │   ├── SourcesPanel.tsx      # 場景 source 顯示/隱藏
│   │   ├── AudioMixer.tsx        # VU 表兼推桿 + 靜音
│   │   ├── DashboardLayout.tsx   # Bento 版面（grid-cols-12）
│   │   └── RaceResults.tsx       # race 控台
│   └── pages/
│       ├── Multiview.tsx         # 全螢幕監看牆
│       └── OverlayLeaderboard.tsx # OBS Browser Source Zwift overlay

backend/src/
├── modules/obs/obs-request-mapper.ts  # 所有 obs-websocket call 封裝（scene/studio/transition/outputs/scene-item/screenshot）
├── server/routes/scenes.ts            # 場景 + preview + transition + thumbnail + items
└── server/routes/outputs.ts           # 串流/錄影/虛擬鏡頭/Replay toggle
```

---

## 9. 對話歷史關鍵時刻

1. 接 SportSplits API → 建 dashboard race panel + OBS Text Source overlay
2. 推 GitHub @ TCUnion/OBS
3. 改預設賽事 19554 → 19267（台中冬季繞圈賽）
4. 建模擬功能（一開始用 uniform pacing，後改用真實 splits race_time）
5. OBS Text Source 中文 tofu → 試 PingFang TC fail → Arial Unicode 成功
6. 4 個 Scene 自動建好 + RACE_* 排版
7. Zwift 風 Browser Source overlay（@formkit/auto-animate FLIP）
8. Sim engine 用真實 per-lap splits → 排名漲落還原（彭源堂 lap 4=P1, lap 13=P1）
9. (2026-05-25) 事件驅動排名：lap=0 不上榜、time=last cross race_time；overlay 加即時時鐘 + `LAP N/M` 橘 badge；race-service 加 1Hz local re-push OBS
10. (2026-05-26) 對齊 SportSplits v2 spec：`?splits=true` (boolean)、加 `/splits` 端點抓 planned totalLaps、實 polling 也套「過線才上榜」filter
11. (2026-05-26) 一鍵 bootstrap：`scripts/bootstrap.sh` 新機/升級通用；`obs-config/TCU-Live.json` scene collection committed（Anthropic key 已洗）；README 重寫成 AI onboarding 文件；SportSplits API PDF rev.2 給廠商
12. (2026-05-26) 實測 sim @ 男子A組：24 人在榜、`totalLaps=31`、`leaderLap=2`、time = race_time
13. (2026-06-11) 網頁控制台大改：Switcher 點選切換 + Studio/Preview/Program/TAKE + 轉場選擇 + 1-9 快捷鍵 + 場景縮圖；Multiview 全螢幕監看牆 + 共用 `MultiCamGrid`；Outputs 控制（串流/錄影/虛擬鏡頭/Replay）；Audio VU 表兼推桿 + 靜音；Sources 顯示/隱藏；版面重排（Connection/Stream 縮右欄、Audio 整列、軸名直書）；`背板/`(569MB mp4) 加進 .gitignore；commit `3cdd97a`
14. (2026-06-12) 本地 AI 導播（Scene Director / Ollama）測試 + 微調、SEH cam 修復、場景重整、overlay 移植本機、squid 自適配 — 詳見 §11
15. (2026-06-12) AI 自動駕駛 + 手動接管、AI 敘述 pop-up、選手歷史(ai_obs DB:近期+亮點混合、分組名次、三消費端)、廠商片公平輪播 + 播放統計 — 詳見 §12

---

## 10. 重開後接續（this session 收尾）

**狀態**：所有功能已 commit + push（`3cdd97a`）。typecheck 兩端 0 error。
**重開先做**：
```bash
cd backend && npm run dev    # 終端 1（tsx watch）
cd frontend && npm run dev   # 終端 2（Vite，通常 5173）
open http://localhost:5173
```
OBS WebSocket server 要開著（OBS 5.7.3 實測 OK）。`.env` 已存在，含 OBS 密碼。

**未做 / 可接**：
- 遠端連 dashboard（情境 B）：放寬 `env.ts` `APP_HOST` literal + CORS 放行 Tailscale IP
- Outputs 串流前「確認」防誤觸（Go Live 點下去直接開播）
- Audio 推桿想要 dB 數字顯示、拖拉靈敏度可調
- Multi-cam 格數 / 更新率做成 UI 可調
- 背板 mp4 素材（569MB）不在 git，另存雲端/外接備份

---

## 11. 本地 AI 導播 + SEH cam + 場景重整（2026-06-12 session）

本次 3 個 commit：`41f6d20`（SEH cam no-signal + scene director 微調 + 場景重整）、`530a5c2`（Ollama 駐留 + history 修 + autoSwitch 預設）、`c6843c0`（squid 自適配）。

### 11.1 Scene Director（本地 AI 導播，Ollama）

- 後端 `SceneDirectorService` 跑 **Ollama qwen2.5:3b**（本地，非雲端）→ 依賽事/字幕從場景清單選最適場景 → 直接走 obs-websocket 切。**大腦在 backend，不是瀏覽器。**
- 觸發源：賽事事件（領先變更/進圈/完賽）+ 主播字幕（Whisper，目前停用）。
- confidence ≥ `SCENE_DIRECTOR_CONFIDENCE_THRESHOLD`(0.85) 才自動切，否則進 pending 等人工 approve。
- 模型 7b→**3b**：推論 ~40s→~5-6s。prompt 加 confidence 校準分級（`scene-director-service.ts` systemPrompt），否則 3b 一律給 0.5 永不切。
- `keep_alive:-1`：3b 常駐 RAM，免冷啟動 14s。每次 backend 啟動 warm-up 自動釘住。
- 控制：`GET/POST /api/scene-director`、`/toggle`、`/evaluate`、`/approve`、`/reject`、`/model`。
- catalog：`obs-config/scene-catalog.json` 描述各場景給 AI 參考（名稱需與 OBS 場景完全一致）。

### 11.2 SEH cam multiview

- 後端 `/api/seh-cams` 找 OBS source `play-cam01`..`10`（在「SEH cam play」場景）→ 回 url + **`live`**（探 SRS FLV 是否有流，2.5s timeout）。
- 前端沒流顯「📵 CAMxx 無訊號」紅框。雙擊切 PGM。
- **沒訊號排查**：先確認 OBS 載入含 play-cam 的場景集（曾遇 OBS 開錯「未命名」空集 → cam 0）。SRS 上 cam06/07 平時有流可測。

### 11.3 場景重整（11 場景）

播出流程：`開場 → 選手名單 → 比賽中 → PGM SEH → 終點衝刺 → 成績榜 → 頒獎 → 廠商片 → 背板 → 苗栗繞圈賽 → SEH cam play`
- 砍：SEH cam / SEH cam 2（舊 cam grid）、飛輪（同開場）。
- 新增：選手名單（full roster「名單榜」）、終點衝刺、成績榜（排行榜全屏）、頒獎（含 RACE_TOP1-3）。
- 6 個 overlay 從**遠端 sim**（events.seh.com.tw/races/19267?sim=1）移植**本機即時**（localhost:5173/overlay/race/<layout>），改讀 backend 即時綁定賽事。
- squid layout 自適配：`minmax(0,1fr)` + JS 算列數，任意人數不溢出。

### 11.4 ⚠️ 改 OBS 場景集鐵則

OBS 把場景集載在記憶體、**離開才寫磁碟**。改 `~/Library/Application Support/obs-studio/basic/scenes/tcu.json` **必須先關 OBS**，否則 OBS 關閉時覆寫你的改動。流程：關 OBS → 改 json → 開 OBS。OBS 只認已知 collection（丟新檔名會被無視回退）→ 要覆寫既有的 `tcu.json`。repo `tcu aakll.json` 已同步現行 11 場景，可重匯入。

### 11.5 本次新增環境變數 / 預設

- `OLLAMA_BASE_URL` / `OLLAMA_MODEL`(=qwen2.5:3b) / `SCENE_DIRECTOR_ENABLED` / `SCENE_DIRECTOR_CONFIDENCE_THRESHOLD`(0.85) / `SCENE_DIRECTOR_DEBOUNCE_MS`(8000) / `SCENE_DIRECTOR_TIMEOUT_MS` / `SCENE_CATALOG_PATH`
- `RACE_AUTO_SWITCH_DEFAULT` 預設改 **true**（否則 leaderboard 一直空，是個坑）。

### 11.6 目前停用（刻意）

- **Whisper 字幕**（whisper_subtitle.py）+ **AI chat**（ai_chat_assistant.py）：OBS 載入 ModuleNotFoundError（Python 路徑雷），**先不啟用**。影響：Scene Director 少了字幕觸發源，只靠賽事事件。

### 11.7 冬季模擬全流程測試結果（順暢 ✅）

`PUT /api/race/simulation {raceId:"19267",enabled:true,restart:true,speedMultiplier:10}` + `PUT /api/race/binding {autoSwitch:true}` → leaderboard 填充 → 分組 autoSwitch → AI 評估 → 自動切「比賽中」並正確維持 → overlay 即時資料。3b 暖機後 ~5.6s。

### 11.8 SEH 串流規格（miaoli2026）

每賽事 10 路固定 stream key（永不變，禁重產），URL：`live.seh.com.tw/play/{key}`(Browser)、`srs.seh.com.tw/live/{key}.flv`(FLV)。換賽事重抓 key 表。

---

## 12. 選手歷史 + AI 自動駕駛 + 廠商統計（2026-06-12 session 後段）

commits `38863b6`(autopilot)→`29fec59`(sponsor)。

### 12.1 Scene Director 自動駕駛 + 手動接管
- **自動駕駛**(autopilot):AI 直接套用自己判斷(信心 ≥0.5),不用按採納。`POST /api/scene-director/autopilot {enabled}`,env `SCENE_DIRECTOR_AUTOPILOT`(預設 false)。
- **手動介入 + 自動接手**:自動駕駛開著時,操作者手動切場景 → AI 暫停 `SCENE_DIRECTOR_OVERRIDE_HOLD_MS`(90s)後自動恢復。用 expectedSelfScene 區分 AI 自己切 vs 操作者切。
- UI:「🤖 自動駕駛 / 🚦 手動審核」鈕、自動駕駛時隱藏採納鈕、「✋ 手動接管中 N 秒後接手」倒數。
- 賽日建議:開自動駕駛,要特寫/頒獎再手動切,切完它自己接回。

### 12.2 AI 敘述 pop-up — `/overlay/director`
透明 browser source。AI **真的切場景**時左下角跳敘述卡(🎬 場景→場景 + 信心 + 理由),滑入→停6s→淡出,同場景維持不跳。

### 12.3 選手歷史成績（ai_obs 唯讀 DB）
- `AthleteDb`(pg pool,`AI_OBS_DATABASE_URL`,全 parametrized,6s timeout,Supabase TLS)。docs/ai-obs/。
- **接點 = 選手姓名**(SportSplits 名字 ↔ `race_results.rider_name`);race 1 無報名資料,bib 映射不可用。
- 名次:**主顯分組名次**(category_rank,覆蓋 89% > 總名次 78%),格式「組別第N名」,fallback 總名次/狀態。
- **mixed 模式**:最近 N 場 + 生涯最佳 M 場(分組名次最小,去重,★標)。`?mode=mixed&recent=&best=`。
- 端點:`GET /api/athletes/history?memberId=|name=|(bib=&raceId=)&mode=mixed`、`/db-health`。
- 三消費端:
  - **AI 導播 context**:領先選手 mixed 歷史餵 LLM(生涯最佳標 `[生涯最佳]`)。
  - **Dashboard 面板**:`AthleteHistory` 輸名字查表(RaceResults 旁)。
  - **OBS overlay**:`/overlay/athlete`,`?name=` 釘人 or 不帶=跟領先者,★標亮點。

### 12.4 廠商影片播放
- 資料夾 `~/Desktop/廠商影片` 清乾淨(15 支,.ai/.DS_Store 移出),非影片移 `廠商素材-非影片/`。
- VLC「桌面廠商」設 `always_play + shuffle + loop` → 公平輪播不重播前段。
- **播放統計(proof-of-play)**:`SponsorStatsService` 追「廠商片」當 program 的時長+次數(`scenes.current.changed`,場景層級,無法 per-clip)。Dashboard tile + `GET/POST /api/sponsor-stats`。env `SPONSOR_SCENE_NAMES`(預設 廠商片)。**in-memory,重啟歸零**——賽前按重置、賽後讀數。

### 12.5 新增 .env keys（本機已設,不入庫）
`AI_OBS_DATABASE_URL`(含密碼)、`SPONSOR_SCENE_NAMES`、`SCENE_DIRECTOR_AUTOPILOT`、`SCENE_DIRECTOR_OVERRIDE_HOLD_MS`。新增依賴 `pg`。

### 12.6 ⚠️ 雷
- 連續編輯多檔時 tsx watch 可能「force killing」後沒重啟 → backend 掛掉(OBS autostart 只啟一次)。徵兆:`/api/health` HTTP 000 或 obsConnected:false。修:重啟 OBS(或手動 `cd backend && npm run dev`)。
- 改 OBS 場景集/VLC 設定仍須**先關 OBS**(見 §11.4)。

---

聯絡：service@tsu.com.tw
