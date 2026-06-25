import { Router } from "express";
import {
  AudioInputsResponseSchema,
  SetInputVolumeRequestSchema,
  SetInputMuteRequestSchema,
} from "../../contracts/api.js";
import type { DashboardQueryService } from "../../modules/dashboard/dashboard-query-service.js";
import type { ObsRequestMapper } from "../../modules/obs/obs-request-mapper.js";

export function audioRouter(query: DashboardQueryService, mapper: ObsRequestMapper): Router {
  const router = Router();

  router.get("/audio", (_req, res) => {
    const inputs = query.getAudioInputs();
    res.json(AudioInputsResponseSchema.parse({ inputs }));
  });

  router.patch("/audio/:inputName/volume", async (req, res) => {
    const { inputName } = req.params;
    const result = SetInputVolumeRequestSchema.safeParse(req.body);
    if (!result.success) {
      res.status(400).json({ error: "Invalid request", details: result.error.flatten() });
      return;
    }
    if (!result.data.inputVolumeMul && !result.data.inputVolumeDb) {
      res.status(400).json({ error: "Provide inputVolumeMul or inputVolumeDb" });
      return;
    }
    try {
      await mapper.setInputVolume(inputName, result.data);
      res.json({ ok: true });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      res.status(502).json({ error: "OBS request failed", details: msg });
    }
  });

  router.patch("/audio/:inputName/mute", async (req, res) => {
    const { inputName } = req.params;
    const result = SetInputMuteRequestSchema.safeParse(req.body);
    if (!result.success) {
      res.status(400).json({ error: "Invalid request", details: result.error.flatten() });
      return;
    }
    try {
      await mapper.setInputMute(inputName, result.data.inputMuted);
      res.json({ ok: true });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      res.status(502).json({ error: "OBS request failed", details: msg });
    }
  });

  return router;
}
