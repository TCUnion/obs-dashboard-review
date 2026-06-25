import type { RaceCrossingEvent } from "../../types/state.js";
import type { SsIndividualResult, SsResultSplit } from "./sportsplits-client.js";
import { parseTimeToSeconds } from "./simulation/sim-engine.js";

/**
 * Detects timing-line crossings across polls.
 *
 * Each poll we get every athlete's full splits[]. A "crossing" = an athlete's
 * latest split advanced since the previous poll. On the FIRST poll for an
 * athlete we only seed (no emit) so a fresh start / reconnect doesn't replay
 * the whole race into the ticker.
 */
export class CrossingDetector {
  /** raceNo → signature of the latest split already reported. */
  private lastKey = new Map<string, string>();

  /** Forget all history (e.g. event change / sim restart). */
  reset(): void {
    this.lastKey.clear();
  }

  detect(results: SsIndividualResult[], at: number): RaceCrossingEvent[] {
    const out: RaceCrossingEvent[] = [];

    for (const r of results) {
      const raceNo = String(r.race_no ?? r.bib ?? "");
      if (!raceNo) continue;

      const split = latestSplit(r.splits);
      if (!split) continue;

      const lap = split.split?.lap_no ?? split.order ?? 0;
      const order = split.order ?? lap;
      const key = `${lap}:${order}:${split.race_time ?? ""}`;

      const prev = this.lastKey.get(raceNo);
      this.lastKey.set(raceNo, key);

      // First sight → seed only, never emit historical crossings.
      if (prev === undefined) continue;
      if (prev === key) continue; // no new crossing this poll

      const usedTime = split.race_time ?? "";
      if (!usedTime) continue;

      out.push({
        id: `${raceNo}:${lap}:${order}`,
        raceNo,
        name: [r.last_name, r.first_name].filter(Boolean).join(" ").trim() || r.name || raceNo,
        team: r.team?.name ?? r.club?.name ?? null,
        splitName: split.name ?? (lap > 0 ? `Lap ${lap}` : null),
        lap: lap > 0 ? lap : null,
        usedTime,
        avgSpeedKmh: avgSpeed(split),
        rank: split.split_overall_pos ?? split.overall_pos ?? r.overall_pos ?? null,
        at,
      });
    }

    return out;
  }
}

/** Latest crossed split = highest lap_no, then highest order. */
function latestSplit(splits: SsResultSplit[] | undefined): SsResultSplit | null {
  if (!splits || splits.length === 0) return null;
  let best: SsResultSplit | null = null;
  let bestLap = -1;
  let bestOrder = -1;
  for (const s of splits) {
    const lap = s.split?.lap_no ?? 0;
    const order = s.order ?? 0;
    if (lap > bestLap || (lap === bestLap && order >= bestOrder)) {
      bestLap = lap;
      bestOrder = order;
      best = s;
    }
  }
  return best;
}

/** Average speed (km/h) = distance_from_start (m) / race_time (s) * 3.6. */
function avgSpeed(split: SsResultSplit): number | null {
  const meters = split.split?.distance_from_start;
  const secs = parseTimeToSeconds(split.race_time ?? null);
  if (!meters || meters <= 0 || !secs || secs <= 0) return null;
  return Math.round((meters / secs) * 3.6 * 10) / 10;
}
