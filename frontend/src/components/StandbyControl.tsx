import { useEffect, useState } from "react";

type Tone = "green" | "amber" | "muted" | "red";

interface StandbyState {
  enabled: boolean;
  paused: boolean;
  manualPaused: boolean;
  raceGated: boolean;
  raceGateEnabled: boolean;
  scene: string;
  source: string;
  index: number;
  total: number;
  loopCount: number;
  nowPlaying: string | null;
}

const TONE: Record<Tone, string> = {
  green: "bg-green-900/50 text-green-400 border-green-900/60",
  amber: "bg-amber-900/30 text-amber-300 border-amber-900/50",
  muted: "bg-surface text-muted border-border",
  red: "bg-red-900/30 text-red-300 border-red-900/50",
};

function statusOf(s: StandbyState): { label: string; tone: Tone } {
  if (!s.enabled) return { label: "未啟動", tone: "muted" };
  if (s.raceGated) return { label: "賽事進行中 · 廣告凍結", tone: "amber" };
  if (s.manualPaused) return { label: "已暫停", tone: "amber" };
  return { label: "播放中", tone: "green" };
}

/** Strip the file extension for a cleaner on-screen clip name. */
function pretty(name: string | null): string {
  if (!name) return "—";
  return name.replace(/\.[^.]+$/, "");
}

export function StandbyControl() {
  const [state, setState] = useState<StandbyState | null>(null);
  const [busy, setBusy] = useState(false);

  async function refresh() {
    try {
      const r = await fetch("/api/standby");
      if (r.ok) setState((await r.json()) as StandbyState);
    } catch {
      /* transient — keep last state */
    }
  }

  useEffect(() => {
    refresh();
    const id = setInterval(refresh, 1500);
    return () => clearInterval(id);
  }, []);

  async function post(path: string, body?: unknown) {
    setBusy(true);
    try {
      const r = await fetch(`/api/standby/${path}`, {
        method: "POST",
        headers: body ? { "content-type": "application/json" } : undefined,
        body: body ? JSON.stringify(body) : undefined,
      });
      if (r.ok) {
        const j = (await r.json()) as { state?: StandbyState };
        if (j.state) setState(j.state);
      }
    } finally {
      setBusy(false);
    }
  }

  // Cue the opening sequence: switch program to 開幕. The 開幕序列 source is
  // playback_behavior=stop_restart, so it replays from 憲動工作室 on becoming visible.
  async function cueOpening() {
    setBusy(true);
    try {
      await fetch("/api/scenes/current", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ sceneName: "開幕" }),
      });
    } finally {
      setBusy(false);
    }
  }

  const status = state ? statusOf(state) : { label: "連線中", tone: "muted" as Tone };
  const ready = !!state?.enabled;
  // index is 0-based on the interleaved list; show the vendor clip's logical position.
  const pos = state ? Math.floor(state.index / 2) + 1 : 0;
  const vendorTotal = state ? Math.floor(state.total / 2) : 0;

  return (
    <div className="flex flex-col gap-3 p-4 rounded-xl bg-card border border-border h-full">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <h2 className="text-xs font-semibold uppercase tracking-widest text-muted">賽前廠商輪播</h2>
        <div className="flex items-center gap-2">
          <span className={`text-[10px] px-2 py-0.5 rounded border font-medium ${TONE[status.tone]}`}>
            {status.label}
          </span>
          {state && state.loopCount > 0 && (
            <span className="text-[10px] px-1.5 py-0.5 rounded bg-surface border border-border text-muted">
              ↻ {state.loopCount}
            </span>
          )}
        </div>
      </div>

      {/* Now playing */}
      <div className="flex flex-col gap-1.5 p-3 rounded-lg bg-surface border border-border">
        <span className="text-[10px] uppercase tracking-wider text-muted">現正播出</span>
        <span className="text-sm font-medium truncate" title={state?.nowPlaying ?? ""}>
          {pretty(state?.nowPlaying ?? null)}
        </span>
        <span className="text-[11px] text-muted">
          {ready ? `第 ${pos}/${vendorTotal} 段 · 共 ${state?.total} entry（含 KeyVisual 墊片）` : "—"}
        </span>
      </div>

      {/* Opening cue — switch program to 開幕 (sequence replays from 憲動工作室) */}
      <button
        onClick={cueOpening}
        disabled={busy}
        className="px-3 py-2 rounded text-xs font-semibold bg-accent text-white hover:opacity-90 disabled:opacity-40"
        title="切到開幕場景，憲動工作室→black→開幕 序列從頭播"
      >
        ▶ 播開幕序列（賽前 cue）
      </button>

      {/* Controls */}
      <div className="flex items-center gap-2 flex-wrap">
        <button
          onClick={() => post("skip")}
          disabled={busy || !ready || state?.paused}
          className="px-3 py-1.5 rounded text-xs font-medium bg-surface border border-border text-[#efeff1] hover:border-accent disabled:opacity-40 disabled:cursor-not-allowed"
        >
          ⏭ 跳下一支
        </button>
        {state?.manualPaused ? (
          <button
            onClick={() => post("resume")}
            disabled={busy || !ready}
            className="px-3 py-1.5 rounded text-xs font-medium bg-accent text-white hover:opacity-90 disabled:opacity-40"
          >
            ▶ 繼續
          </button>
        ) : (
          <button
            onClick={() => post("pause")}
            disabled={busy || !ready || state?.raceGated}
            className="px-3 py-1.5 rounded text-xs font-medium bg-surface border border-border text-[#efeff1] hover:border-accent disabled:opacity-40 disabled:cursor-not-allowed"
          >
            ⏸ 暫停
          </button>
        )}
      </div>

      {/* Race-gate toggle */}
      <label className="flex items-center justify-between gap-2 mt-auto pt-1 text-xs text-muted">
        <span title="賽事 live 時自動凍結廣告，賽事空檔自動恢復">
          🏁 賽事自動凍結
          {state?.raceGated && <span className="ml-1 text-amber-300">· 凍結中</span>}
        </span>
        <button
          role="switch"
          aria-checked={!!state?.raceGateEnabled}
          onClick={() => post("race-gate", { enabled: !state?.raceGateEnabled })}
          disabled={busy || !ready}
          className={`relative w-9 h-5 rounded-full transition-colors disabled:opacity-40 ${
            state?.raceGateEnabled ? "bg-accent" : "bg-surface border border-border"
          }`}
        >
          <span
            className={`absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white transition-transform ${
              state?.raceGateEnabled ? "translate-x-4" : ""
            }`}
          />
        </button>
      </label>
    </div>
  );
}
