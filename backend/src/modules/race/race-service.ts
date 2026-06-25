import { logger } from "../../config/logger.js";
import type { Env } from "../../config/env.js";
import type { DashboardStateStore } from "../state/dashboard-state-store.js";
import type { ObsClient } from "../obs/obs-client.js";
import type { AlertService } from "../alerts/alert-service.js";
import { AssBridge } from "../obs/ass-bridge.js";
import { RaceOverlayWriter } from "./race-overlay-writer.js";
import { CrossingDetector } from "./race-crossings.js";
import {
  SportSplitsClient,
  type SsEvent,
  type SsIndividualResult,
  type SsResultSplit,
} from "./sportsplits-client.js";
import { parseTimeToSeconds, formatGap } from "./simulation/sim-engine.js";
import { SimulationService } from "./simulation/sim-service.js";
import type {
  RaceBindingState,
  RaceEventMeta,
  RaceLeaderRow,
  RaceLeaderboardState,
  RaceMeta,
  RaceSimulationState,
} from "../../types/state.js";

/** Minimum gap between manual binding change and next auto-switch (ms). */
const MANUAL_OVERRIDE_WINDOW_MS = 2 * 60_000;
/** How often to refresh race/event metadata (separately from leaderboard). */
const META_REFRESH_MS = 5 * 60_000;

type AggregatedResult = SsIndividualResult & { _eventId: number };

interface EventActivitySample {
  lastTotalRows: number;
  lastFreshestSplitAt: number | null;
  lastChangeAt: number;
}

export class RaceService {
  private client: SportSplitsClient;
  private overlay: RaceOverlayWriter;
  private ass: AssBridge;
  private simulation: SimulationService;
  private crossings = new CrossingDetector();
  /** Event the crossing detector is currently seeded for — reset on change. */
  private crossingEventKey: string | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private metaTimer: ReturnType<typeof setInterval> | null = null;
  private overlayTimer: ReturnType<typeof setInterval> | null = null;
  private lastOverlayFetchedAt = 0;
  /** Per-event activity samples (keyed by `${raceId}:${eventId}`) for auto-switcher. */
  private activity = new Map<string, EventActivitySample>();
  /** Per-event planned total laps, derived from /splits max(lap_no). */
  private totalLapsByEvent = new Map<string, number>();
  private inFlight = false;

  constructor(
    private env: Env,
    private store: DashboardStateStore,
    obsClient: ObsClient,
    alertService: AlertService
  ) {
    this.client = new SportSplitsClient({
      apiKey: env.SPORTSPLITS_API_KEY,
      baseUrl: env.SPORTSPLITS_BASE_URL,
    });
    this.overlay = new RaceOverlayWriter(env, obsClient.mapper);
    this.ass = new AssBridge(obsClient);
    this.simulation = new SimulationService(store, this.client, alertService, this.overlay);
  }

  /**
   * Manually push a raw message to Advanced Scene Switcher. Bypasses the
   * dedupe so a repeated test message always fires. Returns the string sent.
   */
  async sendAssMessage(message: string): Promise<string> {
    this.ass.reset();
    await this.ass.sendMessage(message);
    return message;
  }

  async updateSimulation(patch: {
    enabled?: boolean;
    speedMultiplier?: number;
    restart?: boolean;
    raceId?: string;
  }): Promise<RaceSimulationState> {
    return this.simulation.update(patch);
  }

