import type { LayoutInnerProps, RaceLeaderRow } from "../types";

/**
 * Top 6 ceremony: 3-tier podium (P1/P2/P3) + flat row (P4/P5/P6).
 * Browser Source size: 1920×1080.
 */
export function PodiumLayout(p: LayoutInnerProps) {
  const ranked = p.data.rows
    .filter((r) => r.rank != null && r.status !== "DNS" && r.status !== "DNF")
    .sort((a, b) => (a.rank ?? 99) - (b.rank ?? 99))
    .slice(0, 6);
  const [p1, p2, p3, p4, p5, p6] = [
    ranked[0],
    ranked[1],
    ranked[2],
    ranked[3],
    ranked[4],
    ranked[5],
  ];
  const allFinished = ranked.length >= 3 && ranked.slice(0, 3).every((r) => r.status === "FIN");
  const minorRows = [p4, p5, p6];

  return (
    <div className="podium-root" style={p.rootVars}>
      <div className="podium-title">
        <span className="podium-title__brand">TCU</span>
        <span className="podium-title__event">{p.data.eventName}</span>
        <span className="podium-title__label">{allFinished ? "PODIUM" : "PROVISIONAL"}</span>
      </div>
      <div className="podium-stage">
        <PodiumStep rank={2} row={p2} medal="🥈" tier="silver" />
        <PodiumStep rank={1} row={p1} medal="🥇" tier="gold" />
        <PodiumStep rank={3} row={p3} medal="🥉" tier="bronze" />
      </div>
      <div className="podium-minor">
        {minorRows.map((row, i) => (
          <MinorRow key={i} rank={(i + 4) as 4 | 5 | 6} row={row} />
        ))}
      </div>
    </div>
  );
}

function PodiumStep({
  rank,
  row,
  medal,
  tier,
}: {
  rank: 1 | 2 | 3;
  row: RaceLeaderRow | undefined;
  medal: string;
  tier: "gold" | "silver" | "bronze";
}) {
  return (
    <div className={`podium-step podium-step--${tier}`}>
      <div className="podium-step__card">
        <div className="podium-step__medal">{medal}</div>
        <div className="podium-step__rank">P{rank}</div>
        {row ? (
          <>
            <div className="podium-step__bib">#{row.raceNo}</div>
            <div className="podium-step__name">{row.name}</div>
            {row.team && <div className="podium-step__team">{row.team}</div>}
            <div className="podium-step__time">{row.raceTime ?? "—"}</div>
          </>
        ) : (
          <div className="podium-step__pending">等待完賽…</div>
        )}
      </div>
      <div className="podium-step__block">{rank}</div>
    </div>
  );
}

function MinorRow({ rank, row }: { rank: 4 | 5 | 6; row: RaceLeaderRow | undefined }) {
  return (
    <div className="podium-minor__row">
      <div className="podium-minor__rank">P{rank}</div>
      {row ? (
        <>
          <div className="podium-minor__bib">#{row.raceNo}</div>
          <div className="podium-minor__name">{row.name}</div>
          {row.team && <div className="podium-minor__team">{row.team}</div>}
          <div className="podium-minor__time">{row.raceTime ?? "—"}</div>
        </>
      ) : (
        <div className="podium-minor__pending">—</div>
      )}
    </div>
  );
}
