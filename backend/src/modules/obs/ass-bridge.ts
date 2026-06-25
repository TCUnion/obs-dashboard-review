import { logger } from "../../config/logger.js";
import type { ObsClient } from "./obs-client.js";

/**
 * Bridge to the Advanced Scene Switcher (ASS) plugin via the obs-websocket
 * vendor API.
 *
 * ASS registers an obs-websocket vendor named `AdvancedSceneSwitcher`. Sending
 * a `AdvancedSceneSwitcherMessage` request delivers a free-form `message`
 * string that ASS macros can match with a "WebSocket message received"
 * condition — the matching macro then runs its actions (switch scene, set
 * variable, toggle source, etc.) entirely inside OBS.
 *
 * This keeps scene orchestration in ASS macros (GUI-editable, no redeploy)
 * while the backend stays the "brain" that decides *when* to switch.
 *
 * Setup on the OBS side (once, in Tools → Advanced Scene Switcher):
 *   - One macro per division/state.
 *   - Condition: "WebSocket message received" == the string this bridge sends.
 *   - Action:    "Switch scene" → the matching scene.
 */

const VENDOR_NAME = "AdvancedSceneSwitcher";
const REQUEST_TYPE = "AdvancedSceneSwitcherMessage";

export class AssBridge {
  /** Last message sent — used to suppress duplicate sends. */
  private lastMessage: string | null = null;

  constructor(private obsClient: ObsClient) {}

  /**
   * Send a raw message string to ASS. ASS macros match this verbatim via a
   * "WebSocket message received" condition. Throws on OBS error (e.g. plugin
   * not installed, or OBS disconnected) — callers handle.
   */
  async sendMessage(message: string): Promise<void> {
    await this.obsClient.ws.call("CallVendorRequest", {
      vendorName: VENDOR_NAME,
      requestType: REQUEST_TYPE,
      requestData: { message },
    });
  }

  /**
   * Send only when the message differs from the last one sent, so a 1Hz tick
   * doesn't spam ASS with the same trigger. Returns true if a message was
   * actually dispatched. Errors are swallowed (logged at debug) so the caller's
   * tick loop never breaks on a missing plugin / dropped OBS connection.
   */
  async sendIfChanged(message: string): Promise<boolean> {
    if (message === this.lastMessage) return false;
    try {
      await this.sendMessage(message);
      this.lastMessage = message;
      logger.info({ message }, "ASS message sent");
      return true;
    } catch (err) {
      logger.debug({ err: (err as Error).message, message }, "ASS sendMessage failed");
      return false;
    }
  }

  /**
   * Convenience: announce the active race division to ASS. The message format
   * is stable (`DIV:<eventId>`) so OBS-side macros can pattern-match it. Build
   * one macro per event whose condition matches `DIV:<id>`.
   */
  async switchDivision(eventId: number | string): Promise<boolean> {
    return this.sendIfChanged(`DIV:${eventId}`);
  }

  /** Forget the last-sent message so the next send always fires. */
  reset(): void {
    this.lastMessage = null;
  }
}
