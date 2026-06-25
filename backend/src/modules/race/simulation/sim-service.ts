import { logger } from "../../../config/logger.js";
import type { DashboardStateStore } from "../../state/dashboard-state-store.js";
import type { AlertService } from "../../alerts/alert-service.js";
import type { RaceOverlayWriter } from "../race-overlay-writer.js";
import type {
  SportSplitsClient,
  SsIndividualResult,
  SsPaginated,
} from "../sportsplits-client.js";
import {
  buildFixture,
  projectLeaderboard,
  type SimFixture,
} from "./sim-engine.js";
import type {
  RaceEventMeta,
  RaceLeaderboardState,
  RaceSimulationState,
} from "../../../types/state.js";

const TICK_MS = 250;
// Fake-alert rates were calibrated for 1Hz ticks; scale to 4Hz so frequency
// stays the same (~1 alert per 200s, ~8s duration).
const FAKE_ALERT_PROBABILITY_PER_TICK = 0.00125;
const FAKE_ALERT_DURATION_TICKS = 32;

interface SimUpdatePatch {
  enabled?: boolean;
  speedMultiplier?: number;
  restart?: boolean;
  raceId?: string;
}

export class SimulationService {
  private timer: ReturnType<typeof setInterval> | null = null;
  private fixture: SimFixture | null = null;
  private fakeAlertCountdown = 0;
  /** Crossing detection (lap-advance based). Reset on event change. */
  private crossEventKey: string | null = null;
  private lastLapByNo = new Map<string, number>();
  /** Serializes update() calls so concurrent PUTs can't double-load the fixture. */
  private updateChain: Promise<void> = Promise.resolve();

  constructor(
    private store: DashboardStateStore,
    private client: SportSplitsClient,
    private alertService: AlertService,
    private overlay: RaceOverlayWriter
  ) {}

  isEnabled(): boolean {
    return this.store.getRaceSimulation().enabled;
  }

  /**
   * Apply a patch to simulation state. Loads fixture if needed.
   * Returns final sim state.
   *
   * Serialized via a promise chain: a double-click on the start button used to fire
   * two PUTs that both saw !this.fixture and each ran loadFixture() (hundreds of
   * SportSplits requests). Queuing means the second call re-reads state after the
   * first finished loading, so needNewFixture is false and it doesn't reload.
   */
  async update(patch: SimUpdatePatch): Promise<RaceSimulationState> {
    const run = this.updateChain.then(() => this._update(patch));
    // Keep the chain alive even if this call rejects, so later calls still run.
    this.updateChain = run.then(
      () => undefined,
      () => undefined
    );
    return run;
  }

  private async _update(patch: SimUpdatePatch): Promise<RaceSimulationState> {
    const prev = this.store.getRaceSimulation();
    const next: RaceSimulationState = { ...prev };

    if (patch.speedMultiplier !== undefined) next.speedMultiplier = patch.speedMultiplier;

    // Decide target raceId for fixture
    const requestedRaceId =
      patch.raceId ?? this.store.getRace().binding.raceId ?? null;

    const needNewFixture =
      patch.enabled === true &&
      (requestedRaceId !== prev.raceFixtureRaceId || !this.fixture || patch.restart === true);

    if (patch.enabled === false) {
      next.enabled = false;
      next.startedAt = null;
      next.simElapsedMs = 0;
      next.lastTickAt = null;
      this.stopTimer();
      this.store.setRaceSimulation(next);
      return next;
    }

    if (patch.enabled === true) {
      if (!requestedRaceId) {
        throw new Error("Cannot start simulation: no raceId bound");
      }
      if (needNewFixture) {
        next.fixtureLoaded = false;
        next.raceFixtureRaceId = requestedRaceId;
        this.store.setRaceSimulation(next);
        await this.loadFixture(requestedRaceId);
        next.fixtureLoaded = true;
      }
      next.enabled = true;
      next.startedAt = Date.now();
      next.simElapsedMs = 0;
      next.lastTickAt = Date.now();
      this.store.setRaceSimulation(next);
      this.startTimer();
      return next;
    }

    if (patch.restart === true && prev.enabled) {
      next.startedAt = Date.now();
      next.simElapsedMs = 0;
      next.lastTickAt = Date.now();
      this.store.setRaceSimulation(next);
      return next;
    }

    this.store.setRaceSimulation(next);
    return next;
  }

