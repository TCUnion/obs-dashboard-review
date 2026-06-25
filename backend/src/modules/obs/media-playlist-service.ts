import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { resolve, dirname } from "node:path";
import type { Env } from "../../config/env.js";
import { logger } from "../../config/logger.js";
import type { ObsClient } from "./obs-client.js";
import type { DashboardStateStore } from "../state/dashboard-state-store.js";
import { MediaPlaylistSchema, type MediaPlaylist, type MediaSegment } from "../../contracts/media-playlist.js";
import type {
  MediaPlaylistSegmentInfo,
  MediaPlaylistState,
  RaceLeaderboardState,
  ServerEvent,
} from "../../types/state.js";

/**
 * Multi-clip media sequencer with per-clip interstitials, operator controls and a
 * race auto-gate.
 *
 * Plays: segment[0] content → segment[0] interstitial → segment[1] content → … →
 * (loop) back to segment[0]. The interstitial can be a video (advance when it ends)
 * or a static backdrop scene (advance after holdMs). Driven by obs-websocket
 * `MediaInputPlaybackEnded`, so every content/interstitial media source must have
 * looping DISABLED in OBS or the end event never fires.
 *
 * Playback runs only while ACTIVE = started && !paused && !raceGated && !finished:
 *  - paused:    operator hit pause on the dashboard
 *  - raceGated: race auto-gate is on and the bound event is live (recent crossings)
 *  - finished:  loop:false sequencer reached the last segment
 * When it transitions inactive→active it re-asserts the current segment (switches
 * back to its scene and replays the clip from the start), so a manual resume, a
 * race gap, or an OBS reconnect all resume on the current clip — never jumping
 * back to segment[0]. State is mirrored into the store and broadcast on the
 * `media` WS channel on every change.
 */
export class MediaPlaylistService {
  private playlist: MediaPlaylist | null = null;
  private playbackHandler: ((data: { inputName: string }) => void) | null = null;
  private identifiedHandler: (() => void) | null = null;
  private storeHandler: ((e: ServerEvent) => void) | null = null;
  private holdTimer: ReturnType<typeof setTimeout> | null = null;
  private index = 0;
  private phase: "content" | "interstitial" = "content";
  private started = false;
  private paused = false;
  private raceGated = false;
  private raceGateEnabled = false;
  private finished = false;
  /** Where the playlist JSON lives — MEDIA_PLAYLIST_PATH or a default under obs-config. */
  private readonly configPath: string;

  constructor(
    private env: Env,
    private obsClient: ObsClient,
    private store: DashboardStateStore
  ) {
    this.configPath =
      env.MEDIA_PLAYLIST_PATH.trim() || resolve(process.cwd(), "../obs-config/media-playlist.json");
  }

  /**
   * Load + validate the playlist file and begin sequencing. Returns false when no
   * (valid) playlist is configured, so the caller can fall back to MediaSequencer.
   */
  /**
   * Attach OBS/store handlers and load the configured playlist (if any). The engine
   * stays attached even with no playlist so it can be enabled later from the editor;
   * it just idles (active=false) until a config is saved. Returns whether a valid
   * playlist is configured (callers fall back to MediaSequencer when false).
   */
  start(): boolean {
    this._attach();
    this.started = true;
    this.raceGateEnabled = this.env.MEDIA_PLAYLIST_RACE_GATE;
    const ok = this._load();

    // Seed the gate from whatever leaderboard already exists, so we don't briefly
    // play ads over a race that was already live before the playlist started.
    if (ok && this.raceGateEnabled) {
      this.raceGated = this._isRaceLive(this.store.getRace().leaderboard);
    }

    if (this.obsClient.isConnected() && this._active()) void this._resync();
    this._publish();

    logger.info(
      { configPath: this.configPath, configured: ok, raceGate: this.raceGateEnabled },
      ok ? "Media playlist started" : "Media playlist idle (no config yet)"
    );
    return ok;
  }

  stop(): void {
    this._detach();
    this._clearHold();
    this.started = false;
    this._publish();
  }

