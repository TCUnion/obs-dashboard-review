import { useEffect, useState } from "react";
import { useDashboardStore } from "../store/dashboard";
import { hashTint } from "./shared";
import "./overlay.css";

interface HistoryRow {
  title: string | null;
  eventAt: string | null;
  category: string | null;
  rank: number | null;
  categoryRank: number | null;
  finishTime: string | null;
  status: string | null;
  highlight?: boolean;
}

function shortTitle(t: string | null): string {
  if (!t) return "—";
  return t.length > 24 ? t.slice(0, 24) + "…" : t;
}

// Prefer category rank ("A組第1") — better populated + more meaningful for
// division races than overall rank. Fall back to overall, then status.
function formatResult(r: HistoryRow): string {
  if (r.status && r.status !== "FIN") return r.status;
  if (r.categoryRank != null) {
    return `${r.category ? r.category + " " : ""}第${r.categoryRank}名`;
  }
  if (r.rank != null) return `總第${r.rank}名`;
  return "—";
}

/**
 * Athlete history card — a transparent OBS browser-source overlay showing a
 * rider's recent cross-race results. Either pin a rider with ?name=<name>, or
 * leave it to follow the current race leader (?follow=leader, the default).
 * Data via the read-only ai_obs DB through /api/athletes/history.
 */
export function AthleteOverlay() {
  const q = new URLSearchParams(typeof window !== "undefined" ? window.location.search : "");
  const pinnedName = q.get("name")?.trim() || null;
  const recent = Math.min(Math.max(Number(q.get("recent") ?? 3), 0), 6);
  const best = Math.min(Math.max(Number(q.get("best") ?? 2), 0), 4);

  const leaderName = useDashboardStore((s) => {
    const rows = s.race.leaderboard?.rows ?? [];
    const lead = rows.find((r) => r.finishStatus !== "DNF" && r.finishStatus !== "DNS");
    return lead?.name ?? null;
  });
  // Current division name drives the per-group accent, matching the leaderboard.
  const division = useDashboardStore((s) => s.race.leaderboard?.eventName ?? null);

  const name = pinnedName ?? leaderName;
  // ?accent=<hex> overrides; ?tint=off forces brand purple; else colour by group.
  const accentOverride = q.get("accent");
  const accent = accentOverride
    ? accentOverride.startsWith("#")
      ? accentOverride
      : `#${accentOverride}`
    : q.get("tint") === "off"
      ? "#9146FF"
      : hashTint(division ?? name ?? "");
  const rootStyle = { "--accent": accent } as React.CSSProperties;
  const [rows, setRows] = useState<HistoryRow[]>([]);

  useEffect(() => {
    if (!name) {
      setRows([]);
      return;
    }
    let alive = true;
    fetch(
      `/api/athletes/history?mode=mixed&recent=${recent}&best=${best}&name=${encodeURIComponent(name)}`
    )
      .then((r) => (r.ok ? r.json() : Promise.reject(r)))
      .then((d: { history: HistoryRow[] }) => {
        if (alive) setRows(d.history ?? []);
      })
      .catch(() => {
        if (alive) setRows([]);
      });
    return () => {
      alive = false;
    };
  }, [name, recent, best]);

  if (!name || rows.length === 0) {
    return <div className="athlete-overlay-root" style={rootStyle} />;
  }

  return (
    <div className="athlete-overlay-root" style={rootStyle}>
      <div className="athlete-card" key={name}>
        <div className="athlete-card-head">
          <span className="athlete-card-tag">選手戰績</span>
          <span className="athlete-card-name">{name}</span>
        </div>
        <ul className="athlete-card-list">
          {rows.map((r, i) => (
            <li key={i} className={`athlete-card-row${r.highlight ? " highlight" : ""}`}>
              <span className="athlete-card-race">
                {r.highlight && <span className="athlete-card-star">★</span>}
                {shortTitle(r.title)}
              </span>
              <span className="athlete-card-rank">{formatResult(r)}</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
