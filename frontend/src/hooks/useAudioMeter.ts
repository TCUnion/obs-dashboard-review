import { useEffect, useRef } from "react";
import { useDashboardStore } from "../store/dashboard";

const MIN_DB = -60;
const MAX_DB = 0;

// Attack is faster than decay so the meter "bounces" naturally
const ATTACK_ALPHA = 0.6;
const DECAY_ALPHA = 0.08;

/**
 * Drives a VU-meter bar element at 60fps via requestAnimationFrame.
 * Updates the CSS variable `--vu-level` (0–1) on the provided ref,
 * bypassing React reconciliation entirely for smooth animation.
 *
 * @param inputName  Audio input name key in the Zustand store
 * @param barRef     Ref to the element that should receive `--vu-level`
 */
export function useAudioMeter(
  inputName: string,
  barRef: React.RefObject<HTMLElement | null>
): void {
  const displayDb = useRef(MIN_DB);
  const rafId = useRef<number>();

  useEffect(() => {
    let running = true;

    function tick() {
      if (!running) return;

      const targetDb =
        useDashboardStore.getState().audio[inputName]?.volumeDb ?? MIN_DB;

      // Clamp target
      const clampedTarget = Math.max(MIN_DB, Math.min(MAX_DB, targetDb));

      // Asymmetric lerp: fast attack, slow decay
      const alpha =
        clampedTarget > displayDb.current ? ATTACK_ALPHA : DECAY_ALPHA;
      displayDb.current =
        displayDb.current + (clampedTarget - displayDb.current) * alpha;

      // Snap + park once converged: the bar is static until the target moves, so
      // stop the 60fps loop instead of spinning forever. A store change wakes it.
      if (Math.abs(clampedTarget - displayDb.current) < 0.05) {
        displayDb.current = clampedTarget;
      }

      // Normalize to 0–1
      const level =
        (displayDb.current - MIN_DB) / (MAX_DB - MIN_DB);

      if (barRef.current) {
        barRef.current.style.setProperty("--vu-level", level.toFixed(4));
      }

      if (displayDb.current === clampedTarget) {
        rafId.current = undefined; // parked — nothing to animate
        return;
      }
      rafId.current = requestAnimationFrame(tick);
    }

    function wake() {
      if (running && rafId.current === undefined) {
        rafId.current = requestAnimationFrame(tick);
      }
    }

    rafId.current = requestAnimationFrame(tick);
    // Volume/mute changes (or any store update) wake a parked meter so it re-animates.
    const unsub = useDashboardStore.subscribe(wake);

    return () => {
      running = false;
      unsub();
      if (rafId.current !== undefined) {
        cancelAnimationFrame(rafId.current);
        rafId.current = undefined;
      }
    };
  }, [inputName, barRef]);
}
