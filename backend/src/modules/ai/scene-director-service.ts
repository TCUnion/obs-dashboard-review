import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { logger } from "../../config/logger.js";
import type { Env } from "../../config/env.js";
import type { ObsClient } from "../obs/obs-client.js";
import type { DashboardStateStore } from "../state/dashboard-state-store.js";
import type {
  RaceLeaderboardState,
  SceneSuggestion,
  ServerEvent,
} from "../../types/state.js";
import type { ObsRequestMapper } from "../obs/obs-request-mapper.js";
import { OllamaClient, type OllamaChatMessage, type OllamaModelMeta } from "./ollama-client.js";
import type { AthleteDb } from "../athletes/athlete-db.js";

interface SceneCatalogEntry {
  name: string;
  description: string;
}

interface RaceSnapshotForTrigger {
  leaderRaceNo: string | null;
  leaderLap: number | null;
  finCount: number;
}

interface Trigger {
  source: "subtitle" | "race";
  description: string;
}

/** Periodic Ollama health-check interval (ms). */
const OLLAMA_HEALTH_INTERVAL_MS = 15_000;

/** In auto-pilot, apply any pick at/above this confidence (vs the stricter
 * approval threshold used in manual mode). */
const AUTOPILOT_CONFIDENCE_FLOOR = 0.5;

/** How long a "this is our own switch" expectation stays valid. The matching
 * scenes.current.changed event normally arrives within milliseconds; if it never
 * does (e.g. the switch failed), the flag must not linger and mis-tag a later
 * operator switch as our own. */
const EXPECTED_SELF_SCENE_TTL_MS = 5_000;

/** After an LLM evaluation fails (e.g. a 45s Ollama timeout), back off at least
 * this long before trying again, so a 1Hz subtitle stream can't chain failing
 * calls back-to-back. */
const LLM_FAILURE_BACKOFF_MS = 15_000;

export class SceneDirectorService {
  private mapper: ObsRequestMapper;
  private ollama: OllamaClient;
  private prevRace: RaceSnapshotForTrigger | null = null;
  private prevSubtitleChangedAt: number | null = null;
  private catalog: SceneCatalogEntry[] = [];
  private busy = false;
  private healthTimer: ReturnType<typeof setInterval> | null = null;
  /** The scene this service last asked OBS to switch to — used to tell our own
   * switches apart from operator manual switches (which trigger override). */
  private expectedSelfScene: string | null = null;
  private expectedSelfSceneAt = 0;
  /** When the last LLM evaluation finished and whether it failed — drives backoff
   * so a failing/slow model isn't re-triggered by every subtitle tick. */
  private lastAttemptAt = 0;
  private lastAttemptFailed = false;
  /** Whether the race was live at the previous leaderboard sample — drives the
   * deterministic "race went live → switch to race scene" transition (gap③). */
  private prevRaceLive = false;
  /** Per-event leader lap at the previous sample, and the event we've already
   * fired the deterministic final-lap switch for — so the sprint/finish cut
   * happens exactly once when the leader enters the last lap. */
  private prevLeaderLapByEvent = new Map<string, number>();
  private finalLapFiredKey: string | null = null;

  constructor(
    private env: Env,
    private store: DashboardStateStore,
    obsClient: ObsClient,
    private athleteDb: AthleteDb
  ) {
    this.mapper = obsClient.mapper;
    this.ollama = new OllamaClient(env.OLLAMA_BASE_URL, env.OLLAMA_MODEL);
  }

