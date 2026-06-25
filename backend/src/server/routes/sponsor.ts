import { Router } from "express";
import type { SponsorStatsService } from "../../modules/sponsor/sponsor-stats-service.js";

export function sponsorRouter(stats: SponsorStatsService): Router {
  const router = Router();

  router.get("/sponsor-stats", (_req, res) => {
    res.json(stats.get());
  });

  router.post("/sponsor-stats/reset", (_req, res) => {
    stats.reset();
    res.json({ ok: true, stats: stats.get() });
  });

  return router;
}
