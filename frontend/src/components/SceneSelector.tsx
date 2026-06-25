import { useEffect, useRef, useState } from "react";
import { useDashboardStore } from "../store/dashboard";
import { cn } from "../lib/cn";

async function postJson(url: string, body?: unknown): Promise<boolean> {
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: body ? { "Content-Type": "application/json" } : {},
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!res.ok) {
      const detail = await res.json().catch(() => ({}));
      console.error("request failed", url, res.status, detail);
    }
    return res.ok;
  } catch (err) {
    console.error("request error", url, err);
    return false;
  }
}

export function SceneSelector() {
  const scenes = useDashboardStore((s) => s.scenes);
  const { current, preview, studioMode, transitions, list } = scenes;
  const [pending, setPending] = useState<string | null>(null);
  const [taking, setTaking] = useState(false);

  // Select a scene: studio mode → preview; direct mode → cut to program.
  async function selectScene(sceneName: string) {
    if (studioMode) {
      if (sceneName === preview?.sceneName) return;
      setPending(sceneName);
      await postJson("/api/scenes/preview", { sceneName });
      setPending(null);
    } else {
      if (sceneName === current?.sceneName) return;
      setPending(sceneName);
      await postJson("/api/scenes/current", { sceneName });
      setPending(null);
    }
  }

  async function take() {
    setTaking(true);
    await postJson("/api/scenes/transition");
    setTaking(false);
  }

  async function toggleStudio() {
    await postJson("/api/scenes/studio-mode", { enabled: !studioMode });
  }

  async function setTransition(transitionName: string) {
    await postJson("/api/scenes/transition-type", { transitionName });
  }

  // Keyboard 1-9 (and 0 = 10th) → select that scene; Enter = TAKE.
  const listRef = useRef(list);
  const selectRef = useRef(selectScene);
  const takeRef = useRef(take);
  listRef.current = list;
  selectRef.current = selectScene;
  takeRef.current = take;
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable)) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key >= "1" && e.key <= "9") {
        const scene = listRef.current[Number(e.key) - 1];
        if (scene) { e.preventDefault(); selectRef.current(scene.sceneName); }
      } else if (e.key === "0") {
        const scene = listRef.current[9];
        if (scene) { e.preventDefault(); selectRef.current(scene.sceneName); }
      } else if (e.key === "Enter") {
        if (useDashboardStore.getState().scenes.studioMode) {
          e.preventDefault();
          takeRef.current();
        }
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <div className="flex flex-col gap-2 p-4 rounded-xl bg-card border border-border h-full">
      <div className="flex items-center justify-between">
        <h2 className="text-xs font-semibold uppercase tracking-widest text-muted">Switcher</h2>
        <button
          type="button"
          onClick={toggleStudio}
          className={cn(
            "text-[10px] uppercase tracking-wider px-2 py-1 rounded-md border transition-colors",
            studioMode
              ? "border-accent/50 bg-accent/20 text-[#efeff1]"
              : "border-border text-muted hover:text-[#efeff1]"
          )}
          title="Toggle OBS Studio Mode (preview/program)"
        >
          Studio {studioMode ? "ON" : "OFF"}
        </button>
      </div>

      {studioMode && (
        <select
          value={transitions.current ?? ""}
          onChange={(e) => setTransition(e.target.value)}
          className="text-xs bg-surface border border-border rounded-md px-2 py-1 text-[#efeff1]"
        >
          {transitions.list.length === 0 && <option value="">—</option>}
          {transitions.list.map((t) => (
            <option key={t} value={t}>{t}</option>
          ))}
        </select>
      )}

      {list.length === 0 ? (
        <p className="text-sm text-muted italic">No scenes loaded</p>
      ) : (
        <ul className="flex flex-col gap-0.5 overflow-y-auto">
          {list.map((scene, i) => {
            const isProgram = current?.sceneName === scene.sceneName;
            const isPreview = studioMode && preview?.sceneName === scene.sceneName;
            const isPending = pending === scene.sceneName;
            const hotkey = i < 9 ? String(i + 1) : i === 9 ? "0" : null;
            return (
              <li key={scene.sceneUuid ?? scene.sceneName}>
                <button
                  type="button"
                  onClick={() => selectScene(scene.sceneName)}
                  disabled={pending !== null}
                  className={cn(
                    "w-full flex items-center gap-2 px-2 py-1 rounded-md text-sm text-left transition-colors border",
                    isProgram
                      ? "border-red-500/60 bg-red-500/15 text-[#efeff1]"
                      : isPreview
                        ? "border-green-500/60 bg-green-500/15 text-[#efeff1]"
                        : "border-transparent text-muted hover:text-[#efeff1] hover:bg-surface cursor-pointer",
                    isPending && "opacity-60"
                  )}
                >
                  {hotkey && (
                    <span className="w-4 text-center text-[10px] font-mono text-muted flex-shrink-0">
                      {hotkey}
                    </span>
                  )}
                  <span className="truncate flex-1">{scene.sceneName}</span>
                  {isProgram && (
                    <span className="text-[9px] font-bold uppercase text-red-400 flex-shrink-0">PGM</span>
                  )}
                  {isPreview && (
                    <span className="text-[9px] font-bold uppercase text-green-400 flex-shrink-0">PVW</span>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {studioMode && (
        <button
          type="button"
          onClick={take}
          disabled={taking || !preview}
          className={cn(
            "mt-auto py-1.5 rounded-lg text-sm font-bold uppercase tracking-widest transition-colors",
            preview ? "bg-accent text-white hover:bg-accent/80" : "bg-surface text-muted cursor-not-allowed",
            taking && "opacity-60"
          )}
          title="Transition preview → program (Enter)"
        >
          {taking ? "Taking…" : "TAKE"}
        </button>
      )}

      {!studioMode && current && (
        <div className="mt-auto pt-2 border-t border-border">
          <p className="text-xs text-muted truncate" title={current.sceneName}>
            Live: <span className="text-[#efeff1]">{current.sceneName}</span>
          </p>
        </div>
      )}
    </div>
  );
}
