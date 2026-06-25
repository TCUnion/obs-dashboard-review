import { buildSlots, Header, Row, Watermark } from "../shared";
import type { LayoutInnerProps } from "../types";

export function FullLayout(p: LayoutInnerProps) {
  const slots = buildSlots(p.data.rows, p.top);
  return (
    <div className="overlay-root" style={p.rootVars}>
      <Header data={p.data} retryCount={p.retryCount} finished={p.finished} position={{ top: 48, left: 48 }} />
      <ul
        className="overlay-list"
        aria-live="polite"
        style={{ top: 160, left: 48, right: 48, width: 1824, height: 880 }}
      >
        {slots.map((row, i) => (
          <Row
            key={row?.raceNo ?? `empty-${i}`}
            row={row}
            index={i}
            showLap={p.showLap}
            showEta={p.showEta}
            showGap={p.showGap}
            finished={p.finished}
          />
        ))}
      </ul>
      <Watermark />
    </div>
  );
}
