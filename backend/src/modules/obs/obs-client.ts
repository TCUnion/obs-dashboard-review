import OBSWebSocket from "obs-websocket-js";
import type { Env } from "../../config/env.js";
import { logger } from "../../config/logger.js";
import type { DashboardStateStore } from "../state/dashboard-state-store.js";
import { ObsRequestMapper } from "./obs-request-mapper.js";

const RECONNECT_BASE_MS = 2_000;
const RECONNECT_MAX_MS = 30_000;
const RECONNECT_FACTOR = 1.5;

export class ObsClient {
  readonly ws: OBSWebSocket;
  private env: Env;
  private store: DashboardStateStore;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private retryCount = 0;
  private destroyed = false;
  private _mapper?: ObsRequestMapper;

  constructor(env: Env, store: DashboardStateStore) {
    this.env = env;
    this.store = store;
    this.ws = new OBSWebSocket();
    this._attachLifecycleHandlers();
  }

  private _attachLifecycleHandlers(): void {
    this.ws.on("ConnectionOpened", () => {
      logger.info("OBS WebSocket connection opened");
    });

    this.ws.on("Identified", (data) => {
      logger.info({ negotiatedRpcVersion: data.negotiatedRpcVersion }, "OBS WebSocket identified");
      this.retryCount = 0;
      this.store.setConnection({
        connected: true,
        reconnecting: false,
        lastConnectedAt: Date.now(),
        retryCount: 0,
        lastError: null,
        negotiatedRpcVersion: data.negotiatedRpcVersion,
      });
    });

    this.ws.on("ConnectionClosed", (data) => {
      if (this.destroyed) return;
      const err = (data as { message?: string })?.message ?? null;
      logger.warn({ err }, "OBS WebSocket disconnected");
      this.store.setConnection({
        connected: false,
        lastDisconnectedAt: Date.now(),
        lastError: err,
      });
      this._scheduleReconnect();
    });

    this.ws.on("ConnectionError", (err) => {
      if (this.destroyed) return;
      logger.error({ err: err?.message }, "OBS WebSocket error");
      this.store.setConnection({ lastError: err?.message ?? "Unknown error" });
    });
  }

  async connect(): Promise<void> {
    const obsWsUrl = `ws://${this.env.OBS_WS_HOST}:${this.env.OBS_WS_PORT}`;
    try {
      const { obsWebSocketVersion, negotiatedRpcVersion } = await this.ws.connect(
        obsWsUrl,
        this.env.OBS_WS_PASSWORD || undefined,
        { rpcVersion: 1 }
      );
      logger.info({ obsWebSocketVersion, negotiatedRpcVersion }, "Connected to OBS");
      this.store.setConnection({ obsWebSocketVersion, negotiatedRpcVersion });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      logger.error({ err: msg }, "Failed to connect to OBS, will retry");
      this.store.setConnection({ connected: false, lastError: msg });
      this._scheduleReconnect();
    }
  }

  private _scheduleReconnect(): void {
    if (this.reconnectTimer) return;
    this.retryCount += 1;
    const delay = Math.min(
      RECONNECT_BASE_MS * Math.pow(RECONNECT_FACTOR, this.retryCount - 1),
      RECONNECT_MAX_MS
    );
    logger.info({ retryCount: this.retryCount, delayMs: delay }, "Scheduling OBS reconnect");
    this.store.setConnection({ reconnecting: true, retryCount: this.retryCount });
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (!this.destroyed) this.connect();
    }, delay);
  }

  destroy(): void {
    this.destroyed = true;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.ws.disconnect();
  }

  isConnected(): boolean {
    return this.store.getConnection().connected;
  }

  /** Shared request mapper — one per client, reused by every consumer instead of
   *  each service allocating its own identical wrapper. */
  get mapper(): ObsRequestMapper {
    return (this._mapper ??= new ObsRequestMapper(this));
  }
}
