import { useDashboardStore } from "../store/dashboard";
import { cn } from "../lib/cn";

async function post(url: string): Promise<void> {
  try {
    const res = await fetch(url, { method: "POST" });
    if (!res.ok) console.error("output action failed", url, res.status, await res.json().catch(() => ({})));
  } catch (err) {
    console.error("output action error", url, err);
  }
}

export function OutputControls() {
  const o = useDashboardStore((s) => s.outputs);

  return (
    <div className="flex flex-col gap-2 p-4 rounded-xl bg-card border border-border h-full">
      <h2 className="text-xs font-semibold uppercase tracking-widest text-muted">Outputs</h2>

      <div className="grid grid-cols-2 gap-2">
        <OutBtn
          label={o.streaming ? "Stop Stream" : "Go Live"}
          active={o.streaming}
          activeClass="bg-red-600 hover:bg-red-700 text-white"
          onClick={() => post("/api/outputs/stream/toggle")}
        />
        <OutBtn
          label={o.recording ? `Rec ${o.recordTimecode}` : "Record"}
          active={o.recording}
          activeClass="bg-red-600 hover:bg-red-700 text-white"
          onClick={() => post("/api/outputs/record/toggle")}
        />
        <OutBtn
          label={o.virtualCam ? "Stop V-Cam" : "Virtual Cam"}
          active={o.virtualCam}
          activeClass="bg-accent hover:bg-accent/80 text-white"
          onClick={() => post("/api/outputs/virtualcam/toggle")}
        />
        <OutBtn
          label={o.replayBuffer ? "Stop Replay" : "Replay Buffer"}
          active={o.replayBuffer}
          activeClass="bg-accent hover:bg-accent/80 text-white"
          onClick={() => post("/api/outputs/replay/toggle")}
        />
      </div>

      {/* Secondary row: pause record + save replay */}
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          disabled={!o.recording}
          onClick={() => post("/api/outputs/record/pause")}
          className={cn(
            "py-1.5 rounded-md text-xs font-medium border transition-colors",
            o.recording
              ? o.recordingPaused
                ? "border-yellow-500/60 bg-yellow-500/15 text-yellow-300"
                : "border-border text-muted hover:text-[#efeff1]"
              : "border-border text-muted/40 cursor-not-allowed"
          )}
        >
          {o.recordingPaused ? "Resume Rec" : "Pause Rec"}
        </button>
        <button
          type="button"
          disabled={!o.replayBuffer}
          onClick={() => post("/api/outputs/replay/save")}
          className={cn(
            "py-1.5 rounded-md text-xs font-medium border transition-colors",
            o.replayBuffer
              ? "border-accent/50 text-accent hover:bg-accent/10"
              : "border-border text-muted/40 cursor-not-allowed"
          )}
        >
          Save Replay
        </button>
      </div>
    </div>
  );
}

function OutBtn({
  label,
  active,
  activeClass,
  onClick,
}: {
  label: string;
  active: boolean;
  activeClass: string;
  onClick(): void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "py-2 rounded-md text-xs font-bold uppercase tracking-wider transition-colors flex items-center justify-center gap-1.5",
        active ? activeClass : "bg-surface text-muted hover:text-[#efeff1] border border-border"
      )}
    >
      {active && <span className="w-1.5 h-1.5 rounded-full bg-white/90 animate-pulse" />}
      {label}
    </button>
  );
}