  shutdown(): void {
    this.stopTimer();
  }

  // ── internals ──────────────────────────────────────────────────────────

  private async loadFixture(raceId: string): Promise<void> {
    logger.info({ raceId }, "Sim: loading fixture");
    const eventList = await this.client.listEvents(raceId);
    const events = eventList.data ?? [];

    // Publish event meta to store so binding dropdown reflects fixture race
    const eventMetas: RaceEventMeta[] = events.map((e) => {
      const id = e.event_id ?? e.EventId ?? 0;
      const name = e.name ?? e.EventDescr ?? e.display_name ?? `Event ${id}`;
      return {
        eventId: id,
        name,
        displayName: e.display_name ?? e.EventDescr ?? name,
        date: e.date,
      };
    });
    this.store.setRaceEvents(eventMetas);

    const resultsByEvent: Record<number, SsPaginated<SsIndividualResult>> = {};
    const CONCURRENCY = 16;
    for (const e of events) {
      const id = e.event_id ?? e.EventId ?? 0;
      if (!id) continue;
      try {
        // 1) Results = finishers + partial (have splits)
        const list = await this.client.results(raceId, id, { perPage: 500 });
        const rows = list.data ?? [];

        // 2) Enrich each result with full splits[] (per-athlete endpoint)
        const enriched: SsIndividualResult[] = [];
        for (let i = 0; i < rows.length; i += CONCURRENCY) {
          const batch = rows.slice(i, i + CONCURRENCY);
          const filled = await Promise.all(
            batch.map(async (row) => {
              try {
                return await this.client.athleteWithSplits(raceId, id, row.race_no);
              } catch {
                return row;
              }
            })
          );
          enriched.push(...filled);
        }

        // 3) Start-list = registered entrants. Append anyone missing from
        //    results as DNS so the full roster surfaces in the sim.
        let dnsAdded = 0;
        try {
          const startList = await this.client.listStartList(raceId, id);
          const presentRaceNos = new Set(enriched.map((r) => String(r.race_no)));
          for (const a of startList.data ?? []) {
            const key = String(a.race_no);
            if (presentRaceNos.has(key)) continue;
            enriched.push({
              athlete_id: a.athlete_id,
              race_no: a.race_no,
              bib: a.bib,
              first_name: a.first_name,
              last_name: a.last_name,
              name: a.name,
              gender: a.gender,
              category: a.category,
              club: a.club,
              team: a.team1,
              finish_status: { code: "DNS", name: "Did Not Start" },
              overall_pos: undefined,
              finish_time: undefined,
              no_laps: 0,
              splits: [],
            });
            dnsAdded++;
          }
        } catch (err) {
          logger.debug({ err: (err as Error).message, eventId: id }, "Sim: start-list fetch failed");
        }

        resultsByEvent[id] = { data: enriched };
        logger.info(
          { eventId: id, finishers: rows.length, dnsAdded, total: enriched.length },
          "Sim: fetched event roster"
        );
      } catch (err) {
        logger.warn({ err: (err as Error).message, eventId: id }, "Sim: result fetch failed");
        resultsByEvent[id] = { data: [] };
      }
    }

    this.fixture = buildFixture(raceId, events, resultsByEvent);
    logger.info(
      { raceId, events: this.fixture.events.length, athletes: this.fixture.events.reduce((s, e) => s + e.athletes.length, 0) },
      "Sim: fixture loaded"
    );
  }

  private startTimer(): void {
    this.stopTimer();
    this.timer = setInterval(() => this.tick(), TICK_MS);
  }

