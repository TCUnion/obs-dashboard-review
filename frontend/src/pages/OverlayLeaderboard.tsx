import { useEffect, useRef, useState } from "react";
import autoAnimate from "@formkit/auto-animate";
import { useDashboardStore } from "../store/dashboard";
import { hashTint } from "../overlay/shared";
import "../overlay/overlay.css";

const DEFAULT_ROWS = 10;
const MAX_ROWS = 20;

function formatClock(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

/**
 * Zwift-style live leaderboard overlay for OBS Browser Source.
 * Loaded at /overlay/leaderboard — transparent background; rows animate on
 * rank changes via @formkit/auto-animate. WS connection comes from App.
 */
export function OverlayLeaderboard() {
  const leaderboard = useDashboardStore((s) => s.race.leaderboard);
  const events = useDashboardStore((s) => s.race.events);
  const binding = useDashboardStore((s) => s.race.binding);

  // Row count from ?top=N (default 10, capped at 20) so OBS can tweak it per source.
  const rowLimit = (() => {
    const q = new URLSearchParams(typeof window !== "undefined" ? window.location.search : "");
    const n = Number(q.get("top") ?? DEFAULT_ROWS);
    return Number.isFinite(n) ? Math.min(Math.max(Math.trunc(n), 1), MAX_ROWS) : DEFAULT_ROWS;
  })();

  const listRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (listRef.current) {
      autoAnimate(listRef.current, { duration: 500, easing: "ease-in-out" });
    }
  }, []);

  const [clock, setClock] = useState(() => formatClock(new Date()));
  useEffect(() => {
    const id = setInterval(() => setClock(formatClock(new Date())), 1000);
    return () => clearInterval(id);
  }, []);

  // Drop DNS (pre-race) and DSQ from the headline overlay; those belong
  // on /overlay/status. Keep FIN, RAC, DNF for now (DNF may still want
  // call-outs at the bottom — adjust if not).
  const rows = (leaderboard?.rows ?? [])
    .filter((r) => r.finishStatus !== "DNS" && r.finishStatus !== "DSQ")
    .slice(0, rowLimit);
  const eventMeta = events.find((e) => e.eventId === binding.eventId);
  const eventName = eventMeta?.displayName ?? leaderboard?.eventName ?? "—";
  // Per-division accent: a stable color hashed from the group name, so each
  // group keeps its own colour. ?accent=<hex> overrides; ?tint=off forces brand.
  const accent = (() => {
    const q = new URLSearchParams(typeof window !== "undefined" ? window.location.search : "");
    const o = q.get("accent");
    if (o) return o.startsWith("#") ? o : `#${o}`;
    if (q.get("tint") === "off") return "#9146FF";
    return hashTint(eventName);
  })();
  const totalFinished = rows.filter((r) => r.finishStatus === "FIN").length;
  const totalAthletes = leaderboard?.rows.length ?? 0;
  const leaderLap = leaderboard?.leaderLap ?? null;
  const totalLaps = leaderboard?.totalLaps ?? null;
  const lapLabel = leaderLap != null
    ? totalLaps != null
      ? `LAP ${leaderLap}/${totalLaps}`
      : `LAP ${leaderLap}`
    : null;

  return (
    <div className="zwift-overlay-root" style={{ "--accent": accent } as React.CSSProperties}>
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

        <div ref={listRef}>
          {rows.length === 0 ? (
            <div className="empty">等待成績…</div>
          ) : (
            rows.map((r) => (
              <div
                key={r.raceNo}
                className={`row ${r.rank === 1 ? "rank-1" : ""} ${r.finishStatus === "DNF" ? "dnf" : ""}`}
              >
                <div className="rank-num">{r.rank ?? "—"}</div>
                <div className="name-col">
                  <div className="name">{r.name}</div>
                  {r.team && <div className="team">{r.team}</div>}
                </div>
                <div className="time">
                  <div>{r.finishTime ?? ""}</div>
                  {r.timeBehindLeader && <div className="gap">{r.timeBehindLeader}</div>}
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
