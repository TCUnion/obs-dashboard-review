import type { Env } from "../../config/env.js";
import { logger } from "../../config/logger.js";
import type { ObsClient } from "./obs-client.js";

/**
 * Auto-sequences an ad scene after a video media source finishes playing.
 *
 * Flow (all parts optional via env):
 *   1. MEDIA_MAIN_SOURCE playback ends
 *        → switch to MEDIA_AD_SCENE
 *        → restart MEDIA_AD_SOURCE from the beginning
 *   2. MEDIA_AD_SOURCE playback ends
 *        → switch back to MEDIA_RETURN_SCENE
 *        → optionally restart MEDIA_MAIN_SOURCE
 *
 * Listens to obs-websocket `MediaInputPlaybackEnded`. The media source must
 * NOT have looping enabled, otherwise the "ended" event never fires.
 */
export class MediaSequencerService {
  private handler: ((data: { inputName: string }) => void) | null = null;

  constructor(
    private env: Env,
    private obsClient: ObsClient
  ) {}

  start(): void {
    if (!this.env.MEDIA_SEQUENCER_ENABLED) return;

    if (!this.env.MEDIA_MAIN_SOURCE || !this.env.MEDIA_AD_SCENE) {
      logger.warn(
        "MediaSequencer enabled but MEDIA_MAIN_SOURCE or MEDIA_AD_SCENE is empty; not starting"
      );
      return;
    }

    this.handler = (data) => {
      this._onPlaybackEnded(data.inputName).catch((err) =>
        logger.error({ err: err?.message }, "MediaSequencer playback-end handling failed")
      );
    };
    this.obsClient.ws.on("MediaInputPlaybackEnded", this.handler);

    logger.info(
      {
        mainSource: this.env.MEDIA_MAIN_SOURCE,
        adScene: this.env.MEDIA_AD_SCENE,
        adSource: this.env.MEDIA_AD_SOURCE || null,
        returnScene: this.env.MEDIA_RETURN_SCENE || null,
      },
      "MediaSequencer started"
    );
  }

  stop(): void {
    if (this.handler) {
      this.obsClient.ws.off("MediaInputPlaybackEnded", this.handler);
      this.handler = null;
    }
  }

  private async _onPlaybackEnded(inputName: string): Promise<void> {
    const { MEDIA_MAIN_SOURCE, MEDIA_AD_SCENE, MEDIA_AD_SOURCE, MEDIA_RETURN_SCENE } = this.env;

    // Main video finished → roll the ad
    if (inputName === MEDIA_MAIN_SOURCE) {
      logger.info({ inputName }, "Main source ended → switching to ad scene");
      await this.obsClient.ws.call("SetCurrentProgramScene", { sceneName: MEDIA_AD_SCENE });
      if (MEDIA_AD_SOURCE) {
        await this.obsClient.ws.call("TriggerMediaInputAction", {
          inputName: MEDIA_AD_SOURCE,
          mediaAction: "OBS_WEBSOCKET_MEDIA_INPUT_ACTION_RESTART",
        });
      }
      return;
    }

    // Ad finished → return to main scene
    if (MEDIA_AD_SOURCE && inputName === MEDIA_AD_SOURCE) {
      if (MEDIA_RETURN_SCENE) {
        logger.info({ inputName }, "Ad source ended → returning to main scene");
        await this.obsClient.ws.call("SetCurrentProgramScene", { sceneName: MEDIA_RETURN_SCENE });
      }
      if (this.env.MEDIA_RESTART_MAIN_ON_RETURN && MEDIA_MAIN_SOURCE) {
        await this.obsClient.ws.call("TriggerMediaInputAction", {
          inputName: MEDIA_MAIN_SOURCE,
          mediaAction: "OBS_WEBSOCKET_MEDIA_INPUT_ACTION_RESTART",
        });
      }
    }
  }
}
