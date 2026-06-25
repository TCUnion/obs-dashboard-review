import { Router } from "express";
import { z } from "zod";
import { AthleteDb, AthleteDbDisabledError } from "../../modules/athletes/athlete-db.js";

const HistoryQuery = z.object({
  memberId: z.coerce.number().int().positive().optional(),
  name: z.string().min(1).max(80).optional(),
  bib: z.string().min(1).max(20).optional(),
  raceId: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  mode: z.enum(["recent", "mixed"]).optional(),
  recent: z.coerce.number().int().min(0).max(10).optional(),
  best: z.coerce.number().int().min(0).max(10).optional(),
});

export function athletesRouter(db: AthleteDb): Router {
  const router = Router();

  router.get("/athletes/db-health", async (_req, res) => {
    res.json({ enabled: db.enabled, connected: await db.healthCheck() });
  });

  // GET /api/athletes/history?memberId= | name= | (bib= & raceId=)
  router.get("/athletes/history", async (req, res) => {
    const parsed = HistoryQuery.safeParse(req.query);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid query", details: parsed.error.flatten() });
      return;
    }
    const { memberId, name, bib, raceId, limit, mode, recent, best } = parsed.data;
    if (memberId == null && !name && !(bib && raceId)) {
      res.status(400).json({
        error: "Provide one of: memberId, name, or (bib AND raceId)",
      });
      return;
    }
    try {
      if (bib && raceId && memberId == null && !name) {
        const result = await db.historyByBib(raceId, bib, limit);
        res.json(result);
        return;
      }
      const history =
        mode === "mixed"
          ? await db.mixed({ memberId, name, excludeRaceId: raceId, recent, best })
          : await db.history({ memberId, name, excludeRaceId: raceId, limit });
      res.json({ rider: { memberId: memberId ?? null, riderName: name ?? null }, history });
    } catch (err) {
      if (err instanceof AthleteDbDisabledError) {
        res.status(503).json({ error: err.message });
        return;
      }
      const msg = err instanceof Error ? err.message : String(err);
      res.status(502).json({ error: "Athlete DB query failed", details: msg });
    }
  });

  return router;
}
