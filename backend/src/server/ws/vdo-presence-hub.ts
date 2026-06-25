import http from "node:http";
import { WebSocket, WebSocketServer } from "ws";
import { logger } from "../../config/logger.js";
import { VdoMobileMessageSchema } from "../../contracts/vdo.js";
import type { VdoPresenceRegistry } from "../../modules/vdo/vdo-presence-registry.js";

const VDO_WS_PATH = "/ws/vdo-presence";

export class VdoPresenceHub {
  private wss: WebSocketServer;

  constructor(private readonly registry: VdoPresenceRegistry) {
    this.wss = new WebSocketServer({ noServer: true });
    this._setupConnectionHandler();
  }

  attach(_server: http.Server): void {
    // Upgrade routing is centralized in index.ts (see handleUpgrade). Both hubs use
    // noServer mode so a single server.on("upgrade") can dispatch by pathname.
    logger.info(`VDO presence hub attached on ${VDO_WS_PATH}`);
  }

  /** Route a matched /ws/vdo-presence upgrade into this hub. */
  handleUpgrade(req: http.IncomingMessage, socket: import("node:stream").Duplex, head: Buffer): void {
    this.wss.handleUpgrade(req, socket, head, (ws) => {
      this.wss.emit("connection", ws, req);
    });
  }

  close(): void {
    // In noServer mode wss.close() does not drop already-upgraded sockets; those
    // keep the HTTP server alive so server.close() never calls back. Terminate first.
    for (const client of this.wss.clients) {
      client.terminate();
    }
    this.wss.close();
  }

  private _setupConnectionHandler(): void {
    this.wss.on("connection", (ws: WebSocket) => {
      let mobileId: string | null = null;

      ws.on("message", (raw) => {
        let parsed: unknown;
        try {
          parsed = JSON.parse(raw.toString());
        } catch {
          ws.send(JSON.stringify({ type: "vdo.error", message: "Invalid JSON" }));
          return;
        }

        const result = VdoMobileMessageSchema.safeParse(parsed);
        if (!result.success) {
          ws.send(JSON.stringify({ type: "vdo.error", message: "Unknown message type" }));
          return;
        }

        const msg = result.data;

        switch (msg.type) {
          case "vdo.hello": {
            if (!this.registry.isValidToken(msg.mobileId, msg.token)) {
              ws.send(JSON.stringify({ type: "vdo.error", message: "Invalid token" }));
              ws.terminate();
              return;
            }
            mobileId = msg.mobileId;
            this.registry.handleHello(mobileId, ws);
            break;
          }

          case "vdo.heartbeat": {
            if (!mobileId) {
              ws.send(JSON.stringify({ type: "vdo.error", message: "Not authenticated" }));
              return;
            }
            this.registry.handleHeartbeat(mobileId, ws);
            break;
          }
        }
      });

      ws.on("close", () => {
        if (mobileId) {
          this.registry.handleDisconnect(mobileId);
          mobileId = null;
        }
      });

      ws.on("error", (err) => {
        logger.warn({ err: err.message }, "VDO presence WS error");
        if (mobileId) {
          this.registry.handleDisconnect(mobileId);
          mobileId = null;
        }
      });
    });
  }
}