  start(): void {
    this.store.setOllamaHealth({
      baseUrl: this.env.OLLAMA_BASE_URL,
      model: this.env.OLLAMA_MODEL,
    });
    this.store.setSceneDirectorEnabled(this.env.SCENE_DIRECTOR_ENABLED);
    this.store.setSceneDirectorAutopilot(this.env.SCENE_DIRECTOR_AUTOPILOT);
    this.loadCatalog();
    // Seed race-live state from any existing leaderboard, so a backend restart
    // mid-race doesn't fire a spurious "went live" switch on the first sample.
    this.prevRaceLive = this._isRaceLive(this.store.getRace().leaderboard);
    this.store.onEvent((event) => {
      this.handleEvent(event).catch((err) =>
        logger.debug({ err: (err as Error).message }, "SceneDirector handleEvent failed")
      );
    });
    // Warm-up Ollama model (loads weights into memory) so the first real
    // trigger doesn't hit a cold-start timeout. Non-fatal on failure.
    if (this.env.SCENE_DIRECTOR_ENABLED) {
      this.warmUp().catch((err) =>
        logger.debug({ err: (err as Error).message }, "Ollama warm-up failed")
      );
    }
    // Periodic Ollama health probe
    this.checkHealth().catch(() => {});
    this.healthTimer = setInterval(() => {
      this.checkHealth().catch(() => {});
    }, OLLAMA_HEALTH_INTERVAL_MS);
    logger.info(
      {
        enabled: this.env.SCENE_DIRECTOR_ENABLED,
        model: this.env.OLLAMA_MODEL,
        threshold: this.env.SCENE_DIRECTOR_CONFIDENCE_THRESHOLD,
      },
      "Scene director service initialized"
    );
  }

  stop(): void {
    if (this.healthTimer) {
      clearInterval(this.healthTimer);
      this.healthTimer = null;
    }
  }

  private async checkHealth(): Promise<void> {
    const t0 = Date.now();
    const ok = await this.ollama.healthCheck();
    const pingMs = Date.now() - t0;
    this.store.setOllamaHealth({
      connected: ok,
      lastCheckAt: Date.now(),
      pingMs: ok ? pingMs : null,
    });
  }

  private async warmUp(): Promise<void> {
    logger.info({ model: this.env.OLLAMA_MODEL }, "Warming up Ollama model");
    const t0 = Date.now();
    await this.ollama.chat(
      [
        { role: "system", content: "回 JSON" },
        { role: "user", content: '{"ping":"pong"}' },
      ],
      { format: "json", numPredict: 16, timeoutMs: 120_000 }
    );
    logger.info({ tookMs: Date.now() - t0 }, "Ollama warm-up complete");
  }

  setEnabled(enabled: boolean): void {
    const prev = this.store.getSceneDirector().enabled;
    this.store.setSceneDirectorEnabled(enabled);
    if (enabled && !prev) {
      this.warmUp().catch((err) =>
        logger.debug({ err: (err as Error).message }, "Ollama warm-up failed")
      );
    }
  }

  setAutopilot(autopilot: boolean): void {
    this.store.setSceneDirectorAutopilot(autopilot);
    logger.info({ autopilot }, "Scene director auto-pilot toggled");
  }

  async approvePending(): Promise<SceneSuggestion | null> {
    const state = this.store.getSceneDirector();
    const pending = state.pending;
    if (!pending) return null;
    try {
      this.markSelfSwitch(pending.sceneName); // our own switch, not a takeover
      await this.mapper.setCurrentScene(pending.sceneName);
    } catch (err) {
      this.clearSelfSwitch(); // switch never landed — don't leave a stale expectation
      const msg = (err as Error).message;
      this.store.setSceneDirectorError(`Switch failed: ${msg}`);
      throw err;
    }
    return this.store.resolveScenePending(true);
  }

  rejectPending(): SceneSuggestion | null {
    return this.store.resolveScenePending(false);
  }

  async listModels(): Promise<OllamaModelMeta[]> {
    return this.ollama.listModels();
  }

  setModel(model: string): void {
    this.ollama.setModel(model);
    this.store.setOllamaHealth({ model });
    logger.info({ model }, "Ollama model switched");
    // Warm up new model (different weights) so first eval is fast
    this.warmUp().catch((err) =>
      logger.debug({ err: (err as Error).message }, "Warm-up after model switch failed")
    );
  }

  async probeNow(): Promise<void> {
    await this.checkHealth();
  }

