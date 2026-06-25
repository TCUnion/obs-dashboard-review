import { useEffect, useRef, useState } from "react";
import { useDashboardStore } from "../store/dashboard";
import type { RaceBindingState } from "../types/state";

async function patchBinding(patch: Partial<RaceBindingState>) {
  try {
    await fetch("/api/race/binding", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(patch),
    });
  } catch {
    // WS will eventually re-sync state
  }
}

async function patchSimulation(patch: {
  enabled?: boolean;
  speedMultiplier?: number;
  restart?: boolean;
  raceId?: string;
}) {
  try {
    await fetch("/api/race/simulation", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(patch),
    });
  } catch {
    // ignore
  }
}

const OVERLAY_LINKS = [
  { label: "排行榜", path: "/overlay/leaderboard" },
  { label: "狀態", path: "/overlay/status" },
  { label: "跑馬燈", path: "/overlay/ticker" },
];

/** OBS browser-source overlay URLs with one-click copy. */
function OverlayLinks() {
  const [copied, setCopied] = useState<string | null>(null);
  const origin = typeof window !== "undefined" ? window.location.origin : "";

  async function copy(path: string) {
    try {
      await navigator.clipboard.writeText(origin + path);
      setCopied(path);
      setTimeout(() => setCopied(null), 1200);
    } catch {
      // clipboard blocked — ignore
    }
  }

  return (
    <div className="flex items-center gap-2 text-[10px] flex-wrap">
      <span className="text-muted">OBS Overlay 連結:</span>
      {OVERLAY_LINKS.map((o) => (
        <button
          key={o.path}
          onClick={() => copy(o.path)}
          title={origin + o.path}
          className="px-2 py-1 rounded bg-surface text-muted hover:bg-border font-mono transition-colors"
        >
          {copied === o.path ? "✓ 已複製" : `📋 ${o.label}`}
        </button>
      ))}
    </div>
  );
}

