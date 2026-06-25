import { logger } from "../../config/logger.js";
import type { ObsClient } from "./obs-client.js";
import type { DashboardStateStore } from "../state/dashboard-state-store.js";
import type { AlertService } from "../alerts/alert-service.js";

export class ObsEventSubscriber {
  constructor(
    private obsClient: ObsClient,
    private store: DashboardStateStore,
    private alertService: AlertService
  ) {}

  subscribe(): void {
    const ws = this.obsClient.ws;

    // ── Scene events ────────────────────────────────────────────────────────
    ws.on("SceneListChanged", (data) => {
      const list = (data.scenes as Array<{ sceneIndex: number; sceneName: string; sceneUuid?: string }>).map((s) => ({
        sceneIndex: s.sceneIndex,
        sceneName: s.sceneName,
        sceneUuid: s.sceneUuid,
      }));
      this.store.setSceneList(list);
      logger.debug({ count: list.length }, "Scene list updated");
    });

    ws.on("CurrentProgramSceneChanged", (data) => {
      const scene = {
        sceneIndex: (data as { sceneIndex?: number }).sceneIndex ?? 0,
        sceneName: data.sceneName,
        sceneUuid: (data as { sceneUuid?: string }).sceneUuid,
      };
      this.store.setCurrentScene(scene);
      logger.debug({ sceneName: scene.sceneName }, "Current scene changed");
    });

    ws.on("CurrentPreviewSceneChanged", (data) => {
      this.store.setPreviewScene({
        sceneIndex: (data as { sceneIndex?: number }).sceneIndex ?? 0,
        sceneName: data.sceneName,
        sceneUuid: (data as { sceneUuid?: string }).sceneUuid,
      });
      logger.debug({ sceneName: data.sceneName }, "Preview scene changed");
    });

    ws.on("StudioModeStateChanged", (data) => {
      this.store.setStudioMode(data.studioModeEnabled);
      logger.info({ enabled: data.studioModeEnabled }, "Studio mode changed");
    });

    ws.on("CurrentSceneTransitionChanged", (data) => {
      this.store.setTransitions({ current: data.transitionName });
      logger.debug({ transitionName: data.transitionName }, "Scene transition changed");
    });

    // ── Audio events ─────────────────────────────────────────────────────────
    ws.on("InputVolumeChanged", (data) => {
      const existing = this.store.getAudioInput(data.inputName);
      if (!existing) return; // not yet initialized by poll; skip
      this.store.setAudioInput({
        ...existing,
        volumeDb: data.inputVolumeDb,
        volumeMul: data.inputVolumeMul,
      });
    });

    ws.on("InputMuteStateChanged", (data) => {
      const existing = this.store.getAudioInput(data.inputName);
      if (!existing) return;
      this.store.setAudioInput({ ...existing, muted: data.inputMuted });
    });

    ws.on("InputNameChanged", (data) => {
      const existing = this.store.getAudioInput(data.oldInputName);
      if (!existing) return;
      this.store.removeAudioInput(data.oldInputName);
      this.store.setAudioInput({ ...existing, inputName: data.inputName });
    });

    ws.on("InputCreated", (data) => {
      // New inputs start muted=false, volume needs poll — log for awareness
      logger.debug({ inputName: data.inputName, inputKind: data.inputKind }, "Input created");
    });

    ws.on("InputRemoved", (data) => {
      this.store.removeAudioInput(data.inputName);
      logger.debug({ inputName: data.inputName }, "Input removed");
    });

    // ── Stream events ─────────────────────────────────────────────────────────
    ws.on("StreamStateChanged", (data) => {
      if (!data.outputActive) {
        // Stream stopped — clear stream state and recover any drop rate alert
        this.store.setStreamStatus({
          outputActive: false,
          outputReconnecting: false,
          outputTimecode: "00:00:00",
          outputDuration: 0,
          outputCongestion: 0,
          outputBytes: 0,
          outputSkippedFrames: 0,
          outputTotalFrames: 0,
          dropRate: 0,
          kbitsPerSec: 0,
        });
        this.alertService.evaluateDropRate(0);
      }
      this.store.setOutputs({ streaming: data.outputActive });
      logger.info({ outputActive: data.outputActive }, "Stream state changed");
    });

    // ── Output events (record / virtual cam / replay buffer) ──────────────────
    ws.on("RecordStateChanged", (data) => {
      const state = (data as { outputState?: string }).outputState ?? "";
      const paused = state === "OBS_WEBSOCKET_OUTPUT_PAUSED";
      this.store.setOutputs({
        recording: data.outputActive,
        recordingPaused: data.outputActive ? paused : false,
        ...(data.outputActive ? {} : { recordTimecode: "00:00:00" }),
      });
      logger.info({ outputActive: data.outputActive, state }, "Record state changed");
    });

    ws.on("VirtualcamStateChanged", (data) => {
      this.store.setOutputs({ virtualCam: data.outputActive });
      logger.info({ outputActive: data.outputActive }, "Virtual cam state changed");
    });

    ws.on("ReplayBufferStateChanged", (data) => {
      this.store.setOutputs({ replayBuffer: data.outputActive });
      logger.info({ outputActive: data.outputActive }, "Replay buffer state changed");
    });

    logger.info("OBS event subscriber attached");
  }
}