  /** Manual one-shot evaluation. Bypasses debounce. */
  async evaluateNow(reason?: string): Promise<void> {
    if (this.busy) throw new Error("Scene director busy with another evaluation");
    this.busy = true;
    try {
      await this.evaluate({
        source: "subtitle",
        description: reason ?? "手動觸發評估",
      });
    } finally {
      this.busy = false;
    }
  }

  private loadCatalog(): void {
    const path = this.env.SCENE_CATALOG_PATH;
    if (!path) return;
    try {
      const abs = resolve(process.cwd(), path);
      const raw = readFileSync(abs, "utf8");
      const parsed = JSON.parse(raw) as { scenes?: SceneCatalogEntry[] };
      if (Array.isArray(parsed.scenes)) {
        this.catalog = parsed.scenes.filter(
          (s): s is SceneCatalogEntry =>
            !!s && typeof s.name === "string" && typeof s.description === "string"
        );
        logger.info({ count: this.catalog.length, path }, "Loaded scene catalog");
      }
    } catch (err) {
      logger.debug({ err: (err as Error).message, path }, "Scene catalog not loaded (optional)");
    }
  }

  /** Record that the next scene change should be one we requested. */
  private markSelfSwitch(scene: string): void {
    this.expectedSelfScene = scene;
    this.expectedSelfSceneAt = Date.now();
  }

  private clearSelfSwitch(): void {
    this.expectedSelfScene = null;
    this.expectedSelfSceneAt = 0;
  }

  private async handleEvent(event: ServerEvent): Promise<void> {
    const state = this.store.getSceneDirector();

    // Tell our own scene switches apart from operator manual switches.
    if (event.type === "scenes.current.changed") {
      const sceneName = event.data.sceneName;
      const isFreshSelfSwitch =
        this.expectedSelfScene === sceneName &&
        Date.now() - this.expectedSelfSceneAt < EXPECTED_SELF_SCENE_TTL_MS;
      // Consume the expectation on any scene change (expired or matched) so a stale
      // flag can never mis-tag a future operator switch as our own.
      this.clearSelfSwitch();

      if (!isFreshSelfSwitch && state.enabled && state.autopilot) {
        // Operator took manual control — pause the AI, then auto-resume.
        const until = Date.now() + this.env.SCENE_DIRECTOR_OVERRIDE_HOLD_MS;
        this.store.setManualOverride(until);
        logger.info({ sceneName, resumeInMs: this.env.SCENE_DIRECTOR_OVERRIDE_HOLD_MS },
          "Manual scene override — AI paused");
      }
      return;
    }

    if (!state.enabled) return;

    // Auto-pilot manual-override pause: AI stays hands-off until it expires.
    if (state.manualOverrideUntil && Date.now() < state.manualOverrideUntil) return;

    let trigger: Trigger | null = null;

    if (event.type === "ai.subtitle.updated") {
      const subtitle = event.data;
      // Only trigger on actual text change with substance
      if (
        subtitle.isFresh &&
        subtitle.text.trim().length >= 8 &&
        subtitle.lastChangedAt !== this.prevSubtitleChangedAt
      ) {
        this.prevSubtitleChangedAt = subtitle.lastChangedAt;
        trigger = { source: "subtitle", description: `主播字幕更新: ${subtitle.text.slice(0, 80)}` };
      }
    } else if (event.type === "race.leaderboard.updated") {
      const board = event.data;
      // Always advance the LLM-trigger baseline (prevRace) on every sample.
      const raceTrigger = this.detectRaceTrigger(board);
      // Race just went live (the media race-gate closes here): switch to the race
      // scene deterministically, covering the window between go-live and the first
      // LLM trigger. The race-gate only freezes ads — it never switches the program,
      // so without this the program stays stuck on the frozen ad clip (gap③).
      const live = this._isRaceLive(board);
      const wentLive = live && !this.prevRaceLive;
      this.prevRaceLive = live;
      if (wentLive) {
        await this.handleRaceWentLive(board);
        return;
      }
      // Leader entering the final lap is the sprint/finish-line moment. Cut to the
      // finish scene deterministically — these triggers move too fast for the slow
      // LLM, which busy-drops them. Fires once per event.
      if (await this.maybeHandleFinalLap(board)) return;
      trigger = raceTrigger;
    }

    if (!trigger) return;
    if (this.busy) return;

    const now = Date.now();
    const lastDecisionAt = state.lastDecisionAt ?? 0;
    if (now - lastDecisionAt < this.env.SCENE_DIRECTOR_DEBOUNCE_MS) return;

    // Back off from the last attempt regardless of outcome. A failure (only the
    // success path updates lastDecisionAt) used to leave the debounce open, so every
    // 1Hz subtitle re-fired the slow LLM call. Failures back off longer.
    const attemptGap = this.lastAttemptFailed
      ? LLM_FAILURE_BACKOFF_MS
      : this.env.SCENE_DIRECTOR_DEBOUNCE_MS;
    if (now - this.lastAttemptAt < attemptGap) return;

    this.busy = true;
    try {
      await this.evaluate(trigger);
      this.lastAttemptFailed = false;
    } catch (err) {
      this.lastAttemptFailed = true;
      const msg = (err as Error).message;
      logger.warn({ err: msg }, "Scene director evaluate failed");
      this.store.setSceneDirectorError(msg);
    } finally {
      this.busy = false;
      this.lastAttemptAt = Date.now(); // measure backoff from completion
    }
  }