  async start(): Promise<void> {
    if (!this.env.SPORTSPLITS_API_KEY) {
      logger.warn("SPORTSPLITS_API_KEY not set — race service disabled");
      return;
    }

    // Seed binding from env default
    const defaultRaceId = this.env.SPORTSPLITS_DEFAULT_RACE_ID || null;
    this.store.setRaceBinding({
      raceId: defaultRaceId,
      eventId: null,
      autoSwitch: this.env.RACE_AUTO_SWITCH_DEFAULT,
      manualOverrideAt: null,
    });

    await this.refreshMeta().catch((err) =>
      logger.warn({ err: (err as Error).message }, "Initial race meta refresh failed")
    );

    this.metaTimer = setInterval(() => {
      this.refreshMeta().catch((err) =>
        logger.debug({ err: (err as Error).message }, "Race meta refresh failed")
      );
    }, META_REFRESH_MS);

    this.timer = setInterval(() => {
      this.tick().catch((err) =>
        logger.debug({ err: (err as Error).message }, "Race tick failed")
      );
    }, this.env.RACE_POLL_INTERVAL_MS);

    // 1Hz local re-push of cached leaderboard to OBS so text sources refresh
    // every second even when no new SportSplits data arrived. Sim path skips
    // this — sim-service drives overlay at its own 4Hz tick.
    this.overlayTimer = setInterval(() => {
      this.refreshOverlay().catch((err) =>
        logger.debug({ err: (err as Error).message }, "Overlay refresh failed")
      );
    }, 1000);

    logger.info(
      { intervalMs: this.env.RACE_POLL_INTERVAL_MS, defaultRaceId },
      "Race service started"
    );
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    if (this.metaTimer) clearInterval(this.metaTimer);
    if (this.overlayTimer) clearInterval(this.overlayTimer);
    this.timer = null;
    this.metaTimer = null;
    this.overlayTimer = null;
    this.simulation.shutdown();
  }

  private async refreshOverlay(): Promise<void> {
    if (this.simulation.isEnabled()) return;
    const board = this.store.getRace().leaderboard;
    if (!board) return;
    // The overlay text is a pure function of `board` (no live clock), so re-pushing
    // identical content every second is wasted work — 5 OBS text-source writes/sec.
    // Skip when no new SportSplits data has arrived since the last write.
    if (board.fetchedAt === this.lastOverlayFetchedAt) return;
    this.lastOverlayFetchedAt = board.fetchedAt;
    await this.overlay.write(board);
  }

  /**
   * Update binding from the API. Caller supplies a partial binding patch.
   * If raceId changes, events are refreshed. If eventId changes manually,
   * the auto-switch suppression window is armed.
   */
  async updateBinding(patch: {
    raceId?: string | null;
    eventId?: number | null;
    autoSwitch?: boolean;
  }): Promise<RaceBindingState> {
    const prev = this.store.getRace().binding;
    const raceIdChanged = patch.raceId !== undefined && patch.raceId !== prev.raceId;
    const eventIdChanged = patch.eventId !== undefined && patch.eventId !== prev.eventId;

    const next: RaceBindingState = {
      raceId: patch.raceId !== undefined ? patch.raceId : prev.raceId,
      eventId: patch.eventId !== undefined ? patch.eventId : prev.eventId,
      autoSwitch: patch.autoSwitch ?? prev.autoSwitch,
      manualOverrideAt: eventIdChanged ? Date.now() : prev.manualOverrideAt,
    };
    this.store.setRaceBinding(next);

    if (raceIdChanged) {
      // Reset event list & activity samples
      this.activity.clear();
      this.totalLapsByEvent.clear();
      this.store.setRaceEvents([]);
      await this.refreshEvents(next.raceId).catch((err) =>
        logger.warn({ err: (err as Error).message }, "Refresh events failed")
      );
    }

    // Trigger an immediate tick so UI doesn't wait for next poll
    this.tick().catch(() => {});
    return next;
  }

  // ── Internals ──────────────────────────────────────────────────────────

  private async refreshMeta(): Promise<void> {
    const binding = this.store.getRace().binding;
    await this.refreshRaces();
    if (binding.raceId) await this.refreshEvents(binding.raceId);
  }

  private async refreshRaces(): Promise<void> {
    const list = await this.client.listRaces();
    const races: RaceMeta[] = (list.data ?? []).map((r) => ({
      raceId: String(r.Id),
      name: r.name,
      date: r.date,
      banner: r.banner,
      slug: r.slug,
    }));
    this.store.setRaceList(races);
  }

