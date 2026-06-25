import { Router } from "express";
import { CreateVdoSourceRequestSchema } from "../../contracts/vdo.js";
import type { Env } from "../../config/env.js";
import type { VdoPresenceRegistry } from "../../modules/vdo/vdo-presence-registry.js";
import type { VdoLinkService } from "../../modules/vdo/vdo-link-service.js";
import { safeEqualStr } from "../../modules/vdo/token-compare.js";

// ── XSS helpers ───────────────────────────────────────────────────────────────

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#x27;");
}

function escapeJs(str: string): string {
  return str
    .replace(/\\/g, "\\\\")
    .replace(/'/g, "\\'")
    .replace(/"/g, '\\"')
    .replace(/\n/g, "\\n")
    .replace(/\r/g, "\\r")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

// ── API router (/api/vdo/*) ───────────────────────────────────────────────────

export function vdoApiRouter(
  registry: VdoPresenceRegistry,
  linkService: VdoLinkService
): Router {
  const router = Router();

  router.get("/vdo/sources", (_req, res) => {
    res.json({ sources: registry.getAll() });
  });

  router.post("/vdo/sources", (req, res) => {
    const result = CreateVdoSourceRequestSchema.safeParse(req.body);
    if (!result.success) {
      res.status(400).json({ error: "Invalid request", details: result.error.flatten() });
      return;
    }
    const source = linkService.generateSource(result.data.label);
    registry.addSource(source);
    res.status(201).json({ source });
  });

  router.delete("/vdo/sources/:mobileId", (req, res) => {
    const { mobileId } = req.params;
    if (!registry.getSource(mobileId)) {
      res.status(404).json({ error: "Source not found" });
      return;
    }
    registry.removeSource(mobileId);
    res.json({ ok: true });
  });

  router.get("/vdo/online", (_req, res) => {
    const ids = registry.getOnlineIds();
    res.json({ ids, count: ids.length });
  });

  return router;
}

// ── Mobile landing router (/mobile/:mobileId) ─────────────────────────────────

export function vdoMobileRouter(
  env: Env,
  registry: VdoPresenceRegistry
): Router {
  const router = Router();

  // http → ws, https → wss. The old /^https?/ → "ws" turned https into plain ws://,
  // which a browser blocks as mixed content on an https page.
  const wsUrl =
    env.VDO_BASE_URL.replace(/^http(s)?:\/\//, (_m, s) => `ws${s ?? ""}://`) +
    "/ws/vdo-presence";

  router.get("/:mobileId", (req, res) => {
    const { mobileId } = req.params;
    const token = typeof req.query.token === "string" ? req.query.token : "";

    const source = registry.getSource(mobileId);
    if (!source) {
      res.status(404).send("<html><body><h1>Link not found or expired.</h1></body></html>");
      return;
    }

    if (!token || !safeEqualStr(source.token, token)) {
      res.status(403).send("<html><body><h1>Invalid link.</h1></body></html>");
      return;
    }

    const label = escapeHtml(source.label);
    const pushUrl = escapeHtml(source.pushUrl);
    const safeMobileId = escapeJs(mobileId);
    const safeToken = escapeJs(token);
    const safeWsUrl = escapeJs(wsUrl);
    const heartbeatMs = env.VDO_HEARTBEAT_INTERVAL_MS;

    const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0">
  <title>${label} — OBS Mobile Camera</title>
  <style>
    *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      background: #0e0e10;
      color: #efeff1;
      min-height: 100dvh;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      padding: 24px;
      gap: 24px;
      text-align: center;
    }
    h1 { font-size: 1.5rem; font-weight: 700; }
    p { font-size: 0.95rem; color: #adadb8; line-height: 1.5; }
    .status {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      font-size: 0.85rem;
      padding: 6px 14px;
      border-radius: 999px;
      background: #1f1f23;
    }
    .dot {
      width: 8px; height: 8px;
      border-radius: 50%;
      background: #adadb8;
      transition: background 0.3s;
    }
    .dot.connected { background: #00c853; }
    .dot.error { background: #f44336; }
    .btn {
      display: inline-block;
      padding: 14px 28px;
      background: #9146ff;
      color: #fff;
      font-size: 1rem;
      font-weight: 600;
      border-radius: 8px;
      text-decoration: none;
      user-select: none;
      -webkit-tap-highlight-color: transparent;
    }
    .btn:active { opacity: 0.85; }
  </style>
</head>
<body>
  <h1>${label}</h1>
  <div class="status">
    <span class="dot" id="dot"></span>
    <span id="statusText">Connecting…</span>
  </div>
  <p>Tap the button below to start streaming your camera to OBS.</p>
  <a class="btn" href="${pushUrl}" id="startBtn">Start Camera</a>
  <p>Keep this page open to stay connected.</p>

  <script>
    (function () {
      var mobileId = '${safeMobileId}';
      var token = '${safeToken}';
      var wsUrl = '${safeWsUrl}';
      var heartbeatMs = ${heartbeatMs};

      var dot = document.getElementById('dot');
      var statusText = document.getElementById('statusText');
      var heartbeatTimer = null;

      function setStatus(state, text) {
        dot.className = 'dot' + (state ? ' ' + state : '');
        statusText.textContent = text;
      }

      function connect() {
        var ws;
        try { ws = new WebSocket(wsUrl); } catch (e) { setStatus('error', 'Connection failed'); return; }

        ws.onopen = function () {
          ws.send(JSON.stringify({ type: 'vdo.hello', mobileId: mobileId, token: token }));
        };

        ws.onmessage = function (evt) {
          var msg;
          try { msg = JSON.parse(evt.data); } catch (e) { return; }
          if (msg.type === 'vdo.welcome') {
            setStatus('connected', 'Connected');
            heartbeatTimer = setInterval(function () {
              if (ws.readyState === WebSocket.OPEN) {
                ws.send(JSON.stringify({ type: 'vdo.heartbeat', mobileId: mobileId, timestamp: Date.now() }));
              }
            }, heartbeatMs);
          } else if (msg.type === 'vdo.error') {
            setStatus('error', msg.message || 'Error');
            ws.close();
          }
        };

        ws.onerror = function () {
          setStatus('error', 'Connection error');
        };

        ws.onclose = function () {
          clearInterval(heartbeatTimer);
          heartbeatTimer = null;
          setStatus(null, 'Reconnecting…');
          setTimeout(connect, 3000);
        };
      }

      connect();
    })();
  </script>
</body>
</html>`;

    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.setHeader("Cache-Control", "no-store");
    res.send(html);
  });

  return router;
}