  private detectRaceTrigger(board: RaceLeaderboardState): Trigger | null {
    const leader = board.rows.find((r) => r.finishStatus !== "DNF" && r.finishStatus !== "DNS");
    const leaderRaceNo = leader?.raceNo ?? null;
    const leaderLap = board.leaderLap;
    const finCount = board.rows.filter((r) => r.finishStatus === "FIN").length;

    const snapshot: RaceSnapshotForTrigger = { leaderRaceNo, leaderLap, finCount };
    const prev = this.prevRace;
    this.prevRace = snapshot;

    if (!prev) return null; // first sample, no transition yet

    if (prev.leaderRaceNo !== leaderRaceNo && leaderRaceNo) {
      return {
        source: "race",
        description: `領先變更: 由 #${prev.leaderRaceNo ?? "?"} 變為 #${leaderRaceNo} (${leader?.name ?? ""})`,
      };
    }
    if (
      typeof prev.leaderLap === "number" &&
      typeof leaderLap === "number" &&
      leaderLap > prev.leaderLap
    ) {
      const total = board.totalLaps;
      const isFinalLap = total != null && leaderLap === total;
      return {
        source: "race",
        description: isFinalLap
          ? `進入最後一圈 (第 ${leaderLap}/${total} 圈)`
          : `進入第 ${leaderLap}${total ? `/${total}` : ""} 圈`,
      };
    }
    if (finCount > prev.finCount) {
      const recentFin = board.rows
        .filter((r) => r.finishStatus === "FIN")
        .slice(0, 3)
        .map((r) => `#${r.raceNo} ${r.name}`)
        .join("、");
      return { source: "race", description: `有選手完賽 (${recentFin})` };
    }
    return null;
  }

  /** Race is "live" when a timing-line crossing landed within the idle window —
   * the same threshold the media race-gate uses, so the gate and the director
   * agree on the moment the race goes live. */
  private _isRaceLive(board: RaceLeaderboardState | null): boolean {
    if (!board) return false;
    const latest = board.activity?.latestSplitAt ?? null;
    if (latest == null) return false;
    return Date.now() - latest < this.env.MEDIA_PLAYLIST_RACE_IDLE_MS;
  }

