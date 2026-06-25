import express from "express";
import { pinoHttp } from "pino-http";
import { logger } from "../config/logger.js";
import type { Env } from "../config/env.js";
import type { DashboardStateStore } from "../modules/state/dashboard-state-store.js";
import type { ObsClient } from "../modules/obs/obs-client.js";
import type { VdoPresenceRegistry } from "../modules/vdo/vdo-presence-registry.js";
import type { VdoLinkService } from "../modules/vdo/vdo-link-service.js";
import { DashboardQueryService } from "../modules/dashboard/dashboard-query-service.js";
import { securityMiddleware } from "./middleware/security.js";
import { healthRouter } from "./routes/health.js";
import { scenesRouter } from "./routes/scenes.js";
import { sehCamsRouter } from "./routes/seh-cams.js";
import { audioRouter } from "./routes/audio.js";
import { streamRouter } from "./routes/stream.js";
import { outputsRouter } from "./routes/outputs.js";
import { aiRouter } from "./routes/ai.js";
import { alertsRouter } from "./routes/alerts.js";
import { vdoApiRouter, vdoMobileRouter } from "./routes/vdo.js";
import { raceRouter } from "./routes/race.js";
import { sceneDirectorRouter } from "./routes/scene-director.js";
import { athletesRouter } from "./routes/athletes.js";
import { sponsorRouter } from "./routes/sponsor.js";
import { mediaPlaylistRouter } from "./routes/media-playlist.js";
import { standbyRouter } from "./routes/standby.js";
import { networkRouter } from "./routes/network.js";
import type { AthleteDb } from "../modules/athletes/athlete-db.js";
import type { SponsorStatsService } from "../modules/sponsor/sponsor-stats-service.js";
import type { RaceService } from "../modules/race/race-service.js";
import type { SceneDirectorService } from "../modules/ai/scene-director-service.js";
import type { MediaPlaylistService } from "../modules/obs/media-playlist-service.js";
import type { StandbyRotationService } from "../modules/obs/standby-rotation-service.js";
import type { BitrateTunerService } from "../modules/network/bitrate-tuner-service.js";

export interface AppDeps {
  env: Env;
  store: DashboardStateStore;
  obsClient: ObsClient;
  vdoRegistry: VdoPresenceRegistry;
  vdoLinkService: VdoLinkService;
  raceService: RaceService;
  sceneDirector: SceneDirectorService;
  athleteDb: AthleteDb;
  sponsorStats: SponsorStatsService;
  mediaPlaylist: MediaPlaylistService;
  standbyRotation: StandbyRotationService;
  bitrateTuner: BitrateTunerService;
}

export function createApp(deps: AppDeps): express.Application {
  const {
    env,
    store,
    obsClient,
    vdoRegistry,
    vdoLinkService,
    raceService,
    sceneDirector,
    athleteDb,
    sponsorStats,
    mediaPlaylist,
    standbyRotation,
    bitrateTuner,
  } = deps;

  const app = express();
  const startedAt = Date.now();

  const query = new DashboardQueryService(store);
  const mapper = obsClient.mapper;

  // ── Middleware ────────────────────────────────────────────────────────────
  app.use(
    pinoHttp({
      logger,
      // Skip health checks to reduce noise
      autoLogging: { ignore: (req) => req.url === "/health" },
    })
  );
  app.use(...securityMiddleware());
  app.use(express.json());

  // ── Routes ────────────────────────────────────────────────────────────────
  app.use("/api", healthRouter(query, startedAt));
  app.use("/api", scenesRouter(query, mapper));
  app.use("/api", sehCamsRouter(mapper));
  app.use("/api", audioRouter(query, mapper));
  app.use("/api", streamRouter(query));
  app.use("/api", outputsRouter(query, mapper));
  app.use("/api", aiRouter(query));
  app.use("/api", alertsRouter(query));
  app.use("/api", vdoApiRouter(vdoRegistry, vdoLinkService));
  app.use("/api", raceRouter(query, raceService));
  app.use("/api", sceneDirectorRouter(store, sceneDirector));
  app.use("/api", athletesRouter(athleteDb));
  app.use("/api", sponsorRouter(sponsorStats));
  app.use("/api", mediaPlaylistRouter(store, mediaPlaylist));
  app.use("/api", standbyRouter(standbyRotation));
  app.use("/api", networkRouter(query, bitrateTuner));
  app.use("/mobile", vdoMobileRouter(env, vdoRegistry));

  // ── 404 ───────────────────────────────────────────────────────────────────
  app.use((_req, res) => {
    res.status(404).json({ error: "Not found" });
  });

  // ── Error handler ─────────────────────────────────────────────────────────
  // 4-arg signature is required for Express to treat this as an error handler;
  // _req/_next are intentionally unused (matched by the ^_ ignore pattern).
  app.use((err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    logger.error({ err }, "Unhandled error");
    res.status(500).json({ error: "Internal server error" });
  });

  return app;
}
