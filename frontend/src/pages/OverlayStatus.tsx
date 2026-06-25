import { useEffect, useMemo, useRef, useState } from "react";
import autoAnimate from "@formkit/auto-animate";
import { useDashboardStore } from "../store/dashboard";
import type { RaceLeaderRow } from "../types/state";

/** Optimal column count to pack N tiles into the given aspect ratio (w/h). */
function optimalCols(n: number, aspect: number): number {
  if (n <= 0) return 1;
  // cols × rows ≈ n; cols/rows ≈ aspect → cols ≈ sqrt(n * aspect)
  return Math.max(1, Math.ceil(Math.sqrt(n * aspect)));
}

/**
 * Tile-grid roster overlay. Every athlete is a tile. Active racers (RAC) and
 * finishers (FIN) are bright; non-starters and disqualified ones (DNS / DSQ /
 * DNF) collapse to the back in muted gray.
 *
 * URL: /overlay/status
 * Designed for big OBS Browser Sources (e.g. 1800×1080 fullscreen).
 * Tiles auto-fill the canvas — minmax(160px, 1fr).
 */
export function OverlayStatus() {
  const leaderboard = useDashboardStore((s) => s.race.leaderboard);
  const events = useDashboardStore((s) => s.race.events);
  const binding = useDashboardStore((s) => s.race.binding);

  const gridRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (gridRef.current) {
      autoAnimate(gridRef.current, { duration: 320, easing: "ease-in-out" });
    }
  }, []);

  const eventMeta = events.find((e) => e.eventId === binding.eventId);
  const eventName = eventMeta?.displayName ?? leaderboard?.eventName ?? "—";
  const allRows = leaderboard?.rows ?? [];

  const ordered = useMemo(() => orderRows(allRows), [allRows]);
  const counters = useMemo(() => countByStatus(allRows), [allRows]);

  // Viewport-aware column count: pack tiles so they fill the canvas without
  // scrolling. Recompute on resize so OBS source resizing works live.
  const [viewport, setViewport] = useState({
    w: typeof window !== "undefined" ? window.innerWidth : 1500,
    h: typeof window !== "undefined" ? window.innerHeight : 1080,
  });
  useEffect(() => {
    const onResize = () => setViewport({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  const aspect = viewport.w / Math.max(1, viewport.h);
  const cols = optimalCols(ordered.length, aspect);

  // Scale tile font with cell size — smaller tiles get smaller text.
  // Approx cell width = (viewport.w - 44 padding - gap*(cols-1)) / cols
  const cellW = (viewport.w - 44 - 8 * (cols - 1)) / Math.max(1, cols);
  const nameFontPx = Math.max(13, Math.min(22, cellW * 0.13));
  const bibFontPx = Math.max(16, Math.min(34, cellW * 0.20));
  const teamFontPx = Math.max(10, Math.min(15, cellW * 0.09));

  // Static CSS is hoisted once (OVERLAY_STATUS_CSS); the four layout-dependent values
  // ride in as CSS variables so a 1Hz leaderboard update or a resize no longer rebuilds
  // and re-parses the whole ~150-line stylesheet every render.
  const rootStyle = {
    "--cols": cols,
    "--bib-font": `${bibFontPx}px`,
    "--name-font": `${nameFontPx}px`,
    "--team-font": `${teamFontPx}px`,
  } as React.CSSProperties;

  return (
    <div className="status-root" style={rootStyle}>
      <style>{OVERLAY_STATUS_CSS}</style>

      <div className="status-card">
        <div className="status-header">
          <div className="event-name">{eventName}</div>
          <div className="counters">
            {counters.RAC > 0 && <span className="counter rac">場上 {counters.RAC}</span>}
            {counters.FIN > 0 && <span className="counter fin">完賽 {counters.FIN}</span>}
            {counters.DNF > 0 && <span className="counter dnf">DNF {counters.DNF}</span>}
            {counters.DSQ > 0 && <span className="counter dsq">DSQ {counters.DSQ}</span>}
            {counters.DNS > 0 && <span className="counter dns">未起 {counters.DNS}</span>}
          </div>
        </div>

        <div className="grid" ref={gridRef}>
          {ordered.length === 0 ? (
            <div className="empty">等待參賽者…</div>
          ) : (
            ordered.map((r) => {
              const code = (r.finishStatus ?? "DNS").toUpperCase();
              const cls = code.toLowerCase();
              return (
                <div key={r.raceNo} className={`tile ${cls}`}>
                  {r.rank != null && <div className="rank-corner">P{r.rank}</div>}
                  <div className="status-pill">{code}</div>
                  <div className="bib">#{r.raceNo}</div>
                  <div className="name">{r.name}</div>
                  <div className="team">{r.team ?? ""}</div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}

// ── static stylesheet (hoisted; dynamic layout values arrive as CSS variables) ──
const OVERLAY_STATUS_CSS = `
        html, body, #root { background: transparent !important; margin: 0; padding: 0; }
        .status-root {
          font-family: 'PingFang TC', 'Noto Sans TC', 'Helvetica Neue', sans-serif;
          color: white;
          padding: 18px 22px;
          height: 100vh;
          box-sizing: border-box;
          display: flex; flex-direction: column;
        }
        .status-card {
          background: rgba(20, 20, 24, 0.92);
          border-radius: 14px;
          box-shadow: 0 6px 28px rgba(0,0,0,0.65);
          backdrop-filter: blur(8px);
          flex: 1; min-height: 0;
          display: flex; flex-direction: column;
        }
        .status-header {
          padding: 14px 18px 12px;
          border-bottom: 1px solid rgba(255,255,255,0.08);
          display: flex; align-items: baseline; gap: 12px;
          flex-shrink: 0;
        }
        .event-name {
          font-size: 22px; font-weight: 800; color: #FF6B1A;
          letter-spacing: 0.5px;
          flex: 1;
          white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
        }
        .counters {
          display: flex; gap: 10px;
          font-size: 13px; font-weight: 700;
          font-variant-numeric: tabular-nums;
        }
        .counter {
          padding: 3px 9px; border-radius: 5px; letter-spacing: 0.4px;
        }
        .counter.rac { background: rgba(255,107,26,0.20); color: #FF6B1A; }
        .counter.fin { background: rgba(48,176,99,0.20); color: #4ade80; }
        .counter.dnf { background: rgba(220,60,60,0.20); color: #ef6a6a; }
        .counter.dsq { background: rgba(240,200,0,0.20); color: #f5cd2f; }
        .counter.dns { background: rgba(120,120,120,0.22); color: #a0a0a0; }

        .grid {
          padding: 14px 18px 18px;
          display: grid;
          grid-template-columns: repeat(var(--cols), 1fr);
          grid-auto-rows: 1fr;
          gap: 8px;
          flex: 1;
          min-height: 0;
        }

        .tile {
          background: rgba(40,40,46,0.7);
          border: 1px solid rgba(255,255,255,0.06);
          border-radius: 8px;
          padding: 10px 12px;
          display: grid;
          grid-template-columns: minmax(38px, auto) 1fr;
          column-gap: 10px;
          row-gap: 2px;
          align-items: center;
          min-width: 0; min-height: 0;
          transition: opacity 0.3s, transform 0.3s;
        }
        .tile > * { min-width: 0; }

        .bib {
          font-size: var(--bib-font); font-weight: 800;
          color: rgba(255,255,255,0.85);
          font-variant-numeric: tabular-nums;
          text-align: center;
          grid-row: 1 / span 2;
          line-height: 1.05;
        }
        .name {
          font-size: var(--name-font); font-weight: 700;
          color: rgba(255,255,255,0.92);
          white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
        }
        .team {
          font-size: var(--team-font); font-weight: 500;
          color: rgba(255,255,255,0.55);
          white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
        }
        .status-pill {
          position: absolute;
          top: 6px; right: 8px;
          font-size: 9px; font-weight: 800;
          padding: 1px 5px; border-radius: 3px;
          letter-spacing: 0.5px;
        }
        .tile { position: relative; }

        /* RAC — bright orange accent */
        .tile.rac {
          background: linear-gradient(135deg, rgba(255,107,26,0.32), rgba(255,107,26,0.12));
          border-color: rgba(255,107,26,0.45);
        }
        .tile.rac .bib { color: #fff; text-shadow: 0 0 6px rgba(255,107,26,0.6); }
        .tile.rac .name { color: #fff; }
        .tile.rac .status-pill { background: rgba(255,107,26,0.85); color: #fff; }

        /* FIN — green */
        .tile.fin {
          background: linear-gradient(135deg, rgba(48,176,99,0.28), rgba(48,176,99,0.10));
          border-color: rgba(48,176,99,0.45);
        }
        .tile.fin .bib { color: #4ade80; }
        .tile.fin .name { color: #fff; }
        .tile.fin .status-pill { background: rgba(48,176,99,0.85); color: #fff; }

        /* DNF — red, dim */
        .tile.dnf {
          background: rgba(220,60,60,0.10);
          border-color: rgba(220,60,60,0.30);
          opacity: 0.55;
        }
        .tile.dnf .bib, .tile.dnf .name { color: rgba(255,170,170,0.85); }
        .tile.dnf .status-pill { background: rgba(220,60,60,0.85); color: #fff; }

        /* DSQ — yellow, dim */
        .tile.dsq {
          background: rgba(240,200,0,0.10);
          border-color: rgba(240,200,0,0.30);
          opacity: 0.55;
        }
        .tile.dsq .bib { color: #f5cd2f; }
        .tile.dsq .name { color: rgba(255,235,150,0.9); }
        .tile.dsq .status-pill { background: rgba(240,200,0,0.85); color: #1a1a1a; }

        /* DNS — gray, very dim */
        .tile.dns {
          background: rgba(60,60,68,0.45);
          border-color: rgba(120,120,120,0.18);
          opacity: 0.45;
        }
        .tile.dns .bib, .tile.dns .name { color: rgba(180,180,180,0.75); }
        .tile.dns .team { color: rgba(140,140,140,0.55); }

        .rank-corner {
          position: absolute;
          top: 4px; left: 6px;
          font-size: 10px; font-weight: 800;
          color: rgba(255,255,255,0.45);
          font-variant-numeric: tabular-nums;
        }
        .tile.rac .rank-corner, .tile.fin .rank-corner { color: rgba(255,255,255,0.85); }

        .empty {
          padding: 40px 18px;
          text-align: center;
          color: rgba(255,255,255,0.4);
        }
      `;

// ── helpers ──────────────────────────────────────────────────────────────

const STATUS_ORDER: Record<string, number> = {
  RAC: 0,
  FIN: 1,
  DNF: 2,
  DSQ: 3,
  DNS: 4,
};

function orderRows(rows: RaceLeaderRow[]): RaceLeaderRow[] {
  return [...rows].sort((a, b) => {
    const ag = STATUS_ORDER[a.finishStatus ?? "DNS"] ?? 99;
    const bg = STATUS_ORDER[b.finishStatus ?? "DNS"] ?? 99;
    if (ag !== bg) return ag - bg;
    // Within active group, sort by rank; within inactive, by raceNo
    if (a.rank != null && b.rank != null) return a.rank - b.rank;
    if (a.rank != null) return -1;
    if (b.rank != null) return 1;
    return a.raceNo.localeCompare(b.raceNo, undefined, { numeric: true });
  });
}

function countByStatus(rows: RaceLeaderRow[]): Record<string, number> {
  const acc: Record<string, number> = { RAC: 0, FIN: 0, DNF: 0, DSQ: 0, DNS: 0 };
  for (const r of rows) {
    const code = (r.finishStatus ?? "DNS").toUpperCase();
    acc[code] = (acc[code] ?? 0) + 1;
  }
  return acc;
}
