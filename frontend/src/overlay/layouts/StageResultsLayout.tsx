import { hashTint } from "../shared";
import type { LayoutInnerProps, RaceLeaderRow } from "../types";

/**
 * Giro d'Italia-style stage results panel.
 * Left-anchored panel, header w/ stage label + PROVISIONAL/FINAL,
 * up to 10 rows: rank · bib pill · firstName + LASTNAME · team code · time/+gap.
 * Enter animation: panel slides down, rows stagger from left.
 * Browser Source size: 1920×1080 (transparent).
 */
export function StageResultsLayout(p: LayoutInnerProps) {
  const ranked = p.data.rows
    .filter((r) => r.rank != null && r.status !== "DNS" && r.status !== "DNF")
    .sort((a, b) => (a.rank ?? 99) - (b.rank ?? 99))
    .slice(0, Math.min(Math.max(1, p.top), 10));
  const allFinished = ranked.length > 0 && ranked.every((r) => r.status === "FIN");
  const stageLabel = (p.data.eventName ?? "STAGE").toUpperCase();
  const leaderTimeSec = ranked[0]?.raceTimeSec ?? null;
  const tintColor = p.tint === "auto" ? hashTint(p.data.eventName ?? "") : null;
  const stageVars = tintColor
    ? ({ ...p.rootVars, "--stage-accent": tintColor } as React.CSSProperties)
    : p.rootVars;

  return (
    <div className="stage-results-root" style={stageVars}>
      <div className="stage-results-panel">
        <div className="stage-results-header">
          <div className="stage-results-header__top">
            <span className="stage-results-header__stage">{stageLabel}</span>
            <span className="stage-results-header__status">
              {allFinished ? "FINAL" : "PROVISIONAL"}
            </span>
          </div>
          <div className="stage-results-header__title">STAGE RESULTS</div>
          <div className="stage-results-header__underline" />
        </div>
        <ol className="stage-results-list">
          {ranked.map((r, i) => (
            <Row key={r.raceNo} row={r} index={i} leaderTimeSec={leaderTimeSec} />
          ))}
          {ranked.length === 0 && (
            <li className="stage-results-empty">等待第一位選手通過終點…</li>
          )}
        </ol>
      </div>
    </div>
  );
}

function splitName(full: string): { first: string; last: string } {
  const parts = full.trim().split(/\s+/);
  if (parts.length === 1) return { first: "", last: parts[0] };
  return { first: parts[0], last: parts.slice(1).join(" ") };
}

function teamCode(team: string | null): string {
  if (!team) return "—";
  const cleaned = team.replace(/[\s·\-_/\\]+/g, " ").trim();
  const words = cleaned.split(" ").filter(Boolean);
  if (words.length === 0) return "—";
  if (words.length === 1) return words[0].slice(0, 3).toUpperCase();
  return words
    .slice(0, 3)
    .map((w) => w[0])
    .join("")
    .toUpperCase();
}

function gapLabel(row: RaceLeaderRow, leaderTimeSec: number | null): string {
  if (row.rank === 1) return row.raceTime ?? "—";
  if (
    row.timeBehindLeaderSec != null &&
    row.timeBehindLeaderSec >= 0 &&
    row.timeBehindLeaderSec < 1
  ) {
    return "ST";
  }
  if (
    leaderTimeSec != null &&
    row.raceTimeSec != null &&
    Math.abs(row.raceTimeSec - leaderTimeSec) < 1
  ) {
    return "ST";
  }
  if (row.gapBehindLeader) return row.gapBehindLeader;
  return row.raceTime ?? "—";
}

function Row({
  row,
  index,
  leaderTimeSec,
}: {
  row: RaceLeaderRow;
  index: number;
  leaderTimeSec: number | null;
}) {
  const { first, last } = splitName(row.name);
  return (
    <li className="stage-results-row" style={{ animationDelay: `${300 + index * 70}ms` }}>
      <span className="stage-results-row__rank">{row.rank}.</span>
      <span className="stage-results-row__bib">#{row.raceNo}</span>
      <span className="stage-results-row__name">
        {first && <span className="stage-results-row__first">{first} </span>}
        <span className="stage-results-row__last">{last}</span>
      </span>
      <span className="stage-results-row__team">{teamCode(row.team)}</span>
      <span className="stage-results-row__time">{gapLabel(row, leaderTimeSec)}</span>
    </li>
  );
}
