import { execFile } from "node:child_process";
import { logger } from "../../config/logger.js";
import type { Env } from "../../config/env.js";
import type { DashboardStateStore } from "../state/dashboard-state-store.js";
import type {
  NetworkProbeState,
  NetworkTuneState,
  NetworkVerdict,
  StreamStatusState,
  ServerEvent,
} from "../../types/state.js";

interface Sample {
  dropRate: number;
  kbits: number;
  at: number;
}

/**
 * BitrateTunerService — recommends the optimal stream video bitrate so the live
 * broadcast does not visibly lag, in two complementary modes:
 *
 *  1. Bandwidth probe (`probe()`): shells out to macOS `networkQuality -c`, reads the
 *     uplink capacity, and derives a safe target bitrate = uplink / headroom, capped at
 *     the platform ceiling (Facebook Live ≈ 6000 kbps). One-shot, pre-stream.
 *
 *  2. Live adaptive verdict (`observe()`): on every stream poll it keeps a rolling
 *     window of drop-rate + actual send-rate samples and emits a verdict
 *     (raise / healthy / lower) with a concrete suggested target. This measures the
 *     *real* Facebook ingest path under real encoder load — the ground truth a raw
 *     bandwidth test can't see.
 *
 * The service only advises — there is no obs-websocket API to set the stream encoder
 * bitrate, so the operator applies the suggestion manually in OBS.
 */
export class BitrateTunerService {
  private listener: ((event: ServerEvent) => void) | null = null;
  private window: Sample[] = [];
  private lastSig = "";
  private state: NetworkTuneState;

  constructor(
    private env: Env,
    private store: DashboardStateStore
  ) {
    this.state = {
      probe: null,
      probing: false,
      verdict: "idle",
      suggestionKbps: null,
      reason: "尚未測速。串流前先按「測速」抓上傳頻寬。",
      sampleCount: 0,
      avgDropRate: 0,
      maxDropRate: 0,
      liveKbps: 0,
      updatedAt: 0,
    };
    this.store.setNetworkTune(this.state);
  }

  start(): void {
    if (this.listener) return;
    this.listener = (event) => {
      if (event.type === "stream.status.updated") {
        this.observe(event.data);
      }
    };
    this.store.onEvent(this.listener);
    logger.info("Bitrate tuner service started");
  }

  stop(): void {
    if (this.listener) {
      this.store.offEvent(this.listener);
      this.listener = null;
    }
  }

  /** True while a bandwidth probe is in flight (route uses this to reject re-entry). */
  isProbing(): boolean {
    return this.state.probing;
  }

  /**
   * Run a one-shot uplink bandwidth probe and recompute the recommended bitrate.
   * Non-blocking: flips `probing` on and emits immediately, then emits again with the
   * result (or an error reason) when `networkQuality` returns.
   */
  probe(): void {
    if (this.state.probing) return;
    this._patch({ probing: true, reason: "測速中…（約 15–25 秒，請勿同時開串流）" });

    execFile(
      "networkQuality",
      ["-c"],
      { timeout: 60_000, maxBuffer: 1 << 20 },
      (err, stdout) => {
        if (err) {
          logger.warn({ err: err.message }, "networkQuality probe failed");
          this._patch({
            probing: false,
            reason: `測速失敗：${err.message}。可手動執行 networkQuality 確認。`,
          });
          return;
        }
        try {
          const raw = JSON.parse(stdout) as {
            ul_throughput?: number;
            dl_throughput?: number;
            responsiveness?: number;
          };
          const uplinkMbps = (raw.ul_throughput ?? 0) / 1_000_000;
          const downlinkMbps = (raw.dl_throughput ?? 0) / 1_000_000;
          const recommendedKbps = this._recommendFromBandwidth(uplinkMbps);
          const probe: NetworkProbeState = {
            at: Date.now(),
            uplinkMbps: round1(uplinkMbps),
            downlinkMbps: round1(downlinkMbps),
            responsivenessRpm: raw.responsiveness != null ? Math.round(raw.responsiveness) : null,
            recommendedKbps,
            headroomTarget: this.env.NETWORK_HEADROOM_MULTIPLIER,
          };
          logger.info(
            { uplinkMbps: probe.uplinkMbps, recommendedKbps },
            "Bandwidth probe complete"
          );
          this._patch({
            probe,
            probing: false,
            reason: `上傳 ${probe.uplinkMbps} Mbps → 安全碼率約 ${recommendedKbps} kbps（上傳 ÷ ${probe.headroomTarget}，FB 上限 ${this.env.NETWORK_FB_MAX_KBPS}）`,
          });
        } catch (e) {
          const msg = e instanceof Error ? e.message : String(e);
          logger.warn({ err: msg }, "networkQuality JSON parse failed");
          this._patch({ probing: false, reason: `測速輸出解析失敗：${msg}` });
        }
      }
    );
  }