function formatSimClock(ms: number): string {
  const s = Math.floor(ms / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = s % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(ss).padStart(2, "0")}`;
}

export function RaceResults() {
  const races = useDashboardStore((s) => s.race.races);
  const events = useDashboardStore((s) => s.race.events);
  const binding = useDashboardStore((s) => s.race.binding);
  const leaderboard = useDashboardStore((s) => s.race.leaderboard);
  const sim = useDashboardStore((s) => s.race.simulation);
  // Sim replays a *fixture* race's data. The real 苗栗 race (19554) has no data until
  // race day, so default "" = bound race, but let the operator pick a past race with
  // data (e.g. 19267) to rehearse the full live flow now.
  const [simRaceId, setSimRaceId] = useState("");

  const top10 = (leaderboard?.rows ?? []).slice(0, 10);

  // Tick once a second so the "Xs ago" freshness badge stays live between fetches
  // (it only re-rendered on a new leaderboard before, so it sat frozen).
  const [, setTick] = useState(0);
  useEffect(() => {
    if (!leaderboard || sim.enabled) return;
    const id = setInterval(() => setTick((t) => t + 1), 1000);
    return () => clearInterval(id);
  }, [leaderboard, sim.enabled]);

  const fetchedAgo = leaderboard
    ? Math.max(0, Math.round((Date.now() - leaderboard.fetchedAt) / 1000))
    : null;

  // Flash newly-changed rows
  const prevRowsRef = useRef<Record<string, number | null>>({});
  const [flashRows, setFlashRows] = useState<Set<string>>(new Set());
  useEffect(() => {
    if (!leaderboard) return;
    const changed = new Set<string>();
    const next: Record<string, number | null> = {};
    for (const row of leaderboard.rows) {
      next[row.raceNo] = row.rank;
      if (prevRowsRef.current[row.raceNo] !== row.rank) {
        changed.add(row.raceNo);
      }
    }
    prevRowsRef.current = next;
    if (changed.size > 0) {
      setFlashRows(changed);
      const t = setTimeout(() => setFlashRows(new Set()), 800);
      return () => clearTimeout(t);
    }
  }, [leaderboard]);

  const simBadge = sim.enabled ? (
    <span className="px-1.5 py-0.5 rounded bg-purple-900/60 text-purple-300 font-medium">
      🧪 SIM · {formatSimClock(sim.simElapsedMs)} · {sim.speedMultiplier}x
    </span>
  ) : null;

  return (
    <div className="flex flex-col gap-3 p-4 rounded-xl bg-card border border-border h-full overflow-hidden">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <h2 className="text-xs font-semibold uppercase tracking-widest text-muted">
          Race Live
        </h2>
        <div className="flex items-center gap-2 text-[10px]">
          {simBadge}
          {leaderboard && !sim.enabled && (
            <span className="px-1.5 py-0.5 rounded bg-green-900/50 text-green-400 font-medium">
              {fetchedAgo}s ago
            </span>
          )}
          <label className="flex items-center gap-1 text-muted cursor-pointer">
            <input
              type="checkbox"
              checked={binding.autoSwitch}
              onChange={(e) => patchBinding({ autoSwitch: e.target.checked })}
              className="accent-accent"
            />
            <span>AI 自動切組</span>
          </label>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <select
          value={binding.raceId ?? ""}
          onChange={(e) => patchBinding({ raceId: e.target.value || null, eventId: null })}
          className="px-2 py-1 rounded bg-surface text-xs border border-border"
        >
          <option value="">— 選賽事 —</option>
          {races.map((r) => (
            <option key={r.raceId} value={r.raceId}>
              {r.name}
            </option>
          ))}
        </select>

        <select
          value={binding.eventId ?? ""}
          onChange={(e) =>
            patchBinding({ eventId: e.target.value ? Number(e.target.value) : null })
          }
          disabled={!binding.raceId}
          className="px-2 py-1 rounded bg-surface text-xs border border-border disabled:opacity-40"
        >
          <option value="">— 選組別 —</option>
          {events.map((ev) => (
            <option key={ev.eventId} value={ev.eventId}>
              {ev.displayName}
            </option>
          ))}
        </select>
      </div>

      <OverlayLinks />

      <div className="flex items-center gap-2 text-[10px] flex-wrap">
        <button
          onClick={() =>
            patchSimulation({
              enabled: !sim.enabled,
              restart: !sim.enabled,
              raceId: simRaceId || undefined,
            })
          }
          className={`px-2 py-1 rounded font-medium transition-colors ${
            sim.enabled
              ? "bg-purple-700 text-white hover:bg-purple-600"
              : "bg-surface text-muted hover:bg-border"
          }`}
        >
          {sim.enabled ? "⏹ 停止模擬" : "🧪 啟動模擬"}
        </button>
        <select
          value={simRaceId}
          onChange={(e) => {
            setSimRaceId(e.target.value);
            if (sim.enabled) patchSimulation({ restart: true, raceId: e.target.value || undefined });
          }}
          title="模擬資料來源（苗栗 19554 無資料；測試選過去賽事）"
          className="px-1 py-1 rounded bg-surface border border-border max-w-[150px] truncate"
        >
          <option value="">綁定賽事(無資料)</option>
          {races.map((r) => (
            <option key={r.raceId} value={r.raceId}>
              {r.name}
            </option>
          ))}
        </select>
        <select
          value={sim.speedMultiplier}
          onChange={(e) => patchSimulation({ speedMultiplier: Number(e.target.value) })}
          disabled={!sim.enabled}
          className="px-1 py-1 rounded bg-surface border border-border disabled:opacity-40"
        >
          <option value={1}>1x</option>
          <option value={2}>2x</option>
          <option value={5}>5x</option>
          <option value={10}>10x</option>
          <option value={20}>20x</option>
        </select>
        <button
          onClick={() => patchSimulation({ restart: true })}
          disabled={!sim.enabled}
          className="px-2 py-1 rounded bg-surface text-muted hover:bg-border disabled:opacity-40"
        >
          ↻ 重來
        </button>
        {sim.enabled && !sim.fixtureLoaded && (
          <span className="text-purple-400">載入資料中…</span>
        )}
      </div>

      <div className="flex-1 overflow-auto">
        {top10.length === 0 ? (
          <p className="text-xs text-muted italic text-center pt-4">
            {binding.eventId ? "等待成績…" : "請選擇賽事 + 組別"}
          </p>
        ) : (
          <table className="w-full text-xs">
            <thead className="text-muted sticky top-0 bg-card">
              <tr>
                <th className="text-left py-1 w-8">#</th>
                <th className="text-left py-1 w-12">No</th>
                <th className="text-left py-1">姓名</th>
                <th className="text-left py-1">隊</th>
                <th className="text-right py-1 w-16">圈</th>
                <th className="text-right py-1 w-20">時間</th>
                <th className="text-right py-1 w-10">狀態</th>
              </tr>
            </thead>
            <tbody>
              {top10.map((row, i) => {
                const isFlash = flashRows.has(row.raceNo);
                const isDNF = row.finishStatus === "DNF";
                return (
                  <tr
                    key={`${row.raceNo}-${i}`}
                    className={`border-t border-border/40 transition-colors ${
                      isFlash ? "bg-purple-700/30" : ""
                    } ${isDNF ? "opacity-40" : ""}`}
                  >
                    <td className="py-1 font-semibold">{row.rank ?? "—"}</td>
                    <td className="py-1 text-muted">{row.raceNo}</td>
                    <td className="py-1 truncate max-w-[120px]">{row.name}</td>
                    <td className="py-1 truncate max-w-[120px] text-muted">{row.team ?? ""}</td>
                    <td className="py-1 text-right">{row.lap ?? ""}</td>
                    <td className="py-1 text-right tabular-nums">{row.finishTime ?? ""}</td>
                    <td className="py-1 text-right text-[10px] text-muted">
                      {row.finishStatus ?? ""}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {leaderboard && (
        <p className="text-[10px] text-muted truncate">
          {leaderboard.eventName} · {leaderboard.rows.length} 人
        </p>
      )}
    </div>
  );
}
