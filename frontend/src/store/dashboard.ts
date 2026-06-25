import { create } from "zustand";
import { subscribeWithSelector } from "zustand/middleware";
import type {
  ConnectionState,
  SceneState,
  TransitionState,
  OutputsState,
  AudioInputState,
  StreamStatusState,
  AiSubtitleState,
  AiChatState,
  AlertState,
  RaceMeta,
  RaceEventMeta,
  RaceBindingState,
  RaceLeaderboardState,
  RaceSimulationState,
  RaceCrossingEvent,
  SceneDirectorState,
  SceneSuggestion,
  OllamaHealth,
  MediaPlaylistState,
  NetworkTuneState,
} from "../types/state";

const DEFAULT_NETWORK: NetworkTuneState = {
  probe: null,
  probing: false,
  verdict: "idle",
  suggestionKbps: null,
  reason: "尚未測速。",
  sampleCount: 0,
  avgDropRate: 0,
  maxDropRate: 0,
  liveKbps: 0,
  updatedAt: 0,
};

const DEFAULT_MEDIA: MediaPlaylistState = {
  configured: false,
  started: false,
  active: false,
  paused: false,
  raceGated: false,
  raceGateEnabled: false,
  finished: false,
  loop: false,
  index: 0,
  phase: "content",
  segmentCount: 0,
  current: null,
  segments: [],
  updatedAt: 0,
};

const SCENE_HISTORY_MAX = 20;

export interface StreamHistoryPoint {
  time: number;
  dropRate: number;
  kbitsPerSec: number;
}

const HISTORY_MAX = 60;

interface DashboardStore {
  // WebSocket transport state (separate from OBS connection)
  wsConnected: boolean;
  wsReconnecting: boolean;
  // OBS domain state
  connection: ConnectionState | null;
  scenes: {
    current: SceneState | null;
    list: SceneState[];
    preview: SceneState | null;
    studioMode: boolean;
    transitions: TransitionState;
  };
  audio: Record<string, AudioInputState>;
  stream: StreamStatusState | null;
  streamHistory: StreamHistoryPoint[];
  outputs: OutputsState;
  ai: { subtitle: AiSubtitleState | null; chat: AiChatState | null };
  alerts: Record<string, AlertState>;
  race: {
    races: RaceMeta[];
    events: RaceEventMeta[];
    binding: RaceBindingState;
    leaderboard: RaceLeaderboardState | null;
    simulation: RaceSimulationState;
    crossings: RaceCrossingEvent[];
  };
  sceneDirector: SceneDirectorState;
  media: MediaPlaylistState;
  network: NetworkTuneState;

  // Mutations
  setWsConnected(v: boolean): void;
  setWsReconnecting(v: boolean): void;
  setConnection(state: ConnectionState): void;
  setSceneList(list: SceneState[]): void;
  setCurrentScene(scene: SceneState): void;
  setPreviewScene(scene: SceneState | null): void;
  setStudioMode(enabled: boolean): void;
  setTransitions(transitions: TransitionState): void;
  setAudioInput(input: AudioInputState): void;
  removeAudioInput(inputName: string): void;
  setStream(stream: StreamStatusState): void;
  setOutputs(outputs: OutputsState): void;
  setAiSubtitle(subtitle: AiSubtitleState): void;
  setAiChat(chat: AiChatState): void;
  setAlert(alert: AlertState): void;
  setRaceList(races: RaceMeta[]): void;
  setRaceEvents(events: RaceEventMeta[]): void;
  setRaceBinding(binding: RaceBindingState): void;
  setRaceLeaderboard(leaderboard: RaceLeaderboardState): void;
  setRaceSimulation(simulation: RaceSimulationState): void;
  pushRaceCrossing(crossing: RaceCrossingEvent): void;
  setSceneDirectorEnabled(enabled: boolean): void;
  setSceneDirectorAutopilot(autopilot: boolean): void;
  setManualOverride(until: number | null): void;
  setScenePending(suggestion: SceneSuggestion): void;
  resolveScenePending(resolved: SceneSuggestion): void;
  setSceneDirectorError(message: string): void;
  setOllamaHealth(health: OllamaHealth): void;
  setMedia(media: MediaPlaylistState): void;
  setNetworkTune(network: NetworkTuneState): void;
}

