import { useEffect, useRef } from "react";
import { useDashboardStore } from "../store/dashboard";
import { useVdoStore } from "../store/vdo";
import { parseServerEvent } from "../contracts/ws";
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
  VdoMobileState,
  RaceMeta,
  RaceEventMeta,
  RaceBindingState,
  RaceLeaderboardState,
  RaceSimulationState,
  RaceCrossingEvent,
  SceneSuggestion,
  OllamaHealth,
  MediaPlaylistState,
  NetworkTuneState,
} from "../types/state";

const WS_PATH = "/ws";
const CLIENT_VERSION = "1.0.0";

/** Absolute ws(s):// URL. A relative WebSocket URL ("/ws") only works on
 *  Chromium ≥125; older OBS CEF browser sources throw, so build it explicitly. */
function resolveWsUrl(): string {
  const { protocol, host } = window.location;
  return `${protocol === "https:" ? "wss" : "ws"}://${host}${WS_PATH}`;
}
const ALL_CHANNELS = [
  "connection",
  "scenes",
  "audio",
  "stream",
  "ai.subtitle",
  "ai.chat",
  "ai.scene",
  "alerts",
  "vdo.presence",
  "race",
  "media",
  "network",
] as const;

const RECONNECT_BASE_MS = 2_000;
const RECONNECT_MAX_MS = 30_000;
const RECONNECT_FACTOR = 1.5;

/**
 * Establishes a WebSocket connection to the backend, subscribes to all channels,
 * and dispatches incoming events into the Zustand store.
 * Auto-reconnects with exponential backoff on disconnect.
 */
