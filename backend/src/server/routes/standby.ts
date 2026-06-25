import { Router } from "express";
import type { StandbyRotationService } from "../../modules/obs/standby-rotation-service.js";

export function standbyRouter(standby: StandbyRotationService): Router {
  const router = Router();

  router.get("/standby", (_req, res) => {
    res.json(standby.getState());
  });

  const action = (fn: () => Promise<unknown>) => async (_req: unknown, res: import("express").Response) => {
    try {
      await fn();
      res.json({ ok: true, state: standby.getState() });
    } catch (err) {
      res.status(502).json({ error: (err as Error).message });
    }
  };

  router.post("/standby/skip", action(() => standby.skip()));
  router.post("/standby/pause", action(() => standby.pause()));
  router.post("/standby/resume", action(() => standby.resume()));
  // Zero all sponsor proof-of-play counts (new event/day).
  router.post("/standby/reset-counts", (_req, res) => {
    res.json({ ok: true, state: standby.resetPlayCounts() });
  });
  router.post("/standby/race-gate", async (req, res) => {
    const enabled = (req.body as { enabled?: unknown })?.enabled;
    if (typeof enabled !== "boolean") {
      res.status(400).json({ error: "body.enabled must be boolean" });
      return;
    }
    try {
      await standby.setRaceGate(enabled);
      res.json({ ok: true, state: standby.getState() });
    } catch (err) {
      res.status(502).json({ error: (err as Error).message });
    }
  });

  return router;
}
