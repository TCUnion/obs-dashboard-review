import { Router } from "express";
import { z } from "zod";
import type { DashboardStateStore } from "../../modules/state/dashboard-state-store.js";
import type { MediaPlaylistService } from "../../modules/obs/media-playlist-service.js";
import { MediaPlaylistSchema } from "../../contracts/media-playlist.js";

const GateSchema = z.object({ enabled: z.boolean() });

export function mediaPlaylistRouter(
  store: DashboardStateStore,
  service: MediaPlaylistService
): Router {
  const router = Router();

  router.get("/media-playlist", (_req, res) => {
    res.json(store.getMediaPlaylist());
  });

  router.post("/media-playlist/pause", async (_req, res) => {
    res.json({ ok: true, state: await service.pause() });
  });

  router.post("/media-playlist/resume", async (_req, res) => {
    res.json({ ok: true, state: await service.resume() });
  });

  router.post("/media-playlist/skip", async (_req, res) => {
    res.json({ ok: true, state: await service.skip() });
  });

  router.post("/media-playlist/restart", async (_req, res) => {
    res.json({ ok: true, state: await service.restart() });
  });

  router.post("/media-playlist/race-gate", async (req, res) => {
    const parsed = GateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid request", details: parsed.error.flatten() });
      return;
    }
    res.json({ ok: true, state: await service.setRaceGate(parsed.data.enabled) });
  });

  // ── Editor: read/write the playlist config + enumerate OBS scenes/sources ──
  router.get("/media-playlist/config", (_req, res) => {
    res.json({ config: service.getConfig() });
  });

  router.put("/media-playlist/config", async (req, res) => {
    const parsed = MediaPlaylistSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid playlist", details: parsed.error.flatten() });
      return;
    }
    try {
      const state = await service.saveConfig(parsed.data);
      res.json({ ok: true, config: service.getConfig(), state });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      res.status(500).json({ error: "Failed to save playlist", details: msg });
    }
  });

  router.get("/media-playlist/obs-sources", async (_req, res) => {
    try {
      res.json(await service.listObsSources());
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      res.status(502).json({ error: "Failed to list OBS sources", details: msg });
    }
  });

  return router;
}
