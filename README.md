# TCU OBS Live — AI-Powered Race Broadcast System

> **For AI agents reading this:** skim §1–3 first, then jump to §6 (Code Map).
> Operations / live-day playbook is in `HANDOVER.md`. Project-wide rules and
> GitNexus quirks are in `CLAUDE.md`.

---

## 1. What this is

A single-machine broadcast control surface for TCU's bike-race livestreams. Wraps OBS Studio with:

- **Real-time race timing overlay** — pulls live splits from SportSplits v2 API → renders Zwift-style leaderboard + OBS Text Sources
- **Whisper subtitles** — system audio → OBS text source
- **Claude AI chat assistant** — Q&A via OBS text sources
- **Dashboard** — scene control + audio meters + stream health + race binding
- **Simulation mode** — replay a real race's per-lap splits with `5×/10×/20×` speed for rehearsal

Production target: macOS, OBS 32.1.2, single operator at TCU events.

---

## 2. Tech stack

| Layer | Choice |
|-------|--------|
| OBS scripts | Python 3, OBS embedded interpreter |
| Backend | Node 20 ESM + TypeScript (NodeNext), Express 4, `ws`, Zod, pino |
| OBS control | `obs-websocket-js` v5 (WS protocol v5) |
| Frontend | Vite + React 18 + Tailwind + Zustand, native browser WebSocket |
| State | In-memory event-emitter store; no DB |
| Live timing | SportSplits v2 REST (poll @ 15s; no push/webhook available) |

---

## 3. One-shot setup (fresh OR existing machine)

```bash
git clone https://github.com/TCUnion/OBS.git OBS-studio
cd OBS-studio
./scripts/bootstrap.sh
```

`bootstrap.sh` is idempotent. On first run: installs deps, copies `.env.bootstrap` → `backend/.env`, prompts only for OBS WS password. On existing installs: pulls latest, updates deps, merges any new env keys without overwriting your values.

One-time per machine (manual):

1. OBS → **File → Scene Collection → Import** → `obs-config/TCU-Live.json`
2. OBS → **Tools → WebSocket Server Settings** → Enable, set password matching `backend/.env`
3. `node backend/scripts/fix-race-fonts.mjs` (patches CJK font on RACE_* sources)
4. OBS → **Tools → Scripts** → select `ai_chat_assistant.py` → paste your Anthropic API key
   (The committed scene JSON has `api_key=""` for safety — never commit your personal key.)

See `HANDOVER.md` for live-day operations.

---

## 4. Key URLs (when running)

| URL | Purpose |
|-----|---------|
| `http://localhost:4000/api/health` | Backend liveness |
| `http://localhost:4000/api/race/leaderboard` | Current event live results JSON |
| `http://localhost:4000/ws` | Backend WS hub (subscription-based) |
| `http://localhost:5174` | Dashboard |
| `http://localhost:5174/overlay/leaderboard` | Top-15 Zwift-style overlay (OBS Browser Source, 400×900) — left side |
| `http://localhost:5174/overlay/status` | Full-roster status board (FIN/DNF/DSQ badges, auto 2-col) — right side (380×1000) |

---

## 5. Architecture (one-paragraph)

