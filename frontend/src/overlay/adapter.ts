import type { RaceLeaderboardState, RaceLeaderRow as StoreRow } from "../types/state";
import type { LeaderboardResponse, RaceLeaderRow, RaceLeaderStatus } from "./types";

// "1:02:33.4" / "12.3" → seconds. Mirrors race-live.ts parseTimeToSeconds.
export function parseTimeToSeconds(value?: string | null): number | null {
  if (!value) return null;
  const parts = value.trim().split(":");
  if (parts.length < 1 || parts.length > 3) return null;
  let h = 0;
  let m = 0;
  let s = 0;
  if (parts.length === 3) {
    h = Number(parts[0]);
    m = Number(parts[1]);
    s = Number(parts[2]);
  } else if (parts.length === 2) {
    m = Number(parts[0]);
    s = Number(parts[1]);
  } else {
    s = Number(parts[0]);
  }
  if (!isFinite(h) || !isFinite(m) || !isFinite(s)) return null;
  return h * 3600 + m * 60 + s;
}

// Parse a gap string like "+12.3" into seconds; lap-down gaps ("+2圈") → null.
function parseGapSeconds(gap?: string | null): number | null {
  if (!gap) return null;
  if (gap.includes("圈") || gap.toLowerCase().includes("lap")) return null;
  const sec = parseTimeToSeconds(gap.replace(/^\+/, ""));
  return sec;
}

// This project's finishStatus vocabulary → spec status vocabulary.
//   RAC (racing) → PRG, DSQ → DNF, missing/empty → UNK.
function mapStatus(finishStatus: string | null): RaceLeaderStatus {
  switch ((finishStatus ?? "").toUpperCase()) {
    case "FIN":
      return "FIN";
    case "DNF":
    case "DSQ":
      return "DNF";
    case "DNS":
      return "DNS";
    case "RAC":
    case "PRG":
      return "PRG";
    default:
      return "UNK";
  }
}

function mapRow(r: StoreRow): RaceLeaderRow {
  return {
    rank: r.rank,
    raceNo: r.raceNo,
    name: r.name,
    team: r.team,
    category: r.category,
    gender: r.gender,
    lap: r.lap,
    splitId: null,
    splitName: null,
    raceTime: r.finishTime,
    raceTimeSec: parseTimeToSeconds(r.finishTime),
    tod: null,
    todSec: null,
    gapBehindLeader: r.timeBehindLeader,
    timeBehindLeaderSec: parseGapSeconds(r.timeBehindLeader),
    etaNext: r.etaNextLap,
    status: mapStatus(r.finishStatus),
  };
}

// Map the live WS-store leaderboard into the spec LeaderboardResponse the
// TCU layouts consume. `null` store state → empty board (layouts render their
// own "等待成績…" placeholders).
export function toLeaderboardResponse(
  state: RaceLeaderboardState | null,
  fallbackEventName = "—",
): LeaderboardResponse {
  if (!state) {
    return {
      rows: [],
      totalLaps: 0,
      leaderLap: null,
      fetchedAt: new Date(0).toISOString(),
      eventName: fallbackEventName,
    };
  }
  return {
    rows: state.rows.map(mapRow),
    totalLaps: state.totalLaps ?? 0,
    leaderLap: state.leaderLap,
    fetchedAt: new Date(state.fetchedAt).toISOString(),
    eventName: state.eventName || fallbackEventName,
  };
}