  private _attach(): void {
    if (this.playbackHandler) return; // already attached
    this.playbackHandler = (data) => {
      this._onEnded(data.inputName).catch((err) =>
        logger.error({ err: err?.message }, "Media playlist ended-handler failed")
      );
    };
    this.obsClient.ws.on("MediaInputPlaybackEnded", this.playbackHandler);

    // Re-assert the current clip whenever OBS (re)connects. The index is preserved
    // across reconnects, so a mid-playlist reconnect resumes the current segment
    // instead of jumping back to the first clip.
    this.identifiedHandler = () => {
      if (this._active()) void this._resync();
    };
    this.obsClient.ws.on("Identified", this.identifiedHandler);

    // Race auto-gate: only run the playlist during race gaps. Evaluated off the
    // leaderboard's latest-split recency (see _isRaceLive).
    this.storeHandler = (e) => {
      if (e.type === "race.leaderboard.updated") this._evalRaceGate(e.data);
    };
    this.store.onEvent(this.storeHandler);
  }

  private _detach(): void {
    if (this.playbackHandler) {
      this.obsClient.ws.off("MediaInputPlaybackEnded", this.playbackHandler);
      this.playbackHandler = null;
    }
    if (this.identifiedHandler) {
      this.obsClient.ws.off("Identified", this.identifiedHandler);
      this.identifiedHandler = null;
    }
    if (this.storeHandler) {
      this.store.offEvent(this.storeHandler);
      this.storeHandler = null;
    }
  }

  /** Current loaded playlist (raw config for the editor), or null when unconfigured. */
  getConfig(): MediaPlaylist | null {
    return this.playlist;
  }

  /** Persist a new playlist to disk and reload the engine from segment 0. */
  async saveConfig(playlist: MediaPlaylist): Promise<MediaPlaylistState> {
    mkdirSync(dirname(this.configPath), { recursive: true });
    writeFileSync(this.configPath, JSON.stringify(playlist, null, 2), "utf8");
    logger.info(
      { configPath: this.configPath, segments: playlist.segments.length, loop: playlist.loop },
      "Media playlist saved"
    );
    if (!this.started) {
      this.start();
      return this._state();
    }
    return this._reload();
  }

  /** Reload the playlist file and restart playback from the first segment. */
  private _reload(): MediaPlaylistState {
    this._clearHold();
    const ok = this._load();
    this.index = 0;
    this.phase = "content";
    this.finished = false;
    this.paused = false;
    this.raceGated = ok && this.raceGateEnabled
      ? this._isRaceLive(this.store.getRace().leaderboard)
      : false;
    if (this.obsClient.isConnected() && this._active()) void this._playContent(0);
    else this._publish();
    return this._state();
  }

  /**
   * Enumerate OBS scenes and their media (ffmpeg/vlc) sources with looping flags,
   * so the editor can offer dropdowns and warn about loop-on sources (which never
   * emit MediaInputPlaybackEnded and would stall the sequencer).
   */
  async listObsSources(): Promise<{
    scenes: string[];
    sources: Array<{ name: string; kind: string; looping: boolean; scenes: string[] }>;
  }> {
    const ws = this.obsClient.ws;
    const sceneRes = (await ws.call("GetSceneList")) as unknown as {
      scenes: Array<{ sceneName: string }>;
    };
    const sceneNames = sceneRes.scenes.map((s) => s.sceneName);
    const inputRes = (await ws.call("GetInputList")) as unknown as {
      inputs: Array<{ inputName: string; inputKind: string }>;
    };
    const media = inputRes.inputs.filter((i) => /ffmpeg_source|vlc_source/.test(i.inputKind));

    const byName = new Map<string, { name: string; kind: string; looping: boolean; scenes: string[] }>();
    for (const m of media) {
      let looping = false;
      try {
        const settings = await this.obsClient.mapper.getInputSettings(m.inputName);
        looping = m.inputKind === "vlc_source" ? !!settings.loop : !!settings.looping;
      } catch {
        // best-effort; leave looping=false if settings unreadable
      }
      byName.set(m.inputName, { name: m.inputName, kind: m.inputKind, looping, scenes: [] });
    }
    for (const sn of sceneNames) {
      try {
        const items = await this.obsClient.mapper.getSceneItemList(sn);
        for (const it of items) byName.get(it.sourceName)?.scenes.push(sn);
      } catch {
        // group/nested scene without items — skip
      }
    }
    return { scenes: sceneNames, sources: [...byName.values()] };
  }

