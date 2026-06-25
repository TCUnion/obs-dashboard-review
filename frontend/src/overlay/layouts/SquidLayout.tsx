import { memo, useEffect, useMemo, useRef, useState } from "react";
import type { LayoutInnerProps, RaceLeaderRow } from "../types";
import { hashTint, optimalCols, useRosterOrdered } from "../shared";

const SQUID_DEFAULT_STATUSES: ReadonlyArray<RaceLeaderRow["status"]> = ["PRG", "UNK", "FIN", "DNF", "DNS"];
const SQUID_COMPACT_THRESHOLD = 120;

type SquidTileProps = {
  raceNo: string;
  name: string;
  team: string | null;
  status: RaceLeaderRow["status"];
  rank: number | null;
  flash: boolean;
  compact: boolean;
};

const SquidTile = memo(function SquidTile({ raceNo, name, team, status, rank, flash, compact }: SquidTileProps) {
  const cls = status.toLowerCase();
  const flashCls = flash ? " flash" : "";
  const compactCls = compact ? " compact" : "";
  return (
    <div className={`squid-tile ${cls}${flashCls}${compactCls}`}>
      <div className="squid-bib">{String(raceNo).padStart(3, "0")}</div>
      {status === "FIN" && rank != null && <div className="squid-rank">P{rank}</div>}
      <div className="squid-name">{name}</div>
      <svg className="squid-avatar" viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="12" cy="8" r="4" fill="currentColor" />
        <path d="M4 22c0-4.4 3.6-8 8-8s8 3.6 8 8" fill="currentColor" />
      </svg>
      <div className="squid-team">{team ?? ""}</div>
      {status === "DNF" && (
        <svg className="squid-x" viewBox="0 0 100 100" preserveAspectRatio="none">
          <line x1="8" y1="8" x2="92" y2="92" stroke="currentColor" strokeWidth="10" strokeLinecap="round" />
          <line x1="92" y1="8" x2="8" y2="92" stroke="currentColor" strokeWidth="10" strokeLinecap="round" />
        </svg>
      )}
    </div>
  );
});

const pad2 = (n: number) => String(n).padStart(2, "0");
const WEEKDAY_ZH = ["日", "一", "二", "三", "四", "五", "六"];

// Live wall clock: current date + time, ticks every second (no network).
function SquidClock() {
  const [now, setNow] = useState("");
  useEffect(() => {
    const tick = () => {
      const d = new Date();
      setNow(
        `${d.getFullYear()}/${pad2(d.getMonth() + 1)}/${pad2(d.getDate())} (${WEEKDAY_ZH[d.getDay()]}) ` +
          `${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`,
      );
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, []);
  return <span className="squid-clock">{now}</span>;
}

export function SquidLayout(p: LayoutInnerProps) {
  const rows = p.data.rows ?? [];
  const { ordered: filtered, counters, isCompact: compactOn } = useRosterOrdered({
    rows,
    statuses: p.rosterStatuses,
    defaults: SQUID_DEFAULT_STATUSES,
    compact: p.rosterCompact,
    compactThreshold: SQUID_COMPACT_THRESHOLD,
  });
  const ordered = useMemo(
    () =>
      [...filtered].sort((a, b) =>
        String(a.raceNo).localeCompare(String(b.raceNo), undefined, { numeric: true }),
      ),
    [filtered],
  );
  const total = rows.length;
  const survival = (counters.PRG ?? 0) + (counters.UNK ?? 0) + (counters.FIN ?? 0);
  const eliminated = (counters.DNF ?? 0) + (counters.DNS ?? 0);
  const finished = counters.FIN ?? 0;

  const prevStatusRef = useRef<Map<string, RaceLeaderRow["status"]>>(new Map());
  const [flashSet, setFlashSet] = useState<Set<string>>(new Set());
  useEffect(() => {
    const prev = prevStatusRef.current;
    const newlyDnf: string[] = [];
    for (const r of rows) {
      const before = prev.get(r.raceNo);
      if (before !== undefined && before !== "DNF" && r.status === "DNF") newlyDnf.push(r.raceNo);
      prev.set(r.raceNo, r.status);
    }
    if (newlyDnf.length === 0) return;
    setFlashSet((s) => {
      const next = new Set(s);
      for (const k of newlyDnf) next.add(k);
      return next;
    });
    const timer = setTimeout(() => {
      setFlashSet((s) => {
        const next = new Set(s);
        for (const k of newlyDnf) next.delete(k);
        return next;
      });
    }, 1400);
    return () => clearTimeout(timer);
  }, [rows]);

  // Grid layout: 1920×1080 stage − 40px side pad × 2 = 1840 wide; 1080 − 220
  // header − 24 pad = 836 tall. Hard-coded in overlay.css; only cols needs JS.
  const cols = optimalCols(Math.max(1, ordered.length), 1840 / 836);
  // Lock the row count so the grid divides the fixed-height area into exactly
  // the rows we need — paired with minmax(0,1fr) in CSS, tiles shrink to fit
  // any roster size instead of overflowing the stage.
  const gridRows = Math.max(1, Math.ceil(Math.max(1, ordered.length) / cols));

  const tintColor = p.tint === "auto" ? hashTint(p.data.eventName ?? "") : null;
  const squidBg = p.theme === "dark" ? "#000" : p.theme === "light" ? "#f2ede3" : "transparent";
  const squidVars = {
    ...p.rootVars,
    "--squid-cols": cols,
    "--squid-rows": gridRows,
    "--squid-bg": squidBg,
    ...(tintColor ? { "--squid-accent": tintColor } : {}),
  } as React.CSSProperties;
  const stageCls = compactOn ? "squid-stage compact" : "squid-stage";

  return (
    <div className={`overlay-root${p.theme === "dark" ? " squid-bg-solid" : ""}`} style={squidVars}>
      <div className={stageCls}>
        <div className="squid-header">
          {p.raceName && <div className="squid-clock-race">{p.raceName}</div>}
          <SquidClock />
          <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 4 }}>
            <div className="squid-title-zh">
              {p.rosterTitle
                ? p.rosterTitle
                : (p.data.eventName ? p.data.eventName + " " : "") + "參賽者現況"}
            </div>
            <div className="squid-title-en">
              {[p.raceName, "PLAYER STATUS"].filter(Boolean).join(" · ")}
            </div>
          </div>
          <div className="squid-counters">
            <div className="squid-counter total">
              <div className="squid-counter-num">{String(total).padStart(3, "0")}</div>
              <div className="squid-counter-label">TOTAL</div>
            </div>
            <div className="squid-counter surv">
              <div className="squid-counter-num">{String(survival).padStart(3, "0")}</div>
              <div className="squid-counter-label">SURVIVAL</div>
            </div>
            <div className="squid-counter fin">
              <div className="squid-counter-num">{String(finished).padStart(3, "0")}</div>
              <div className="squid-counter-label">FINISHED</div>
            </div>
            <div className="squid-counter elim">
              <div className="squid-counter-num">{String(eliminated).padStart(3, "0")}</div>
              <div className="squid-counter-label">ELIMINATED</div>
            </div>
          </div>
        </div>
        <div className="squid-grid">
          {ordered.map((r) => (
            <SquidTile
              key={r.raceNo}
              raceNo={r.raceNo}
              name={r.name}
              team={r.team ?? null}
              status={r.status}
              rank={r.rank ?? null}
              flash={flashSet.has(r.raceNo)}
              compact={compactOn}
            />
          ))}
        </div>
      </div>
    </div>
  );
}
