# OBS Studio AI Integration — CLAUDE.md

## Project Overview

This project extends OBS Studio with AI-powered features and a real-time web control dashboard.

## Repository Structure

```
OBS-studio/
├── whisper_subtitle.py        # OBS Python script — Whisper real-time subtitles
├── ai_chat_assistant.py       # OBS Python script — Claude AI Q&A assistant
├── backend/                   # Node.js dashboard backend
│   ├── src/
│   │   ├── index.ts           # Entry point — wires all services
│   │   ├── config/
│   │   │   ├── env.ts         # Zod env validation (getEnv singleton)
│   │   │   └── logger.ts      # pino logger
│   │   ├── contracts/
│   │   │   ├── api.ts         # Zod schemas for all REST endpoints
│   │   │   └── ws.ts          # WS client/server message schemas
│   │   ├── types/
│   │   │   └── state.ts       # TypeScript interfaces for all state shapes
│   │   ├── modules/
│   │   │   ├── state/         # DashboardStateStore (in-memory, event-driven)
│   │   │   ├── obs/           # OBS WebSocket client, event subscriber, polling
│   │   │   ├── ai/            # AI Bridge — polls Text Sources via GetInputSettings
│   │   │   ├── alerts/        # AlertService — drop rate hysteresis
│   │   │   └── dashboard/     # DashboardQueryService — aggregated REST responses
│   │   └── server/
│   │       ├── create-app.ts  # Express app factory
│   │       ├── middleware/    # helmet, pino-http
│   │       ├── routes/        # /health, /scenes, /audio, /stream, /ai, /alerts
│   │       └── ws/            # WsHub — subscription-based broadcast
│   ├── package.json
│   ├── tsconfig.json
│   └── .env.example
└── frontend/                  # React dashboard (Vite + Tailwind + Zustand)
    └── src/
        ├── store/             # Zustand store + WS reconnect
        ├── hooks/             # useObsWebSocket, useAudioMeter (60fps RAF)
        └── components/        # Bento Grid layout, VU meters, Recharts
```

## Python Scripts

### whisper_subtitle.py
- Captures system audio via sounddevice → Whisper transcription → updates OBS Text Source
- OBS Source name: `AI_SUBTITLE` (configurable in OBS Tools → Scripts)
- Runs inside OBS (`Tools → Scripts`)

### ai_chat_assistant.py
- Reads question from Text Source → sends to Claude API → writes answer + status to Text Sources
- Sources: `AI_QUESTION`, `AI_ANSWER`, `AI_STATUS` (configurable)
- Hotkey: Ctrl+Shift+Q to submit question

## Backend Architecture

- **Runtime**: Node.js 20 ESM + TypeScript (NodeNext modules)
- **Framework**: Express 4 + ws (raw WebSocket, no Socket.IO)
- **OBS connection**: obs-websocket-js v5 (WebSocket protocol v5)
- **State**: In-memory `DashboardStateStore` — event-emitter pattern; no database
- **Validation**: Zod (env, request bodies, API contracts)
- **Logging**: pino + pino-pretty (dev) / JSON (production)
- **Security**: helmet (no CORS middleware — same-origin only). Locked to localhost by binding APP_HOST/OBS_WS_HOST = `127.0.0.1` (literal)

### Key Design Decisions

1. **AI Bridge reads Text Sources via `GetInputSettings`** — reads the `text` property of OBS Text (GDI+) sources. There is no obs-websocket API to directly read Python script variables.
2. **Drop rate hysteresis**: 2% trigger → 1.5% recovery, 5s hold (`ALERT_RECOVERY_HOLD_MS`)
3. **Audio VU meters at 60fps**: CSS Variable updates via `requestAnimationFrame`, bypasses React reconciliation entirely
4. **WebSocket subscriptions**: Clients subscribe to channels (`connection`, `scenes`, `audio`, `stream`, `ai.subtitle`, `ai.chat`, `alerts`). Only subscribed events are forwarded.

## Environment Variables

