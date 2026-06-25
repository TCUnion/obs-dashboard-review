import type { ObsClient } from "./obs-client.js";
import type { SceneState, AudioInputState } from "../../types/state.js";

/**
 * Typed wrappers around obs-websocket-js calls.
 * All methods throw on OBS error — callers handle accordingly.
 */
export class ObsRequestMapper {
  constructor(private obsClient: ObsClient) {}

  async getSceneList(): Promise<{ scenes: SceneState[]; currentScene: SceneState | null }> {
    const res = await this.obsClient.ws.call("GetSceneList");
    const scenes = (res.scenes as Array<{ sceneIndex: number; sceneName: string; sceneUuid?: string }>).map((s) => ({
      sceneIndex: s.sceneIndex,
      sceneName: s.sceneName,
      sceneUuid: s.sceneUuid,
    }));
    const currentScene = res.currentProgramSceneName
      ? {
          sceneIndex: (res as { currentProgramSceneIndex?: number }).currentProgramSceneIndex ?? 0,
          sceneName: res.currentProgramSceneName,
          sceneUuid: (res as { currentProgramSceneUuid?: string }).currentProgramSceneUuid,
        }
      : null;
    return { scenes, currentScene };
  }

  async setCurrentScene(sceneName: string): Promise<void> {
    await this.obsClient.ws.call("SetCurrentProgramScene", { sceneName });
  }

  // ── Studio Mode (preview / program) ──────────────────────────────────────
  async getStudioModeEnabled(): Promise<boolean> {
    const res = await this.obsClient.ws.call("GetStudioModeEnabled");
    return res.studioModeEnabled;
  }

  async setStudioMode(enabled: boolean): Promise<void> {
    await this.obsClient.ws.call("SetStudioModeEnabled", { studioModeEnabled: enabled });
  }

  async getPreviewScene(): Promise<SceneState | null> {
    try {
      const res = await this.obsClient.ws.call("GetCurrentPreviewScene");
      if (!res.currentPreviewSceneName) return null;
      return {
        sceneIndex: (res as { currentPreviewSceneIndex?: number }).currentPreviewSceneIndex ?? 0,
        sceneName: res.currentPreviewSceneName,
        sceneUuid: (res as { currentPreviewSceneUuid?: string }).currentPreviewSceneUuid,
      };
    } catch {
      // Throws when studio mode is off — treat as no preview
      return null;
    }
  }

  async setPreviewScene(sceneName: string): Promise<void> {
    await this.obsClient.ws.call("SetCurrentPreviewScene", { sceneName });
  }

  async triggerStudioTransition(): Promise<void> {
    await this.obsClient.ws.call("TriggerStudioModeTransition");
  }

  // ── Scene transitions ─────────────────────────────────────────────────────
  async getSceneTransitionList(): Promise<{ current: string | null; list: string[] }> {
    const res = await this.obsClient.ws.call("GetSceneTransitionList");
    const list = (res.transitions as Array<{ transitionName: string }>).map((t) => t.transitionName);
    return { current: res.currentSceneTransitionName ?? null, list };
  }

  async setCurrentSceneTransition(transitionName: string): Promise<void> {
    await this.obsClient.ws.call("SetCurrentSceneTransition", { transitionName });
  }

  // ── Thumbnails ──────────────────────────────────────────────────────────
  /**
   * Screenshot a scene (scenes are sources) as a base64 data URL.
   * Returns null if OBS can't render it (e.g. source not ready).
   */
  async getSceneScreenshot(sceneName: string, width = 320): Promise<string | null> {
    try {
      const res = await this.obsClient.ws.call("GetSourceScreenshot", {
        sourceName: sceneName,
        imageFormat: "jpg",
        imageWidth: width,
        imageCompressionQuality: 50,
      });
      return res.imageData ?? null;
    } catch {
      return null;
    }
  }

  async getInputList(): Promise<AudioInputState[]> {
    const res = await this.obsClient.ws.call("GetInputList");
    const inputs: AudioInputState[] = [];

    for (const input of res.inputs as Array<{ inputName: string; inputUuid?: string; inputKind: string }>) {
      try {
        const [vol, mute] = await Promise.all([
          this.obsClient.ws.call("GetInputVolume", { inputName: input.inputName }),
          this.obsClient.ws.call("GetInputMute", { inputName: input.inputName }),
        ]);
        inputs.push({
          inputName: input.inputName,
          inputUuid: input.inputUuid,
          inputKind: input.inputKind,
          volumeDb: vol.inputVolumeDb,
          volumeMul: vol.inputVolumeMul,
          muted: mute.inputMuted,
        });
      } catch {
        // Some virtual/monitor inputs may not support volume — skip
      }
    }
    return inputs;
  }

