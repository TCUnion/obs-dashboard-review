import { useRef } from "react";
import { useShallow } from "zustand/react/shallow";
import { useDashboardStore } from "../store/dashboard";
import { useAudioMeter } from "../hooks/useAudioMeter";
import { cn } from "../lib/cn";

async function patch(url: string, body: unknown): Promise<void> {
  try {
    await fetch(url, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  } catch (err) {
    console.error("audio patch error", url, err);
  }
}

export function AudioMixer() {
  // Subscribe only to the set of input names (shallow), not the whole audio map.
  // Otherwise every per-input value change (e.g. a meter/volume tick) re-rendered
  // the whole mixer, defeating the per-channel RAF/CSS-var design. Each AudioChannel
  // selects its own input below.
  const inputNames = useDashboardStore(useShallow((s) => Object.keys(s.audio)));

  return (
    <div className="flex flex-col gap-3 p-4 rounded-xl bg-card border border-border h-full">
      <h2 className="text-xs font-semibold uppercase tracking-widest text-muted">
        Audio Mixer
      </h2>

      {inputNames.length === 0 ? (
        <p className="text-sm text-muted italic">No audio inputs</p>
      ) : (
        <div className="flex gap-2 flex-1 items-start pb-1 overflow-x-auto">
          {inputNames.map((name) => (
            <AudioChannel key={name} inputName={name} />
          ))}
        </div>
      )}
    </div>
  );
}

function AudioChannel({ inputName }: { inputName: string }) {
  const barRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const lastSentAt = useRef(0);
  const input = useDashboardStore((s) => s.audio[inputName]);

  useAudioMeter(inputName, barRef);

  const isMuted = input?.muted ?? false;
  const mul = input?.volumeMul ?? 1;

  // Drag on the track → set volume (mul = vertical position, throttled).
  function applyFromEvent(e: React.PointerEvent | PointerEvent) {
    const track = trackRef.current;
    if (!track) return;
    const rect = track.getBoundingClientRect();
    const y = (e as PointerEvent).clientY - rect.top;
    const next = Math.max(0, Math.min(1, 1 - y / rect.height));
    const now = Date.now();
    if (now - lastSentAt.current < 80) return; // throttle
    lastSentAt.current = now;
    patch(`/api/audio/${encodeURIComponent(inputName)}/volume`, { inputVolumeMul: next });
  }

  const dragging = useRef(false);

  // Element-level pointer handling with pointer capture: move/up/cancel all retarget
  // to this element while captured, so no window listeners (which leaked on
  // pointercancel or mid-drag unmount, sticking the fader in drag state).
  function onPointerDown(e: React.PointerEvent) {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    dragging.current = true;
    applyFromEvent(e);
  }

  function onPointerMove(e: React.PointerEvent) {
    if (!dragging.current) return;
    applyFromEvent(e);
  }

  function endDrag(e: React.PointerEvent) {
    if (!dragging.current) return;
    dragging.current = false;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // capture may already be gone (e.g. element unmounting)
    }
  }

  function toggleMute() {
    patch(`/api/audio/${encodeURIComponent(inputName)}/mute`, { inputMuted: !isMuted });
  }

  return (
    <div className="flex flex-col items-center gap-1.5 flex-1 min-w-0">
      {/* VU meter + fader (drag to set volume) */}
      <div
        ref={trackRef}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        className="relative w-full max-w-[44px] h-24 bg-surface rounded-sm overflow-hidden cursor-ns-resize touch-none"
        title="Drag to set volume"
      >
        <div
          ref={barRef}
          className={cn("vu-bar absolute bottom-0 left-0 right-0 transition-none", isMuted && "opacity-30")}
        />
        {/* fader handle at current volume */}
        <div
          className="absolute left-0 right-0 h-0.5 bg-[#efeff1] shadow pointer-events-none"
          style={{ bottom: `calc(${(mul * 100).toFixed(1)}% - 1px)` }}
        />
      </div>

      {/* Mute toggle */}
      <button
        type="button"
        onClick={toggleMute}
        className={cn(
          "text-[10px] font-bold px-1.5 py-0.5 rounded transition-colors",
          isMuted ? "text-red-400 hover:bg-red-500/10" : "text-green-400 hover:bg-green-500/10"
        )}
        title={isMuted ? "Unmute" : "Mute"}
      >
        {isMuted ? "MUTE" : "●"}
      </button>

      {/* Label */}
      <span
        className="text-[10px] text-muted leading-tight [writing-mode:vertical-rl] whitespace-nowrap"
        title={inputName}
      >
        {inputName}
      </span>
    </div>
  );
}
