import type {
  DashboardState,
  ConnectionState,
  SceneState,
  AudioInputState,
  StreamStatusState,
  OutputsState,
  AiSubtitleState,
  AiChatState,
  AlertState,
  AlertCode,
  VdoMobileState,
  ServerEvent,
  RaceMeta,
  RaceEventMeta,
  RaceBindingState,
  RaceLeaderboardState,
  RaceSimulationState,
  RaceCrossingEvent,
  RaceState,
  SceneDirectorState,
  SceneSuggestion,
  OllamaHealth,
  MediaPlaylistState,
  NetworkTuneState,
} from "../../types/state.js";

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

const DEFAULT_MEDIA_PLAYLIST: MediaPlaylistState = {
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

type EventListener = (event: ServerEvent) => void;

const DEFAULT_CONNECTION: ConnectionState = {
  connected: false,
  reconnecting: false,
  lastConnectedAt: null,
  lastDisconnectedAt: null,
  obsWebSocketVersion: null,
  obsVersion: null,
  negotiatedRpcVersion: null,
  retryCount: 0,
  lastError: null,
};

export class DashboardStateStore {
  private state: DashboardState = {
    connection: { ...DEFAULT_CONNECTION },
    scenes: {
      current: null,
      list: [],
      preview: null,
      studioMode: false,
      transitions: { current: null, list: [] },
    },
    audio: {},
    stream: null,
    outputs: {
      streaming: false,
      recording: false,
      recordingPaused: false,
      recordTimecode: "00:00:00",
      virtualCam: false,
      replayBuffer: false,
    },
    ai: { subtitle: null, chat: null },
    alerts: {} as Record<AlertCode, AlertState>,
    vdoSources: {},
    race: {
      races: [],
      events: [],
      binding: { raceId: null, eventId: null, autoSwitch: false, manualOverrideAt: null },
      leaderboard: null,
      lastError: null,
      simulation: {
        enabled: false,
        speedMultiplier: 1,
        raceFixtureRaceId: null,
        startedAt: null,
        simElapsedMs: 0,
        fixtureLoaded: false,
        lastTickAt: null,
      },
      crossings: [],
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
    media: { ...DEFAULT_MEDIA_PLAYLIST },
    network: { ...DEFAULT_NETWORK },
  };

  private listeners: EventListener[] = [];

  onEvent(fn: EventListener): void {
    this.listeners.push(fn);
  }

  offEvent(fn: EventListener): void {
    const i = this.listeners.indexOf(fn);
    if (i !== -1) this.listeners.splice(i, 1);
  }

  /** Full deep clone — only for the WS subscribe snapshot. Hot-path readers should
   *  use the targeted slice getters below to avoid cloning the entire state. */
  getSnapshot(): DashboardState {
    return structuredClone(this.state);
  }

  /** Connection slice. Flat object, so a shallow copy is a correct deep copy.
   *  Hot path: obs-client.isConnected() runs on every OBS request. */
  getConnection(): ConnectionState {
    return { ...this.state.connection };
  }

  getScenes(): DashboardState["scenes"] {
    return structuredClone(this.state.scenes);
  }

  getCurrentScene(): SceneState | null {
    return this.state.scenes.current ? { ...this.state.scenes.current } : null;
  }

  getAudioInputs(): Record<string, AudioInputState> {
    return structuredClone(this.state.audio);
  }

  /** Single audio input. Flat object → shallow copy. Hot path: volume/mute events. */
  getAudioInput(name: string): AudioInputState | undefined {
    const input = this.state.audio[name];
    return input ? { ...input } : undefined;
  }

  getAlerts(): Record<AlertCode, AlertState> {
    return structuredClone(this.state.alerts);
  }

  private emit(event: ServerEvent): void {
    for (const fn of this.listeners) fn(event);
  }

  setConnection(patch: Partial<ConnectionState>): void {
    const prev = this.state.connection;
    this.state.connection = { ...prev, ...patch };
    this.emit({ type: "connection.changed", data: structuredClone(this.state.connection) });
  }

  setSceneList(list: SceneState[]): void {
    this.state.scenes.list = list;
    this.emit({ type: "scenes.list.changed", data: structuredClone(list) });
  }

  setCurrentScene(scene: SceneState): void {
    this.state.scenes.current = scene;
    this.emit({ type: "scenes.current.changed", data: structuredClone(scene) });
  }

  setPreviewScene(scene: SceneState | null): void {
    this.state.scenes.preview = scene;
    this.emit({ type: "scenes.preview.changed", data: scene ? structuredClone(scene) : null });
  }

  setStudioMode(enabled: boolean): void {
    this.state.scenes.studioMode = enabled;
    if (!enabled) this.state.scenes.preview = null;
    this.emit({ type: "scenes.studio.changed", data: { enabled } });
    if (!enabled) this.emit({ type: "scenes.preview.changed", data: null });
  }

  setTransitions(patch: Partial<{ current: string | null; list: string[] }>): void {
    this.state.scenes.transitions = { ...this.state.scenes.transitions, ...patch };
    this.emit({ type: "scenes.transition.changed", data: structuredClone(this.state.scenes.transitions) });
  }

  setAudioInput(input: AudioInputState): void {
    this.state.audio[input.inputName] = input;
    this.emit({ type: "audio.input.changed", data: structuredClone(input) });
  }

  removeAudioInput(inputName: string): void {
    if (this.state.audio[inputName] === undefined) return;
    delete this.state.audio[inputName];
    this.emit({ type: "audio.input.removed", data: { inputName } });
  }

  setStreamStatus(status: StreamStatusState): void {
    this.state.stream = status;
    this.emit({ type: "stream.status.updated", data: structuredClone(status) });
  }

  setOutputs(patch: Partial<OutputsState>): void {
    this.state.outputs = { ...this.state.outputs, ...patch };
    this.emit({ type: "stream.outputs.changed", data: structuredClone(this.state.outputs) });
  }

  getOutputs(): OutputsState {
    return structuredClone(this.state.outputs);
  }

  setAiSubtitle(subtitle: AiSubtitleState): void {
    this.state.ai.subtitle = subtitle;
    this.emit({ type: "ai.subtitle.updated", data: structuredClone(subtitle) });
  }

  setAiChat(chat: AiChatState): void {
    this.state.ai.chat = chat;
    this.emit({ type: "ai.chat.updated", data: structuredClone(chat) });
  }

  activateAlert(alert: AlertState): void {
    this.state.alerts[alert.code] = alert;
    this.emit({ type: "alert.activated", data: structuredClone(alert) });
  }

  recoverAlert(alert: AlertState): void {
    this.state.alerts[alert.code] = alert;
    this.emit({ type: "alert.recovered", data: structuredClone(alert) });
  }

  getAiSubtitle(): AiSubtitleState | null {
    return this.state.ai.subtitle;
  }

  getAiChat(): AiChatState | null {
    return this.state.ai.chat;
  }

  getStreamStatus(): StreamStatusState | null {
    return this.state.stream;
  }

  getAlert(code: AlertCode): AlertState | undefined {
    return this.state.alerts[code];
  }

  setVdoSource(source: VdoMobileState): void {
    this.state.vdoSources[source.mobileId] = source;
    this.emit({ type: "vdo.source.updated", data: structuredClone(source) });
  }

  removeVdoSource(mobileId: string): void {
    delete this.state.vdoSources[mobileId];
    this.emit({ type: "vdo.source.removed", data: { mobileId } });
  }

  getVdoSources(): Record<string, VdoMobileState> {
    return structuredClone(this.state.vdoSources);
  }

  // ── Race ───────────────────────────────────────────────────────────────
  getRace(): RaceState {
    return structuredClone(this.state.race);
  }

  setRaceList(races: RaceMeta[]): void {
    this.state.race.races = races;
    this.emit({ type: "race.races.changed", data: structuredClone(races) });
  }

  setRaceEvents(events: RaceEventMeta[]): void {
    this.state.race.events = events;
    this.emit({ type: "race.events.changed", data: structuredClone(events) });
  }

  setRaceBinding(binding: RaceBindingState): void {
    this.state.race.binding = binding;
    this.emit({ type: "race.binding.changed", data: structuredClone(binding) });
  }

  setRaceLeaderboard(leaderboard: RaceLeaderboardState): void {
    this.state.race.leaderboard = leaderboard;
    this.state.race.lastError = null;
    this.emit({ type: "race.leaderboard.updated", data: structuredClone(leaderboard) });
  }

  setRaceError(message: string): void {
    this.state.race.lastError = message;
    this.emit({ type: "race.error", data: { message } });
  }

  setRaceSimulation(simulation: RaceSimulationState): void {
    this.state.race.simulation = simulation;
    this.emit({ type: "race.simulation.changed", data: structuredClone(simulation) });
  }

  /** Record a timing-line crossing: prepend, cap at 30, broadcast. */
  pushRaceCrossing(crossing: RaceCrossingEvent): void {
    this.state.race.crossings = [crossing, ...this.state.race.crossings].slice(0, 30);
    this.emit({ type: "race.crossing", data: structuredClone(crossing) });
  }

  getRaceSimulation(): RaceSimulationState {
    return structuredClone(this.state.race.simulation);
  }

  // ── Scene Director ─────────────────────────────────────────────────────
  getSceneDirector(): SceneDirectorState {
    return structuredClone(this.state.sceneDirector);
  }

  setSceneDirectorEnabled(enabled: boolean): void {
    this.state.sceneDirector.enabled = enabled;
    this.emit({ type: "ai.scene.toggled", data: { enabled } });
  }

  setSceneDirectorAutopilot(autopilot: boolean): void {
    this.state.sceneDirector.autopilot = autopilot;
    // Leaving auto-pilot clears any active manual-override pause.
    if (!autopilot) this.state.sceneDirector.manualOverrideUntil = null;
    this.emit({ type: "ai.scene.autopilot", data: { autopilot } });
  }

  setManualOverride(until: number | null): void {
    this.state.sceneDirector.manualOverrideUntil = until;
    this.emit({ type: "ai.scene.override", data: { until } });
  }

  setScenePending(suggestion: SceneSuggestion): void {
    this.state.sceneDirector.pending = suggestion;
    this.state.sceneDirector.lastDecisionAt = suggestion.createdAt;
    this.state.sceneDirector.lastError = null;
    // Auto-applied switches resolve immediately — log them to history now, since
    // there is no operator approve/reject step to call resolveScenePending().
    if (suggestion.autoApplied) {
      this.state.sceneDirector.history.unshift({
        ...suggestion,
        approvedAt: suggestion.createdAt,
      });
      if (this.state.sceneDirector.history.length > SCENE_HISTORY_MAX) {
        this.state.sceneDirector.history.length = SCENE_HISTORY_MAX;
      }
    }
    this.emit({
      type: suggestion.autoApplied ? "ai.scene.switched" : "ai.scene.suggested",
      data: structuredClone(suggestion),
    });
  }

  resolveScenePending(approved: boolean): SceneSuggestion | null {
    const pending = this.state.sceneDirector.pending;
    if (!pending) return null;
    const resolved: SceneSuggestion = {
      ...pending,
      approvedAt: Date.now(),
    };
    this.state.sceneDirector.history.unshift(resolved);
    if (this.state.sceneDirector.history.length > SCENE_HISTORY_MAX) {
      this.state.sceneDirector.history.length = SCENE_HISTORY_MAX;
    }
    this.state.sceneDirector.pending = null;
    this.emit({
      type: approved ? "ai.scene.approved" : "ai.scene.rejected",
      data: structuredClone(resolved),
    });
    return resolved;
  }

  setSceneDirectorError(message: string): void {
    this.state.sceneDirector.lastError = message;
    this.emit({ type: "ai.scene.error", data: { message } });
  }

  setOllamaHealth(patch: Partial<OllamaHealth>): void {
    const prev = this.state.sceneDirector.ollama;
    const next: OllamaHealth = { ...prev, ...patch };
    this.state.sceneDirector.ollama = next;
    this.emit({ type: "ai.scene.ollama", data: structuredClone(next) });
  }

  // ── Media playlist ─────────────────────────────────────────────────────
  getMediaPlaylist(): MediaPlaylistState {
    return structuredClone(this.state.media);
  }

  setMediaPlaylist(state: MediaPlaylistState): void {
    this.state.media = state;
    this.emit({ type: "media.playlist.updated", data: structuredClone(state) });
  }

  // ── Bitrate tuner ──────────────────────────────────────────────────────
  getNetworkTune(): NetworkTuneState {
    return structuredClone(this.state.network);
  }

  setNetworkTune(state: NetworkTuneState): void {
    this.state.network = state;
    this.emit({ type: "network.tune.updated", data: structuredClone(state) });
  }
}
