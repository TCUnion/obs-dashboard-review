import { Router } from "express";
import { z } from "zod";
import type { DashboardStateStore } from "../../modules/state/dashboard-state-store.js";
import type { SceneDirectorService } from "../../modules/ai/scene-director-service.js";

const ToggleSchema = z.object({ enabled: z.boolean() });
const ModelSchema = z.object({ model: z.string().min(1).max(100) });
const EvaluateSchema = z.object({ reason: z.string().max(200).optional() });

export function sceneDirectorRouter(
  store: DashboardStateStore,
  service: SceneDirectorService
): Router {
  const router = Router();

  router.get("/scene-director", (_req, res) => {
    res.json(store.getSceneDirector());
  });

  router.post("/scene-director/toggle", (req, res) => {
    const parsed = ToggleSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid request", details: parsed.error.flatten() });
      return;
    }
    service.setEnabled(parsed.data.enabled);
    res.json({ ok: true, enabled: parsed.data.enabled });
  });

  router.post("/scene-director/autopilot", (req, res) => {
    const parsed = ToggleSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid request", details: parsed.error.flatten() });
      return;
    }
    service.setAutopilot(parsed.data.enabled);
    res.json({ ok: true, autopilot: parsed.data.enabled });
  });

  router.post("/scene-director/approve", async (_req, res) => {
    try {
      const resolved = await service.approvePending();
      if (!resolved) {
        res.status(404).json({ error: "No pending suggestion" });
        return;
      }
      res.json({ ok: true, suggestion: resolved });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      res.status(502).json({ error: "Switch failed", details: msg });
    }
  });

  router.post("/scene-director/reject", (_req, res) => {
    const resolved = service.rejectPending();
    if (!resolved) {
      res.status(404).json({ error: "No pending suggestion" });
      return;
    }
    res.json({ ok: true, suggestion: resolved });
  });

  router.get("/scene-director/models", async (_req, res) => {
    try {
      const models = await service.listModels();
      res.json({ models });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      res.status(502).json({ error: "Ollama listModels failed", details: msg });
    }
  });

  router.post("/scene-director/model", (req, res) => {
    const parsed = ModelSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid request", details: parsed.error.flatten() });
      return;
    }
    service.setModel(parsed.data.model);
    res.json({ ok: true, model: parsed.data.model });
  });

  router.post("/scene-director/probe", async (_req, res) => {
    await service.probeNow();
    res.json({ ok: true, ollama: store.getSceneDirector().ollama });
  });

  router.post("/scene-director/evaluate", async (req, res) => {
    const parsed = EvaluateSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid request", details: parsed.error.flatten() });
      return;
    }
    try {
      await service.evaluateNow(parsed.data.reason);
      res.json({ ok: true, state: store.getSceneDirector() });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      res.status(503).json({ error: "Evaluation failed", details: msg });
    }
  });

  return router;
}