  async setInputVolume(
    inputName: string,
    opts: { inputVolumeMul?: number; inputVolumeDb?: number }
  ): Promise<void> {
    await this.obsClient.ws.call("SetInputVolume", { inputName, ...opts });
  }

  async setInputMute(inputName: string, inputMuted: boolean): Promise<void> {
    await this.obsClient.ws.call("SetInputMute", { inputName, inputMuted });
  }

  async getStreamStatus(): Promise<{
    outputActive: boolean;
    outputReconnecting: boolean;
    outputTimecode: string;
    outputDuration: number;
    outputCongestion: number;
    outputBytes: number;
    outputSkippedFrames: number;
    outputTotalFrames: number;
  }> {
    const res = await this.obsClient.ws.call("GetStreamStatus");
    return {
      outputActive: res.outputActive,
      outputReconnecting: res.outputReconnecting,
      outputTimecode: res.outputTimecode,
      outputDuration: res.outputDuration,
      outputCongestion: res.outputCongestion,
      outputBytes: res.outputBytes,
      outputSkippedFrames: res.outputSkippedFrames,
      outputTotalFrames: res.outputTotalFrames,
    };
  }

  // ── Outputs: stream / record / virtual cam / replay buffer ────────────────
  async toggleStream(): Promise<void> {
    await this.obsClient.ws.call("ToggleStream");
  }
  async toggleRecord(): Promise<void> {
    await this.obsClient.ws.call("ToggleRecord");
  }
  async toggleRecordPause(): Promise<void> {
    await this.obsClient.ws.call("ToggleRecordPause");
  }
  async toggleVirtualCam(): Promise<void> {
    await this.obsClient.ws.call("ToggleVirtualCam");
  }
  async toggleReplayBuffer(): Promise<void> {
    await this.obsClient.ws.call("ToggleReplayBuffer");
  }
  async saveReplayBuffer(): Promise<void> {
    await this.obsClient.ws.call("SaveReplayBuffer");
  }

  async getRecordStatus(): Promise<{ active: boolean; paused: boolean; timecode: string }> {
    const res = await this.obsClient.ws.call("GetRecordStatus");
    return {
      active: res.outputActive,
      paused: (res as { outputPaused?: boolean }).outputPaused ?? false,
      timecode: res.outputTimecode ?? "00:00:00",
    };
  }
  async getVirtualCamStatus(): Promise<boolean> {
    const res = await this.obsClient.ws.call("GetVirtualCamStatus");
    return res.outputActive;
  }
  async getReplayBufferStatus(): Promise<boolean> {
    const res = await this.obsClient.ws.call("GetReplayBufferStatus");
    return res.outputActive;
  }

  // ── Scene items (source visibility) ───────────────────────────────────────
  async getSceneItemList(
    sceneName: string
  ): Promise<Array<{ sceneItemId: number; sourceName: string; enabled: boolean }>> {
    const res = await this.obsClient.ws.call("GetSceneItemList", { sceneName });
    return (res.sceneItems as Array<{ sceneItemId: number; sourceName: string; sceneItemEnabled: boolean }>).map(
      (it) => ({ sceneItemId: it.sceneItemId, sourceName: it.sourceName, enabled: it.sceneItemEnabled })
    );
  }

  async setSceneItemEnabled(sceneName: string, sceneItemId: number, enabled: boolean): Promise<void> {
    await this.obsClient.ws.call("SetSceneItemEnabled", {
      sceneName,
      sceneItemId,
      sceneItemEnabled: enabled,
    });
  }

  async getInputSettings(inputName: string): Promise<Record<string, unknown>> {
    const res = await this.obsClient.ws.call("GetInputSettings", { inputName });
    return res.inputSettings as Record<string, unknown>;
  }

  async setInputSettings(
    inputName: string,
    inputSettings: Record<string, unknown>,
    overlay = true
  ): Promise<void> {
    await this.obsClient.ws.call("SetInputSettings", {
      inputName,
      // obs-websocket-js types inputSettings as JsonObject; our caller stays loose
      inputSettings: inputSettings as Record<string, never>,
      overlay,
    });
  }
}
