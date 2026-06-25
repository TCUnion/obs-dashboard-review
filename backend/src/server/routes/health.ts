import { Router } from "express";
import { HealthResponseSchema } from "../../contracts/api.js";
import type { DashboardQueryService } from "../../modules/dashboard/dashboard-query-service.js";

export function healthRouter(query: DashboardQueryService, startedAt: number): Router {
  const router = Router();

  router.get("/health", (_req, res) => {
    const body = HealthResponseSchema.parse({
      status: "ok",
      obsConnected: query.getConnectionState().connected,
      uptime: Math.floor((Date.now() - startedAt) / 1000),
    });
    res.json(body);
  });

  return router;
}
