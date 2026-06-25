import { Header, ROW_GAP, ROW_HEIGHT, Row } from "../shared";
import type { LayoutInnerProps } from "../types";

export function BottomLayout(p: LayoutInnerProps) {
  const limit = Math.min(Math.max(1, p.top), 5);
  const rows = p.data.rows.slice(0, limit);
  const listHeight = limit * (ROW_HEIGHT + ROW_GAP);
  return (
    <div className="overlay-root" style={p.rootVars}>
      <Header
        data={p.data}
        retryCount={p.retryCount}
        finished={p.finished}
        position={{ bottom: 36 + listHeight + 16, left: 48 }}
      />
      <ul
        className="overlay-list"
        aria-live="polite"
        style={{ bottom: 36, left: 48, right: 48, width: 1824, height: listHeight }}
      >
        {Array.from({ length: limit }).map((_, i) => (
          <Row
            key={rows[i]?.raceNo ?? `empty-${i}`}
            row={rows[i]}
            index={i}
            showLap={p.showLap}
            showEta={p.showEta}
            showGap={p.showGap}
            finished={p.finished}
          />
        ))}
      </ul>
    </div>
  );
}
