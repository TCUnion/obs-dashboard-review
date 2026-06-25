import { Header } from "../shared";
import type { LayoutInnerProps } from "../types";

export function TickerLayout(p: LayoutInnerProps) {
  const items = p.data.rows.slice(0, 20);
  return (
    <div className="overlay-root" style={p.rootVars}>
      <Header data={p.data} retryCount={p.retryCount} finished={p.finished} position={{ top: 32, left: 48 }} />
      <div className="overlay-ticker" role="status" aria-label="Race ticker">
        <div className="overlay-ticker__track">
          {[...items, ...items].map((row, i) => (
            <span key={i} className="overlay-ticker__item">
              <span className="overlay-ticker__rank">{row.rank}.</span>
              <span>#{row.raceNo}</span>
              <span>{row.name}</span>
              <span>{row.gapBehindLeader ?? row.raceTime ?? ""}</span>
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}
