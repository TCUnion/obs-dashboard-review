// Mirror of backend/src/types/state.ts — keep in sync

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

export interface TransitionState {
  current: string | null;
  list: string[];
}

export interface OutputsState {
  streaming: boolean;
  recording: boolean;
  recordingPaused: boolean;
  recordTimecode: string;
  virtualCam: boolean;
  replayBuffer: boolean;
}

export interface SceneItem {
  sceneItemId: number;
  sourceName: string;
  enabled: boolean;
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

export type VdoMobileStatus = "offline" | "scanning" | "online";

export interface VdoMobileState {
  mobileId: string;
  streamId: string;
  label: string;
  token: string;
  status: VdoMobileStatus;
  pushLandingUrl: string;
  pushUrl: string;
  viewUrl: string;
  createdAt: number;
  connectedAt: number | null;
  lastSeenAt: number | null;
}

export type AlertCode = "stream.drop_rate";
export type AlertLevel = "info" | "warn" | "error";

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

// Race / live timing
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
  manualOverrideAt: number | null;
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
  timeBehindLeader: string | null;
  etaNextLap: string | null;
}

export interface RaceLeaderboardState {
  raceId: string;
  eventId: number;
  eventName: string;
  fetchedAt: number;
  rows: RaceLeaderRow[];
  totalLaps: number | null;
  leaderLap: number | null;
  activity: { newSplitsCount: number; latestSplitAt: number | null };
}

export interface RaceSimulationState {
  enabled: boolean;
  speedMultiplier: number;
  raceFixtureRaceId: string | null;
  startedAt: number | null;
  simElapsedMs: number;
  fixtureLoaded: boolean;
  lastTickAt: number | null;
}

export interface RaceCrossingEvent {
  id: string;
  raceNo: string;
  name: string;
  team: string | null;
  splitName: string | null;
  lap: number | null;
  usedTime: string;
  avgSpeedKmh: number | null;
  rank: number | null;
  at: number;
}

// Scene Director (AI-driven OBS scene switching)
export interface SceneSuggestion {
  sceneName: string;
  confidence: number;
  reason: string;
  trigger: string;
  createdAt: number;
  autoApplied: boolean;
  approvedAt: number | null;
  fromSceneName: string | null;
  /** Frontend-only: how this entry was resolved. Server doesn't send this. */
  resolution?: "approved" | "rejected" | "auto";
}

export interface OllamaHealth {
  baseUrl: string;
  model: string;
  connected: boolean;
  lastCheckAt: number | null;
  pingMs: number | null;
  lastEvaluationMs: number | null;
}

export interface SceneDirectorState {
  enabled: boolean;
  autopilot: boolean;
  manualOverrideUntil: number | null;
  pending: SceneSuggestion | null;
  history: SceneSuggestion[];
  lastError: string | null;
  lastDecisionAt: number | null;
  ollama: OllamaHealth;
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
  configured: boolean;
  started: boolean;
  active: boolean;
  paused: boolean;
  raceGated: boolean;
  raceGateEnabled: boolean;
  finished: boolean;
  loop: boolean;
  index: number;
  phase: "content" | "interstitial";
  segmentCount: number;
  current: MediaPlaylistSegmentInfo | null;
  segments: MediaPlaylistSegmentInfo[];
  updatedAt: number;
}

// Bitrate tuner — bandwidth probe + live adaptive verdict
export interface NetworkProbeState {
  at: number;
  uplinkMbps: number;
  downlinkMbps: number;
  responsivenessRpm: number | null;
  recommendedKbps: number;
  headroomTarget: number;
}

export type NetworkVerdict = "idle" | "healthy" | "raise" | "lower";

export interface NetworkTuneState {
  probe: NetworkProbeState | null;
  probing: boolean;
  verdict: NetworkVerdict;
  suggestionKbps: number | null;
  reason: string;
  sampleCount: number;
  avgDropRate: number;
  maxDropRate: number;
  liveKbps: number;
  updatedAt: number;
}