  private async refreshEvents(raceId: string | null): Promise<void> {
    if (!raceId) {
      this.store.setRaceEvents([]);
      return;
    }
    const list = await this.client.listEvents(raceId);
    const events: RaceEventMeta[] = (list.data ?? []).map((e) => normalizeEvent(e));
    this.store.setRaceEvents(events);
  }

  private async tick(): Promise<void> {
    if (this.inFlight) return;
    if (this.simulation.isEnabled()) return; // sim service drives store directly
    this.inFlight = true;
    try {
      const { binding, events } = this.store.getRace();
      if (!binding.raceId) return;

      // Auto-switch evaluation runs every tick (cheap), polls each event once.
      if (binding.autoSwitch && this.canAutoSwitch(binding)) {
        const chosen = await this.pickActiveEvent(binding.raceId, events);
        if (chosen != null && chosen !== binding.eventId) {
          logger.info({ from: binding.eventId, to: chosen }, "Race auto-switch");
          this.store.setRaceBinding({ ...binding, eventId: chosen });
          binding.eventId = chosen;
        }
      }

      if (!binding.eventId) return;

      // Announce the active division to Advanced Scene Switcher so OBS-side
      // macros can switch scenes. Deduped — only fires when eventId changes.
      void this.ass.switchDivision(binding.eventId);

      // Fetch + emit leaderboard for the bound event
      const board = await this.fetchLeaderboard(binding.raceId, binding.eventId, events);
      this.store.setRaceLeaderboard(board);
      await this.overlay.write(board).catch(() => {});
    } catch (err) {
      const msg = (err as Error).message;
      logger.warn({ err: msg }, "Race tick error");
      this.store.setRaceError(msg);
    } finally {
      this.inFlight = false;
    }
  }

  private canAutoSwitch(binding: RaceBindingState): boolean {
    if (!binding.manualOverrideAt) return true;
    return Date.now() - binding.manualOverrideAt > MANUAL_OVERRIDE_WINDOW_MS;
  }

  /**
   * Poll each event's individual results, score each by recent activity
   * (new rows since last tick, latest split tod), pick the most active one.
   */
  private async pickActiveEvent(
    raceId: string,
    events: RaceEventMeta[]
  ): Promise<number | null> {
    if (events.length === 0) return null;

    const now = Date.now();
    const samples = await Promise.all(
      events.map(async (e) => {
        try {
          const res = await this.client.results(raceId, e.eventId, { perPage: 200 });
          const rows = res.data ?? [];
          const freshest = freshestSplitAt(rows);
          const key = `${raceId}:${e.eventId}`;
          const prev = this.activity.get(key);
          const changed =
            !prev ||
            prev.lastTotalRows !== rows.length ||
            prev.lastFreshestSplitAt !== freshest;
          const sample: EventActivitySample = {
            lastTotalRows: rows.length,
            lastFreshestSplitAt: freshest,
            lastChangeAt: changed ? now : prev?.lastChangeAt ?? 0,
          };
          this.activity.set(key, sample);
          return { eventId: e.eventId, sample };
        } catch {
          return null;
        }
      })
    );

    const valid = samples.filter((s): s is { eventId: number; sample: EventActivitySample } => !!s);
    if (valid.length === 0) return null;

    // Active = changed in last 2 minutes; rank by most recent change.
    const ACTIVE_WINDOW = 2 * 60_000;
    const active = valid
      .filter((v) => now - v.sample.lastChangeAt < ACTIVE_WINDOW)
      .sort((a, b) => b.sample.lastChangeAt - a.sample.lastChangeAt);
    return active[0]?.eventId ?? null;
  }

