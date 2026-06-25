import { useState } from "react";
import { useDashboardStore } from "../store/dashboard";
import { MultiCamGrid } from "../components/MultiCamGrid";
import { SehCamMultiView } from "../components/SehCamMultiView";
import { cn } from "../lib/cn";

type Page = "dashboard" | "control-hub" | "multiview";

interface MultiviewProps {
  onNavigate(page: Page): void;
}

async function postJson(url: string, body?: unknown): Promise<boolean> {
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: body ? { "Content-Type": "application/json" } : {},
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!res.ok) console.error("request failed", url, res.status, await res.json().catch(() => ({})));
    return res.ok;
  } catch (err) {
    console.error("request error", url, err);
    return false;
  }
}

export function Multiview({ onNavigate }: MultiviewProps) {
  const scenes = useDashboardStore((s) => s.scenes);
  const { preview, studioMode, transitions, list } = scenes;
  const [taking, setTaking] = useState(false);

  async function take() {
    setTaking(true);
    await postJson("/api/scenes/transition");
    setTaking(false);
  }

  return (
    <div className="min-h-screen bg-bg text-[#efeff1] flex flex-col">
      <header className="px-6 py-3 border-b border-border flex items-center gap-4">
        <span className="w-2.5 h-2.5 rounded-full bg-accent flex-shrink-0" />
        <h1 className="text-sm font-bold tracking-wide uppercase">Multiview</h1>
        <nav className="flex gap-1 ml-4">
          <button onClick={() => onNavigate("dashboard")} className="px-3 py-1 rounded text-xs font-medium text-muted hover:text-[#efeff1]">Dashboard</button>
          <button className="px-3 py-1 rounded text-xs font-medium bg-accent text-white">Multiview</button>
          <button onClick={() => onNavigate("control-hub")} className="px-3 py-1 rounded text-xs font-medium text-muted hover:text-[#efeff1]">Control Hub</button>
        </nav>

        <div className="ml-auto flex items-center gap-3">
          {studioMode && (
            <select
              value={transitions.current ?? ""}
              onChange={(e) => postJson("/api/scenes/transition-type", { transitionName: e.target.value })}
              className="text-xs bg-surface border border-border rounded-md px-2 py-1 text-[#efeff1]"
            >
              {transitions.list.length === 0 && <option value="">—</option>}
              {transitions.list.map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
          )}
          <button
            type="button"
            onClick={() => postJson("/api/scenes/studio-mode", { enabled: !studioMode })}
            className={cn(
              "text-[10px] uppercase tracking-wider px-2.5 py-1.5 rounded-md border transition-colors",
              studioMode ? "border-accent/50 bg-accent/20 text-[#efeff1]" : "border-border text-muted hover:text-[#efeff1]"
            )}
          >
            Studio {studioMode ? "ON" : "OFF"}
          </button>
          {studioMode && (
            <button
              type="button"
              onClick={take}
              disabled={taking || !preview}
              className={cn(
                "px-5 py-1.5 rounded-md text-sm font-bold uppercase tracking-widest transition-colors",
                preview ? "bg-accent text-white hover:bg-accent/80" : "bg-surface text-muted cursor-not-allowed",
                taking && "opacity-60"
              )}
              title="Transition preview → program (Enter)"
            >
              {taking ? "Taking…" : "TAKE"}
            </button>
          )}
        </div>
      </header>

      <main className="flex-1 p-4 flex flex-col gap-6">
        {/* SEH cam play — 10 live feeds, click → cut single cam to program */}
        <section className="flex flex-col gap-2">
          <h2 className="text-xs font-semibold uppercase tracking-widest text-muted">
            SEH Cam Play — double-click to cut live
          </h2>
          <SehCamMultiView />
        </section>

        {/* OBS scenes */}
        <section className="flex flex-col gap-2">
          <h2 className="text-xs font-semibold uppercase tracking-widest text-muted">
            Scenes — double-click to switch
          </h2>
          {/* SehCamMultiView owns window 1-9/0 hotkeys on this page; disable the
              grid's so one keypress doesn't both cut a SEH cam AND switch an OBS scene. */}
          <MultiCamGrid activateOn="doubleClick" programCut enableHotkeys={false} />
        </section>
      </main>

      <footer className="px-6 py-2 border-t border-border text-[11px] text-muted flex gap-4">
        <span>{studioMode ? "Studio: click → preview, TAKE/Enter → live" : "Direct: click → cut live"}</span>
        <span>Hotkeys 1-9 / 0 = switch</span>
        <span>{list.length} cams</span>
      </footer>
    </div>
  );
}
