import { WebSocket } from "ws";
import { logger } from "../../config/logger.js";
import { safeEqualStr } from "./token-compare.js";
import type { Env } from "../../config/env.js";
import type { VdoMobileState } from "../../types/state.js";
import type { DashboardStateStore } from "../state/dashboard-state-store.js";

interface PresenceSession {
  ws: WebSocket;
  mobileId: string;
  lastSeenAt: number;
}

export class VdoPresenceRegistry {
  private sources = new Map<string, VdoMobileState>();
  private sessions = new Map<string, PresenceSession>();
  private sweepTimer: ReturnType<typeof setInterval> | null = null;

  constructor(
    private readonly env: Env,
    private readonly store: DashboardStateStore
  ) {}

  // ── Source management ─────────────────────────────────────────────────────

  addSource(source: VdoMobileState): void {
    this.sources.set(source.mobileId, source);
    this.store.setVdoSource(source);
  }

  removeSource(mobileId: string): void {
    this.sources.delete(mobileId);
    const session = this.sessions.get(mobileId);
    if (session) {
      session.ws.terminate();
      this.sessions.delete(mobileId);
    }
    this.store.removeVdoSource(mobileId);
  }

  getAll(): VdoMobileState[] {
    return Array.from(this.sources.values());
  }

  getSource(mobileId: string): VdoMobileState | undefined {
    return this.sources.get(mobileId);
  }

  getOnlineIds(): string[] {
    return this.getAll()
      .filter((s) => s.status === "online")
      .map((s) => s.mobileId);
  }

  // ── Token validation ──────────────────────────────────────────────────────

  isValidToken(mobileId: string, token: string): boolean {
    const expected = this.sources.get(mobileId)?.token;
    if (expected === undefined) return false;
    return safeEqualStr(expected, token);
  }

  // ── WebSocket presence protocol ───────────────────────────────────────────

  handleHello(mobileId: string, ws: WebSocket): void {
    const source = this.sources.get(mobileId);
    if (!source) return;

    const now = Date.now();
    this.sessions.set(mobileId, { ws, mobileId, lastSeenAt: now });

    const updated: VdoMobileState = {
      ...source,
      status: "online",
      connectedAt: source.connectedAt ?? now,
      lastSeenAt: now,
    };
    this.sources.set(mobileId, updated);
    this.store.setVdoSource(updated);

    ws.send(JSON.stringify({ type: "vdo.welcome", source: updated }));

    logger.info({ mobileId }, "VDO mobile connected");
  }

  handleHeartbeat(mobileId: string, ws: WebSocket): void {
    const session = this.sessions.get(mobileId);
    if (!session) return;

    const now = Date.now();
    session.lastSeenAt = now;

    const source = this.sources.get(mobileId);
    if (source) {
      const updated: VdoMobileState = { ...source, lastSeenAt: now };
      this.sources.set(mobileId, updated);
      this.store.setVdoSource(updated);
    }

    ws.send(JSON.stringify({ type: "vdo.pong", serverTime: now }));
  }

  handleDisconnect(mobileId: string): void {
    const session = this.sessions.get(mobileId);
    if (!session) return;

    this.sessions.delete(mobileId);

    const source = this.sources.get(mobileId);
    if (source) {
      const updated: VdoMobileState = { ...source, status: "scanning" };
      this.sources.set(mobileId, updated);
      this.store.setVdoSource(updated);
    }

    logger.info({ mobileId }, "VDO mobile disconnected");
  }

  // ── Sweep timer ───────────────────────────────────────────────────────────

  startSweep(): void {
    this.sweepTimer = setInterval(() => this._sweep(), this.env.VDO_SWEEP_INTERVAL_MS);
    logger.info("VDO presence sweep started");
  }

  stopSweep(): void {
    if (this.sweepTimer) {
      clearInterval(this.sweepTimer);
      this.sweepTimer = null;
    }
  }

  private _sweep(): void {
    const now = Date.now();
    for (const [mobileId, session] of this.sessions) {
      if (now - session.lastSeenAt > this.env.VDO_PRESENCE_TIMEOUT_MS) {
        logger.warn({ mobileId }, "VDO mobile heartbeat timeout — marking offline");
        session.ws.terminate();
        this.sessions.delete(mobileId);

        const source = this.sources.get(mobileId);
        if (source) {
          const updated: VdoMobileState = { ...source, status: "offline" };
          this.sources.set(mobileId, updated);
          this.store.setVdoSource(updated);
        }
      }
    }
  }
}
