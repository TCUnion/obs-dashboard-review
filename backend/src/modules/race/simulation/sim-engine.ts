/**
 * Pure replay engine. Takes a frozen race fixture + simulated elapsed time,
 * returns synthetic leaderboards that progress through the race timeline.
 *
 * Model: per athlete, pre-compute `lapCompletionTimes[]` using uniform pacing
 * from the historical `finish_time` / `no_laps`. At sim_t:
 *   - lap N complete when lapCompletionTimes[N-1] <= sim_t
 *   - if finishing time reached → status = FIN, freeze time
 *   - if athlete is DNF in source data → stays DNF after their last lap
 *   - elapsed shown = sim_t (running) or finishTime (finished)
 */

import type {
  SsIndividualResult,
  SsEvent,
  SsPaginated,
} from "../sportsplits-client.js";
import type {
  RaceEventMeta,
  RaceLeaderRow,
  RaceLeaderboardState,
} from "../../../types/state.js";

export interface SimAthlete {
  raceNo: string;
  name: string;
  team: string | null;
  category: string | null;
  gender: string | null;
  totalLaps: number;
  finishTimeSeconds: number; // 0 if not applicable
  lapCompletionTimes: number[]; // ms, length = totalLaps
  isDNF: boolean;
  dnfAtLap: number | null;
  /** Source finish_status.code verbatim: "FIN" | "DNF" | "DNS" | "DSQ" | null */
  sourceStatusCode: string | null;
}

export interface SimEvent {
  eventId: number;
  displayName: string;
  athletes: SimAthlete[];
  /** Race duration (ms) for this event = max(athletes' finish time). Used to scale activity window. */
  totalDurationMs: number;
  /** Event-wide lap target (max no_laps across all athletes). */
  totalLaps: number;
}

export interface SimFixture {
  raceId: string;
  events: SimEvent[];
  fetchedAt: number;
}

const HMS_RE = /^(\d{1,2}):(\d{2}):(\d{2})(?:\.\d+)?$/;
const MS_RE = /^(\d{1,2}):(\d{2})(?:\.\d+)?$/;

export function parseTimeToSeconds(s: string | null | undefined): number {
  if (!s) return 0;
  const h = HMS_RE.exec(s);
  if (h) return +h[1] * 3600 + +h[2] * 60 + +h[3];
  const m = MS_RE.exec(s);
  if (m) return +m[1] * 60 + +m[2];
  return 0;
}

/** "+5", "+5:30", "+1:02:30" — drops leading zero hour. */
export function formatGap(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  return `${m}:${String(s).padStart(2, "0")}`;
}

