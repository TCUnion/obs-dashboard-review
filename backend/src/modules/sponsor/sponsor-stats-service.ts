import { logger } from "../../config/logger.js";
import type { DashboardStateStore } from "../state/dashboard-state-store.js";

export interface SponsorStats {
  /** Scene names counted as sponsor airtime. */
  sceneNames: string[];
  /** Total ms the sponsor scene has been the live program this session. */
  totalMs: number;
  /** How many distinct times the sponsor scene went live. */
  airings: number;
  /** Whether a sponsor scene is on program right now. */
  currentlyAiring: boolean;
  /** Wall-clock the current airing started (null if not airing). */
  airingSince: number | null;
  /** Wall-clock the last airing started. */
  lastAiredAt: number | null;
  /** When tracking started (session start / last reset). */
  since: number;
}

/**
 * Sponsor proof-of-play. Tracks how long and how often the sponsor scene
 * ("廠商片") is the live program, driven by scenes.current.changed. Scene-level
 * only — obs-websocket does not expose the VLC source's current file, so we
 * cannot attribute airtime to individual clips. In-memory, resets on restart.
 */
export class SponsorStatsService {
  private sceneNames: Set<string>;
  private totalMs = 0;
  private airings = 0;
  private airingSince: number | null = null;
  private lastAiredAt: number | null = null;
  private since = Date.now();

  constructor(
    private store: DashboardStateStore,
    sceneNames: string[]
  ) {
    this.sceneNames = new Set(sceneNames.filter((s) => s.trim().length > 0));
  }

  start(): void {
    // Seed from whatever scene is current at startup.
    const current = this.store.getCurrentScene()?.sceneName ?? null;
    if (current && this.sceneNames.has(current)) this.beginAiring(Date.now());

    this.store.onEvent((event) => {
      if (event.type !== "scenes.current.changed") return;
      const isSponsor = this.sceneNames.has(event.data.sceneName);
      const now = Date.now();
      if (isSponsor && this.airingSince == null) {
        this.beginAiring(now);
      } else if (!isSponsor && this.airingSince != null) {
        this.endAiring(now);
      }
    });
    logger.info({ scenes: [...this.sceneNames] }, "Sponsor stats tracking started");
  }

  private beginAiring(now: number): void {
    this.airingSince = now;
    this.lastAiredAt = now;
    this.airings += 1;
  }

  private endAiring(now: number): void {
    if (this.airingSince != null) {
      this.totalMs += now - this.airingSince;
      this.airingSince = null;
    }
  }

  get(): SponsorStats {
    const now = Date.now();
    // Include the in-progress airing so the number is live.
    const liveTotal = this.totalMs + (this.airingSince != null ? now - this.airingSince : 0);
    return {
      sceneNames: [...this.sceneNames],
      totalMs: liveTotal,
      airings: this.airings,
      currentlyAiring: this.airingSince != null,
      airingSince: this.airingSince,
      lastAiredAt: this.lastAiredAt,
      since: this.since,
    };
  }

  reset(): void {
    const wasAiring = this.airingSince != null;
    this.totalMs = 0;
    this.airings = wasAiring ? 1 : 0;
    this.airingSince = wasAiring ? Date.now() : null;
    this.lastAiredAt = this.airingSince;
    this.since = Date.now();
  }
}