  private stopTimer(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  private tick(): void {
    const sim = this.store.getRaceSimulation();
    if (!sim.enabled || !this.fixture) return;

    const now = Date.now();
    const realDelta = sim.lastTickAt ? now - sim.lastTickAt : TICK_MS;
    const newElapsed = sim.simElapsedMs + realDelta * sim.speedMultiplier;
    const nextSim: RaceSimulationState = { ...sim, simElapsedMs: newElapsed, lastTickAt: now };
    this.store.setRaceSimulation(nextSim);

    // Bound event drives leaderboard + overlay
    const binding = this.store.getRace().binding;
    const eventList = this.store.getRace().events;

    // Auto-switch eval: pick event with most racing athletes
    if (binding.autoSwitch) {
      const best = this.pickActiveEvent(newElapsed);
      if (best != null && best !== binding.eventId) {
        const within = binding.manualOverrideAt && now - binding.manualOverrideAt < 2 * 60_000;
        if (!within) {
          logger.info({ from: binding.eventId, to: best }, "Sim auto-switch");
          this.store.setRaceBinding({ ...binding, eventId: best });
          binding.eventId = best;
        }
      }
    }

    if (binding.eventId == null) return;
    const event = this.fixture.events.find((e) => e.eventId === binding.eventId);
    if (!event) return;

    const eventMeta = eventList.find((e) => e.eventId === binding.eventId);
    const { leaderboard } = projectLeaderboard(event, {
      raceId: this.fixture.raceId,
      eventMeta,
      simElapsedMs: newElapsed,
    });
    this.store.setRaceLeaderboard(leaderboard);
    this.overlay.write(leaderboard).catch(() => {});
    this.emitSimCrossings(leaderboard);

    // Random fake stream alert
    this.tickFakeAlert();
  }

  /**
   * Sim crossings: emit when an athlete's lap advances. No per-split distance
   * in the sim fixture, so avgSpeedKmh is null (the real race path has it).
   * Seeds on the first projection of each event to avoid replaying history.
   */
  private emitSimCrossings(board: RaceLeaderboardState): void {
    const key = `${board.raceId}:${board.eventId}`;
    if (this.crossEventKey !== key) {
      this.crossEventKey = key;
      this.lastLapByNo.clear();
      for (const r of board.rows) this.lastLapByNo.set(r.raceNo, r.lap ?? 0);
      return; // seed only
    }
    const now = Date.now();
    for (const r of board.rows) {
      const lap = r.lap ?? 0;
      const prev = this.lastLapByNo.get(r.raceNo) ?? 0;
      this.lastLapByNo.set(r.raceNo, lap);
      if (lap > prev && lap > 0 && r.finishTime) {
        this.store.pushRaceCrossing({
          id: `${r.raceNo}:${lap}`,
          raceNo: r.raceNo,
          name: r.name,
          team: r.team,
          splitName: `Lap ${lap}`,
          lap,
          usedTime: r.finishTime,
          avgSpeedKmh: null,
          rank: r.rank,
          at: now,
        });
      }
    }
  }

  private pickActiveEvent(simElapsedMs: number): number | null {
    if (!this.fixture) return null;
    let best: { eventId: number; active: number } | null = null;
    for (const e of this.fixture.events) {
      const { activeAthleteCount } = projectLeaderboard(e, {
        raceId: this.fixture.raceId,
        simElapsedMs,
      });
      if (activeAthleteCount === 0) continue;
      if (!best || activeAthleteCount > best.active) {
        best = { eventId: e.eventId, active: activeAthleteCount };
      }
    }
    return best?.eventId ?? null;
  }

  private tickFakeAlert(): void {
    if (this.fakeAlertCountdown > 0) {
      this.fakeAlertCountdown--;
      const pct = 2.5 + Math.random() * 4; // 2.5–6.5%
      this.alertService.evaluateDropRate(pct);
      if (this.fakeAlertCountdown === 0) {
        this.alertService.evaluateDropRate(0); // trigger recovery
      }
      return;
    }
    if (Math.random() < FAKE_ALERT_PROBABILITY_PER_TICK) {
      this.fakeAlertCountdown = FAKE_ALERT_DURATION_TICKS;
    }
  }
}