  /** Deterministic switch to the race scene the instant the race goes live, without
   * waiting for an LLM trigger. Auto-applies under auto-pilot; otherwise leaves a
   * pending suggestion for the operator. No-ops (LLM path stays the safety net) when
   * the configured scene is empty, missing in OBS, or already on screen. */
  private async handleRaceWentLive(board: RaceLeaderboardState): Promise<void> {
    const liveScene = this.env.SCENE_DIRECTOR_RACE_LIVE_SCENE.trim();
    if (!liveScene) return;
    await this.deterministicSwitch(liveScene, {
      confidence: 1,
      reason: "賽事開始，自動切賽事畫面",
      trigger: `賽事轉 live（${board.eventName}）`,
    });
  }

  /**
   * Deterministic final-lap switch (mirrors the go-live transition). When the
   * bound event's leader crosses into the last lap, cut to the finish scene
   * without waiting for the LLM. Fires once per event; re-arms if the event's
   * leader lap resets (sim restart / fresh binding). Returns true if it acted.
   */
  private async maybeHandleFinalLap(board: RaceLeaderboardState): Promise<boolean> {
    const finishScene = this.env.SCENE_DIRECTOR_FINISH_SCENE.trim();
    const total = board.totalLaps;
    const lap = board.leaderLap;
    if (!finishScene || total == null || total < 2 || lap == null) return false;

    const key = `${board.raceId}:${board.eventId}`;
    const prevLap = this.prevLeaderLapByEvent.get(key) ?? 0;
    this.prevLeaderLapByEvent.set(key, lap);
    // Leader lap went backwards → the event was re-seeded; allow a fresh fire.
    if (lap < prevLap && this.finalLapFiredKey === key) this.finalLapFiredKey = null;

    // The final lap begins once the leader has completed totalLaps-1 laps.
    const finalLapStart = total - 1;
    const enteredFinalLap = prevLap < finalLapStart && lap >= finalLapStart;
    if (!enteredFinalLap || this.finalLapFiredKey === key) return false;
    this.finalLapFiredKey = key;

    return this.deterministicSwitch(finishScene, {
      confidence: 1,
      reason: "領先進入最後一圈，切終點衝刺",
      trigger: `最後一圈 ${lap}/${total}（${board.eventName}）`,
    });
  }

  /**
   * Switch the program to `scene` without consulting the LLM — for the moments
   * the deterministic triggers own (race went live, final lap). Auto-applies
   * under auto-pilot; otherwise leaves a pending suggestion. No-ops (and returns
   * false) when the scene is missing in OBS, already on screen, or the switch
   * fails. The LLM path stays the safety net for everything else.
   */
  private async deterministicSwitch(
    scene: string,
    meta: { confidence: number; reason: string; trigger: string }
  ): Promise<boolean> {
    let sceneList;
    try {
      sceneList = await this.mapper.getSceneList();
    } catch (err) {
      logger.debug({ err: (err as Error).message, scene }, "Deterministic switch: scene list unavailable");
      return false;
    }
    const { scenes, currentScene } = sceneList;
    if (!scenes.find((s) => s.sceneName === scene)) {
      logger.warn({ scene, trigger: meta.trigger }, "Deterministic switch target not in OBS; skipping");
      return false;
    }
    if (currentScene?.sceneName === scene) return false; // already on screen

    const autopilot = this.store.getSceneDirector().autopilot;
    const suggestion: SceneSuggestion = {
      sceneName: scene,
      confidence: meta.confidence,
      reason: meta.reason,
      trigger: meta.trigger,
      createdAt: Date.now(),
      autoApplied: autopilot,
      approvedAt: null,
      fromSceneName: currentScene?.sceneName ?? null,
    };

    if (autopilot) {
      try {
        this.markSelfSwitch(scene); // our own switch, not an operator takeover
        await this.mapper.setCurrentScene(scene);
        logger.info(
          { scene, from: suggestion.fromSceneName, trigger: meta.trigger },
          "Deterministic scene switch"
        );
      } catch (err) {
        this.clearSelfSwitch();
        this.store.setSceneDirectorError(`Deterministic switch failed: ${(err as Error).message}`);
        return false;
      }
    } else {
      logger.info({ scene, trigger: meta.trigger }, "Deterministic scene suggested (manual approve)");
    }

    this.store.setScenePending(suggestion);
    return true;
  }

