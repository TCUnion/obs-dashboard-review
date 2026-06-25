import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type OBSWebSocket from "obs-websocket-js";
import type { ObsClient } from "./obs-client.js";
import type { Env } from "../../config/env.js";
import type { DashboardStateStore } from "../state/dashboard-state-store.js";
import type { RaceLeaderboardState, ServerEvent } from "../../types/state.js";
import { logger } from "../../config/logger.js";

/**
 * Websocket-driven standby ad rotation.
 *
 * The clips live in ONE VLC source ("桌面廠商") whose playlist interleaves every
 * vendor clip with a KeyVisual spacer. VLC advances *and loops* internally (loop ON,
 * playback_behavior always_play), so playback is gap-free and keeps running regardless
 * of scene visibility — which keeps the ended-event clip pointer accurate.
 *
 * This controller does NOT restart the source on each `MediaInputPlaybackEnded` — that
 * was the segment engine's bug (VLC fires ended per item; the engine restarted from
 * item 0 → stuck on clip 1). Instead it:
 *   - counts ended events to track which clip is on air (for logging / UI),
 *   - reshuffles the vendor order at each full-loop boundary,
 *   - freezes via obs-websocket PAUSE on either an operator pause OR the race auto-gate
 *     (race went live → don't burn ads to an empty room), resumes in place on PLAY.
 */

// Single-machine project — absolute media root, same convention as build-prerace.mjs.
const MEDIA_ROOT = "/Users/samkhlin/Desktop/obs＿serveer/素材";
const VENDOR_DIR = join(MEDIA_ROOT, "廠商影片");
const SPACER = join(MEDIA_ROOT, "間隔", "KeyVisual.mp4");
const SCENE = "廠商片";
const SOURCE = "桌面廠商";
const VIDEO_RE = /\.(mp4|mov|m4v|avi|mkv|webm)$/i;
// Durable per-clip play-count log (sponsor proof-of-play). One full natural
// playthrough of a vendor clip = +1; skipped/cut clips don't count.
const COUNTS_FILE = join(MEDIA_ROOT, "..", "obs-config", "sponsor-play-counts.json");

export interface StandbyState {
  enabled: boolean;
  /** Effective freeze = operator pause OR race-gate. */
  paused: boolean;
  manualPaused: boolean;
  raceGated: boolean;
  raceGateEnabled: boolean;
  scene: string;
  source: string;
  index: number;
  total: number;
  loopCount: number;
  nowPlaying: string | null;
  /** Per-clip completed-play counts (sponsor proof-of-play), keyed by file name. */
  playCounts: Record<string, number>;
}

type EndedEvent = { inputName: string };

export class StandbyRotationService {
  private ws: OBSWebSocket;
  private seq: string[] = []; // absolute file paths, in play order (vendor, spacer, vendor, …)
  private index = 0;
  private loopCount = 0;
  private started = false;
  private manualPaused = false;
  private raceGated = false;
  private raceGateEnabled = false;
  private endedHandler: ((d: EndedEvent) => void) | null = null;
  private storeHandler: ((e: ServerEvent) => void) | null = null;
  /** clip file name → completed-play count (durable proof-of-play). */
  private playCounts = new Map<string, number>();

  constructor(
    obsClient: ObsClient,
    private store: DashboardStateStore,
    private env: Env
  ) {
    this.ws = obsClient.ws;
  }

