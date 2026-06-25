import { Router } from "express";
import {
  ScenesResponseSchema,
  SetCurrentSceneRequestSchema,
  SetPreviewSceneRequestSchema,
  SetStudioModeRequestSchema,
  SetTransitionTypeRequestSchema,
} from "../../contracts/api.js";
import type { DashboardQueryService } from "../../modules/dashboard/dashboard-query-service.js";
import type { ObsRequestMapper } from "../../modules/obs/obs-request-mapper.js";

export function scenesRouter(query: DashboardQueryService, mapper: ObsRequestMapper): Router {
  const router = Router();

  router.get("/scenes", (_req, res) => {
    const { scenes, currentScene } = query.getScenes();
    res.json(ScenesResponseSchema.parse({ scenes, currentScene }));
  });

  router.post("/scenes/current", async (req, res) => {
    const result = SetCurrentSceneRequestSchema.safeParse(req.body);
    if (!result.success) {
      res.status(400).json({ error: "Invalid request", details: result.error.flatten() });
      return;
    }
    try {
      await mapper.setCurrentScene(result.data.sceneName);
      res.json({ ok: true });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      res.status(502).json({ error: "OBS request failed", details: msg });
    }
  });

  // ── Studio mode: set the PREVIEW scene (does not go live) ──────────────────
  router.post("/scenes/preview", async (req, res) => {
    const result = SetPreviewSceneRequestSchema.safeParse(req.body);
    if (!result.success) {
      res.status(400).json({ error: "Invalid request", details: result.error.flatten() });
      return;
    }
    try {
      await mapper.setPreviewScene(result.data.sceneName);
      res.json({ ok: true });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      res.status(502).json({ error: "OBS request failed", details: msg });
    }
  });

  // ── TAKE: transition preview → program ─────────────────────────────────────
  router.post("/scenes/transition", async (_req, res) => {
    try {
      await mapper.triggerStudioTransition();
      res.json({ ok: true });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      res.status(502).json({ error: "OBS request failed", details: msg });
    }
  });

  // ── Toggle Studio Mode ─────────────────────────────────────────────────────
  router.post("/scenes/studio-mode", async (req, res) => {
    const result = SetStudioModeRequestSchema.safeParse(req.body);
    if (!result.success) {
      res.status(400).json({ error: "Invalid request", details: result.error.flatten() });
      return;
    }
    try {
      await mapper.setStudioMode(result.data.enabled);
      res.json({ ok: true });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      res.status(502).json({ error: "OBS request failed", details: msg });
    }
  });

  // ── Select transition type (Fade / Cut / …) ────────────────────────────────
  router.post("/scenes/transition-type", async (req, res) => {
    const result = SetTransitionTypeRequestSchema.safeParse(req.body);
    if (!result.success) {
      res.status(400).json({ error: "Invalid request", details: result.error.flatten() });
      return;
    }
    try {
      await mapper.setCurrentSceneTransition(result.data.transitionName);
      res.json({ ok: true });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      res.status(502).json({ error: "OBS request failed", details: msg });
    }
  });

  // ── Scene thumbnail (base64 jpg data URL) ──────────────────────────────────
  router.get("/scenes/thumbnail/:sceneName", async (req, res) => {
    const sceneName = req.params.sceneName;
    if (!sceneName) {
      res.status(400).json({ error: "Missing sceneName" });
      return;
    }
    const rawW = Number(req.query.w);
    const width = Number.isFinite(rawW) ? Math.min(1280, Math.max(160, Math.round(rawW))) : 320;
    try {
      const imageData = await mapper.getSceneScreenshot(sceneName, width);
      if (!imageData) {
        res.status(204).end();
        return;
      }
      res.json({ imageData });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      res.status(502).json({ error: "OBS request failed", details: msg });
    }
  });

  // ── Scene items (source visibility) ────────────────────────────────────────
  router.get("/scenes/:sceneName/items", async (req, res) => {
    try {
      const items = await mapper.getSceneItemList(req.params.sceneName);
      res.json({ items });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      res.status(502).json({ error: "OBS request failed", details: msg });
    }
  });

  router.post("/scenes/:sceneName/items/:itemId/enabled", async (req, res) => {
    const itemId = Number(req.params.itemId);
    const enabled = (req.body as { enabled?: unknown })?.enabled;
    if (!Number.isFinite(itemId) || typeof enabled !== "boolean") {
      res.status(400).json({ error: "Invalid request — itemId number + enabled boolean required" });
      return;
    }
    try {
      await mapper.setSceneItemEnabled(req.params.sceneName, itemId, enabled);
      res.json({ ok: true });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      res.status(502).json({ error: "OBS request failed", details: msg });
    }
  });

  return router;
}
