import { useEffect, useState } from "react";
import { useDashboardStore } from "../store/dashboard";
import type { SceneSuggestion, OllamaHealth } from "../types/state";

interface ModelMeta {
  name: string;
  size: number;
  parameterSize: string;
  modifiedAt: string;
}

export function SceneDirector() {
  const enabled = useDashboardStore((s) => s.sceneDirector.enabled);
  const autopilot = useDashboardStore((s) => s.sceneDirector.autopilot);
  const manualOverrideUntil = useDashboardStore((s) => s.sceneDirector.manualOverrideUntil);
  const pending = useDashboardStore((s) => s.sceneDirector.pending);
  const history = useDashboardStore((s) => s.sceneDirector.history);
  const lastError = useDashboardStore((s) => s.sceneDirector.lastError);
  const ollama = useDashboardStore((s) => s.sceneDirector.ollama);

  const [busy, setBusy] = useState(false);
  const [models, setModels] = useState<ModelMeta[]>([]);
  const [evaluating, setEvaluating] = useState(false);

  // Tick once a second so the manual-override countdown stays live.
  const [now, setNow] = useState(() => Date.now());
  const overrideActive = manualOverrideUntil != null && manualOverrideUntil > now;
  useEffect(() => {
    if (manualOverrideUntil == null || manualOverrideUntil <= Date.now()) return;
    const id = setInterval(() => {
      const t = Date.now();
      setNow(t);
      // Stop ticking once the override has elapsed — otherwise the interval ran
      // forever, re-rendering every second long after the countdown ended.
      if (t >= manualOverrideUntil) clearInterval(id);
    }, 1000);
    return () => clearInterval(id);
  }, [manualOverrideUntil]);
  const overrideSecLeft = overrideActive
    ? Math.max(0, Math.ceil((manualOverrideUntil! - now) / 1000))
    : 0;

  async function toggleAutopilot() {
    setBusy(true);
    try {
      await fetch("/api/scene-director/autopilot", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ enabled: !autopilot }),
      });
    } finally {
      setBusy(false);
    }
  }

  // Load available Ollama models on mount + when ollama reconnects
  useEffect(() => {
    if (!ollama.connected) return;
    let cancelled = false;
    fetch("/api/scene-director/models")
      .then((r) => (r.ok ? r.json() : Promise.reject(r)))
      .then((d: { models: ModelMeta[] }) => {
        if (!cancelled) setModels(d.models);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [ollama.connected]);

  async function changeModel(name: string) {
    if (!name || name === ollama.model) return;
    setBusy(true);
    try {
      await fetch("/api/scene-director/model", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ model: name }),
      });
    } finally {
      setBusy(false);
    }
  }

  async function probe() {
    setBusy(true);
    try {
      await fetch("/api/scene-director/probe", { method: "POST" });
    } finally {
      setBusy(false);
    }
  }

  async function evaluateNow() {
    setEvaluating(true);
    try {
      await fetch("/api/scene-director/evaluate", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ reason: "手動觸發" }),
      });
    } finally {
      setEvaluating(false);
    }
  }

  async function toggle() {
    setBusy(true);
    try {
      await fetch("/api/scene-director/toggle", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ enabled: !enabled }),
      });
    } finally {
      setBusy(false);
    }
  }

  async function approve() {
    setBusy(true);
    try {
      await fetch("/api/scene-director/approve", { method: "POST" });
    } finally {
      setBusy(false);
    }
  }

  async function reject() {
    setBusy(true);
    try {
      await fetch("/api/scene-director/reject", { method: "POST" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-3 p-4 rounded-xl bg-card border border-border h-full">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <h2 className="text-xs font-semibold uppercase tracking-widest text-muted">
          AI 場景導播
        </h2>
        <div className="flex items-center gap-2 flex-wrap">
          <OllamaBadge health={ollama} />
          <select
            value={ollama.model}
            onChange={(e) => changeModel(e.target.value)}
            disabled={busy || !ollama.connected || models.length === 0}
            className="text-[10px] px-1.5 py-0.5 rounded bg-surface border border-border text-[#efeff1] disabled:opacity-50 font-mono"
            title="切換 Ollama 模型"
          >
            {models.length === 0 && <option value={ollama.model}>{ollama.model || "—"}</option>}
            {models.map((m) => (
              <option key={m.name} value={m.name}>
                {m.name} ({m.parameterSize})
              </option>
            ))}
          </select>
          <button
            onClick={probe}
            disabled={busy}
            title="立即重新檢查 Ollama 連線"
            className="text-[10px] px-1.5 py-0.5 rounded bg-surface text-muted hover:bg-card border border-border disabled:opacity-50"
          >
            🔄
          </button>
          <button
            onClick={evaluateNow}
            disabled={evaluating || !ollama.connected || !enabled}
            title="忽略 debounce 立即觸發一次 LLM 評估"
            className="text-[10px] px-1.5 py-0.5 rounded bg-accent/20 text-accent hover:bg-accent/30 border border-accent/50 disabled:opacity-50"
          >
            {evaluating ? "⏳ 評估中…" : "⚡ 立即評估"}
          </button>
          <button
            onClick={toggleAutopilot}
            disabled={busy || !enabled}
            title="自動駕駛：AI 直接套用自己的判斷，不用按採納。手動切場景會暫停 AI 一段時間後自動接手。"
            className={`text-[10px] px-2 py-0.5 rounded font-medium transition-colors ${
              autopilot
                ? "bg-accent/30 text-accent hover:bg-accent/40 border border-accent/50"
                : "bg-surface text-muted hover:bg-surface/70 border border-border"
            } disabled:opacity-50`}
          >
            {autopilot ? "🤖 自動駕駛" : "🚦 手動審核"}
          </button>
          <button
            onClick={toggle}
            disabled={busy}
            className={`text-[10px] px-2 py-0.5 rounded font-medium transition-colors ${
              enabled
                ? "bg-green-900/50 text-green-400 hover:bg-green-900/70"
                : "bg-surface text-muted hover:bg-surface/70"
            } disabled:opacity-50`}
          >
            {enabled ? "ON" : "OFF"}
          </button>
        </div>
      </div>

      {/* Manual-override banner — operator took control, AI auto-resumes */}
      {overrideActive && (
        <p className="text-xs text-amber-300 px-2 py-1.5 bg-amber-900/20 rounded border border-amber-900/50 flex items-center gap-2">
          ✋ 手動接管中 — AI 將在 <span className="font-mono font-bold">{overrideSecLeft}s</span> 後自動接手
        </p>
      )}

      {/* Pending suggestion */}
      {pending ? (
        <PendingCard
          suggestion={pending}
          busy={busy}
          autopilot={autopilot}
          onApprove={approve}
          onReject={reject}
        />
      ) : (
        <p className="text-sm text-muted italic">
          {enabled ? "等待觸發事件…" : "已停用 — 點 OFF 切到 ON 啟用"}
        </p>
      )}

      {/* Error */}
      {lastError && (
        <p className="text-xs text-red-400 px-2 py-1 bg-red-900/20 rounded border border-red-900/50">
          ⚠ {lastError}
        </p>
      )}

      {/* History */}
      {history.length > 0 && (
        <div className="flex flex-col gap-1 overflow-y-auto flex-1 min-h-0 mt-1 pt-2 border-t border-border">
          <p className="text-[10px] text-muted uppercase tracking-wider">最近決策</p>
          {history.slice(0, 5).map((h, i) => (
            <HistoryRow key={i} item={h} />
          ))}
        </div>
      )}
    </div>
  );
}

function PendingCard({
  suggestion,
  busy,
  autopilot,
  onApprove,
  onReject,
}: {
  suggestion: SceneSuggestion;
  busy: boolean;
  autopilot: boolean;
  onApprove: () => void;
  onReject: () => void;
}) {
  const confidencePct = Math.round(suggestion.confidence * 100);
  const isHighConf = suggestion.confidence >= 0.85;

  return (
    <div className="flex flex-col gap-2 p-3 rounded-lg bg-surface border border-border">
      <div className="flex items-center gap-2">
        <SceneBadge name={suggestion.fromSceneName ?? "?"} dimmed />
        <span className="text-muted text-xs">→</span>
        <SceneBadge name={suggestion.sceneName} />
        {suggestion.autoApplied && (
          <span className="text-[10px] px-1.5 py-0.5 rounded bg-green-900/50 text-green-400 font-medium ml-auto">
            已自動切換
          </span>
        )}
      </div>

      {/* Confidence bar */}
      <div className="flex items-center gap-2">
        <div className="flex-1 h-1.5 rounded-full bg-bg overflow-hidden">
          <div
            className={`h-full transition-all ${
              isHighConf ? "bg-green-500" : "bg-yellow-500"
            }`}
            style={{ width: `${confidencePct}%` }}
          />
        </div>
        <span className="text-[10px] font-mono text-muted w-9 text-right">
          {confidencePct}%
        </span>
      </div>

      <p className="text-xs text-[#efeff1]">{suggestion.reason}</p>
      <p className="text-[10px] text-muted truncate" title={suggestion.trigger}>
        觸發: {suggestion.trigger}
      </p>

      {!suggestion.autoApplied && !autopilot && (
        <div className="flex gap-2 mt-1">
          <button
            onClick={onApprove}
            disabled={busy}
            className="flex-1 text-xs py-1.5 rounded bg-green-900/40 text-green-300 hover:bg-green-900/60 border border-green-900/60 font-medium disabled:opacity-50"
          >
            ✓ 採納並切換
          </button>
          <button
            onClick={onReject}
            disabled={busy}
            className="flex-1 text-xs py-1.5 rounded bg-surface text-muted hover:bg-card border border-border disabled:opacity-50"
          >
            ✗ 忽略
          </button>
        </div>
      )}
      {!suggestion.autoApplied && autopilot && (
        <p className="text-[10px] text-accent/80 mt-0.5">
          🤖 自動駕駛中 — 信心不足未切換，無需操作
        </p>
      )}
    </div>
  );
}

function OllamaBadge({ health }: { health: OllamaHealth }) {
  const { connected, model, pingMs, lastEvaluationMs, baseUrl, lastCheckAt } = health;
  const dotCls = connected ? "bg-green-400 animate-pulse" : "bg-red-500";
  const txtCls = connected ? "text-green-300" : "text-red-300";
  const host = (() => {
    try { return new URL(baseUrl || "http://localhost:11434").host; } catch { return baseUrl; }
  })();
  const checkedSecAgo = lastCheckAt ? Math.round((Date.now() - lastCheckAt) / 1000) : null;
  const title = [
    `Ollama: ${connected ? "online" : "offline"}`,
    `host: ${host}`,
    `model: ${model || "(unset)"}`,
    pingMs != null ? `ping: ${pingMs}ms` : "ping: -",
    lastEvaluationMs != null ? `last LLM eval: ${(lastEvaluationMs / 1000).toFixed(1)}s` : "",
    checkedSecAgo != null ? `checked ${checkedSecAgo}s ago` : "",
  ].filter(Boolean).join("\n");

  return (
    <div
      title={title}
      className="flex items-center gap-1.5 text-[10px] px-2 py-0.5 rounded bg-surface border border-border"
    >
      <span className={`w-1.5 h-1.5 rounded-full ${dotCls}`} />
      <span className={`font-medium ${txtCls}`}>Ollama</span>
      {model && (
        <span className="text-muted font-mono">{model}</span>
      )}
      {connected && pingMs != null && (
        <span className="text-muted">{pingMs}ms</span>
      )}
      {lastEvaluationMs != null && (
        <span className="text-muted">| eval {(lastEvaluationMs / 1000).toFixed(1)}s</span>
      )}
    </div>
  );
}

function SceneBadge({ name, dimmed = false }: { name: string; dimmed?: boolean }) {
  return (
    <span
      className={`text-xs px-2 py-0.5 rounded border ${
        dimmed
          ? "border-border bg-bg text-muted"
          : "border-accent/50 bg-accent/10 text-accent font-medium"
      }`}
    >
      {name}
    </span>
  );
}

function HistoryRow({ item }: { item: SceneSuggestion }) {
  const t = new Date(item.createdAt);
  const hh = t.getHours().toString().padStart(2, "0");
  const mm = t.getMinutes().toString().padStart(2, "0");
  const ss = t.getSeconds().toString().padStart(2, "0");
  const approved = item.approvedAt != null;
  const auto = item.autoApplied;

  let icon = "·";
  let cls = "text-muted";
  if (auto) {
    icon = "⚡";
    cls = "text-green-400";
  } else if (approved && item.fromSceneName) {
    icon = "✓";
    cls = "text-green-400";
  } else if (item.approvedAt != null) {
    // rejected (approvedAt set but autoApplied false and no explicit approved flag — distinguished server-side via event type)
    icon = "✗";
    cls = "text-muted";
  }

  return (
    <div className="flex items-center gap-2 text-[11px]">
      <span className={`${cls} w-3`}>{icon}</span>
      <span className="font-mono text-muted text-[10px]">{hh}:{mm}:{ss}</span>
      <span className="text-muted truncate flex-1" title={`${item.fromSceneName} → ${item.sceneName} | ${item.reason}`}>
        {item.fromSceneName} → <span className="text-[#efeff1]">{item.sceneName}</span>
      </span>
      <span className="text-[10px] font-mono text-muted">
        {Math.round(item.confidence * 100)}%
      </span>
    </div>
  );
}
