import { Router } from "express";
import { StreamStatusResponseSchema } from "../../contracts/api.js";
import type { DashboardQueryService } from "../../modules/dashboard/dashboard-query-service.js";

export function streamRouter(query: DashboardQueryService): Router {
  const router = Router();

  router.get("/stream", (_req, res) => {
    const status = query.getStreamStatus();
    if (!status) {
      res.status(503).json({ error: "Stream status not yet available" });
      return;
    }
    res.json(StreamStatusResponseSchema.parse(status));
  });

  return router;
}
