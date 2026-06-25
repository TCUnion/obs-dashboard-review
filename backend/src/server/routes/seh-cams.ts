import { Router } from "express";
import { SehCamsResponseSchema, SehProgramRequestSchema } from "../../contracts/api.js";
import type { ObsRequestMapper } from "../../modules/obs/obs-request-mapper.js";

// OBS layout these endpoints drive:
//   "SEH cam play" scene holds play-cam01..play-cam10 browser sources (the 10 feeds).
//   "PGM SEH" scene holds one browser source "SEH-PGM"; clicking a tile swaps its
//   URL to the chosen feed and cuts program to "PGM SEH" (single-cam full screen).
const PLAY_SCENE = "SEH cam play";
const PGM_SCENE = "PGM SEH";
const PGM_SRC = "SEH-PGM";
const CAM_COUNT = 10;

function camName(i: number): string {
  return `play-cam${String(i).padStart(2, "0")}`;
}

// SRS HTTP-FLV ingest host (canonical, per SEH stream spec).
const SRS_FLV_HOST = "https://srs.seh.com.tw/live";
const PROBE_TIMEOUT_MS = 2500;

/**
 * Probe whether a cam is actually publishing. The play URL is a browser-player
 * page (live.seh.com.tw/play/<key>); the real stream is the SRS HTTP-FLV at
 * srs.seh.com.tw/live/<key>.flv. A live stream returns headers + first bytes
 * fast; a stream with no publisher leaves the connection hanging → we abort and
 * report offline.
 */
async function probeLive(playUrl: string): Promise<boolean> {
  const key = playUrl.split("/").pop() ?? "";
  if (!key) return false;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), PROBE_TIMEOUT_MS);
  try {
    const res = await fetch(`${SRS_FLV_HOST}/${key}.flv`, { signal: ctrl.signal });
    if (!res.ok || !res.body) return false;
    const reader = res.body.getReader();
    const { value, done } = await reader.read(); // first chunk = stream is flowing
    reader.cancel().catch(() => {});
    return !done && !!value && value.length > 0;
  } catch {
    return false; // timeout / abort / no publisher
  } finally {
    clearTimeout(timer);
  }
}

export function sehCamsRouter(mapper: ObsRequestMapper): Router {
  const router = Router();

  // The dashboard polls /seh-cams every few seconds from multiple panels; each call
  // is 11 OBS round-trips + 10 FLV probes (2.5s cap each). Cache the result briefly
  // and collapse concurrent calls onto one in-flight build so bursts cost once.
  const CACHE_TTL_MS = 2000;
  type CamsBody = ReturnType<typeof SehCamsResponseSchema.parse>;
  let cache: { at: number; body: CamsBody } | null = null;
  let inflight: Promise<CamsBody> | null = null;

  async function buildCamsBody(): Promise<CamsBody> {
    // All 10 cam-source lookups in parallel (was a serial await loop), alongside the
    // PGM source URL and the current scene — they're independent.
    const [camResults, pgmUrl, programActive] = await Promise.all([
      Promise.all(
        Array.from({ length: CAM_COUNT }, async (_v, idx) => {
          const i = idx + 1;
          const name = camName(i);
          try {
            const settings = await mapper.getInputSettings(name);
            return { name, label: `CAM ${i}`, url: String(settings.url ?? ""), live: false };
          } catch {
            return null; // source missing in OBS — skip it
          }
        })
      ),
      mapper.getInputSettings(PGM_SRC).then((s) => String(s.url ?? "")).catch(() => ""),
      mapper.getSceneList().then((r) => r.currentScene?.sceneName === PGM_SCENE).catch(() => false),
    ]);

    const cams = camResults.filter(
      (c): c is { name: string; label: string; url: string; live: boolean } => c !== null
    );

    // Probe all feeds for actual signal in parallel (offline ones hang → 2.5s cap each).
    const liveness = await Promise.all(cams.map((c) => probeLive(c.url)));
    cams.forEach((c, i) => (c.live = liveness[i]));

    const programCam = pgmUrl ? cams.find((c) => c.url === pgmUrl)?.name ?? null : null;

    return SehCamsResponseSchema.parse({ cams, programCam, programActive });
  }

  // ── List the 10 feeds + current program state ─────────────────────────────
  router.get("/seh-cams", async (_req, res) => {
    const now = Date.now();
    if (cache && now - cache.at < CACHE_TTL_MS) {
      res.json(cache.body);
      return;
    }
    try {
      if (!inflight) {
        inflight = buildCamsBody().finally(() => {
          inflight = null;
        });
      }
      const body = await inflight;
      cache = { at: Date.now(), body };
      res.json(body);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      res.status(502).json({ error: "Failed to build cam list", details: msg });
    }
  });

  // ── Cut a single cam to program (swap PGM source URL → switch scene) ───────
  router.post("/seh-cams/program", async (req, res) => {
    const result = SehProgramRequestSchema.safeParse(req.body);
    if (!result.success) {
      res.status(400).json({ error: "Invalid request", details: result.error.flatten() });
      return;
    }

    try {
      // Resolve the chosen feed's URL server-side (never trust a client URL).
      const settings = await mapper.getInputSettings(result.data.cam);
      const url = String(settings.url ?? "");
      if (!url) {
        res.status(404).json({ error: "Cam source has no URL", cam: result.data.cam });
        return;
      }

      await mapper.setInputSettings(PGM_SRC, { url, width: 1920, height: 1080 });
      await mapper.setCurrentScene(PGM_SCENE);
      cache = null; // program changed — force the next /seh-cams to rebuild
      res.json({ ok: true, cam: result.data.cam });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      res.status(502).json({ error: "OBS request failed", details: msg });
    }
  });

  return router;
}
