import crypto from "node:crypto";
import { v4 as uuidv4 } from "uuid";
import type { Env } from "../../config/env.js";
import type { VdoMobileState } from "../../types/state.js";

export class VdoLinkService {
  constructor(private readonly env: Env) {}

  generateSource(label: string): VdoMobileState {
    const mobileId = crypto.randomBytes(6).toString("hex");
    const streamId = crypto.randomBytes(8).toString("hex");
    const token = uuidv4();
    const now = Date.now();

    const pushLandingUrl =
      `${this.env.VDO_BASE_URL}/mobile/${encodeURIComponent(mobileId)}` +
      `?token=${encodeURIComponent(token)}`;

    const pushUrl =
      `${this.env.VDO_NINJA_BASE}/?push=${encodeURIComponent(streamId)}&webcam&autostart`;

    const viewUrl =
      `${this.env.VDO_NINJA_BASE}/?view=${encodeURIComponent(streamId)}`;

    return {
      mobileId,
      streamId,
      label,
      token,
      status: "scanning",
      pushLandingUrl,
      pushUrl,
      viewUrl,
      createdAt: now,
      connectedAt: null,
      lastSeenAt: null,
    };
  }
}