`SimulationService` or `RaceService` polls SportSplits → both produce the same
`RaceLeaderboardState` shape and write it to `DashboardStateStore`. The store
emits events; `WsHub` rebroadcasts subscribed events to dashboard + overlay
clients. `RaceOverlayWriter` mirrors the same state into OBS Text Sources via
`obs-websocket-js`. A 1Hz local re-push timer keeps OBS text refreshed between
the 15s SportSplits poll. Real-timing semantics ("only crossed athletes on
board") are enforced by filtering rows where `currentLap > 0` (sim) or
`splits[]` has at least one entry (live).

---

## 6. Code map (canonical, do not drift)

```
OBS-studio/
├── README.md                       ← you are here
├── HANDOVER.md                     ← live-day SOP
├── CLAUDE.md                       ← project rules + GitNexus integration
├── scripts/
│   └── bootstrap.sh                ← one-shot install/upgrade
├── obs-config/
│   └── TCU-Live.json               ← committed OBS scene collection
├── whisper_subtitle.py             ← OBS Python: sounddevice → Whisper → Text
├── ai_chat_assistant.py            ← OBS Python: Text → Claude → Text (hotkey)
├── docs/
│   └── sportsplits-api-spec.{html,pdf}  ← vendor confirmation packet
├── backend/
│   ├── .env.bootstrap              ← committed config defaults (only OBS pw blank)
│   ├── .env                        ← real config; gitignored; written by bootstrap
│   └── src/
│       ├── index.ts                ← wires every service
│       ├── config/
│       │   ├── env.ts              ← Zod-validated getEnv()
│       │   └── logger.ts           ← pino
│       ├── contracts/
│       │   ├── api.ts              ← Zod schemas for REST request/response
│       │   └── ws.ts               ← WS client + server message schemas
│       ├── types/state.ts          ← TypeScript interfaces for every state shape
│       ├── modules/
│       │   ├── state/
│       │   │   └── dashboard-state-store.ts   ← event-emitter, sole writer
│       │   ├── obs/                ← obs-websocket-js client + event subscriber
│       │   ├── ai/                 ← AI Bridge (GetInputSettings polling)
│       │   ├── alerts/             ← drop-rate hysteresis
│       │   ├── dashboard/          ← aggregated REST responses
│       │   └── race/
│       │       ├── sportsplits-client.ts      ← v2 REST wrapper
│       │       ├── race-service.ts            ← real polling + 1Hz overlay push
│       │       ├── race-overlay-writer.ts     ← writes OBS Text Sources
│       │       └── simulation/
│       │           ├── sim-engine.ts          ← pure replay projection
│       │           └── sim-service.ts         ← fixture loader + 4Hz tick
│       └── server/
│           ├── create-app.ts       ← Express factory
│           ├── routes/             ← /health /scenes /audio /stream /ai /alerts /race
│           └── ws/
│               └── ws-hub.ts       ← subscription-based broadcast
└── frontend/
    └── src/
        ├── store/dashboard.ts      ← Zustand single store
        ├── hooks/
        │   ├── useObsWebSocket.ts  ← WS connect + reconnect + dispatch
        │   └── useAudioMeter.ts    ← 60fps CSS var updates (bypass React)
        ├── components/
        │   ├── RaceResults.tsx     ← dashboard race panel
        │   └── (Bento Grid layout, VU meters, Recharts)
        └── pages/
            └── OverlayLeaderboard.tsx  ← /overlay/leaderboard (OBS Browser Source)
```

---

## 7. Key design decisions (read before changing)

1. **No database, no push from vendor.** SportSplits has no webhook/WS. We poll every 15s and re-push the cached board to OBS at 1Hz so text sources visually refresh every second. See `race-service.ts` `overlayTimer`.

2. **Real-timing semantics.** An athlete only appears on the board after their first split crossing. `sim-engine.projectLeaderboard` filters `currentLap === 0`; `race-service.fetchLeaderboard` filters rows with no `splits[]` (FIN/DNF retained). This produces "P1 alone → P2 joins → P3 joins" reveal instead of "all positions swap at once each lap".

3. **Time shown = last split race_time, not wall-clock.** Real chip timing freezes display at the last crossing — wall-clock running counter would lie. Both sim and real path follow this.

4. **AI Bridge reads via `GetInputSettings`.** OBS Python scripts write to Text Sources; backend reads back via `obs-websocket-js`. There is no API to read Python script variables directly.

5. **Audio meters at 60fps via CSS variables.** `useAudioMeter` updates `--meter-level` with `requestAnimationFrame`, bypassing React reconciliation. Do not "fix" this by reintroducing state updates.

6. **Drop-rate alert hysteresis.** Trigger at 2%, recover at 1.5% only after 5s hold (`ALERT_RECOVERY_HOLD_MS`). Prevents flapping.

7. **WS subscriptions.** Clients subscribe to channels (`scenes / audio / stream / ai.subtitle / ai.chat / alerts / race / vdo.presence / connection`). Only subscribed events forward — don't broadcast everything.

8. **Security defaults.** `APP_HOST` and `OBS_WS_HOST` literal `127.0.0.1`. Helmet on. CORS localhost-only. Do not change without security review.

---

## 8. OBS Studio quirks to know

- **OBS 32.1.2 + macOS 26 + Qt 6.8: Text source Properties dialog font picker segfaults.** Never open Properties on RACE_* sources via OBS UI. Modify via `SetInputSettings` (use `backend/scripts/fix-race-fonts.mjs`).
- `obs-websocket-js` ergonomics: passing a partial `font` object swallows the rest of the settings. Use `font_file` directly and pass `overlay: false` when needed.
- OBS Browser Source: uncheck "Shutdown source when not visible" or the overlay goes blank when scene-switched.

---

## 9. SportSplits v2 contract (live)

| Endpoint | Purpose | Notes |
|----------|---------|-------|
| `GET /races/{raceId}/events` | List event categories | `event_id` or `EventId` (both fallback) |
| `GET /races/{raceId}/events/{eventId}/splits` | Timing-point list (lap_no per split) | Backend uses `max(lap_no)` for `totalLaps` |
| `GET /races/{raceId}/events/{eventId}/results/individuals?splits=true` | All athletes + splits[] | **Main live poll** (15s) |
| `GET /races/{raceId}/events/{eventId}/results/individuals/{raceNo}?splits=true` | Single athlete + full splits | Sim fixture load (concurrency 16) |
| `GET /races/{raceId}/events/{eventId}/leaderboards/{slug}/results/gender/{genderId}/latest` | True live board ("only crossed athletes") | Available; not yet wired (sim/race-service do the filter client-side) |

Auth: `X-API-Key` header. Full spec PDF for vendor: `docs/sportsplits-api-spec.pdf`.

---

## 10. Extension points

- **More AI features** (subtitle keyword → auto-scene-switch, chat moderation, etc.): add a new module under `backend/src/modules/`, write to `DashboardStateStore`, expose via REST in `server/routes/` and/or a WS channel.
- **New OBS overlays**: add a `<Route>` in `frontend/src/App.tsx` and a new page under `frontend/src/pages/`. Use as Browser Source.
- **Other timing vendors**: implement a client following `SportSplitsClient`'s shape and wire to `RaceService` via a vendor-agnostic adapter (TODO — not yet abstracted).

---

## 11. What NOT to do

- Don't broadcast every state change over WS — use channel subscriptions
- Don't render audio meters through React state — use CSS vars + RAF
- Don't open OBS Properties dialogs on RACE_* sources (segfault, see §8)
- Don't add a database — state is intentionally ephemeral; restart = clean slate
- Don't hard-code SportSplits IDs in code — they go in `.env` or come from dashboard binding
- Don't commit `backend/.env` — it's in `.gitignore` and contains the OBS password
- Don't refactor `useAudioMeter` to look "more React-y" — see §7.5

---

## 12. For AI assistants

When asked to modify this codebase:

1. **Read `CLAUDE.md` first** — has GitNexus impact-analysis gates and project rules
2. **Run `gitnexus_impact` before editing any function** (CLAUDE.md hard rule)
3. **Run `gitnexus_detect_changes` before committing**
4. **Surface assumptions before coding** (Karpathy #1 in user-global rules)
5. **Match existing style** — match the file you're editing, not abstract ideals
6. **Don't suggest reorganization** unless asked. The code map in §6 is canonical.

---

## 13. References

- Live-day SOP: [`HANDOVER.md`](./HANDOVER.md)
- Project rules: [`CLAUDE.md`](./CLAUDE.md)
- SportSplits spec for vendor: [`docs/sportsplits-api-spec.pdf`](./docs/sportsplits-api-spec.pdf)
- Contact: service@tsu.com.tw