  private async evaluate(trigger: Trigger): Promise<void> {
    const { scenes, currentScene } = await this.mapper.getSceneList();
    if (scenes.length === 0) return;

    const subtitle = this.store.getAiSubtitle();
    const race = this.store.getRace();
    const board = race.leaderboard;

    // Prompt-eval time scales with token count and the box is CPU-bound (OBS
    // browser-source decode contention), so keep the catalog hint terse — the
    // first clause carries the intent. Timing-critical cuts are deterministic
    // now (go-live / final lap); the LLM only needs the gist to pick nuance.
    const sceneListText = scenes
      .map((s) => {
        const cat = this.catalog.find((c) => c.name === s.sceneName);
        if (!cat) return `- ${s.sceneName}`;
        const hint = cat.description.split(/[，,]/)[0].slice(0, 24);
        return `- ${s.sceneName}：${hint}`;
      })
      .join("\n");

    const leader = board?.rows.find((r) => r.finishStatus !== "DNF" && r.finishStatus !== "DNS");
    const raceContext = board
      ? [
          `事件: ${board.eventName}`,
          leader
            ? `領先: #${leader.raceNo} ${leader.name}${leader.team ? ` (${leader.team})` : ""}`
            : "領先: -",
          `進度: 第 ${board.leaderLap ?? "?"}${board.totalLaps ? `/${board.totalLaps}` : ""} 圈`,
          `完賽人數: ${board.rows.filter((r) => r.finishStatus === "FIN").length}`,
        ].join("\n")
      : "(無賽事資料)";

    const subtitleSnippet = subtitle?.isFresh ? subtitle.text.slice(0, 100) : "(無近期字幕)";

    // Enrich with the leader's cross-race history (optional — DB may be off).
    let athleteBg = "(無)";
    if (this.athleteDb.enabled && leader?.name) {
      try {
        const hist = await this.athleteDb.mixed({ name: leader.name, recent: 2, best: 2 });
        if (hist.length > 0) {
          athleteBg = hist
            .map((h) => {
              const place =
                h.categoryRank != null
                  ? `${h.category ?? ""}第${h.categoryRank}名`
                  : h.rank != null
                    ? `總第${h.rank}名`
                    : h.status ?? "";
              const tag = h.highlight ? "[生涯最佳] " : "";
              return `${tag}${(h.eventAt ?? "").slice(0, 10)} ${h.title ?? ""} ${place}`.trim();
            })
            .join("; ")
            .slice(0, 120);
        }
      } catch {
        // history is best-effort context, never block a decision on it
      }
    }

    const systemPrompt =
      `你是 OBS 自行車賽直播導播。根據當前賽事狀態與主播語音，從場景清單選最適合的場景。\n` +
      `規則:\n` +
      `1. 必須從場景清單挑一個現有場景名 (完全一致)\n` +
      `2. confidence 校準 (務必拉開差距, 勿一律給 0.5):\n` +
      `   - 0.9~1.0: 觸發事件明確對應某場景 (例: 比賽進行→實況主畫面; 休息空檔→廠商片; 技術中斷→背板)\n` +
      `   - 0.6~0.8: 合理但有其他可能\n` +
      `   - 0.3~0.5: 不確定或當前場景已是最佳\n` +
      `3. 若當前場景就是最佳選擇, 回傳當前場景並給 0.3~0.5\n` +
      `4. reason 用繁體中文, 30 字內\n` +
      `5. 僅回 JSON, 無其他文字\n` +
      `範例: 觸發「比賽進行中車手衝刺」→ {"scene":"實況主畫面","confidence":0.95,"reason":"賽事動態進行中"}`;

    const userPrompt = `當前場景: ${currentScene?.sceneName ?? "(未知)"}

場景清單:
${sceneListText}

觸發事件: ${trigger.description}

賽事狀態:
${raceContext}

主播字幕: ${subtitleSnippet}

領先選手背景: ${athleteBg}

回 JSON: {"scene": "場景名", "confidence": 0~1, "reason": "理由"}`;

    const messages: OllamaChatMessage[] = [
      { role: "system", content: systemPrompt },
      { role: "user", content: userPrompt },
    ];

    const evalStart = Date.now();
    const result = await this.ollama.chat(messages, {
      format: "json",
      temperature: 0.2,
      // JSON 回覆很短（scene/confidence/reason），80 token 是合理上限。注意：本機延遲
      // 瓶頸是 prompt 處理 + Intel CPU 競爭（OBS 多 browser source 解碼），非 output 長度，
      // 故此值對總延遲影響有限；計時關鍵切換靠確定性 trigger（go-live/完賽），LLM 當慢速 nuance。
      numPredict: 80,
      // Pin the context window. The model arch allows 32k; if a future re-pull
      // ships a large default num_ctx, prompt-eval compute (CPU-bound here) would
      // balloon. 2048 fits this prompt with headroom and caps the cost.
      numCtx: 2048,
      timeoutMs: this.env.SCENE_DIRECTOR_TIMEOUT_MS,
    });
    this.store.setOllamaHealth({
      connected: true,
      lastCheckAt: Date.now(),
      lastEvaluationMs: Date.now() - evalStart,
    });

    let parsed: { scene?: unknown; confidence?: unknown; reason?: unknown };
    try {
      parsed = JSON.parse(result.content);
    } catch {
      logger.warn({ raw: result.content.slice(0, 200) }, "LLM returned invalid JSON");
      this.store.setSceneDirectorError("LLM returned non-JSON output");
      return;
    }

    const scene = typeof parsed.scene === "string" ? parsed.scene.trim() : "";
    const confidence =
      typeof parsed.confidence === "number" ? Math.max(0, Math.min(1, parsed.confidence)) : 0;
    const reason = typeof parsed.reason === "string" ? parsed.reason.slice(0, 80) : "";

    if (!scene || !scenes.find((s) => s.sceneName === scene)) {
      logger.warn({ scene, available: scenes.map((s) => s.sceneName) }, "LLM picked unknown scene");
      this.store.setSceneDirectorError(`Unknown scene: ${scene}`);
      return;
    }

    // Skip switching if model picked the current scene
    const isSame = scene === currentScene?.sceneName;
    // Auto-pilot applies its own picks at a lower floor (no approval step);
    // manual mode only auto-switches above the stricter approval threshold.
    const autopilot = this.store.getSceneDirector().autopilot;
    const floor = autopilot
      ? AUTOPILOT_CONFIDENCE_FLOOR
      : this.env.SCENE_DIRECTOR_CONFIDENCE_THRESHOLD;
    const shouldAutoSwitch = !isSame && confidence >= floor;

    const suggestion: SceneSuggestion = {
      sceneName: scene,
      confidence,
      reason,
      trigger: trigger.description,
      createdAt: Date.now(),
      autoApplied: shouldAutoSwitch,
      approvedAt: null,
      fromSceneName: currentScene?.sceneName ?? null,
    };

    if (shouldAutoSwitch) {
      try {
        this.markSelfSwitch(scene); // mark as our own switch (not a takeover)
        await this.mapper.setCurrentScene(scene);
        logger.info(
          { scene, confidence, reason, trigger: trigger.description, autopilot, durationMs: result.totalDurationMs },
          "Scene auto-switched"
        );
      } catch (err) {
        this.clearSelfSwitch(); // switch never landed — don't leave a stale expectation
        const msg = (err as Error).message;
        this.store.setSceneDirectorError(`Auto switch failed: ${msg}`);
        return;
      }
    } else {
      logger.info(
        { scene, confidence, reason, trigger: trigger.description, durationMs: result.totalDurationMs },
        "Scene suggested (low confidence or same scene)"
      );
    }

    this.store.setScenePending(suggestion);
  }
}
