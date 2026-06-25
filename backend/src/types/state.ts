export interface ConnectionState {
  connected: boolean;
  reconnecting: boolean;
  lastConnectedAt: number | null;
  lastDisconnectedAt: number | null;
  obsWebSocketVersion: string | null;
  obsVersion: string | null;
  negotiatedRpcVersion: number | null;
  retryCount: number;
  lastError: string | null;
}

export interface SceneState {
  sceneIndex: number;
  sceneName: string;
  sceneUuid?: string;
}

export interface AudioInputState {
  inputName: string;
  inputUuid?: string;
  inputKind: string;
  volumeDb: number;
  volumeMul: number;
  muted: boolean;
}

export interface StreamStatusState {
  outputActive: boolean;
  outputReconnecting: boolean;
  outputTimecode: string;
  outputDuration: number;
  outputCongestion: number;
  outputBytes: number;
  outputSkippedFrames: number;
  outputTotalFrames: number;
  dropRate: number;
  kbitsPerSec: number;
}

export interface AiSubtitleState {
  sourceName: string;
  text: string;
  lastChangedAt: number;
  lastObservedAt: number;
  isFresh: boolean;
}

export interface AiChatHistoryItem {
  question: string;
  answer: string;
  observedAt: number;
}

export interface AiChatState {
  questionSourceName: string;
  answerSourceName: string;
  statusSourceName?: string;
  question: string;
  answer: string;
  status: string;
  lastChangedAt: number;
  lastObservedAt: number;
  recentHistory: AiChatHistoryItem[];
}

export type AlertCode = "stream.drop_rate";
export type AlertLevel = "info" | "warn" | "error";

export interface VdoMobileState {
  mobileId: string;
  streamId: string;
  label: string;
  token: string;
  status: "offline" | "scanning" | "online";
  pushLandingUrl: string;
  pushUrl: string;
  viewUrl: string;
  createdAt: number;
  connectedAt: number | null;
  lastSeenAt: number | null;
}

export interface AlertState {
  code: AlertCode;
  level: AlertLevel;
  active: boolean;
  message: string;
  threshold: number;
  currentValue: number;
  activatedAt: number | null;
  recoveredAt: number | null;
}

// Race / live-timing
export interface RaceMeta {
  raceId: string;
  name: string;
  date?: string;
  banner?: string;
  slug?: string;
}

export interface RaceEventMeta {
  eventId: number;
  name: string;
  displayName: string;
  date?: string;
}

export interface RaceBindingState {
  raceId: string | null;
  eventId: number | null;
  autoSwitch: boolean;
  manualOverrideAt: number | null; // suppress auto-switch for a window after manual change
}

export interface RaceLeaderRow {
  rank: number | null;
  raceNo: string;
  name: string;
  team: string | null;
  category: string | null;
  gender: string | null;
  finishTime: string | null;
  lap: number | null;
  finishStatus: string | null;
  /** Gap to current leader. "+M:SS" / "+H:MM:SS" / "+N圈". Null for leader / unknown. */
  timeBehindLeader: string | null;
  /** ETA race_time for next lap completion. HH:MM:SS or null. */
  etaNextLap: string | null;
}

export interface RaceLeaderboardState {
  raceId: string;
  eventId: number;
  eventName: string;
  fetchedAt: number;
  rows: RaceLeaderRow[];
  /** Event-wide total laps. Null when unknown. Drives "Lap N/M" overlay header. */
  totalLaps: number | null;
  /** Leader's current lap (max lap across racing athletes). Null when no one has crossed yet. */
  leaderLap: number | null;
  /** Activity score per event (last fetch). Used by auto-switcher. */
  activity: { newSplitsCount: number; latestSplitAt: number | null };
}

export interface RaceSimulationState {
  enabled: boolean;
  speedMultiplier: number;       // 1, 2, 5, 10x
  raceFixtureRaceId: string | null;
  startedAt: number | null;      // wall-clock ms when sim began (or last restart)
  simElapsedMs: number;          // elapsed in sim time (real elapsed * speed)
  fixtureLoaded: boolean;
  lastTickAt: number | null;
}

/** A single athlete crossing a timing line — drives the bottom ticker. */
export interface RaceCrossingEvent {
  /** Stable id = `${raceNo}:${lap}:${splitOrder}` so the UI can dedupe. */
  id: string;
  raceNo: string;
  name: string;
  team: string | null;
  /** Timing-point name (e.g. "Finish", "Lap 2"). Null when unknown. */
  splitName: string | null;
  lap: number | null;
  /** Elapsed race time at this crossing (HH:MM:SS) — 使用時間. */
  usedTime: string;
  /** Average speed from start to this point (km/h) — 均速. Null if no distance. */
  avgSpeedKmh: number | null;
  /** Overall position at this crossing — 排名. Null if unranked. */
  rank: number | null;
  /** Wall-clock ms when detected. */
  at: number;
}

