import type { LayoutInnerProps } from "../types";

/**
 * Top-right minimal pill: `LAP n/total · #bib name`.
 * Designed for transparent-only theme, low visual interference.
 * Browser Source size: 540×80.
 */
export function LapPillLayout(p: LayoutInnerProps) {
  const leader = p.data.rows.find((r) => r.status === "PRG" || r.status === "FIN") ?? p.data.rows[0];
  const leaderLap = p.data.leaderLap;
  const totalLaps = p.data.totalLaps;
  const lapLabel =
    leaderLap != null && totalLaps > 0
      ? `LAP ${leaderLap}/${totalLaps}`
      : leaderLap != null
        ? `LAP ${leaderLap}`
        : "LAP —";
  return (
    <div className="lap-pill-root" style={p.rootVars}>
      <div className="lap-pill">
        <span className="lap-pill__lap">{lapLabel}</span>
        {leader && (
          <>
            <span className="lap-pill__sep">·</span>
            <span className="lap-pill__bib">#{leader.raceNo}</span>
            <span className="lap-pill__name">{leader.name}</span>
          </>
        )}
      </div>
    </div>
  );
}
