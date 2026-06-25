import http from "node:http";
import { WebSocketServer, WebSocket } from "ws";
import { logger } from "../../config/logger.js";
import { ClientMessageSchema } from "../../contracts/ws.js";
import type { DashboardStateStore } from "../../modules/state/dashboard-state-store.js";
import type { ServerEvent, SubscriptionChannel } from "../../types/state.js";

const PING_INTERVAL_MS = 30_000;
const SERVER_VERSION = "1.0.0";

/** Map from event type prefix to subscription channel */
const EVENT_CHANNEL_MAP: Record<string, SubscriptionChannel> = {
  "connection.": "connection",
  "scenes.": "scenes",
  "audio.": "audio",
  "stream.": "stream",
  "ai.subtitle.": "ai.subtitle",
  "ai.chat.": "ai.chat",
  "ai.scene.": "ai.scene",
  "alert.": "alerts",
  "vdo.": "vdo.presence",
  "race.": "race",
  "media.": "media",
  "network.": "network",
};

function eventChannel(eventType: string): SubscriptionChannel | null {
  for (const [prefix, channel] of Object.entries(EVENT_CHANNEL_MAP)) {
    if (eventType.startsWith(prefix)) return channel;
  }
  return null;
}

interface ClientState {
  subscriptions: Set<SubscriptionChannel>;
  alive: boolean;
}

export class WsHub {
  private wss: WebSocketServer | null = null;
  private clients = new Map<WebSocket, ClientState>();
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private store: DashboardStateStore;

  constructor(store: DashboardStateStore) {
    this.store = store;
  }

  attach(server: http.Server): void {
    // noServer: upgrade routing is centralized in index.ts (see handleUpgrade).
    // ws's built-in { server } listener would abortHandshake(400) every non-/ws
    // upgrade, starving the VDO presence hub. server is unused but kept for API symmetry.
    void server;
    this.wss = new WebSocketServer({ noServer: true });

    this.wss.on("connection", (ws) => {
      this.clients.set(ws, { subscriptions: new Set(), alive: true });
      logger.info({ total: this.clients.size }, "WS client connected");

      // Send server hello
      ws.send(
        JSON.stringify({
          type: "server.hello",
          data: { version: SERVER_VERSION, serverTime: Date.now() },
        })
      );

      ws.on("pong", () => {
        const state = this.clients.get(ws);
        if (state) state.alive = true;
      });

      ws.on("message", (raw) => {
        this._handleMessage(ws, raw.toString());
      });

      ws.on("close", () => {
        this.clients.delete(ws);
        logger.info({ total: this.clients.size }, "WS client disconnected");
      });

      ws.on("error", (err) => {
        logger.warn({ err: err.message }, "WS client error");
        this.clients.delete(ws);
      });
    });

    // Heartbeat — terminate dead connections
    this.pingTimer = setInterval(() => {
      for (const [ws, state] of this.clients) {
        if (!state.alive) {
          ws.terminate();
          this.clients.delete(ws);
          continue;
        }
        state.alive = false;
        ws.ping();
      }
    }, PING_INTERVAL_MS);

    logger.info("WebSocket hub attached on /ws");
  }

  /** Route a matched /ws upgrade into this hub (called from the central upgrade router). */
  handleUpgrade(req: http.IncomingMessage, socket: import("node:stream").Duplex, head: Buffer): void {
    if (!this.wss) {
      socket.destroy();
      return;
    }
    this.wss.handleUpgrade(req, socket, head, (ws) => {
      this.wss!.emit("connection", ws, req);
    });
  }

  broadcast(event: ServerEvent): void {
    const channel = eventChannel(event.type);
    if (!channel) return;

    const payload = JSON.stringify(event);

    for (const [ws, state] of this.clients) {
      if (ws.readyState !== WebSocket.OPEN) continue;
      if (state.subscriptions.has(channel)) {
        ws.send(payload);
      }
    }
  }

  closeAll(): void {
    if (this.pingTimer) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
    for (const ws of this.clients.keys()) {
      ws.terminate();
    }
    this.clients.clear();
    this.wss?.close();
  }

  private _handleMessage(ws: WebSocket, raw: string): void {
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      ws.send(JSON.stringify({ type: "server.error", data: { message: "Invalid JSON" } }));
      return;
    }

    const result = ClientMessageSchema.safeParse(parsed);
    if (!result.success) {
      ws.send(
        JSON.stringify({
          type: "server.error",
          data: { message: "Unknown message type", details: result.error.flatten() },
        })
      );
      return;
    }

    const msg = result.data;
    // A message can arrive after the error/close handler already removed this client.
    // Without the guard, the old `!` assertion would throw and (pre P1-2) kill the process.
    const clientState = this.clients.get(ws);
    if (!clientState) return;

