import { z } from "zod";

export const HealthResponseSchema = z.object({
  status: z.literal("ok"),
  obsConnected: z.boolean(),
  uptime: z.number(),
});

export const SceneSchema = z.object({
  sceneIndex: z.number(),
  sceneName: z.string(),
  sceneUuid: z.string().optional(),
});

export const ScenesResponseSchema = z.object({
  scenes: z.array(SceneSchema),
  currentScene: SceneSchema.nullable(),
});

export const SetCurrentSceneRequestSchema = z.object({
  sceneName: z.string().min(1),
});

export const SetPreviewSceneRequestSchema = z.object({
  sceneName: z.string().min(1),
});

export const SetStudioModeRequestSchema = z.object({
  enabled: z.boolean(),
});

export const SetTransitionTypeRequestSchema = z.object({
  transitionName: z.string().min(1),
});

export const AudioInputSchema = z.object({
  inputName: z.string(),
  inputUuid: z.string().optional(),
  inputKind: z.string(),
  volumeDb: z.number(),
  volumeMul: z.number(),
  muted: z.boolean(),
});

export const AudioInputsResponseSchema = z.object({
  inputs: z.array(AudioInputSchema),
});

export const SetInputVolumeRequestSchema = z.object({
  inputVolumeMul: z.number().min(0).max(1).optional(),
  inputVolumeDb: z.number().max(0).optional(),
});

export const SetInputMuteRequestSchema = z.object({
  inputMuted: z.boolean(),
});

export const StreamStatusResponseSchema = z.object({
  outputActive: z.boolean(),
  outputReconnecting: z.boolean(),
  outputTimecode: z.string(),
  outputDuration: z.number(),
  outputCongestion: z.number(),
  outputBytes: z.number(),
  outputSkippedFrames: z.number(),
  outputTotalFrames: z.number(),
  dropRate: z.number(),
  kbitsPerSec: z.number(),
});

export const AiSubtitleResponseSchema = z.object({
  sourceName: z.string(),
  text: z.string(),
  lastChangedAt: z.number(),
  lastObservedAt: z.number(),
  isFresh: z.boolean(),
});

export const AiChatResponseSchema = z.object({
  questionSourceName: z.string(),
  answerSourceName: z.string(),
  statusSourceName: z.string().optional(),
  question: z.string(),
  answer: z.string(),
  status: z.string(),
  lastChangedAt: z.number(),
  lastObservedAt: z.number(),
  recentHistory: z.array(
    z.object({
      question: z.string(),
      answer: z.string(),
      observedAt: z.number(),
    })
  ),
});

export const AlertResponseSchema = z.object({
  code: z.string(),
  level: z.enum(["info", "warn", "error"]),
  active: z.boolean(),
  message: z.string(),
  threshold: z.number(),
  currentValue: z.number(),
  activatedAt: z.number().nullable(),
  recoveredAt: z.number().nullable(),
});

export const AlertsResponseSchema = z.object({
  alerts: z.array(AlertResponseSchema),
});

// ── Race / live timing ─────────────────────────────────────────────────────
export const RaceMetaSchema = z.object({
  raceId: z.string(),
  name: z.string(),
  date: z.string().optional(),
  banner: z.string().optional(),
  slug: z.string().optional(),
});

export const RaceEventMetaSchema = z.object({
  eventId: z.number(),
  name: z.string(),
  displayName: z.string(),
  date: z.string().optional(),
});

export const RaceBindingSchema = z.object({
  raceId: z.string().nullable(),
  eventId: z.number().nullable(),
  autoSwitch: z.boolean(),
  manualOverrideAt: z.number().nullable(),
});

export const SetRaceBindingRequestSchema = z.object({
  raceId: z.string().min(1).nullable().optional(),
  eventId: z.number().int().nullable().optional(),
  autoSwitch: z.boolean().optional(),
});

export const RaceLeaderRowSchema = z.object({
  rank: z.number().nullable(),
  raceNo: z.string(),
  name: z.string(),
  team: z.string().nullable(),
  category: z.string().nullable(),
  gender: z.string().nullable(),
  finishTime: z.string().nullable(),
  lap: z.number().nullable(),
  finishStatus: z.string().nullable(),
  timeBehindLeader: z.string().nullable(),
  etaNextLap: z.string().nullable(),
});

export const RaceLeaderboardSchema = z.object({
  raceId: z.string(),
  eventId: z.number(),
  eventName: z.string(),
  fetchedAt: z.number(),
  rows: z.array(RaceLeaderRowSchema),
  totalLaps: z.number().nullable(),
  leaderLap: z.number().nullable(),
  activity: z.object({
    newSplitsCount: z.number(),
    latestSplitAt: z.number().nullable(),
  }),
});

export const RaceSimulationSchema = z.object({
  enabled: z.boolean(),
  speedMultiplier: z.number(),
  raceFixtureRaceId: z.string().nullable(),
  startedAt: z.number().nullable(),
  simElapsedMs: z.number(),
  fixtureLoaded: z.boolean(),
  lastTickAt: z.number().nullable(),
});

export const SetRaceSimulationRequestSchema = z.object({
  enabled: z.boolean().optional(),
  speedMultiplier: z.number().min(0.5).max(20).optional(),
  restart: z.boolean().optional(),
  raceId: z.string().optional(), // fixture source race; default = current binding
});

// ── SEH cam multiview (10 browser-source feeds → dynamic program scene) ──────
export const SehCamSchema = z.object({
  name: z.string(), // OBS source name, e.g. "play-cam03"
  label: z.string(), // display label, e.g. "CAM 3"
  url: z.string(), // live player URL embedded in the tile iframe
  live: z.boolean(), // true if the SRS stream is actually publishing (probed server-side)
});

export const SehCamsResponseSchema = z.object({
  cams: z.array(SehCamSchema),
  programCam: z.string().nullable(), // which cam is currently in the PGM scene
  programActive: z.boolean(), // is the PGM SEH scene the live program scene
});

export const SehProgramRequestSchema = z.object({
  cam: z.string().regex(/^play-cam\d{2}$/), // only the known multiview sources
});

// ── Bitrate tuner ───────────────────────────────────────────────────────────
export const NetworkProbeSchema = z.object({
  at: z.number(),
  uplinkMbps: z.number(),
  downlinkMbps: z.number(),
  responsivenessRpm: z.number().nullable(),
  recommendedKbps: z.number(),
  headroomTarget: z.number(),
});

export const NetworkTuneResponseSchema = z.object({
  probe: NetworkProbeSchema.nullable(),
  probing: z.boolean(),
  verdict: z.enum(["idle", "healthy", "raise", "lower"]),
  suggestionKbps: z.number().nullable(),
  reason: z.string(),
  sampleCount: z.number(),
  avgDropRate: z.number(),
  maxDropRate: z.number(),
  liveKbps: z.number(),
  updatedAt: z.number(),
});