export const useDashboardStore = create<DashboardStore>()(
  subscribeWithSelector((set) => ({
    wsConnected: false,
    wsReconnecting: false,
    connection: null,
    scenes: {
      current: null,
      list: [],
      preview: null,
      studioMode: false,
      transitions: { current: null, list: [] },
    },
    audio: {},
    stream: null,
    streamHistory: [],
    outputs: {
      streaming: false,
      recording: false,
      recordingPaused: false,
      recordTimecode: "00:00:00",
      virtualCam: false,
      replayBuffer: false,
    },
    ai: { subtitle: null, chat: null },
    alerts: {},
    race: {
      races: [],
      events: [],
      binding: { raceId: null, eventId: null, autoSwitch: false, manualOverrideAt: null },
      leaderboard: null,
      crossings: [],
      simulation: {
        enabled: false,
        speedMultiplier: 1,
        raceFixtureRaceId: null,
        startedAt: null,
        simElapsedMs: 0,
        fixtureLoaded: false,
        lastTickAt: null,
      },
    },
    sceneDirector: {
      enabled: false,
      autopilot: false,
      manualOverrideUntil: null,
      pending: null,
      history: [],
      lastError: null,
      lastDecisionAt: null,
      ollama: {
        baseUrl: "",
        model: "",
        connected: false,
        lastCheckAt: null,
        pingMs: null,
        lastEvaluationMs: null,
      },
    },
    media: { ...DEFAULT_MEDIA },
    network: { ...DEFAULT_NETWORK },

    setWsConnected: (v) => set({ wsConnected: v }),
    setWsReconnecting: (v) => set({ wsReconnecting: v }),
    setConnection: (state) => set({ connection: state }),
    setSceneList: (list) =>
      set((s) => ({ scenes: { ...s.scenes, list } })),
    setCurrentScene: (scene) =>
      set((s) => ({ scenes: { ...s.scenes, current: scene } })),
    setPreviewScene: (scene) =>
      set((s) => ({ scenes: { ...s.scenes, preview: scene } })),
    setStudioMode: (enabled) =>
      set((s) => ({
        scenes: { ...s.scenes, studioMode: enabled, preview: enabled ? s.scenes.preview : null },
      })),
    setTransitions: (transitions) =>
      set((s) => ({ scenes: { ...s.scenes, transitions } })),
    setAudioInput: (input) =>
      set((s) => ({ audio: { ...s.audio, [input.inputName]: input } })),
    removeAudioInput: (inputName) =>
      set((s) => {
        if (!(inputName in s.audio)) return s;
        const audio = { ...s.audio };
        delete audio[inputName];
        return { audio };
      }),
    setStream: (stream) =>
      set((s) => {
        const point: StreamHistoryPoint = {
          time: Date.now(),
          dropRate: stream.dropRate,
          kbitsPerSec: stream.kbitsPerSec,
        };
        const streamHistory = [...s.streamHistory, point].slice(-HISTORY_MAX);
        return { stream, streamHistory };
      }),
    setOutputs: (outputs) => set({ outputs }),
    setAiSubtitle: (subtitle) =>
      set((s) => ({ ai: { ...s.ai, subtitle } })),
    setAiChat: (chat) =>
      set((s) => ({ ai: { ...s.ai, chat } })),
    setAlert: (alert) =>
      set((s) => ({ alerts: { ...s.alerts, [alert.code]: alert } })),
    setRaceList: (races) => set((s) => ({ race: { ...s.race, races } })),
    setRaceEvents: (events) => set((s) => ({ race: { ...s.race, events } })),
    setRaceBinding: (binding) => set((s) => ({ race: { ...s.race, binding } })),
    setRaceLeaderboard: (leaderboard) => set((s) => ({ race: { ...s.race, leaderboard } })),
    setRaceSimulation: (simulation) => set((s) => ({ race: { ...s.race, simulation } })),
    pushRaceCrossing: (crossing) =>
      set((s) => ({
        race: { ...s.race, crossings: [crossing, ...s.race.crossings].slice(0, 30) },
      })),
    setSceneDirectorEnabled: (enabled) =>
      set((s) => ({ sceneDirector: { ...s.sceneDirector, enabled } })),
    setSceneDirectorAutopilot: (autopilot) =>
      set((s) => ({
        sceneDirector: {
          ...s.sceneDirector,
          autopilot,
          manualOverrideUntil: autopilot ? s.sceneDirector.manualOverrideUntil : null,
        },
      })),
    setManualOverride: (until) =>
      set((s) => ({ sceneDirector: { ...s.sceneDirector, manualOverrideUntil: until } })),
    setScenePending: (suggestion) =>
      set((s) => ({
        sceneDirector: {
          ...s.sceneDirector,
          pending: suggestion,
          lastDecisionAt: suggestion.createdAt,
          lastError: null,
        },
      })),
    resolveScenePending: (resolved) =>
      set((s) => {
        const history = [resolved, ...s.sceneDirector.history].slice(0, SCENE_HISTORY_MAX);
        return {
          sceneDirector: {
            ...s.sceneDirector,
            pending: null,
            history,
          },
        };
      }),
    setSceneDirectorError: (message) =>
      set((s) => ({ sceneDirector: { ...s.sceneDirector, lastError: message } })),
    setOllamaHealth: (health) =>
      set((s) => ({ sceneDirector: { ...s.sceneDirector, ollama: health } })),
    setMedia: (media) => set({ media }),
    setNetworkTune: (network) => set({ network }),
  }))
);
