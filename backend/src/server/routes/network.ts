import { Router } from "express";
import { NetworkTuneResponseSchema } from "../../contracts/api.js";
import type { DashboardQueryService } from "../../modules/dashboard/dashboard-query-service.js";
import type { BitrateTunerService } from "../../modules/network/bitrate-tuner-service.js";

export function networkRouter(
  query: DashboardQueryService,
  tuner: BitrateTunerService
): Router {
  const router = Router();

  router.get("/network", (_req, res) => {
    res.json(NetworkTuneResponseSchema.parse(query.getNetworkTune()));
  });

  // Kick off a one-shot uplink bandwidth probe. Non-blocking — the result arrives via
  // the `network` WS channel. Refused while streaming: the probe itself saturates the
  // uplink for ~15s and would self-induce the very drops we're trying to avoid.
  router.post("/network/probe", (_req, res) => {
    if (query.getStreamStatus()?.outputActive) {
      res
        .status(409)
        .json({ error: "串流中不可測速 — 測速會占滿上傳頻寬，反而造成掉幀。請先停止串流。" });
      return;
    }
    if (tuner.isProbing()) {
      res.status(202).json(NetworkTuneResponseSchema.parse(query.getNetworkTune()));
      return;
    }
    tuner.probe();
    res.status(202).json(NetworkTuneResponseSchema.parse(query.getNetworkTune()));
  });

  return router;
}