    switch (msg.type) {
      case "client.hello":
        logger.debug({ version: msg.data.version }, "WS client hello");
        break;

      case "client.subscribe": {
        for (const ch of msg.data.channels) {
          clientState.subscriptions.add(ch);
        }
        // Send current state snapshot for subscribed channels
        this._sendSnapshot(ws, msg.data.channels);
        ws.send(
          JSON.stringify({
            type: "server.subscribed",
            data: { channels: [...clientState.subscriptions] },
          })
        );
        break;
      }

      case "client.ping":
        ws.send(
          JSON.stringify({
            type: "server.pong",
            data: { timestamp: msg.data.timestamp, serverTime: Date.now() },
          })
        );
        break;
    }
  }

  private _sendSnapshot(ws: WebSocket, channels: readonly SubscriptionChannel[]): void {
    const snapshot = this.store.getSnapshot();

    for (const channel of channels) {
      switch (channel) {
        case "connection":
          ws.send(JSON.stringify({ type: "connection.changed", data: snapshot.connection }));
          break;
        case "scenes":
          ws.send(JSON.stringify({ type: "scenes.list.changed", data: snapshot.scenes.list }));
          if (snapshot.scenes.current) {
            ws.send(JSON.stringify({ type: "scenes.current.changed", data: snapshot.scenes.current }));
          }
          ws.send(JSON.stringify({ type: "scenes.studio.changed", data: { enabled: snapshot.scenes.studioMode } }));
          ws.send(JSON.stringify({ type: "scenes.preview.changed", data: snapshot.scenes.preview }));
          ws.send(JSON.stringify({ type: "scenes.transition.changed", data: snapshot.scenes.transitions }));
          break;
        case "audio":
          for (const input of Object.values(snapshot.audio)) {
            ws.send(JSON.stringify({ type: "audio.input.changed", data: input }));
          }
          break;
        case "stream":
          if (snapshot.stream) {
            ws.send(JSON.stringify({ type: "stream.status.updated", data: snapshot.stream }));
          }
          ws.send(JSON.stringify({ type: "stream.outputs.changed", data: snapshot.outputs }));
          break;
        case "ai.subtitle":
          if (snapshot.ai.subtitle) {
            ws.send(JSON.stringify({ type: "ai.subtitle.updated", data: snapshot.ai.subtitle }));
          }
          break;
        case "ai.chat":
          if (snapshot.ai.chat) {
            ws.send(JSON.stringify({ type: "ai.chat.updated", data: snapshot.ai.chat }));
          }
          break;
        case "ai.scene":
          if (snapshot.sceneDirector.pending) {
            ws.send(
              JSON.stringify({
                type: snapshot.sceneDirector.pending.autoApplied
                  ? "ai.scene.switched"
                  : "ai.scene.suggested",
                data: snapshot.sceneDirector.pending,
              })
            );
          }
          ws.send(
            JSON.stringify({
              type: "ai.scene.toggled",
              data: { enabled: snapshot.sceneDirector.enabled },
            })
          );
          ws.send(
            JSON.stringify({
              type: "ai.scene.autopilot",
              data: { autopilot: snapshot.sceneDirector.autopilot },
            })
          );
          ws.send(
            JSON.stringify({
              type: "ai.scene.override",
              data: { until: snapshot.sceneDirector.manualOverrideUntil },
            })
          );
          ws.send(
            JSON.stringify({
              type: "ai.scene.ollama",
              data: snapshot.sceneDirector.ollama,
            })
          );
          break;
        case "alerts":
          for (const alert of Object.values(snapshot.alerts)) {
            ws.send(
              JSON.stringify({
                type: alert.active ? "alert.activated" : "alert.recovered",
                data: alert,
              })
            );
          }
          break;
        case "vdo.presence":
          for (const source of Object.values(snapshot.vdoSources)) {
            ws.send(JSON.stringify({ type: "vdo.source.updated", data: source }));
          }
          break;
        case "race":
          ws.send(JSON.stringify({ type: "race.races.changed", data: snapshot.race.races }));
          ws.send(JSON.stringify({ type: "race.events.changed", data: snapshot.race.events }));
          ws.send(JSON.stringify({ type: "race.binding.changed", data: snapshot.race.binding }));
          ws.send(
            JSON.stringify({ type: "race.simulation.changed", data: snapshot.race.simulation })
          );
          if (snapshot.race.leaderboard) {
            ws.send(
              JSON.stringify({ type: "race.leaderboard.updated", data: snapshot.race.leaderboard })
            );
          }
          // Replay recent crossings (oldest first) so a fresh ticker isn't blank.
          for (const c of [...snapshot.race.crossings].reverse()) {
            ws.send(JSON.stringify({ type: "race.crossing", data: c }));
          }
          break;
        case "media":
          ws.send(JSON.stringify({ type: "media.playlist.updated", data: snapshot.media }));
          break;
        case "network":
          ws.send(JSON.stringify({ type: "network.tune.updated", data: snapshot.network }));
          break;
      }
    }
  }
}