  // ── Operator controls (dashboard) ──────────────────────────────────────────

  getState(): MediaPlaylistState {
    return this._state();
  }

  /** Pause the sequencer and freeze the on-screen clip. */
  async pause(): Promise<MediaPlaylistState> {
    return this._apply(() => {
      this.paused = true;
    });
  }

  /** Resume — replays the current segment's clip from the start. */
  async resume(): Promise<MediaPlaylistState> {
    return this._apply(() => {
      this.paused = false;
    });
  }

  /** Skip the current clip and advance to the next segment immediately. */
  async skip(): Promise<MediaPlaylistState> {
    if (this._active()) {
      this._clearHold();
      await this._advance();
    } else {
      this._publish();
    }
    return this._state();
  }

  /** Jump back to the first segment (clears the loop:false finished state). */
  async restart(): Promise<MediaPlaylistState> {
    this.finished = false;
    this.index = 0;
    this.phase = "content";
    if (this._active()) await this._playContent(0);
    else this._publish();
    return this._state();
  }

  /** Enable/disable the race auto-gate at runtime. */
  async setRaceGate(enabled: boolean): Promise<MediaPlaylistState> {
    return this._apply(() => {
      this.raceGateEnabled = enabled;
      this.raceGated = enabled ? this._isRaceLive(this.store.getRace().leaderboard) : false;
    });
  }

  // ── internals ──────────────────────────────────────────────────────────────

  private _active(): boolean {
    return this.started && !!this.playlist && !this.paused && !this.raceGated && !this.finished;
  }

  /**
   * Apply a state mutation, then drive the OBS side off the active-gate transition:
   * active→inactive suspends (freeze in place), inactive→active resumes (re-assert
   * the current clip). Always publishes the resulting state.
   */
  private async _apply(mut: () => void): Promise<MediaPlaylistState> {
    const before = this._active();
    mut();
    const after = this._active();
    if (before && !after) this._suspend();
    else if (!before && after) await this._resync();
    this._publish();
    return this._state();
  }

  private _load(): boolean {
    const path = this.configPath;
    try {
      const raw = JSON.parse(readFileSync(path, "utf8"));
      const parsed = MediaPlaylistSchema.safeParse(raw);
      if (!parsed.success) {
        logger.error({ path, issues: parsed.error.issues }, "Invalid media playlist; ignoring");
        return false;
      }
      this.playlist = parsed.data;
      return true;
    } catch {
      // No file yet (or unreadable) — engine idles until a config is saved.
      this.playlist = null;
      return false;
    }
  }

  /** Stop advancing and freeze the on-screen clip (best-effort). */
  private _suspend(): void {
    this._clearHold();
    const src = this._currentMediaSource();
    if (src) this._pause(src).catch(() => {});
  }

  /** Re-assert the current segment: switch to its scene and replay its content clip. */
  private async _resync(): Promise<void> {
    await this._playContent(this.index).catch((err) =>
      logger.error({ err: err?.message }, "Media playlist resync failed")
    );
  }

  private async _playContent(i: number): Promise<void> {
    this._clearHold();
    this.index = i;
    this.phase = "content";
    const seg = this.playlist!.segments[i];
    logger.info({ index: i, name: seg.name ?? seg.scene }, "Playlist: content clip");
    await this._switchScene(seg.scene);
    await this._restart(seg.source);
    this._publish();
  }