  private async fetchLeaderboard(
    raceId: string,
    eventId: number,
    events: RaceEventMeta[]
  ): Promise<RaceLeaderboardState> {
    // Fetch with splits=true so we can derive currentLap per athlete and
    // filter off-board (no-cross-yet) athletes — real-timing semantics.
    const res = await this.client.results(raceId, eventId, { splits: true });

    // Timing-line crossings → bottom ticker. Reset the detector when the bound
    // event changes so we re-seed instead of replaying another event's history.
    const eventKey = `${raceId}:${eventId}`;
    if (this.crossingEventKey !== eventKey) {
      this.crossings.reset();
      this.crossingEventKey = eventKey;
    }
    for (const ev of this.crossings.detect(res.data ?? [], Date.now())) {
      this.store.pushRaceCrossing(ev);
    }

    const allRows = (res.data ?? []).map(toLeaderRow);

    // Include every athlete; views decide what to render. Mark pre-race
    // (no splits + no finish status) as DNS so the status overlay can show
    // them as inactive.
    const rows = allRows.map((r) => {
      if (!r.finishStatus && (r.lap ?? 0) === 0) {
        return { ...r, finishStatus: "DNS" };
      }
      return r;
    });
    rows.sort(compareRows);

    // timeBehindLeader: same-lap = race_time gap; down-lap = "+N圈"
    const leader = rows.find((r) => r.finishStatus !== "DNF") ?? rows[0];
    if (leader) {
      const leaderTime = parseTimeToSeconds(leader.finishTime ?? null);
      const leaderLap = leader.lap ?? 0;
      for (const row of rows) {
        if (row === leader || row.finishStatus === "DNF") continue;
        const rowLap = row.lap ?? 0;
        if (rowLap > 0 && rowLap < leaderLap) {
          row.timeBehindLeader = `+${leaderLap - rowLap}圈`;
        } else if (rowLap === leaderLap) {
          const rowTime = parseTimeToSeconds(row.finishTime ?? null);
          const gap = rowTime - leaderTime;
          if (gap > 0) row.timeBehindLeader = `+${formatGap(gap)}`;
        }
      }
    }

    const eventMeta = events.find((e) => e.eventId === eventId);
    const activitySample = this.activity.get(`${raceId}:${eventId}`);
    const freshest = freshestSplitAt(res.data ?? []);

    // totalLaps from cached /splits lookup (loaded on demand below).
    const cacheKey = `${raceId}:${eventId}`;
    const totalLaps = this.totalLapsByEvent.get(cacheKey) ?? null;
    if (totalLaps == null) {
      void this.loadTotalLaps(raceId, eventId);
    }
    const lapsArr = rows.map((r) => r.lap ?? 0).filter((n) => n > 0);
    const leaderLap = lapsArr.length > 0 ? Math.max(...lapsArr) : null;

    return {
      raceId,
      eventId,
      eventName: eventMeta?.displayName ?? `Event ${eventId}`,
      fetchedAt: Date.now(),
      rows,
      totalLaps,
      leaderLap,
      activity: {
        newSplitsCount: activitySample?.lastTotalRows ?? rows.length,
        latestSplitAt: freshest,
      },
    };
  }

  /** Cache event's planned total laps from /splits (max lap_no across timing points). */
  private async loadTotalLaps(raceId: string, eventId: number): Promise<void> {
    const cacheKey = `${raceId}:${eventId}`;
    if (this.totalLapsByEvent.has(cacheKey)) return;
    try {
      const res = await this.client.listSplits(raceId, eventId);
      const laps = (res.data ?? []).map((s) => s.lap_no ?? 0).filter((n) => n > 0);
      if (laps.length > 0) {
        this.totalLapsByEvent.set(cacheKey, Math.max(...laps));
      }
    } catch (err) {
      logger.debug({ err: (err as Error).message, eventId }, "loadTotalLaps failed");
    }
  }
}

// ── helpers ──────────────────────────────────────────────────────────────

