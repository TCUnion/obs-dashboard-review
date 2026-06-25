import { useCallback, useEffect, useRef, useState } from "react";
import { cn } from "../lib/cn";

interface SehCam {
  name: string;
  label: string;
  url: string;
  live: boolean;
}

interface SehCamsResponse {
  cams: SehCam[];
  programCam: string | null;
  programActive: boolean;
}

async function postJson(url: string, body?: unknown): Promise<boolean> {
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: body ? { "Content-Type": "application/json" } : {},
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!res.ok) console.error("request failed", url, res.status);
    return res.ok;
  } catch (err) {
    console.error("request error", url, err);
    return false;
  }
}

/**
 * SEH cam multiview — shows all 10 live feeds (iframe) at once.
 * Click a tile → cut that single cam to the OBS program (dynamic "PGM SEH" scene).
 */
export function SehCamMultiView({ gridClass = "grid-cols-2 lg:grid-cols-3 xl:grid-cols-5" }: { gridClass?: string }) {
  const [cams, setCams] = useState<SehCam[]>([]);
  const [programCam, setProgramCam] = useState<string | null>(null);
  const [programActive, setProgramActive] = useState(false);
  const [pending, setPending] = useState<string | null>(null);

  // Poll cam list + program state (slow — URLs rarely change).
  useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setTimeout>;
    async function pull() {
      try {
        const res = await fetch("/api/seh-cams");
        if (alive && res.ok) {
          const body = (await res.json()) as SehCamsResponse;
          if (alive) {
            setCams(body.cams);
            setProgramCam(body.programCam);
            setProgramActive(body.programActive);
          }
        }
      } catch {
        // keep last state
      }
      if (alive) timer = setTimeout(pull, 3000);
    }
    pull();
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, []);

  const select = useCallback(async (cam: SehCam) => {
    const prevCam = programCam;
    const prevActive = programActive;
    setPending(cam.name);
    setProgramCam(cam.name); // optimistic
    setProgramActive(true);
    const ok = await postJson("/api/seh-cams/program", { cam: cam.name });
    setPending(null);
    if (!ok) {
      // Switch failed — roll the optimistic PGM highlight back to its prior value.
      setProgramCam(prevCam);
      setProgramActive(prevActive);
    }
  }, [programCam, programActive]);

  // Hotkeys 1-9 / 0 → switch cam to program
  const camsRef = useRef(cams);
  const selectRef = useRef(select);
  camsRef.current = cams;
  selectRef.current = select;
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable)) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      let idx = -1;
      if (e.key >= "1" && e.key <= "9") idx = Number(e.key) - 1;
      else if (e.key === "0") idx = 9;
      if (idx >= 0 && camsRef.current[idx]) {
        e.preventDefault();
        selectRef.current(camsRef.current[idx]);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  if (cams.length === 0) {
    return <p className="text-muted italic text-sm">No SEH cams loaded — check OBS &ldquo;SEH cam play&rdquo; scene.</p>;
  }

  return (
    <div className={cn("grid gap-2", gridClass)}>
      {cams.map((cam, i) => {
        const isProgram = programActive && programCam === cam.name;
        const hotkey = i < 9 ? String(i + 1) : i === 9 ? "0" : null;
        return (
          <button
            key={cam.name}
            type="button"
            onDoubleClick={() => select(cam)}
            className={cn(
              "group relative aspect-video w-full rounded-lg overflow-hidden border-2 bg-black transition-all text-left",
              isProgram
                ? "border-red-500 ring-2 ring-red-500/40"
                : !cam.live
                  ? "border-red-700/60"
                  : "border-border hover:border-accent cursor-pointer",
              pending === cam.name && "opacity-70"
            )}
            title={
              cam.live
                ? `${cam.label} → double-click to cut to program`
                : `${cam.label} — 無訊號 (尚未推流)`
            }
          >
            {/* Live feed — pointer-events off so the tile button owns the click */}
            <iframe
              src={cam.url}
              title={cam.label}
              className="w-full h-full pointer-events-none border-0"
              scrolling="no"
              allow="autoplay; encrypted-media"
            />

            {/* No-signal overlay — stream not publishing yet */}
            {!cam.live && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-1 bg-black/75 pointer-events-none">
                <span className="text-2xl leading-none">📵</span>
                <span className="text-red-400 text-xs font-bold tracking-wide">
                  {cam.label} 無訊號
                </span>
                <span className="text-muted text-[10px]">等待推流…</span>
              </div>
            )}

            {hotkey && (
              <span className="absolute top-1 left-1 w-5 h-5 rounded bg-black/70 text-[#efeff1] text-[11px] font-mono flex items-center justify-center">
                {hotkey}
              </span>
            )}
            {isProgram && (
              <span className="absolute top-1 right-1 px-1.5 py-0.5 rounded bg-red-600 text-white text-[10px] font-bold uppercase">
                PGM
              </span>
            )}
            <span className="absolute bottom-0 inset-x-0 px-2 py-1 bg-gradient-to-t from-black/80 to-transparent text-[#efeff1] text-xs font-medium truncate">
              {cam.label}
            </span>
          </button>
        );
      })}
    </div>
  );
}
