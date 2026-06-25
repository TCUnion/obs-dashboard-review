import { useEffect, useState } from "react";

interface Stats {
  totalMs: number;
  airings: number;
  currentlyAiring: boolean;
  lastAiredAt: number | null;
  sceneNames: string[];
}

function fmtDuration(ms: number): string {
  const s = Math.floor(ms / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (h > 0) return `${h}時${m}分`;
  if (m > 0) return `${m}分${sec}秒`;
  return `${sec}秒`;
}

export function SponsorStats() {
  const [stats, setStats] = useState<Stats | null>(null);

  useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setTimeout>;
    async function pull() {
      try {
        const res = await fetch("/api/sponsor-stats");
        if (alive && res.ok) setStats((await res.json()) as Stats);
      } catch {
        /* keep last */
      }
      if (alive) timer = setTimeout(pull, 2000);
    }
    pull();
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, []);

  async function reset() {
    if (!confirm("重置廠商播放統計？")) return;
    await fetch("/api/sponsor-stats/reset", { method: "POST" });
  }

  return (
    <div className="flex flex-col gap-3 p-4 rounded-xl bg-card border border-border h-full">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-xs font-semibold uppercase tracking-widest text-muted">廠商播放統計</h2>
        <button
          onClick={reset}
          className="text-[10px] px-1.5 py-0.5 rounded bg-surface text-muted hover:bg-card border border-border"
          title="重置統計"
        >
          ↻ 重置
        </button>
      </div>

      {stats && stats.currentlyAiring && (
        <span className="inline-flex items-center gap-1.5 text-[11px] text-red-400 font-medium">
          <span className="w-1.5 h-1.5 rounded-full bg-red-500 animate-pulse" /> 播放中
        </span>
      )}

      <div className="flex flex-col gap-2 mt-1">
        <div>
          <div className="text-2xl font-bold text-accent font-mono">
            {stats ? fmtDuration(stats.totalMs) : "—"}
          </div>
          <div className="text-[10px] text-muted uppercase tracking-wider">總播出時長</div>
        </div>
        <div>
          <div className="text-xl font-bold text-[#efeff1] font-mono">{stats?.airings ?? "—"}</div>
          <div className="text-[10px] text-muted uppercase tracking-wider">播出次數</div>
        </div>
      </div>

      <p className="text-[10px] text-muted mt-auto">
        計：{stats?.sceneNames.join("、") || "—"}
      </p>
    </div>
  );
}
