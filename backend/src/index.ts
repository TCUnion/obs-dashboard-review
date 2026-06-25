import "dotenv/config";
import http from "node:http";
import { getEnv } from "./config/env.js";
import { logger } from "./config/logger.js";
import { createApp } from "./server/create-app.js";
import { WsHub } from "./server/ws/ws-hub.js";
import { VdoPresenceHub } from "./server/ws/vdo-presence-hub.js";
import { ObsClient } from "./modules/obs/obs-client.js";
import { ObsEventSubscriber } from "./modules/obs/obs-event-subscriber.js";
import { ObsPollingService } from "./modules/obs/obs-polling-service.js";
import { MediaSequencerService } from "./modules/obs/media-sequencer-service.js";
import { MediaPlaylistService } from "./modules/obs/media-playlist-service.js";
import { StandbyRotationService } from "./modules/obs/standby-rotation-service.js";
import { AiBridgeService } from "./modules/ai/ai-bridge-service.js";
import { SceneDirectorService } from "./modules/ai/scene-director-service.js";
import { AlertService } from "./modules/alerts/alert-service.js";
import { DashboardStateStore } from "./modules/state/dashboard-state-store.js";
import { VdoLinkService } from "./modules/vdo/vdo-link-service.js";
import { VdoPresenceRegistry } from "./modules/vdo/vdo-presence-registry.js";
import { RaceService } from "./modules/race/race-service.js";
import { AthleteDb } from "./modules/athletes/athlete-db.js";
import { SponsorStatsService } from "./modules/sponsor/sponsor-stats-service.js";
import { BitrateTunerService } from "./modules/network/bitrate-tuner-service.js";

async function main() {
  const env = getEnv();

  const stateStore = new DashboardStateStore();
  const obsClient = new ObsClient(env, stateStore);
  const wsHub = new WsHub(stateStore);
  const alertService = new AlertService(env, stateStore);
  const obsEventSubscriber = new ObsEventSubscriber(obsClient, stateStore, alertService);
  const obsPollingService = new ObsPollingService(env, obsClient, stateStore, alertService);
  const aiBridgeService = new AiBridgeService(env, obsClient, stateStore);
  const vdoLinkService = new VdoLinkService(env);
  const vdoRegistry = new VdoPresenceRegistry(env, stateStore);
  const vdoPresenceHub = new VdoPresenceHub(vdoRegistry);
  const raceService = new RaceService(env, stateStore, obsClient, alertService);
  const athleteDb = new AthleteDb(env.AI_OBS_DATABASE_URL);
  const sponsorSceneNames = env.SPONSOR_SCENE_NAMES.split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const sponsorStats = new SponsorStatsService(stateStore, sponsorSceneNames);
  const sceneDirector = new SceneDirectorService(env, stateStore, obsClient, athleteDb);
  const mediaSequencer = new MediaSequencerService(env, obsClient);
  const mediaPlaylist = new MediaPlaylistService(env, obsClient, stateStore);
  const standbyRotation = new StandbyRotationService(obsClient, stateStore, env);
  const bitrateTuner = new BitrateTunerService(env, stateStore);

  // Wire state-store broadcasts to WS hub
  stateStore.onEvent((event) => wsHub.broadcast(event));

  // Start HTTP + WS server
  const app = createApp({
    env,
    store: stateStore,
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
  });
  const server = http.createServer(app);
  wsHub.attach(server);
  vdoPresenceHub.attach(server);

  // Central upgrade router — both hubs run in noServer mode (see ws-hub / vdo-presence-hub).
  // Dispatch by pathname; unknown paths get the socket destroyed instead of left hanging.
  server.on("upgrade", (req, socket, head) => {
    const pathname = new URL(req.url ?? "/", `http://${req.headers.host ?? "localhost"}`).pathname;
    if (pathname === "/ws") {
      wsHub.handleUpgrade(req, socket, head);
    } else if (pathname === "/ws/vdo-presence") {
      vdoPresenceHub.handleUpgrade(req, socket, head);
    } else {
      socket.destroy();
    }
  });

  server.listen(env.APP_PORT, env.APP_HOST, () => {
    logger.info(`Backend listening on http://${env.APP_HOST}:${env.APP_PORT}`);
  });

  // Connect to OBS
  obsEventSubscriber.subscribe();
  await obsClient.connect();

  // Start polling after OBS is connected (retry internally)
  obsPollingService.start();
  aiBridgeService.start();
  sceneDirector.start();
  sponsorStats.start();
  bitrateTuner.start();
  // Standby ad rotation is driven by the dedicated websocket sequencer (per-clip
  // control: skip / race-gate pause / loop-reshuffle). The old segment engine
  // (MediaPlaylistService) restarted the VLC source on every per-item ended event,
  // which pinned playback to clip 1 — so it no longer drives the standby source.
  // Its config/race-gate routes stay available via the instance passed to createApp.
  void mediaSequencer; // legacy main→ad→return sequencer retired in favour of the above
  standbyRotation
    .start()
    .catch((err) => logger.warn({ err: err?.message }, "Standby rotation start failed"));
  vdoRegistry.startSweep();
  raceService.start().catch((err) => logger.warn({ err: err?.message }, "Race service start failed"));

  // Graceful shutdown
  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) {
      logger.warn(`Received ${signal} during shutdown, forcing exit`);
      process.exit(1);
    }
    shuttingDown = true;
    logger.info(`Received ${signal}, shutting down...`);

    // Backstop: never hang forever if a socket or the DB pool refuses to close.
    const forceTimer = setTimeout(() => {
      logger.error("Shutdown timed out after 5s, forcing exit");
      process.exit(1);
    }, 5000);
    forceTimer.unref();

    // Stop producers first so nothing fires mid-teardown.
    obsPollingService.stop();
    aiBridgeService.stop();
    sceneDirector.stop();
    mediaSequencer.stop();
    mediaPlaylist.stop();
    vdoRegistry.stopSweep();
    raceService.stop();
    bitrateTuner.stop();
    // Then tear down long-lived resources.
    alertService.destroy();
    obsClient.destroy();
    vdoPresenceHub.close();
    wsHub.closeAll();
    await athleteDb.close().catch((err) => logger.warn({ err: err?.message }, "Athlete DB close failed"));

    server.close(() => {
      logger.info("Server closed, exiting");
      process.exit(0);
    });
  };

  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
}

// Last-resort guards: a single stray throw (e.g. a late WS frame, a rejected OBS
// request no one awaited) must not take the whole backend down mid-stream. Log and
// keep serving; real startup failures still exit via main().catch below.
process.on("uncaughtException", (err) => {
  logger.error({ err: err?.message, stack: err?.stack }, "uncaughtException (kept alive)");
});
process.on("unhandledRejection", (reason) => {
  const err = reason instanceof Error ? reason : new Error(String(reason));
  logger.error({ err: err.message, stack: err.stack }, "unhandledRejection (kept alive)");
});

main().catch((err) => {
  logger.error(err, "Fatal startup error");
  process.exit(1);
});