  private shuffle<T>(arr: readonly T[]): T[] {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  /** Fresh shuffled vendor order, each clip followed by the KeyVisual spacer. */
  private buildSequence(): string[] {
    const vendors = readdirSync(VENDOR_DIR).filter((f) => VIDEO_RE.test(f));
    const seq: string[] = [];
    for (const v of this.shuffle(vendors)) {
      seq.push(join(VENDOR_DIR, v));
      seq.push(SPACER);
    }
    return seq;
  }

  /** Push the current sequence into the VLC source and restart it from item 0. */
  private async applySequence(): Promise<void> {
    const playlist = this.seq.map((value) => ({ hidden: false, selected: false, value }));
    await this.ws.call("SetInputSettings", {
      inputName: SOURCE,
      inputSettings: {
        loop: true, // VLC self-advances AND wraps — gap-free
        shuffle: false, // order is baked in (interleave needs fixed positions)
        playback_behavior: "always_play", // keep running when hidden → ended pointer stays accurate
        playlist,
      },
    });
    await this.ws.call("TriggerMediaInputAction", {
      inputName: SOURCE,
      mediaAction: "OBS_WEBSOCKET_MEDIA_INPUT_ACTION_RESTART",
    });
    this.index = 0;
  }

  async start(): Promise<boolean> {
    this.seq = this.buildSequence();
    if (this.seq.length === 0) {
      logger.warn({ dir: VENDOR_DIR }, "StandbyRotation: no vendor clips found; not starting");
      return false;
    }
    await this.applySequence();

    // Restore prior counts and seed any new vendor clip at 0 so the report lists
    // every clip, including ones not yet aired this session.
    this.loadCounts();
    for (const p of this.seq) {
      if (p === SPACER) continue;
      const name = p.split("/").pop() ?? p;
      if (!this.playCounts.has(name)) this.playCounts.set(name, 0);
    }
    this.persistCounts();

    this.endedHandler = (d: EndedEvent) => {
      if (d.inputName === SOURCE) this.onItemEnded();
    };
    this.ws.on("MediaInputPlaybackEnded", this.endedHandler);

    this.raceGateEnabled = this.env.MEDIA_PLAYLIST_RACE_GATE;
    // Seed the gate from whatever leaderboard already exists, so a restart mid-race
    // doesn't flash an ad before the first leaderboard event arrives.
    this.raceGated = this.raceGateEnabled
      ? this._isRaceLive(this.store.getRace().leaderboard)
      : false;
    this.started = true;

    this.storeHandler = (e: ServerEvent) => {
      if (e.type === "race.leaderboard.updated") this._evalRaceGate(e.data);
    };
    this.store.onEvent(this.storeHandler);

    // applySequence started playback; if we booted gated, freeze immediately.
    if (!this._active()) await this._pauseObs();

    logger.info(
      {
        scene: SCENE,
        source: SOURCE,
        vendors: this.seq.length / 2,
        entries: this.seq.length,
        raceGate: this.raceGateEnabled,
        raceGatedAtBoot: this.raceGated,
      },
      "Standby rotation started (websocket-driven, gap-free VLC loop)"
    );
    return true;
  }

  /** VLC already moved to the next item; just track the pointer, reshuffle on wrap. */
  private onItemEnded(): void {
    // The item that just finished is the one at the current pointer (before advance).
    // Count completed vendor plays only — the KeyVisual spacer isn't a sponsor clip.
    const ended = this.seq[this.index];
    if (ended && ended !== SPACER) {
      const name = ended.split("/").pop() ?? ended;
      this.playCounts.set(name, (this.playCounts.get(name) ?? 0) + 1);
      this.persistCounts();
    }
    this.index = (this.index + 1) % this.seq.length;
    if (this.index === 0) {
      this.loopCount++;
      this.seq = this.buildSequence(); // new random order each lap
      this.applySequence().catch((err) =>
        logger.warn({ err: (err as Error).message }, "Standby reshuffle on loop failed")
      );
      logger.info({ loopCount: this.loopCount }, "Standby rotation looped → reshuffled");
    }
  }

  // ── Operator controls ───────────────────────────────────────────────────────

  /** Jump to the next clip now (e.g. operator kills a bad ad mid-air). */
  async skip(): Promise<StandbyState> {
    if (this._active()) {
      await this.ws.call("TriggerMediaInputAction", {
        inputName: SOURCE,
        mediaAction: "OBS_WEBSOCKET_MEDIA_INPUT_ACTION_NEXT",
      });
      // NEXT doesn't fire MediaInputPlaybackEnded — advance the pointer to match.
      this.index = (this.index + 1) % this.seq.length;
    }
    return this.getState();
  }

  async pause(): Promise<StandbyState> {
    await this._apply(() => {
      this.manualPaused = true;
    });
    return this.getState();
  }

  async resume(): Promise<StandbyState> {
    await this._apply(() => {
      this.manualPaused = false;
    });
    return this.getState();
  }

  /** Enable/disable the race auto-gate at runtime. */
  async setRaceGate(enabled: boolean): Promise<StandbyState> {
    await this._apply(() => {
      this.raceGateEnabled = enabled;
      this.raceGated = enabled ? this._isRaceLive(this.store.getRace().leaderboard) : false;
    });
    return this.getState();
  }

  // ── race auto-gate ──────────────────────────────────────────────────────────

  /** Race is "live" when a timing-line crossing landed within the idle window — same
   * threshold the scene-director uses, so gate and director agree on go-live. */
  private _isRaceLive(board: RaceLeaderboardState | null): boolean {
    const latest = board?.activity?.latestSplitAt ?? null;
    if (latest == null) return false;
    return Date.now() - latest < this.env.MEDIA_PLAYLIST_RACE_IDLE_MS;
  }

  private _evalRaceGate(board: RaceLeaderboardState): void {
    if (!this.raceGateEnabled) return;
    const live = this._isRaceLive(board);
    if (live === this.raceGated) return;
    this._apply(() => {
      this.raceGated = live;
    }).catch((err) => logger.warn({ err: (err as Error).message }, "Standby race-gate apply failed"));
    logger.info({ live }, live ? "Standby race-gated (race live → freeze ads)" : "Standby un-gated (race idle → resume ads)");
  }

  // ── internals ───────────────────────────────────────────────────────────────

  private _active(): boolean {
    return this.started && !this.manualPaused && !this.raceGated;
  }

  /** Apply a state mutation, then drive OBS off the active transition:
   * active→inactive freezes (PAUSE), inactive→active resumes in place (PLAY). */
  private async _apply(mut: () => void): Promise<void> {
    const before = this._active();
    mut();
    const after = this._active();
    if (before && !after) await this._pauseObs();
    else if (!before && after) await this._playObs();
  }

  private async _pauseObs(): Promise<void> {
    await this.ws
      .call("TriggerMediaInputAction", {
        inputName: SOURCE,
        mediaAction: "OBS_WEBSOCKET_MEDIA_INPUT_ACTION_PAUSE",
      })
      .catch((err) => logger.debug({ err: (err as Error).message }, "Standby pause action failed"));
  }

  private async _playObs(): Promise<void> {
    await this.ws
      .call("TriggerMediaInputAction", {
        inputName: SOURCE,
        mediaAction: "OBS_WEBSOCKET_MEDIA_INPUT_ACTION_PLAY",
      })
      .catch((err) => logger.debug({ err: (err as Error).message }, "Standby play action failed"));
  }

  private nowPlaying(): string | null {
    const p = this.seq[this.index];
    return p ? (p.split("/").pop() ?? null) : null;
  }

  // ── per-clip proof-of-play counts ────────────────────────────────────────────

  private loadCounts(): void {
    try {
      const obj = JSON.parse(readFileSync(COUNTS_FILE, "utf8")) as Record<string, number>;
      this.playCounts = new Map(Object.entries(obj).filter(([, v]) => typeof v === "number"));
    } catch {
      // no prior log — start fresh
    }
  }

  private persistCounts(): void {
    try {
      const obj = Object.fromEntries(
        [...this.playCounts.entries()].sort((a, b) => b[1] - a[1])
      );
      writeFileSync(COUNTS_FILE, JSON.stringify(obj, null, 2));
    } catch (err) {
      logger.debug({ err: (err as Error).message }, "Standby: persist play counts failed");
    }
  }

  /** Zero every clip's count (e.g. start of a new event/day). */
  resetPlayCounts(): StandbyState {
    for (const k of this.playCounts.keys()) this.playCounts.set(k, 0);
    this.persistCounts();
    return this.getState();
  }

  getState(): StandbyState {
    return {
      enabled: this.started,
      paused: !this._active(),
      manualPaused: this.manualPaused,
      raceGated: this.raceGated,
      raceGateEnabled: this.raceGateEnabled,
      scene: SCENE,
      source: SOURCE,
      index: this.index,
      total: this.seq.length,
      loopCount: this.loopCount,
      nowPlaying: this.nowPlaying(),
      playCounts: Object.fromEntries(
        [...this.playCounts.entries()].sort((a, b) => b[1] - a[1])
      ),
    };
  }

  stop(): void {
    if (this.endedHandler) {
      this.ws.off("MediaInputPlaybackEnded", this.endedHandler);
      this.endedHandler = null;
    }
    this.started = false;
  }
}
