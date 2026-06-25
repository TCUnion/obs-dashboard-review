import { useDashboardStore } from "../store/dashboard";
import type { RaceCrossingEvent } from "../types/state";

/**
 * Bottom marquee overlay — announces each timing-line crossing.
 * URL: /overlay/ticker  · transparent background for OBS browser source.
 *
 * Per crossing shows: 使用時間 (race time), 均速 (avg km/h), 排名 (rank).
 * Add as a full-width browser source pinned to the bottom (e.g. 1920×120).
 */
export function OverlayTicker() {
  const crossings = useDashboardStore((s) => s.race.crossings);

  // Seamless loop needs the strip duplicated; guard the empty state.
  const items = crossings.length > 0 ? crossings : [];
  const loop = items.length > 0 ? [...items, ...items] : [];
  // Slower strip for fewer items so it never whips past; ~3.5s per item.
  const durationS = Math.max(12, items.length * 3.5);

  return (
    <div className="ticker-root">
      <style>{`
        html, body, #root { background: transparent !important; margin: 0; padding: 0; }
        .ticker-root {
          position: fixed; left: 0; right: 0; bottom: 0;
          font-family: 'PingFang TC', 'Noto Sans TC', 'Helvetica Neue', sans-serif;
          color: #fff;
        }
        .ticker-bar {
          display: flex; align-items: center; gap: 10px;
          background: linear-gradient(90deg, rgba(12,12,16,0.96), rgba(20,20,28,0.92));
          border-top: 3px solid #ff6b1a;
          padding: 10px 0;
          overflow: hidden;
          white-space: nowrap;
          position: relative;
        }
        .ticker-tag {
          flex: 0 0 auto;
          position: relative; z-index: 2;
          background: #ff6b1a; color: #111;
          font-weight: 800; font-size: 18px; letter-spacing: 1px;
          padding: 8px 16px; margin-left: 12px; border-radius: 4px;
          text-transform: uppercase;
          box-shadow: 8px 0 16px rgba(12,12,16,0.95);
        }
        .ticker-track {
          display: inline-flex; align-items: center; gap: 34px;
          padding-left: 34px;
          position: relative; z-index: 1;
          animation: ticker-scroll ${durationS}s linear infinite;
          will-change: transform;
        }
        @keyframes ticker-scroll {
          from { transform: translateX(0); }
          to   { transform: translateX(-50%); }
        }
        .cross { display: inline-flex; align-items: baseline; gap: 12px; }
        .cross .bib {
          font-weight: 800; font-size: 22px; color: #ff6b1a;
        }
        .cross .name { font-weight: 700; font-size: 22px; }
        .cross .team { font-size: 15px; color: #b8b8c0; }
        .cross .stat { font-size: 19px; font-weight: 600; }
        .cross .stat .k { color: #8a8a93; font-size: 14px; margin-right: 3px; }
        .cross .rank {
          font-weight: 800; font-size: 19px; color: #ffd34d;
        }
        .cross .sep { color: #4a4a52; font-size: 16px; }
        .ticker-empty {
          padding: 16px 24px; font-size: 18px; color: #b8b8c0; font-weight: 600;
        }
      `}</style>

      <div className="ticker-bar">
        <span className="ticker-tag">● LIVE 計時</span>
        {loop.length === 0 ? (
          <span className="ticker-empty">等待選手通過計時線…</span>
        ) : (
          <div className="ticker-track">
            {loop.map((c, i) => (
              <CrossItem key={`${c.id}-${i}`} c={c} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function CrossItem({ c }: { c: RaceCrossingEvent }) {
  return (
    <span className="cross">
      <span className="bib">#{c.raceNo}</span>
      <span className="name">{c.name}</span>
      {c.team && <span className="team">{c.team}</span>}
      <span className="sep">|</span>
      <span className="stat">
        <span className="k">時間</span>
        {c.usedTime}
      </span>
      {c.avgSpeedKmh != null && (
        <span className="stat">
          <span className="k">均速</span>
          {c.avgSpeedKmh.toFixed(1)} km/h
        </span>
      )}
      {c.rank != null && (
        <span className="rank">
          <span className="k" style={{ color: "#8a8a93", fontSize: 14, marginRight: 3 }}>
            排名
          </span>
          {c.rank}
        </span>
      )}
    </span>
  );
}