  /** Bandwidth-based safe bitrate: uplink / headroom, snapped to 250-kbps steps, clamped. */
  private _recommendFromBandwidth(uplinkMbps: number): number {
    const usableKbps = (uplinkMbps * 1000) / this.env.NETWORK_HEADROOM_MULTIPLIER;
    const snapped = Math.floor(usableKbps / 250) * 250;
    return clamp(snapped, this.env.NETWORK_BITRATE_MIN, this.env.NETWORK_FB_MAX_KBPS);
  }

  /** Fold one stream-status sample into the rolling window and recompute the verdict. */
  observe(status: StreamStatusState): void {
    if (!status.outputActive) {
      this.window = [];
      this._patch({
        verdict: "idle",
        suggestionKbps: null,
        sampleCount: 0,
        avgDropRate: 0,
        maxDropRate: 0,
        liveKbps: 0,
        reason: this.state.probe
          ? `未串流。建議起始碼率 ${this.state.probe.recommendedKbps} kbps（依上次測速）。`
          : "未串流。串流前先按「測速」。",
      });
      return;
    }

    this.window.push({ dropRate: status.dropRate, kbits: status.kbitsPerSec, at: Date.now() });
    if (this.window.length > this.env.NETWORK_TUNE_WINDOW) this.window.shift();

    const drops = this.window.map((s) => s.dropRate);
    const avgDropRate = drops.reduce((a, b) => a + b, 0) / drops.length;
    const maxDropRate = Math.max(...drops);
    const liveKbps = Math.round(status.kbitsPerSec);

    const { verdict, suggestionKbps, reason } = this._verdict(avgDropRate, maxDropRate, liveKbps);

    this._patch({
      verdict,
      suggestionKbps,
      reason,
      sampleCount: this.window.length,
      avgDropRate: round2(avgDropRate),
      maxDropRate: round2(maxDropRate),
      liveKbps,
    });
  }

  private _verdict(
    avgDrop: number,
    maxDrop: number,
    liveKbps: number
  ): { verdict: NetworkVerdict; suggestionKbps: number | null; reason: string } {
    const step = this.env.NETWORK_BITRATE_STEP;

    // Network can't keep up → frames skipped → visible stutter. Step the target down.
    if (avgDrop >= this.env.NETWORK_DROP_HIGH) {
      const target = Math.max(
        this.env.NETWORK_BITRATE_MIN,
        Math.floor((liveKbps * 0.8) / step) * step
      );
      return {
        verdict: "lower",
        suggestionKbps: target,
        reason: `平均掉幀 ${avgDrop.toFixed(1)}% 偏高 → 網路推不動。建議降到 ${target} kbps。若無法解決，改 720p。`,
      };
    }

    // Sustained near-zero drops + bandwidth headroom + below platform ceiling → room to raise.
    const probe = this.state.probe;
    const uplinkKbps = probe ? probe.uplinkMbps * 1000 : 0;
    const headroomOk =
      uplinkKbps > 0 && uplinkKbps / Math.max(liveKbps, 1) >= this.env.NETWORK_HEADROOM_MULTIPLIER;
    const windowFull = this.window.length >= this.env.NETWORK_TUNE_WINDOW;

    if (
      windowFull &&
      maxDrop <= this.env.NETWORK_DROP_OK &&
      liveKbps < this.env.NETWORK_FB_MAX_KBPS &&
      headroomOk
    ) {
      const target = Math.min(
        this.env.NETWORK_FB_MAX_KBPS,
        Math.round(liveKbps / step) * step + step
      );
      return {
        verdict: "raise",
        suggestionKbps: target,
        reason: `掉幀近 0 且頻寬餘裕足，畫質可再提升 → 可升到 ${target} kbps。`,
      };
    }

    return {
      verdict: "healthy",
      suggestionKbps: null,
      reason: `串流穩定（平均掉幀 ${avgDrop.toFixed(1)}%）。維持現狀。`,
    };
  }

  /** Merge a partial update into state, stamp it, and emit only when meaningfully changed. */
  private _patch(patch: Partial<NetworkTuneState>): void {
    this.state = { ...this.state, ...patch, updatedAt: Date.now() };
    const sig = [
      this.state.verdict,
      this.state.suggestionKbps,
      this.state.probing,
      this.state.probe?.at ?? 0,
      Math.round(this.state.avgDropRate * 10),
      this.state.liveKbps,
    ].join("|");
    if (sig === this.lastSig) return;
    this.lastSig = sig;
    this.store.setNetworkTune(this.state);
  }
}

function clamp(n: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, n));
}
function round1(n: number): number {
  return Math.round(n * 10) / 10;
}
function round2(n: number): number {
  return Math.round(n * 100) / 100;
}