See `backend/.env.example`. Key variables:
- `OBS_WS_URL` — default `ws://127.0.0.1:4455`
- `OBS_WS_PASSWORD` — obs-websocket password
- `OBS_SUBTITLE_SOURCE` — Text Source name for Whisper subtitles
- `OBS_AI_QUESTION_SOURCE`, `OBS_AI_ANSWER_SOURCE`, `OBS_AI_STATUS_SOURCE` — AI chat sources
- `STREAM_POLL_INTERVAL_MS` — stream status poll (default 1000)
- `AI_BRIDGE_POLL_INTERVAL_MS` — AI state poll (default 1000)
- `ALERT_DROP_RATE_THRESHOLD` — trigger % (default 2)
- `ALERT_DROP_RATE_RECOVERY` — recovery % (default 1.5)
- `ALERT_RECOVERY_HOLD_MS` — hold before recovery (default 5000)

## Frontend Architecture

- **Build**: Vite + React 18 + TypeScript
- **Styling**: Tailwind CSS (dark mode, Twitch purple `#9146FF`)
- **State**: Zustand (single store slice per domain)
- **Layout**: Bento Grid (`grid-cols-12`), dark background `#0E0E10`
- **Charts**: Recharts (stream metrics time-series)
- **WS**: Native browser WebSocket in `useObsWebSocket` hook with auto-reconnect

## Development

```bash
# Backend
cd backend
cp .env.example .env  # fill in OBS_WS_PASSWORD
npm install
npm run dev           # tsx watch (hot reload)

# Frontend
cd frontend
npm install
npm run dev           # Vite dev server
```

## Implementation Status

- [x] Python scripts (whisper_subtitle.py, ai_chat_assistant.py)
- [x] Backend infrastructure (env, logger, contracts, types, state store)
- [ ] Backend OBS modules (obs-client, event-subscriber, polling, request-mapper)
- [ ] Backend AI bridge (parser, service)
- [ ] Backend alerts (alert-service)
- [ ] Backend server (create-app, routes, ws-hub)
- [ ] Frontend complete
- [x] Race live-timing (SportSplits) — poller, AI division auto-switch, overlay writer, REST + WS channel, RaceResults Bento panel

<!-- gitnexus:start -->
# GitNexus — Code Intelligence

This project is indexed by GitNexus as **OBS** (2628 symbols, 5062 relationships, 167 execution flows). Use the GitNexus MCP tools to understand code, assess impact, and navigate safely.

> If any GitNexus tool warns the index is stale, run `npx gitnexus analyze` in terminal first.

## Always Do

- **MUST run impact analysis before editing any symbol.** Before modifying a function, class, or method, run `gitnexus_impact({target: "symbolName", direction: "upstream"})` and report the blast radius (direct callers, affected processes, risk level) to the user.
- **MUST run `gitnexus_detect_changes()` before committing** to verify your changes only affect expected symbols and execution flows.
- **MUST warn the user** if impact analysis returns HIGH or CRITICAL risk before proceeding with edits.
- When exploring unfamiliar code, use `gitnexus_query({query: "concept"})` to find execution flows instead of grepping. It returns process-grouped results ranked by relevance.
- When you need full context on a specific symbol — callers, callees, which execution flows it participates in — use `gitnexus_context({name: "symbolName"})`.

## Never Do

- NEVER edit a function, class, or method without first running `gitnexus_impact` on it.
- NEVER ignore HIGH or CRITICAL risk warnings from impact analysis.
- NEVER rename symbols with find-and-replace — use `gitnexus_rename` which understands the call graph.
- NEVER commit changes without running `gitnexus_detect_changes()` to check affected scope.

## Resources

| Resource | Use for |
|----------|---------|
| `gitnexus://repo/OBS/context` | Codebase overview, check index freshness |
| `gitnexus://repo/OBS/clusters` | All functional areas |
| `gitnexus://repo/OBS/processes` | All execution flows |
| `gitnexus://repo/OBS/process/{name}` | Step-by-step execution trace |

## CLI

| Task | Read this skill file |
|------|---------------------|
| Understand architecture / "How does X work?" | `.claude/skills/gitnexus/gitnexus-exploring/SKILL.md` |
| Blast radius / "What breaks if I change X?" | `.claude/skills/gitnexus/gitnexus-impact-analysis/SKILL.md` |
| Trace bugs / "Why is X failing?" | `.claude/skills/gitnexus/gitnexus-debugging/SKILL.md` |
| Rename / extract / split / refactor | `.claude/skills/gitnexus/gitnexus-refactoring/SKILL.md` |
| Tools, resources, schema reference | `.claude/skills/gitnexus/gitnexus-guide/SKILL.md` |
| Index, status, clean, wiki CLI commands | `.claude/skills/gitnexus/gitnexus-cli/SKILL.md` |

<!-- gitnexus:end -->