function normalizeEvent(e: SsEvent): RaceEventMeta {
  const id = e.event_id ?? e.EventId ?? 0;
  const name = e.name ?? e.EventDescr ?? e.display_name ?? `Event ${id}`;
  return {
    eventId: id,
    name,
    displayName: e.display_name ?? e.EventDescr ?? name,
    date: e.date,
  };
}

function toLeaderRow(r: SsIndividualResult): RaceLeaderRow {
  const fullName = [r.last_name, r.first_name].filter(Boolean).join(" ").trim() || r.name || "";
  // Lap progress: prefer max(splits[].split.lap_no) of crossed splits; fallback
  // to no_laps for finishers (spec returns splits[] only with ?splits=true).
  const lapFromSplits = maxLapFromSplits(r.splits);
  const lap = lapFromSplits > 0 ? lapFromSplits : r.no_laps ?? null;
  // Race-time at last crossing: real timing displays the split race_time,
  // not a running wall-clock. Finishers show finish_time.
  const lastCross = lastSplitRaceTime(r.splits);
  const displayTime = r.finish_status?.code === "FIN"
    ? r.finish_time ?? r.net_time ?? lastCross ?? null
    : lastCross ?? r.finish_time ?? r.net_time ?? null;
  // ETA: SportSplits provides estimated_next_split_race_time on each split.
  // Take the latest split's prediction.
  const lastSplit = pickLastSplit(r.splits);
  const etaNextLap = lastSplit?.estimated_next_split_race_time ?? null;

  return {
    rank: r.overall_pos ?? r.rank_overall ?? null,
    raceNo: String(r.race_no ?? r.bib ?? ""),
    name: fullName,
    team: r.team?.name ?? r.club?.name ?? null,
    category: r.category?.code ?? r.category?.name ?? null,
    gender: r.gender?.code ?? null,
    finishTime: displayTime,
    lap,
    finishStatus: r.finish_status?.code ?? null,
    // timeBehindLeader filled after rows sorted (needs leader reference)
    timeBehindLeader: null,
    etaNextLap,
  };
}

function pickLastSplit(splits: SsResultSplit[] | undefined): SsResultSplit | null {
  if (!splits || splits.length === 0) return null;
  let best: SsResultSplit | null = null;
  let bestLap = -1;
  for (const s of splits) {
    const n = s.split?.lap_no ?? s.order ?? 0;
    if (n >= bestLap) {
      bestLap = n;
      best = s;
    }
  }
  return best;
}

function maxLapFromSplits(splits: SsResultSplit[] | undefined): number {
  if (!splits || splits.length === 0) return 0;
  let max = 0;
  for (const s of splits) {
    const n = s.split?.lap_no ?? 0;
    if (n > max) max = n;
  }
  return max;
}

function lastSplitRaceTime(splits: SsResultSplit[] | undefined): string | null {
  if (!splits || splits.length === 0) return null;
  // splits arrive sorted by order; pick the one with the latest lap_no (or last entry).
  let best: SsResultSplit | null = null;
  let bestLap = -1;
  for (const s of splits) {
    const n = s.split?.lap_no ?? s.order ?? 0;
    if (n >= bestLap) {
      bestLap = n;
      best = s;
    }
  }
  return best?.race_time ?? null;
}

function compareRows(a: RaceLeaderRow, b: RaceLeaderRow): number {
  const ar = a.rank ?? Number.MAX_SAFE_INTEGER;
  const br = b.rank ?? Number.MAX_SAFE_INTEGER;
  if (ar !== br) return ar - br;
  return a.raceNo.localeCompare(b.raceNo);
}

/** Returns the most-recent split tod timestamp across all rows, or null. */
function freshestSplitAt(rows: SsIndividualResult[]): number | null {
  let max = 0;
  for (const r of rows) {
    if (!r.splits) continue;
    for (const s of r.splits) {
      if (!s.tod) continue;
      const t = Date.parse(s.tod);
      if (!isNaN(t) && t > max) max = t;
    }
  }
  return max > 0 ? max : null;
}

// Re-export for external typing
export type { AggregatedResult };
