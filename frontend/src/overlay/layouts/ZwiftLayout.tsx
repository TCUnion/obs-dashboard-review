import { useEffect, useState } from "react";
import type { LayoutInnerProps } from "../types";

const ZWIFT_ROW_LIMIT = 20;

function formatClock(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

/**
 * Zwift-style live leaderboard overlay for OBS Browser Source.
 */
export function ZwiftLayout(p: LayoutInnerProps) {
  const [clock, setClock] = useState(() => formatClock(new Date()));
  useEffect(() => {
    const id = setInterval(() => setClock(formatClock(new Date())), 1000);
    return () => clearInterval(id);
  }, []);

  const rows = (p.data.rows ?? [])
    .filter((r) => r.status !== "DNS")
    .slice(0, Math.min(Math.max(1, p.top), ZWIFT_ROW_LIMIT));
  const eventName = p.data.eventName ?? "—";
  const totalFinished = (p.data.rows ?? []).filter((r) => r.status === "FIN").length;
  const totalAthletes = p.data.rows?.length ?? 0;
  const leaderLap = p.data.leaderLap ?? null;
  const totalLaps = p.data.totalLaps ?? null;
  const lapLabel =
    leaderLap != null
      ? totalLaps != null && totalLaps > 0
        ? `LAP ${leaderLap}/${totalLaps}`
        : `LAP ${leaderLap}`
      : null;

  return (
    <div className="zwift-overlay-root">
      <div className="zwift-card">
        <div className="zwift-header">
          <div className="event-name">{eventName}</div>
          <div className="live-label">
            <span className="live-dot" />
            <span>LIVE · {totalFinished}/{totalAthletes}</span>
            {lapLabel && <span className="lap-badge">{lapLabel}</span>}
            <span className="live-clock">{clock}</span>
          </div>
        </div>

        <div className="col-head">
          <div>#</div>
          <div>NAME</div>
          <div>TIME</div>
        </div>

        <div>
          {rows.length === 0 ? (
            <div className="empty">等待成績…</div>
          ) : (
            rows.map((r) => (
              <div
                key={r.raceNo}
                className={`row ${r.rank === 1 ? "rank-1" : ""} ${r.status === "DNF" ? "dnf" : ""}`}
              >
                <div className="rank-num">{r.rank ?? "—"}</div>
                <div className="name-col">
                  <div className="name">{r.name}</div>
                  {r.team && <div className="team">{r.team}</div>}
                </div>
                <div className="time">
                  <div>{r.raceTime ?? ""}</div>
                  {r.gapBehindLeader && <div className="gap">{r.gapBehindLeader}</div>}
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
