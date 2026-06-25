import { useEffect, useState } from "react";
import { countRosterStatuses, fmtAgo, hashTint, orderRosterRows } from "../shared";
import type { LayoutInnerProps } from "../types";

// Labels shown in place of a time when a row has no timing data.
const STATUS_LABEL: Record<string, string> = {
  FIN: "完賽",
  PRG: "計時中",
  DNF: "DNF",
  DNS: "DNS",
  UNK: "未出發",
};

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

// Live wall clock, ticks every second (no network).
function MobileClock() {
  const [now, setNow] = useState("");
  useEffect(() => {
    const tick = () => {
      const d = new Date();
      setNow(`${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`);
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, []);
  return <span className="mobile-header__clock">🕐 {now}</span>;
}

// Vertical 9:16 spectator page for phones. Responsive, scrollable, opaque view —
// riders flow top-to-bottom and fill the phone viewport. Rows are status-grouped:
// racing (PRG) → finished (FIN) → DNF → UNK → DNS at the bottom.
export function MobileLayout(p: LayoutInnerProps) {
  const rows = orderRosterRows(p.data.rows).slice(0, p.top);
  const counts = countRosterStatuses(p.data.rows);
  const total = p.data.rows.length;
  const tintColor = p.tint === "auto" ? hashTint(p.data.eventName ?? "") : null;
  const rootVars = tintColor
    ? ({ ...p.rootVars, "--ov-accent": tintColor } as React.CSSProperties)
    : p.rootVars;
  return (
    <div className="mobile-root" style={rootVars}>
      <header className="mobile-header">
        <div className="mobile-header__top">
          <span className="mobile-header__brand">TCU · LIVE</span>
          <span
            className={`mobile-header__badge ${
              p.finished ? "mobile-header__badge--fin" : "mobile-header__badge--live"
            }`}
          >
            {p.finished ? "FIN" : "LIVE"}
          </span>
        </div>
        {(p.raceName || p.raceDate) && (
          <div className="mobile-header__race">
            {p.raceName}
            {p.raceName && p.raceDate && " · "}
            {p.raceDate}
          </div>
        )}
        <div className="mobile-header__title">{p.data.eventName}</div>
        <div className="mobile-header__meta">
          {p.data.leaderLap != null && p.data.totalLaps > 0 && (
            <span className="mobile-header__lap">圈 {p.data.leaderLap}/{p.data.totalLaps}</span>
          )}
          <MobileClock />
          <span className="mobile-header__ago">更新 {fmtAgo(p.data.fetchedAt)}</span>
          {p.retryCount > 0 && <span className="mobile-header__error">⚠ retry {p.retryCount}</span>}
        </div>
        <div className="mobile-header__counts">
          <span className="mobile-count">總 {total}</span>
          {counts.FIN > 0 && <span className="mobile-count mobile-count--fin">完賽 {counts.FIN}</span>}
          {counts.PRG > 0 && <span className="mobile-count mobile-count--prg">進行 {counts.PRG}</span>}
          <span className="mobile-count mobile-count--dnf">DNF {counts.DNF}</span>
          {counts.UNK > 0 && <span className="mobile-count">未出發 {counts.UNK}</span>}
          <span className="mobile-count mobile-count--dns">DNS {counts.DNS}</span>
        </div>
      </header>

      <ul className="mobile-list" aria-live="polite">
        {rows.length === 0 && <li className="mobile-empty">尚無成績資料</li>}
        {rows.map((row, i) => {
          const hasTime = row.raceTime != null || (p.showGap && !!row.gapBehindLeader);
          const racing = row.status === "PRG" || row.status === "FIN";
          const showTime = hasTime && racing;
          const statusClass = racing && hasTime ? "" : `mobile-row--${row.status}`;
          const leaderClass = i === 0 && showTime && !p.finished ? "mobile-row--leader" : "";
          return (
            <li
              key={row.raceNo ?? `empty-${i}`}
              className={`mobile-row ${leaderClass} ${statusClass}`}
              data-race-no={row.raceNo}
            >
              <span className="mobile-rank">{row.rank ?? "—"}</span>
              <span className="mobile-bib">#{row.raceNo}</span>
              <span className="mobile-name">
                {row.name}
                {row.team && <span className="mobile-name__team">{row.team}</span>}
              </span>
              <span className="mobile-end">
                {showTime ? (
                  <>
                    {p.showLap && row.lap != null && <span className="mobile-lap">L{row.lap}</span>}
                    <span className="mobile-time">
                      {p.showGap && row.gapBehindLeader ? row.gapBehindLeader : row.raceTime ?? ""}
                    </span>
                  </>
                ) : (
                  <span className={`mobile-status mobile-status--${row.status}`}>
                    {STATUS_LABEL[row.status] ?? row.status}
                  </span>
                )}
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