export interface RaceState {
  races: RaceMeta[];
  events: RaceEventMeta[];
  binding: RaceBindingState;
  leaderboard: RaceLeaderboardState | null;
  lastError: string | null;
  simulation: RaceSimulationState;
  /** Recent timing-line crossings (newest first, capped). */
  crossings: RaceCrossingEvent[];
}

// Scene director (AI-driven OBS scene switching)
export interface SceneSuggestion {
  /** Target scene to switch to. Must exist in current OBS scene list. */
  sceneName: string;
  /** 0-1 confidence reported by the LLM. */
  confidence: number;
  /** Short justification (Traditional Chinese). */
  reason: string;
  /** What triggered the decision (subtitle / race event). */
  trigger: string;
  /** Wall-clock when produced. */
  createdAt: number;
  /** Whether this suggestion was auto-applied (confidence >= threshold). */
  autoApplied: boolean;
  /** Whether operator approved (manual confirm). Null until decided. */
  approvedAt: number | null;
  /** Source scene at decision time. */
  fromSceneName: string | null;
}

export interface OllamaHealth {
  baseUrl: string;
  model: string;
  connected: boolean;
  lastCheckAt: number | null;
  /** Health check round-trip latency in ms. */
  pingMs: number | null;
  /** Wall-clock duration of the most recent scene-director LLM call (ms). */
  lastEvaluationMs: number | null;
}

export interface SceneDirectorState {
  enabled: boolean;
  /**
   * Auto-pilot: when true the director applies its own picks (confidence floor
   * 0.5) without an approve step — no babysitting. When false it only auto-
   * switches above the confidence threshold and otherwise waits for approval.
   */
  autopilot: boolean;
  /**
   * When set (and now < this), the AI is paused because an operator manually
   * switched scenes; it auto-resumes once the wall-clock passes this value.
   */
  manualOverrideUntil: number | null;
  /** Latest suggestion (auto-applied or pending). */
  pending: SceneSuggestion | null;
  /** Recent history (most recent first, capped). */
  history: SceneSuggestion[];
  /** Last LLM error if any. */
  lastError: string | null;
  /** Last decision wall-clock to debounce subsequent triggers. */
  lastDecisionAt: number | null;
  /** Ollama health + telemetry. */
  ollama: OllamaHealth;
}

export interface TransitionState {
  /** Currently selected scene transition name (e.g. "Fade"). */
  current: string | null;
  /** All available transition names. */
  list: string[];
}

export interface OutputsState {
  streaming: boolean;
  recording: boolean;
  recordingPaused: boolean;
  /** Record timecode HH:MM:SS while recording. */
  recordTimecode: string;
  virtualCam: boolean;
  replayBuffer: boolean;
}

// Media playlist (multi-clip sequencer + operator controls + race gate)
export interface MediaPlaylistSegmentInfo {
  index: number;
  name: string | null;
  scene: string;
  source: string;
  hasInterstitial: boolean;
  interstitialType: "video" | "image" | null;
  interstitialScene: string | null;
}

export interface MediaPlaylistState {
  /** A valid playlist file is loaded (MEDIA_PLAYLIST_PATH). */
  configured: boolean;
  /** Engine started — playback handlers attached. */
  started: boolean;
  /** Effective playback gate: started && !paused && !raceGated && !finished. */
  active: boolean;
  /** Operator manually paused the sequencer. */
  paused: boolean;
  /** Suppressed because the race is live (only-ads-in-gaps gate is closed). */
  raceGated: boolean;
  /** Whether the race auto-gate feature is enabled. */
  raceGateEnabled: boolean;
  /** loop:false sequencer reached the final segment and stopped. */
  finished: boolean;
  loop: boolean;
  /** Current segment index. */
  index: number;
  /** Whether the current segment is showing its content clip or its interstitial. */
  phase: "content" | "interstitial";
  segmentCount: number;
  current: MediaPlaylistSegmentInfo | null;
  segments: MediaPlaylistSegmentInfo[];
  updatedAt: number;
}

// Bitrate tuner — bandwidth probe + live adaptive verdict
export interface NetworkProbeState {
  /** Wall-clock ms of the probe. */
  at: number;
  /** Measured uplink capacity (Mbps). */
  uplinkMbps: number;
  /** Measured downlink capacity (Mbps). */
  downlinkMbps: number;
  /** Responsiveness under load (RPM) — low = bufferbloat. Null if unavailable. */
  responsivenessRpm: number | null;
  /** Bandwidth-derived safe video bitrate (kbps), platform-capped. */
  recommendedKbps: number;
  /** Headroom divisor used (uplink ÷ this). */
  headroomTarget: number;
}