export function formatSecondsToTime(seconds: number): string {
  if (seconds <= 0) return "00:00:00";
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export function buildFixture(
  raceId: string,
  events: SsEvent[],
  resultsByEvent: Record<number, SsPaginated<SsIndividualResult>>
): SimFixture {
  const simEvents: SimEvent[] = events.map((e) => {
    const eventId = e.event_id ?? e.EventId ?? 0;
    const displayName = e.display_name ?? e.EventDescr ?? e.name ?? `Event ${eventId}`;
    const rows = resultsByEvent[eventId]?.data ?? [];

    // Event-wide lap count: prefer max source no_laps; else median finish_time / ASSUMED_LAP_SEC
    const sourceLaps = rows
      .map((r) => r.no_laps ?? 0)
      .filter((n) => n > 0);
    let eventLaps: number;
    if (sourceLaps.length > 0) {
      eventLaps = Math.max(...sourceLaps);
    } else {
      const finishSeconds = rows
        .filter((r) => r.finish_status?.code === "FIN")
        .map((r) => parseTimeToSeconds(r.finish_time ?? r.net_time))
        .filter((s) => s > 0)
        .sort((a, b) => a - b);
      const median = finishSeconds.length > 0
        ? finishSeconds[Math.floor(finishSeconds.length / 2)]
        : 60 * ASSUMED_LAP_SEC;
      eventLaps = Math.max(1, Math.round(median / ASSUMED_LAP_SEC));
    }

    const athletes: SimAthlete[] = rows.map((r) => buildAthlete(r, eventLaps));
    const totalDurationMs =
      Math.max(0, ...athletes.map((a) => a.finishTimeSeconds)) * 1000;

    return { eventId, displayName, athletes, totalDurationMs, totalLaps: eventLaps };
  });

  return { raceId, events: simEvents, fetchedAt: Date.now() };
}

const ASSUMED_LAP_SEC = 90; // fallback criterium lap when no splits data

function buildAthlete(r: SsIndividualResult, referenceLaps: number): SimAthlete {
  const name =
    [r.last_name, r.first_name].filter(Boolean).join(" ").trim() ||
    r.name ||
    `#${r.race_no}`;
  const isDNF = r.finish_status?.code !== "FIN";
  const finishTimeSeconds = parseTimeToSeconds(r.finish_time ?? r.net_time);

  // Prefer real per-lap split race_time when source provides splits[].
  // Each lap completion = parseTime(split.race_time) seconds from race start.
  const lapSplits = (r.splits ?? [])
    .filter((s) => s.split?.lap_no && s.split.lap_no > 0)
    .sort((a, b) => (a.split!.lap_no! - b.split!.lap_no!));

  let lapCompletionTimes: number[];
  let lapCount: number;

  if (lapSplits.length > 0) {
    // Use real race_time per lap — preserves actual rank-changes-per-lap drama.
    lapCompletionTimes = lapSplits
      .map((s) => parseTimeToSeconds(s.race_time) * 1000)
      .filter((ms) => ms > 0);
    lapCount = lapCompletionTimes.length;
  } else {
    // Fallback: uniform pacing from finish_time / event-wide referenceLaps.
    const sourceLaps = r.no_laps ?? 0;
    lapCount = sourceLaps > 0 ? sourceLaps : Math.max(1, referenceLaps);
    if (isDNF && sourceLaps > 0) lapCount = sourceLaps;
    const baseFinishMs = (finishTimeSeconds > 0 ? finishTimeSeconds : lapCount * ASSUMED_LAP_SEC) * 1000;
    const lapMs = baseFinishMs / lapCount;
    lapCompletionTimes = [];
    for (let n = 1; n <= lapCount; n++) lapCompletionTimes.push(lapMs * n);
  }

  return {
    raceNo: String(r.race_no ?? r.bib ?? ""),
    name,
    team: r.team?.name ?? r.club?.name ?? null,
    category: r.category?.code ?? r.category?.name ?? null,
    gender: r.gender?.code ?? null,
    totalLaps: lapCount,
    finishTimeSeconds,
    lapCompletionTimes,
    isDNF,
    dnfAtLap: isDNF ? lapCount : null,
    sourceStatusCode: r.finish_status?.code ?? null,
  };
}

export interface SimLeaderboardOptions {
  raceId: string;
  eventMeta?: RaceEventMeta;
  /** Sim elapsed time in ms (already scaled by speedMultiplier). */
  simElapsedMs: number;
}

export interface SimLeaderboardResult {
  leaderboard: RaceLeaderboardState;
  activeAthleteCount: number;
}

export function projectLeaderboard(
  event: SimEvent,
  opts: SimLeaderboardOptions
): SimLeaderboardResult {
  const t = Math.max(0, opts.simElapsedMs);
  let activeCount = 0;

  const allProjected = event.athletes.map((a) => {
    // DNS riders from start-list never cross any line; pin them at lap 0.
    const isDns = a.sourceStatusCode === "DNS" || a.lapCompletionTimes.length === 0;
    let currentLap = 0;
    if (!isDns) {
      for (let i = 0; i < a.lapCompletionTimes.length; i++) {
        if (t >= a.lapCompletionTimes[i]) currentLap = i + 1;
        else break;
      }
    }
    const finishedAllLaps = currentLap >= a.totalLaps && a.totalLaps > 0;
    const isFinished = !a.isDNF && !isDns && finishedAllLaps;
    const isDnfNow = !isDns && a.isDNF && currentLap >= a.totalLaps;
    const isRacing = !isFinished && !isDnfNow && !isDns && a.totalLaps > 0;

    if (isRacing) activeCount++;

    // Time shown = last actual crossing time (race_time at lap line),
    // not wall-clock sim_t. Real timing systems display the crossing split.
    const lastCrossMs = currentLap > 0 ? a.lapCompletionTimes[currentLap - 1] ?? 0 : 0;
    const elapsedSec = isFinished
      ? a.finishTimeSeconds
      : isDnfNow
        ? a.finishTimeSeconds
        : Math.floor(lastCrossMs / 1000);

    return {
      athlete: a,
      currentLap,
      isFinished,
      isDnfNow,
      isRacing,
      elapsedSec,
    };
  });

  // Include EVERY athlete; downstream views decide what to render. lap=0
  // riders surface as DNS (haven't checked in / crossed first split yet).
  const projected = allProjected;

  // Rank: finishers first by actual finish_time; then racing by laps desc +
  // who crossed the current lap line earliest (real race-time tiebreak so
  // per-lap ranks fluctuate naturally); DNF last.
  const lapCrossMs = (p: typeof projected[number]) =>
    p.currentLap > 0 ? p.athlete.lapCompletionTimes[p.currentLap - 1] ?? Infinity : Infinity;
  projected.sort((p, q) => {
    if (p.isFinished && q.isFinished) return p.athlete.finishTimeSeconds - q.athlete.finishTimeSeconds;
    if (p.isFinished) return -1;
    if (q.isFinished) return 1;
    if (p.isDnfNow && !q.isDnfNow) return 1;
    if (q.isDnfNow && !p.isDnfNow) return -1;
    if (p.currentLap !== q.currentLap) return q.currentLap - p.currentLap;
    const a = lapCrossMs(p);
    const b = lapCrossMs(q);
    if (a !== b) return a - b;
    if (p.athlete.finishTimeSeconds !== q.athlete.finishTimeSeconds) {
      return p.athlete.finishTimeSeconds - q.athlete.finishTimeSeconds;
    }
    return p.athlete.raceNo.localeCompare(q.athlete.raceNo);
  });

  // Leader reference for time-behind + lap-down calculation. Use first projected
  // (sorted: finishers first, then by currentLap desc, then earliest cross).
  const leader = projected[0];
  const leaderLapCrossMs = (p: typeof projected[number]) =>
    p.currentLap > 0 ? p.athlete.lapCompletionTimes[p.currentLap - 1] ?? 0 : 0;

  // Compute live rank only across RAC athletes; FIN have their finish rank,
  // DNS/DNF/DSQ get null rank.
  let liveRank = 0;
  const rows: RaceLeaderRow[] = projected.map((p) => {
    const src = p.athlete.sourceStatusCode;
    let status: string;
    if (p.isFinished) status = "FIN";
    else if (src === "DSQ") status = "DSQ";
    else if (src === "DNS" || p.athlete.lapCompletionTimes.length === 0) status = "DNS";
    else if (p.isDnfNow) status = "DNF";
    else if (p.currentLap === 0) status = "DNS";
    else status = "RAC";
    if (status === "RAC" || status === "FIN") liveRank++;
    const time = p.isFinished
      ? formatSecondsToTime(p.athlete.finishTimeSeconds)
      : p.isDnfNow
        ? formatSecondsToTime(p.athlete.finishTimeSeconds)
        : formatSecondsToTime(p.elapsedSec);

    // timeBehindLeader: same-lap → time gap at lap line; down-lap → "+N圈"
    let timeBehindLeader: string | null = null;
    if (leader && p !== leader && p.currentLap > 0) {
      if (p.currentLap < leader.currentLap) {
        timeBehindLeader = `+${leader.currentLap - p.currentLap}圈`;
      } else {
        const gapMs = leaderLapCrossMs(p) - leaderLapCrossMs(leader);
        if (gapMs > 0) timeBehindLeader = `+${formatGap(gapMs / 1000)}`;
      }
    }

    // etaNextLap: predicted race_time at next lap completion based on last
    // lap pace (or average pace across completed laps).
    let etaNextLap: string | null = null;
    if (!p.isFinished && !p.isDnfNow && p.currentLap > 0 && p.currentLap < p.athlete.totalLaps) {
      const laps = p.athlete.lapCompletionTimes;
      const lastCross = laps[p.currentLap - 1];
      const prevCross = p.currentLap >= 2 ? laps[p.currentLap - 2] : 0;
      const lapMs = p.currentLap >= 2 ? lastCross - prevCross : lastCross / p.currentLap;
      if (lapMs > 0) {
        etaNextLap = formatSecondsToTime((lastCross + lapMs) / 1000);
      }
    }

    return {
      rank: status === "RAC" || status === "FIN" ? liveRank : null,
      raceNo: p.athlete.raceNo,
      name: p.athlete.name,
      team: p.athlete.team,
      category: p.athlete.category,
      gender: p.athlete.gender,
      finishTime: time,
      lap: p.currentLap,
      finishStatus: status,
      timeBehindLeader,
      etaNextLap,
    };
  });

  const leaderLap = projected.length > 0
    ? Math.max(...projected.map((p) => p.currentLap))
    : null;

  return {
    leaderboard: {
      raceId: opts.raceId,
      eventId: event.eventId,
      eventName: opts.eventMeta?.displayName ?? event.displayName,
      fetchedAt: Date.now(),
      rows,
      totalLaps: event.totalLaps > 0 ? event.totalLaps : null,
      leaderLap,
      activity: {
        newSplitsCount: activeCount,
        latestSplitAt: activeCount > 0 ? Date.now() : null,
      },
    },
    activeAthleteCount: activeCount,
  };
}
