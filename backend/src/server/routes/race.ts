import { Router } from "express";
import { z } from "zod";
import {
  SetRaceBindingRequestSchema,
  SetRaceSimulationRequestSchema,
} from "../../contracts/api.js";

const AssTestRequestSchema = z.object({
  message: z.string().min(1).max(200).optional(),
});
import type { DashboardQueryService } from "../../modules/dashboard/dashboard-query-service.js";
import type { RaceService } from "../../modules/race/race-service.js";

export function raceRouter(query: DashboardQueryService, service: RaceService): Router {
  const router = Router();

  router.get("/race/races", (_req, res) => {
    res.json({ races: query.getRace().races });
  });

  router.get("/race/events", (_req, res) => {
    res.json({ events: query.getRace().events });
  });

  router.get("/race/binding", (_req, res) => {
    res.json(query.getRace().binding);
  });

  router.put("/race/binding", async (req, res) => {
    const parsed = SetRaceBindingRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid body", details: parsed.error.flatten() });
      return;
    }
    try {
      const binding = await service.updateBinding(parsed.data);
      res.json(binding);
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  router.get("/race/leaderboard", (_req, res) => {
    const lb = query.getRace().leaderboard;
    if (!lb) {
      res.status(503).json({ error: "Leaderboard not yet available" });
      return;
    }
    res.json(lb);
  });

  // Test hook: push an arbitrary message to Advanced Scene Switcher so an
  // OBS-side macro ("WebSocket message received" condition) can be verified
  // without a live race. Body: { message: string }, default "DIV:test".
  router.post("/race/ass-test", async (req, res) => {
    const parsed = AssTestRequestSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ ok: false, error: "Invalid request", details: parsed.error.flatten() });
      return;
    }
    const message = parsed.data.message ?? "DIV:test";
    try {
      const sent = await service.sendAssMessage(message);
      res.json({ ok: true, sent });
    } catch (err) {
      res.status(500).json({ ok: false, error: (err as Error).message });
    }
  });

  router.get("/race/simulation", (_req, res) => {
    res.json(query.getRace().simulation);
  });

  router.put("/race/simulation", async (req, res) => {
    const parsed = SetRaceSimulationRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid body", details: parsed.error.flatten() });
      return;
    }
    try {
      const sim = await service.updateSimulation(parsed.data);
      res.json(sim);
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  return router;
}