  private async _onEnded(inputName: string): Promise<void> {
    if (!this._active() || !this.playlist) return;
    const seg = this.playlist.segments[this.index];

    // Content clip finished → roll its interstitial (or advance if none).
    if (this.phase === "content" && inputName === seg.source) {
      const inter = seg.interstitial;
      if (!inter) {
        await this._advance();
        return;
      }
      this.phase = "interstitial";
      logger.info({ index: this.index, type: inter.type, scene: inter.scene }, "Playlist: interstitial");
      await this._switchScene(inter.scene);
      if (inter.type === "video") {
        await this._restart(inter.source); // advance happens when this source ends
      } else {
        this._clearHold();
        this.holdTimer = setTimeout(() => {
          this.holdTimer = null;
          this._advance().catch((err) =>
            logger.error({ err: err?.message }, "Playlist advance after image hold failed")
          );
        }, inter.holdMs);
      }
      this._publish();
      return;
    }

    // Video interstitial finished → next content clip.
    if (this.phase === "interstitial") {
      const inter = seg.interstitial;
      if (inter && inter.type === "video" && inputName === inter.source) {
        await this._advance();
      }
    }
  }

  private async _advance(): Promise<void> {
    const next = this.index + 1;
    if (next >= this.playlist!.segments.length) {
      if (!this.playlist!.loop) {
        this.finished = true;
        logger.info("Media playlist finished (loop disabled)");
        this._publish();
        return;
      }
      await this._playContent(0);
      return;
    }
    await this._playContent(next);
  }

  /** The OBS media source currently on screen (null for an image interstitial). */
  private _currentMediaSource(): string | null {
    if (!this.playlist) return null;
    const seg = this.playlist.segments[this.index];
    if (!seg) return null;
    if (this.phase === "content") return seg.source;
    const inter = seg.interstitial;
    return inter && inter.type === "video" ? inter.source : null;
  }

  /** Race is "live" when a timing-line crossing landed within the idle window. */
  private _isRaceLive(board: RaceLeaderboardState | null): boolean {
    if (!board) return false;
    const latest = board.activity?.latestSplitAt ?? null;
    if (latest == null) return false;
    return Date.now() - latest < this.env.MEDIA_PLAYLIST_RACE_IDLE_MS;
  }

  private _evalRaceGate(board: RaceLeaderboardState): void {
    if (!this.raceGateEnabled) return;
    const live = this._isRaceLive(board);
    if (live === this.raceGated) return;
    void this._apply(() => {
      this.raceGated = live;
    });
  }

  private async _switchScene(sceneName: string): Promise<void> {
    await this.obsClient.ws.call("SetCurrentProgramScene", { sceneName });
  }

  private async _restart(inputName: string): Promise<void> {
    await this.obsClient.ws.call("TriggerMediaInputAction", {
      inputName,
      mediaAction: "OBS_WEBSOCKET_MEDIA_INPUT_ACTION_RESTART",
    });
  }

  private async _pause(inputName: string): Promise<void> {
    await this.obsClient.ws.call("TriggerMediaInputAction", {
      inputName,
      mediaAction: "OBS_WEBSOCKET_MEDIA_INPUT_ACTION_PAUSE",
    });
  }

  private _clearHold(): void {
    if (this.holdTimer) {
      clearTimeout(this.holdTimer);
      this.holdTimer = null;
    }
  }

  private _segInfo(s: MediaSegment, i: number): MediaPlaylistSegmentInfo {
    return {
      index: i,
      name: s.name ?? null,
      scene: s.scene,
      source: s.source,
      hasInterstitial: !!s.interstitial,
      interstitialType: s.interstitial?.type ?? null,
      interstitialScene: s.interstitial?.scene ?? null,
    };
  }

  private _state(): MediaPlaylistState {
    const segs = this.playlist?.segments ?? [];
    return {
      configured: !!this.playlist,
      started: this.started,
      active: this._active(),
      paused: this.paused,
      raceGated: this.raceGated,
      raceGateEnabled: this.raceGateEnabled,
      finished: this.finished,
      loop: this.playlist?.loop ?? false,
      index: this.index,
      phase: this.phase,
      segmentCount: segs.length,
      current: this.playlist && segs[this.index] ? this._segInfo(segs[this.index], this.index) : null,
      segments: segs.map((s, i) => this._segInfo(s, i)),
      updatedAt: Date.now(),
    };
  }

  private _publish(): void {
    this.store.setMediaPlaylist(this._state());
  }
}
