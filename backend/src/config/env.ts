import { z } from "zod";

const EnvSchema = z.object({
  APP_HOST: z.literal("127.0.0.1").default("127.0.0.1"),
  APP_PORT: z.coerce.number().int().min(1024).max(65535).default(4000),

  OBS_WS_HOST: z.literal("127.0.0.1").default("127.0.0.1"),
  OBS_WS_PORT: z.coerce.number().int().min(1024).max(65535).default(4455),
  OBS_WS_PASSWORD: z.string().default(""),

  OBS_SUBTITLE_SOURCE: z.string().default("字幕"),
  OBS_AI_QUESTION_SOURCE: z.string().default("聊天問題"),
  OBS_AI_ANSWER_SOURCE: z.string().default("AI 回應"),
  OBS_AI_STATUS_SOURCE: z.string().default(""),

  STREAM_POLL_INTERVAL_MS: z.coerce.number().int().min(100).default(1000),
  AI_BRIDGE_POLL_INTERVAL_MS: z.coerce.number().int().min(100).default(1000),
  AI_BRIDGE_STALE_AFTER_MS: z.coerce.number().int().min(1000).default(15000),

  // Drop rate in percentage (0–100). Trigger at 2%, recover at 1.5%
  ALERT_DROP_RATE_THRESHOLD: z.coerce.number().min(0).max(100).default(2),
  ALERT_DROP_RATE_RECOVERY: z.coerce.number().min(0).max(100).default(1.5),
  ALERT_RECOVERY_HOLD_MS: z.coerce.number().int().min(0).default(5000),

  // VDO.Ninja — base URL must be a LAN-reachable address (e.g. http://192.168.1.x:4000)
  VDO_BASE_URL: z.string().url(),
  VDO_NINJA_BASE: z.string().url().default("https://vdo.ninja"),
  VDO_HEARTBEAT_INTERVAL_MS: z.coerce.number().int().min(1000).default(10_000),
  VDO_PRESENCE_TIMEOUT_MS: z.coerce.number().int().min(1000).default(30_000),
  VDO_SWEEP_INTERVAL_MS: z.coerce.number().int().min(500).default(5_000),

  // SportSplits live timing
  SPORTSPLITS_API_KEY: z.string().default(""),
  SPORTSPLITS_BASE_URL: z.string().url().default("https://api.sportsplits.com/v2"),
  SPORTSPLITS_DEFAULT_RACE_ID: z.string().default(""),
  RACE_POLL_INTERVAL_MS: z.coerce.number().int().min(2000).default(15_000),
  RACE_AUTO_SWITCH_DEFAULT: z
    .enum(["true", "false", "1", "0", ""])
    .default("true")
    .transform((v) => v === "true" || v === "1"),

  // OBS Text Sources for race overlay (optional; empty = skip writes)
  OBS_RACE_EVENT_SOURCE: z.string().default(""),
  OBS_RACE_TOP1_SOURCE: z.string().default(""),
  OBS_RACE_TOP2_SOURCE: z.string().default(""),
  OBS_RACE_TOP3_SOURCE: z.string().default(""),
  OBS_RACE_LAP_INFO_SOURCE: z.string().default(""),

  // Scene Director (Ollama-driven OBS scene switching)
  OLLAMA_BASE_URL: z.string().url().default("http://localhost:11434"),
  OLLAMA_MODEL: z.string().default("qwen2.5:7b"),
  SCENE_DIRECTOR_ENABLED: z
    .enum(["true", "false", "1", "0", ""])
    .default("false")
    .transform((v) => v === "true" || v === "1"),
  /** 0-1; suggestions at/above this threshold auto-switch the scene. */
  SCENE_DIRECTOR_CONFIDENCE_THRESHOLD: z.coerce.number().min(0).max(1).default(0.85),
  /** Start in auto-pilot (apply own picks without approval). */
  SCENE_DIRECTOR_AUTOPILOT: z
    .enum(["true", "false", "1", "0", ""])
    .default("false")
    .transform((v) => v === "true" || v === "1"),
  /** After an operator manual scene switch, pause the AI for this long (ms). */
  SCENE_DIRECTOR_OVERRIDE_HOLD_MS: z.coerce.number().int().min(0).default(90_000),
  /** Minimum ms between LLM evaluations (debounce). */
  SCENE_DIRECTOR_DEBOUNCE_MS: z.coerce.number().int().min(1000).default(8000),
  /** Per-request Ollama timeout (ms). qwen 7B on CPU may need ≥30s. */
  SCENE_DIRECTOR_TIMEOUT_MS: z.coerce.number().int().min(5000).default(45_000),
  /**
   * Scene to switch to the instant the race goes live (the media race-gate closes),
   * covering the window between go-live and the first LLM trigger. The director
   * switches here deterministically (no LLM) under auto-pilot, or leaves a pending
   * suggestion in manual mode. Empty = disabled (fall back to LLM triggers only).
   * "Live" uses the same recency threshold as MEDIA_PLAYLIST_RACE_IDLE_MS.
   */
  SCENE_DIRECTOR_RACE_LIVE_SCENE: z.string().default("比賽中"),
  /**
   * Scene to switch to deterministically the instant the bound event's leader
   * enters the final lap — the sprint/finish-line moment. Like the go-live switch
   * this fires without waiting for the slow LLM (which was busy-dropping these
   * fast-moving triggers). Fires once per event. Auto-applies under auto-pilot,
   * else leaves a pending suggestion. Empty = disabled (LLM triggers only).
   */
  SCENE_DIRECTOR_FINISH_SCENE: z.string().default("終點衝刺"),
  /** Path to scene catalog JSON with human descriptions. Empty = use OBS scene names only. */
  SCENE_CATALOG_PATH: z.string().default("../obs-config/scene-catalog.json"),

  /** Read-only ai_obs Postgres (Supabase) for athlete history. Empty = disabled. */
  AI_OBS_DATABASE_URL: z.string().default(""),

  /** Comma-separated scene names counted as sponsor airtime (proof-of-play). */
  SPONSOR_SCENE_NAMES: z.string().default("廠商片"),

  // Media Sequencer — auto-play an ad scene when a video media source finishes
  MEDIA_SEQUENCER_ENABLED: z
    .enum(["true", "false", "1", "0", ""])
    .default("false")
    .transform((v) => v === "true" || v === "1"),
  /** Media source name (Media/VLC input) whose playback-end triggers the ad. */
  MEDIA_MAIN_SOURCE: z.string().default(""),
  /** Scene to switch to when the main source finishes. */
  MEDIA_AD_SCENE: z.string().default(""),
  /** Ad media source name to restart from the start when the ad scene opens. Empty = no restart. */
  MEDIA_AD_SOURCE: z.string().default(""),
  /** Scene to return to when the ad finishes. Empty = stay on ad scene. */
  MEDIA_RETURN_SCENE: z.string().default(""),
  /** Restart the main source after returning (so the loop replays cleanly). */
  MEDIA_RESTART_MAIN_ON_RETURN: z
    .enum(["true", "false", "1", "0", ""])
    .default("false")
    .transform((v) => v === "true" || v === "1"),
  /**
   * Path to a JSON playlist for the multi-clip sequencer (content clip → interstitial
   * → next clip → …). When set and valid it supersedes the simple MEDIA_SEQUENCER_*
   * flow above. See obs-config/media-playlist.example.json.
   */
  MEDIA_PLAYLIST_PATH: z.string().default(""),
  /**
   * Race auto-gate: when true, the playlist only plays during race gaps — it is
   * suppressed while the bound event is live (recent timing-line crossings) and
   * resumes once the race goes idle. Operator can still pause/skip manually.
   */
  MEDIA_PLAYLIST_RACE_GATE: z
    .enum(["true", "false", "1", "0", ""])
    .default("false")
    .transform((v) => v === "true" || v === "1"),
  /**
   * How long since the latest timing-line crossing counts as "race live" (ms).
   * Below this → gate closed (no ads); no crossing for longer → gap → ads resume.
   * Set above a typical lap time so between-lap silence doesn't flap the gate.
   */
  MEDIA_PLAYLIST_RACE_IDLE_MS: z.coerce.number().int().min(5000).default(120_000),

  // ── Bitrate tuner ─────────────────────────────────────────────────────────
  /** Platform video-bitrate ceiling (kbps). Facebook Live ≈ 6000 for 1080p30. */
  NETWORK_FB_MAX_KBPS: z.coerce.number().int().min(1000).default(6000),
  /** Floor for any suggested bitrate (kbps). Below this, drop resolution instead. */
  NETWORK_BITRATE_MIN: z.coerce.number().int().min(500).default(2500),
  /** Required upload headroom: safe bitrate = uplink ÷ this. 2 = need 2× upload. */
  NETWORK_HEADROOM_MULTIPLIER: z.coerce.number().min(1).max(5).default(2),
  /** Suggestion step size (kbps). */
  NETWORK_BITRATE_STEP: z.coerce.number().int().min(100).default(500),
  /** Rolling window size (stream-poll samples) before a raise verdict can fire. */
  NETWORK_TUNE_WINDOW: z.coerce.number().int().min(5).default(30),
  /** Avg drop-rate % over the window that triggers a "lower" verdict. */
  NETWORK_DROP_HIGH: z.coerce.number().min(0).max(100).default(1),
  /** Peak drop-rate % under which a "raise" verdict may fire. */
  NETWORK_DROP_OK: z.coerce.number().min(0).max(100).default(0.1),
});

export type Env = z.infer<typeof EnvSchema>;

let _env: Env | null = null;

export function getEnv(): Env {
  if (!_env) {
    const result = EnvSchema.safeParse(process.env);
    if (!result.success) {
      console.error("Invalid environment variables:", result.error.format());
      process.exit(1);
    }
    _env = result.data;
  }
  return _env;
}
