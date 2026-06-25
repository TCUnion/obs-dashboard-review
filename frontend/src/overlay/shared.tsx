import { useMemo } from "react";
import type {
  LayoutInnerProps,
  LeaderboardResponse,
  OverlayTheme,
  RaceLeaderRow,
  RaceLeaderStatus,
} from "./types";

export const ROW_HEIGHT = 78;
export const ROW_GAP = 10;
export const MAX_SLOTS = 50;

// Per-group tint: hash the event name into a stable color so each group keeps
// its own accent across the race. Shared by stage-results and mobile layouts.
export const STAGE_TINT_PALETTE = [
  "#e6394f", // Giro red
  "#f39c2c", // orange
  "#f5c518", // gold
  "#34d399", // green
  "#06b6d4", // teal
  "#3b82f6", // blue
  "#a855f7", // purple
  "#ec4899", // pink
] as const;

export function hashTint(seed: string): string {
  if (!seed) return STAGE_TINT_PALETTE[0];
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  return STAGE_TINT_PALETTE[h % STAGE_TINT_PALETTE.length];
}

export function themeVars(theme: OverlayTheme, accent: string): React.CSSProperties {
  let bg = "rgba(22,18,14,0.78)";
  let text = "#F2EDE3";
  if (theme === "light") {
    bg = "rgba(242,237,227,0.88)";
    text = "#16120E";
  } else if (theme === "transparent-only") {
    bg = "transparent";
  }
  return {
    "--ov-accent": accent,
    "--ov-bg": bg,
    "--ov-text": text,
    "--ov-row-h": `${ROW_HEIGHT}px`,
  } as React.CSSProperties;
}

export function fmtAgo(iso?: string): string {
  if (!iso) return "—";
  const diff = (Date.now() - Date.parse(iso)) / 1000;
  if (!isFinite(diff)) return "—";
  if (diff < 2) return "現在";
  return `${Math.floor(diff)}s ago`;
}

export function isRaceFinished(data: LeaderboardResponse | null): boolean {
  if (!data || data.rows.length === 0) return false;
  return data.rows.every((r) => r.status === "FIN" || r.status === "DNF" || r.status === "DNS");
}

export function buildSlots(rows: RaceLeaderRow[], top: number): (RaceLeaderRow | undefined)[] {
  const limit = Math.min(top, MAX_SLOTS);
  const slots: (RaceLeaderRow | undefined)[] = new Array(limit);
  for (let i = 0; i < limit; i++) slots[i] = rows[i];
  return slots;
}

export const ROSTER_STATUS_ORDER: Record<RaceLeaderStatus, number> = {
  PRG: 0,
  FIN: 1,
  DNF: 2,
  UNK: 3,
  DNS: 4,
};

export function orderRosterRows(rows: RaceLeaderRow[]): RaceLeaderRow[] {
  return [...rows].sort((a, b) => {
    const ag = ROSTER_STATUS_ORDER[a.status] ?? 99;
    const bg = ROSTER_STATUS_ORDER[b.status] ?? 99;
    if (ag !== bg) return ag - bg;
    if (a.rank != null && b.rank != null) return a.rank - b.rank;
    if (a.rank != null) return -1;
    if (b.rank != null) return 1;
    return String(a.raceNo).localeCompare(String(b.raceNo), undefined, { numeric: true });
  });
}

export function countRosterStatuses(rows: RaceLeaderRow[]): Record<RaceLeaderStatus, number> {
  const acc = { PRG: 0, FIN: 0, DNF: 0, DNS: 0, UNK: 0 } as Record<RaceLeaderStatus, number>;
  for (const r of rows) acc[r.status] = (acc[r.status] ?? 0) + 1;
  return acc;
}

export function optimalCols(n: number, aspect: number): number {
  if (n <= 0) return 1;
  return Math.max(1, Math.ceil(Math.sqrt(n * aspect)));
}

export function useRosterOrdered({
  rows,
  statuses,
  defaults,
  compact,
  compactThreshold,
}: {
  rows: RaceLeaderRow[];
  statuses: ReadonlyArray<RaceLeaderStatus> | undefined;
  defaults: ReadonlyArray<RaceLeaderStatus>;
  compact: "auto" | "on" | "off" | undefined;
  compactThreshold: number;
}) {
  const allowed = useMemo(
    () => new Set(statuses && statuses.length > 0 ? statuses : defaults),
    [statuses, defaults],
  );
  const ordered = useMemo(
    () => orderRosterRows(rows).filter((r) => allowed.has(r.status)),
    [rows, allowed],
  );
  const counters = useMemo(() => countRosterStatuses(rows), [rows]);
  const isCompact = compact === "on" || (compact !== "off" && ordered.length > compactThreshold);
  return { ordered, counters, isCompact };
}

export function Header({
  data,
  retryCount,
  finished,
  position,
}: {
  data: LeaderboardResponse;
  retryCount: number;
  finished: boolean;
  position: React.CSSProperties;
}) {
  return (
    <header className="overlay-header" style={position}>
      <span className="overlay-header__brand">TCU · LIVE</span>
      <span className="overlay-header__title">{data.eventName}</span>
      {data.leaderLap != null && data.totalLaps > 0 && (
        <span className="overlay-header__badge">L {data.leaderLap}/{data.totalLaps}</span>
      )}
      <span
        className={`overlay-header__badge ${finished ? "overlay-header__badge--fin" : "overlay-header__badge--live"}`}
      >
        {finished ? "FIN" : "LIVE"}
      </span>
      <span className="overlay-header__meta">{fmtAgo(data.fetchedAt)}</span>
      {retryCount > 0 && <span className="overlay-header__error">⚠ retry {retryCount}</span>}
    </header>
  );
}

export function Watermark() {
  return <div className="overlay-watermark">TCU TAIWAN CYCLING UNION</div>;
}

export function Row({
  row,
  index,
  showLap,
  showEta,
  showGap,
  finished,
}: {
  row: RaceLeaderRow | undefined;
  index: number;
  showLap: boolean;
  showEta: boolean;
  showGap: boolean;
  finished: boolean;
}) {
  const hidden = !row;
  const y = index * (ROW_HEIGHT + ROW_GAP);
  const statusClass =
    row?.status === "FIN" || row?.status === "DNF" || row?.status === "DNS"
      ? `overlay-slot--${row.status}`
      : "";
  const leaderClass = row && index === 0 && !finished ? "overlay-slot--leader" : "";
  return (
    <li
      className={`overlay-slot ${hidden ? "overlay-slot--hidden" : ""} ${leaderClass} ${statusClass}`}
      style={{ transform: `translateY(${y}px)` }}
      data-race-no={row?.raceNo ?? ""}
    >
      <span className="overlay-rank">{row?.rank ?? "—"}</span>
      <span className="overlay-bib">#{row?.raceNo ?? ""}</span>
      <span className="overlay-name">
        {row?.name ?? ""}
        {row?.team && <span className="overlay-name__team">{row.team}</span>}
      </span>
      <span className="overlay-lap">{showLap && row?.lap != null ? `L${row.lap}` : ""}</span>
      <span className="overlay-time">
        {showGap && row?.gapBehindLeader ? row.gapBehindLeader : row?.raceTime ?? ""}
      </span>
      <span className="overlay-eta">
        {showEta && !finished && row?.etaNext ? `ETA ${row.etaNext}` : ""}
      </span>
    </li>
  );
}

export type { LayoutInnerProps };
