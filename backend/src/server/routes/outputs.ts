import { Router } from "express";
import type { DashboardQueryService } from "../../modules/dashboard/dashboard-query-service.js";
import type { ObsRequestMapper } from "../../modules/obs/obs-request-mapper.js";

/**
 * OBS output controls: streaming, recording, virtual cam, replay buffer.
 * All actions are toggles (OBS reports the resulting state via events).
 */
export function outputsRouter(query: DashboardQueryService, mapper: ObsRequestMapper): Router {
  const router = Router();

  router.get("/outputs", (_req, res) => {
    res.json(query.getOutputs());
  });

  const action = (fn: (m: ObsRequestMapper) => Promise<void>) => async (_req: unknown, res: import("express").Response) => {
    try {
      await fn(mapper);
      res.json({ ok: true });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      res.status(502).json({ error: "OBS request failed", details: msg });
    }
  };

  router.post("/outputs/stream/toggle", action((m) => m.toggleStream()));
  router.post("/outputs/record/toggle", action((m) => m.toggleRecord()));
  router.post("/outputs/record/pause", action((m) => m.toggleRecordPause()));
  router.post("/outputs/virtualcam/toggle", action((m) => m.toggleVirtualCam()));
  router.post("/outputs/replay/toggle", action((m) => m.toggleReplayBuffer()));
  router.post("/outputs/replay/save", action((m) => m.saveReplayBuffer()));

  return router;
}
