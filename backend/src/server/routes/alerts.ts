import { Router } from "express";
import { AlertsResponseSchema } from "../../contracts/api.js";
import type { DashboardQueryService } from "../../modules/dashboard/dashboard-query-service.js";

export function alertsRouter(query: DashboardQueryService): Router {
  const router = Router();

  router.get("/alerts", (_req, res) => {
    const alerts = query.getAllAlerts();
    res.json(AlertsResponseSchema.parse({ alerts }));
  });

  return router;
}
