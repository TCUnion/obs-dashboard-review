import { logger } from "../../config/logger.js";
import type { Env } from "../../config/env.js";
import type { ObsClient } from "./obs-client.js";
import type { DashboardStateStore } from "../state/dashboard-state-store.js";
import type { AlertService } from "../alerts/alert-service.js";
import type { ObsRequestMapper } from "./obs-request-mapper.js";

export class ObsPollingService {
  private mapper: ObsRequestMapper;
  private timer: ReturnType<typeof setInterval> | null = null;
  private env: Env;
  private onIdentified: (() => void) | null = null;

  constructor(
    env: Env,
    private obsClient: ObsClient,
    private store: DashboardStateStore,
    private alertService: AlertService
  ) {
    this.env = env;
    this.mapper = obsClient.mapper;
  }

  start(): void {
    if (this.timer) return;

    // Initial data fetch
    this._syncAll().catch((err) => logger.warn({ err: err?.message }, "Initial OBS sync failed"));

    // Re-run a full sync on every (re)identify. Without this, if OBS was down at
    // startup or restarted mid-stream, scene/audio/studio/output state stays empty
    // or stale forever — only incremental events would arrive.
    this.onIdentified = () => {
      this._syncAll().catch((err) =>
        logger.warn({ err: err?.message }, "OBS resync after reconnect failed")
      );
    };
    this.obsClient.ws.on("Identified", this.onIdentified);

    this.timer = setInterval(() => {
      this._pollStream().catch((err) => logger.debug({ err: err?.message }, "Stream poll failed"));
    }, this.env.STREAM_POLL_INTERVAL_MS);

    logger.info({ intervalMs: this.env.STREAM_POLL_INTERVAL_MS }, "OBS polling service started");
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    if (this.onIdentified) {
      this.obsClient.ws.off("Identified", this.onIdentified);
      this.onIdentified = null;
    }
  }

  /**
   * Fetch scenes + audio once on startup (and after reconnect if needed).
   */
  async _syncAll(): Promise<void> {
    if (!this.obsClient.isConnected()) return;

    await Promise.allSettled([
      this._syncScenes(),
      this._syncAudio(),
      this._syncStudio(),
      this._syncOutputs(),
    ]);
  }

  /** Stream/record/virtualcam/replay active states (one-shot on connect). */
  private async _syncOutputs(): Promise<void> {
    const [stream, record, vcam, replay] = await Promise.all([
      this.mapper.getStreamStatus(),
      this.mapper.getRecordStatus(),
      this.mapper.getVirtualCamStatus().catch(() => false),
      this.mapper.getReplayBufferStatus().catch(() => false),
    ]);
    this.store.setOutputs({
      streaming: stream.outputActive,
      recording: record.active,
      recordingPaused: record.paused,
      recordTimecode: record.timecode,
      virtualCam: vcam,
      replayBuffer: replay,
    });
  }

  private async _syncScenes(): Promise<void> {
    const { scenes, currentScene } = await this.mapper.getSceneList();
    this.store.setSceneList(scenes);
    if (currentScene) this.store.setCurrentScene(currentScene);
    logger.debug({ sceneCount: scenes.length }, "Scenes synced");
  }

  /** Studio mode + preview scene + transition catalog (one-shot on connect). */
  private async _syncStudio(): Promise<void> {
    const [studioEnabled, transitions] = await Promise.all([
      this.mapper.getStudioModeEnabled(),
      this.mapper.getSceneTransitionList(),
    ]);
    this.store.setStudioMode(studioEnabled);
    this.store.setTransitions(transitions);
    if (studioEnabled) {
      const preview = await this.mapper.getPreviewScene();
      if (preview) this.store.setPreviewScene(preview);
    }
    logger.debug({ studioEnabled, transitionCount: transitions.list.length }, "Studio state synced");
  }

  private async _syncAudio(): Promise<void> {
    const inputs = await this.mapper.getInputList();
    for (const input of inputs) {
      this.store.setAudioInput(input);
    }
    logger.debug({ inputCount: inputs.length }, "Audio inputs synced");
  }

  private async _pollStream(): Promise<void> {
    if (!this.obsClient.isConnected()) return;

    const raw = await this.mapper.getStreamStatus();

    const dropRate =
      raw.outputTotalFrames > 0
        ? (raw.outputSkippedFrames / raw.outputTotalFrames) * 100
        : 0;

    const kbitsPerSec =
      raw.outputActive && raw.outputDuration > 0
        ? (raw.outputBytes * 8) / 1000 / (raw.outputDuration / 1000)
        : 0;

    const status = { ...raw, dropRate, kbitsPerSec };
    this.store.setStreamStatus(status);
    this.alertService.evaluateDropRate(dropRate);

    // While recording, refresh the record timecode for the UI clock
    if (this.store.getOutputs().recording) {
      try {
        const rec = await this.mapper.getRecordStatus();
        this.store.setOutputs({
          recording: rec.active,
          recordingPaused: rec.paused,
          recordTimecode: rec.timecode,
        });
      } catch {
        // ignore transient
      }
    }
  }

  getMapper(): ObsRequestMapper {
    return this.mapper;
  }
}