export function useObsWebSocket(): void {
  const wsRef = useRef<WebSocket | null>(null);
  const retryCount = useRef(0);
  const retryTimer = useRef<ReturnType<typeof setTimeout>>();

  useEffect(() => {
    // Per-effect disposal flag. A shared ref would be reset to false by StrictMode's
    // second mount, letting the first socket's async onclose fire after remount and
    // spawn a second live connection (duplicate dispatch, clobbered wsConnected).
    let disposed = false;

    function connect() {
      const ws = new WebSocket(resolveWsUrl());
      wsRef.current = ws;

      if (retryCount.current > 0) {
        useDashboardStore.getState().setWsReconnecting(true);
      }

      ws.onopen = () => {
        if (disposed || wsRef.current !== ws) return;
        retryCount.current = 0;
        useDashboardStore.getState().setWsConnected(true);
        useDashboardStore.getState().setWsReconnecting(false);
        ws.send(
          JSON.stringify({ type: "client.hello", data: { version: CLIENT_VERSION } })
        );
        ws.send(
          JSON.stringify({ type: "client.subscribe", data: { channels: ALL_CHANNELS } })
        );
      };

      ws.onmessage = (e: MessageEvent) => {
        if (disposed || wsRef.current !== ws) return;
        let raw: unknown;
        try {
          raw = JSON.parse(e.data as string);
        } catch {
          return; // ignore non-JSON frames
        }
        // Validate against the shared schema; drop (and warn) on anything malformed
        // or unknown so a renamed field / corrupted frame can't poison the store.
        const msg = parseServerEvent(raw);
        if (msg) handleMessage(msg);
      };

      ws.onclose = () => {
        if (disposed || wsRef.current !== ws) return;
        useDashboardStore.getState().setWsConnected(false);
        scheduleReconnect();
      };

      ws.onerror = () => {
        // onclose fires after onerror — reconnect logic lives there
      };
    }

    function scheduleReconnect() {
      if (disposed) return;
      retryCount.current += 1;
      const delay = Math.min(
        RECONNECT_BASE_MS * Math.pow(RECONNECT_FACTOR, retryCount.current - 1),
        RECONNECT_MAX_MS
      );
      useDashboardStore.getState().setWsReconnecting(true);
      retryTimer.current = setTimeout(() => {
        if (!disposed) connect();
      }, delay);
    }

    connect();

    return () => {
      disposed = true;
      clearTimeout(retryTimer.current);
      const ws = wsRef.current;
      if (ws) {
        // Detach handlers before close so the old socket's async onclose can't run.
        ws.onopen = null;
        ws.onmessage = null;
        ws.onclose = null;
        ws.onerror = null;
        ws.close();
      }
      wsRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}

function handleMessage(msg: { type: string; data: unknown }) {
    const s = useDashboardStore.getState();
    const v = useVdoStore.getState();
    switch (msg.type) {
      case "connection.changed":
        s.setConnection(msg.data as ConnectionState);
        break;
      case "scenes.list.changed":
        s.setSceneList(msg.data as SceneState[]);
        break;
      case "scenes.current.changed":
        s.setCurrentScene(msg.data as SceneState);
        break;
      case "scenes.preview.changed":
        s.setPreviewScene(msg.data as SceneState | null);
        break;
      case "scenes.studio.changed":
        s.setStudioMode((msg.data as { enabled: boolean }).enabled);
        break;
      case "scenes.transition.changed":
        s.setTransitions(msg.data as TransitionState);
        break;
      case "audio.input.changed":
        s.setAudioInput(msg.data as AudioInputState);
        break;
      case "audio.input.removed":
        s.removeAudioInput((msg.data as { inputName: string }).inputName);
        break;
      case "stream.status.updated":
        s.setStream(msg.data as StreamStatusState);
        break;
      case "stream.outputs.changed":
        s.setOutputs(msg.data as OutputsState);
        break;
      case "ai.subtitle.updated":
        s.setAiSubtitle(msg.data as AiSubtitleState);
        break;
      case "ai.chat.updated":
        s.setAiChat(msg.data as AiChatState);
        break;
      case "alert.activated":
      case "alert.recovered":
        s.setAlert(msg.data as AlertState);
        break;
      case "vdo.source.updated":
        v.setSource(msg.data as VdoMobileState);
        break;
      case "vdo.source.removed":
        v.removeSource((msg.data as { mobileId: string }).mobileId);
        break;
      case "race.races.changed":
        s.setRaceList(msg.data as RaceMeta[]);
        break;
      case "race.events.changed":
        s.setRaceEvents(msg.data as RaceEventMeta[]);
        break;
      case "race.binding.changed":
        s.setRaceBinding(msg.data as RaceBindingState);
        break;
      case "race.leaderboard.updated":
        s.setRaceLeaderboard(msg.data as RaceLeaderboardState);
        break;
      case "race.simulation.changed":
        s.setRaceSimulation(msg.data as RaceSimulationState);
        break;
      case "race.crossing":
        s.pushRaceCrossing(msg.data as RaceCrossingEvent);
        break;
      case "ai.scene.suggested":
      case "ai.scene.switched":
        s.setScenePending(msg.data as SceneSuggestion);
        break;
      case "ai.scene.approved":
        s.resolveScenePending({ ...(msg.data as SceneSuggestion), resolution: "approved" });
        break;
      case "ai.scene.rejected":
        s.resolveScenePending({ ...(msg.data as SceneSuggestion), resolution: "rejected" });
        break;
      case "ai.scene.toggled":
        s.setSceneDirectorEnabled((msg.data as { enabled: boolean }).enabled);
        break;
      case "ai.scene.autopilot":
        s.setSceneDirectorAutopilot((msg.data as { autopilot: boolean }).autopilot);
        break;
      case "ai.scene.override":
        s.setManualOverride((msg.data as { until: number | null }).until);
        break;
      case "ai.scene.error":
        s.setSceneDirectorError((msg.data as { message: string }).message);
        break;
      case "ai.scene.ollama":
        s.setOllamaHealth(msg.data as OllamaHealth);
        break;
      case "media.playlist.updated":
        s.setMedia(msg.data as MediaPlaylistState);
        break;
      case "network.tune.updated":
        s.setNetworkTune(msg.data as NetworkTuneState);
        break;
    }
}
