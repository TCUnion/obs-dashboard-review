import { useEffect, useRef, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { useDashboardStore } from "../store/dashboard";
import { cn } from "../lib/cn";

const DEFAULT_REFRESH_MS = 1000;
const DEFAULT_TILE_WIDTH = 480;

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

/** Live tile — polls scene screenshot. Staggered by index to spread OBS load. */
function CamTile({
  sceneName,
  index,
  isProgram,
  isPreview,
  hotkey,
  refreshMs,
  tileWidth,
  activateOn,
  onSelect,
}: {
  sceneName: string;
  index: number;
  isProgram: boolean;
  isPreview: boolean;
  hotkey: string | null;
  refreshMs: number;
  tileWidth: number;
  activateOn: "click" | "doubleClick";
  onSelect(): void;
}) {
  const [src, setSrc] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setTimeout>;
    async function pull() {
      try {
        const res = await fetch(
          `/api/scenes/thumbnail/${encodeURIComponent(sceneName)}?w=${tileWidth}`
        );
        if (alive && res.status !== 204) {
          const body = (await res.json()) as { imageData?: string };
          if (alive && body.imageData) setSrc(body.imageData);
        }
      } catch {
        // keep last frame
      }
      if (alive) timer = setTimeout(pull, refreshMs);
    }
    timer = setTimeout(pull, (index % 10) * 80); // stagger first pull
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [sceneName, index, refreshMs, tileWidth]);

  return (
    <button
      type="button"
      onClick={activateOn === "click" ? onSelect : undefined}
      onDoubleClick={activateOn === "doubleClick" ? onSelect : undefined}
      className={cn(
        "group relative aspect-video w-full rounded-lg overflow-hidden border-2 bg-black transition-all",
        isProgram
          ? "border-red-500 ring-2 ring-red-500/40"
          : isPreview
            ? "border-green-500 ring-2 ring-green-500/40"
            : "border-border hover:border-accent cursor-pointer"
      )}
    >
      {src ? (
        <img src={src} alt="" className="w-full h-full object-cover" draggable={false} />
      ) : (
        <div className="w-full h-full flex items-center justify-center text-muted text-xs">no signal</div>
      )}

      {hotkey && (
        <span className="absolute top-1 left-1 w-5 h-5 rounded bg-black/70 text-[#efeff1] text-[11px] font-mono flex items-center justify-center">
          {hotkey}
        </span>
      )}
      {isProgram && (
        <span className="absolute top-1 right-1 px-1.5 py-0.5 rounded bg-red-600 text-white text-[10px] font-bold uppercase">PGM</span>
      )}
      {isPreview && !isProgram && (
        <span className="absolute top-1 right-1 px-1.5 py-0.5 rounded bg-green-600 text-white text-[10px] font-bold uppercase">PVW</span>
      )}
      <span className="absolute bottom-0 inset-x-0 px-2 py-1 bg-gradient-to-t from-black/80 to-transparent text-[#efeff1] text-xs font-medium truncate text-left">
        {sceneName}
      </span>
    </button>
  );
}

export interface MultiCamGridProps {
  /** Tailwind grid-cols classes. Default: responsive 2→5. */
  gridClass?: string;
  /** Register window 1-9/0 hotkeys + Enter=TAKE. Default true. Set false when another panel owns hotkeys. */
  enableHotkeys?: boolean;
  /** Screenshot refresh interval (ms). Default 1000. */
  refreshMs?: number;
  /** Screenshot request width (px). Default 480. */
  tileWidth?: number;
  /** Switch on single click or double-click. Default "click". */
  activateOn?: "click" | "doubleClick";
  /** Always cut straight to program, ignoring studio-mode preview. Default false. */
  programCut?: boolean;
}

/**
 * Live multi-cam monitor grid. Click a tile to switch:
 * studio mode → set preview; direct mode → cut to program.
 */
export function MultiCamGrid({
  gridClass = "grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5",
  enableHotkeys = true,
  refreshMs = DEFAULT_REFRESH_MS,
  tileWidth = DEFAULT_TILE_WIDTH,
  activateOn = "click",
  programCut = false,
}: MultiCamGridProps) {
  // Only the four fields this grid uses, shallow-compared — avoids re-rendering on
  // unrelated scenes-slice changes (e.g. transition catalog updates).
  const { current, preview, studioMode, list } = useDashboardStore(
    useShallow((s) => ({
      current: s.scenes.current,
      preview: s.scenes.preview,
      studioMode: s.scenes.studioMode,
      list: s.scenes.list,
    }))
  );

  async function selectScene(sceneName: string) {
    if (studioMode && !programCut) {
      if (sceneName !== preview?.sceneName) await postJson("/api/scenes/preview", { sceneName });
    } else {
      if (sceneName !== current?.sceneName) await postJson("/api/scenes/current", { sceneName });
    }
  }

  const listRef = useRef(list);
  const selectRef = useRef(selectScene);
  listRef.current = list;
  selectRef.current = selectScene;
  useEffect(() => {
    if (!enableHotkeys) return;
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
      } else if (e.key === "Enter" && useDashboardStore.getState().scenes.studioMode) {
        e.preventDefault();
        postJson("/api/scenes/transition");
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [enableHotkeys]);

  if (list.length === 0) {
    return <p className="text-muted italic text-sm">No scenes loaded — check OBS connection.</p>;
  }

  return (
    <div className={cn("grid gap-2", gridClass)}>
      {list.map((scene, i) => (
        <CamTile
          key={scene.sceneUuid ?? scene.sceneName}
          sceneName={scene.sceneName}
          index={i}
          isProgram={current?.sceneName === scene.sceneName}
          isPreview={studioMode && preview?.sceneName === scene.sceneName}
          hotkey={enableHotkeys ? (i < 9 ? String(i + 1) : i === 9 ? "0" : null) : null}
          refreshMs={refreshMs}
          tileWidth={tileWidth}
          activateOn={activateOn}
          onSelect={() => selectScene(scene.sceneName)}
        />
      ))}
    </div>
  );
}
