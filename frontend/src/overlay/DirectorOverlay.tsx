import { useEffect, useRef, useState } from "react";
import { useDashboardStore } from "../store/dashboard";
import "./overlay.css";

type Toast = {
  id: number;
  from: string;
  to: string;
  reason: string;
  confidence: number;
};

// How long a pop-up stays on screen (ms).
const TOAST_HOLD_MS = 6500;

/**
 * AI Director narration pop-up. A transparent OBS browser-source overlay that
 * surfaces the *interesting* AI decisions — actual scene switches — as a toast
 * that slides in, holds, then fades out. Same-scene "holds" are skipped so it
 * only fires at meaningful moments. Reads the live scene-director state from
 * the WS-backed store (no polling).
 */
export function DirectorOverlay() {
  const pending = useDashboardStore((s) => s.sceneDirector.pending);
  const [toast, setToast] = useState<Toast | null>(null);
  const shownKey = useRef<number | null>(null);

  // Show a toast on an interesting pending change. No hide timer here — when the
  // operator approves/rejects, `pending` goes null and this effect re-runs; tying
  // the timer to it meant the cleanup cancelled the hide and the toast stuck on
  // screen until the next scene change.
  useEffect(() => {
    if (!pending) return;
    const from = pending.fromSceneName ?? "";
    // Only interesting moments: a real scene change, not a hold on the same one.
    if (!from || from === pending.sceneName) return;
    if (shownKey.current === pending.createdAt) return; // already shown this one
    shownKey.current = pending.createdAt;

    setToast({
      id: pending.createdAt,
      from,
      to: pending.sceneName,
      reason: pending.reason,
      confidence: pending.confidence,
    });
  }, [pending?.createdAt, pending?.fromSceneName, pending?.sceneName]);

  // Auto-hide driven by the toast itself, independent of the pending lifecycle.
  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => setToast(null), TOAST_HOLD_MS);
    return () => clearTimeout(id);
  }, [toast?.id]);

  return (
    <div className="director-overlay-root">
      {toast && (
        <div className="director-toast" key={toast.id}>
          <div className="director-toast-head">
            <span className="director-toast-badge">🎬 AI 導播</span>
            <span className="director-toast-scenes">
              {toast.from} <span className="director-toast-arrow">→</span>{" "}
              <span className="director-toast-to">{toast.to}</span>
            </span>
            <span className="director-toast-conf">{Math.round(toast.confidence * 100)}%</span>
          </div>
          <div className="director-toast-reason">{toast.reason}</div>
        </div>
      )}
    </div>
  );
}