/** idle = not streaming; healthy = stable; raise/lower = actionable suggestion. */
export type NetworkVerdict = "idle" | "healthy" | "raise" | "lower";

export interface NetworkTuneState {
  /** Last bandwidth probe (null until first run). */
  probe: NetworkProbeState | null;
  /** A probe is currently running. */
  probing: boolean;
  /** Live recommendation from the streaming drop-rate window. */
  verdict: NetworkVerdict;
  /** Concrete suggested target bitrate (kbps) for raise/lower; else null. */
  suggestionKbps: number | null;
  /** Human one-liner (zh-TW). */
  reason: string;
  /** Samples in the current rolling window. */
  sampleCount: number;
  /** Window average drop rate (%). */
  avgDropRate: number;
  /** Window peak drop rate (%). */
  maxDropRate: number;
  /** Latest actual send rate (kbps). */
  liveKbps: number;
  updatedAt: number;
}

export interface DashboardState {
  connection: ConnectionState;
  scenes: {
    current: SceneState | null;
    list: SceneState[];
    /** Studio-mode preview scene (null when studio mode off). */
    preview: SceneState | null;
    /** Whether OBS Studio Mode (preview/program) is enabled. */
    studioMode: boolean;
    /** Scene transition selection + catalog. */
    transitions: TransitionState;
  };
  audio: Record<string, AudioInputState>;
  stream: StreamStatusState | null;
  outputs: OutputsState;
  ai: {
    subtitle: AiSubtitleState | null;
    chat: AiChatState | null;
  };
  alerts: Record<AlertCode, AlertState>;
  vdoSources: Record<string, VdoMobileState>;
  race: RaceState;
  sceneDirector: SceneDirectorState;
  media: MediaPlaylistState;
  network: NetworkTuneState;
}

// WebSocket server event types
export type ServerEvent =
  | { type: "server.ready"; data: DashboardState }
  | { type: "server.pong"; data: { timestamp: number } }
  | { type: "connection.changed"; data: ConnectionState }
  | { type: "scenes.list.changed"; data: SceneState[] }
  | { type: "scenes.current.changed"; data: SceneState }
  | { type: "scenes.preview.changed"; data: SceneState | null }
  | { type: "scenes.studio.changed"; data: { enabled: boolean } }
  | { type: "scenes.transition.changed"; data: TransitionState }
  | { type: "audio.input.changed"; data: AudioInputState }
  | { type: "audio.input.removed"; data: { inputName: string } }
  | { type: "stream.status.updated"; data: StreamStatusState }
  | { type: "stream.outputs.changed"; data: OutputsState }
  | { type: "ai.subtitle.updated"; data: AiSubtitleState }
  | { type: "ai.chat.updated"; data: AiChatState }
  | { type: "alert.activated"; data: AlertState }
  | { type: "alert.recovered"; data: AlertState }
  | { type: "vdo.source.updated"; data: VdoMobileState }
  | { type: "vdo.source.removed"; data: { mobileId: string } }
  | { type: "race.races.changed"; data: RaceMeta[] }
  | { type: "race.events.changed"; data: RaceEventMeta[] }
  | { type: "race.binding.changed"; data: RaceBindingState }
  | { type: "race.leaderboard.updated"; data: RaceLeaderboardState }
  | { type: "race.simulation.changed"; data: RaceSimulationState }
  | { type: "race.crossing"; data: RaceCrossingEvent }
  | { type: "race.error"; data: { message: string } }
  | { type: "ai.scene.suggested"; data: SceneSuggestion }
  | { type: "ai.scene.switched"; data: SceneSuggestion }
  | { type: "ai.scene.approved"; data: SceneSuggestion }
  | { type: "ai.scene.rejected"; data: SceneSuggestion }
  | { type: "ai.scene.toggled"; data: { enabled: boolean } }
  | { type: "ai.scene.autopilot"; data: { autopilot: boolean } }
  | { type: "ai.scene.override"; data: { until: number | null } }
  | { type: "ai.scene.error"; data: { message: string } }
  | { type: "ai.scene.ollama"; data: OllamaHealth }
  | { type: "media.playlist.updated"; data: MediaPlaylistState }
  | { type: "network.tune.updated"; data: NetworkTuneState };

export type SubscriptionChannel =
  | "connection"
  | "scenes"
  | "audio"
  | "stream"
  | "ai.subtitle"
  | "ai.chat"
  | "ai.scene"
  | "alerts"
  | "vdo.presence"
  | "race"
  | "media"
  | "network";

// WebSocket client message types
export type ClientMessage =
  | { type: "client.hello"; data: { version: string } }
  | { type: "client.subscribe"; data: { channels: SubscriptionChannel[] } }
  | { type: "client.ping"; data: { timestamp: number } };
