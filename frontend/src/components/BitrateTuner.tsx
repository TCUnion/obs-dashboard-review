import { useState } from "react";
import { useDashboardStore } from "../store/dashboard";
import type { NetworkVerdict } from "../types/state";

const VERDICT_STYLE: Record<NetworkVerdict, { label: string; cls: string }> = {
  idle: { label: "待機", cls: "bg-zinc-700/60 text-zinc-300" },
  healthy: { label: "穩定", cls: "bg-emerald-600/20 text-emerald-400 border border-emerald-600/40" },
  raise: { label: "可提升", cls: "bg-sky-600/20 text-sky-400 border border-sky-600/40" },
  lower: { label: "建議調降", cls: "bg-red-600/20 text-red-400 border border-red-600/40" },
};

export function BitrateTuner() {
  const net = useDashboardStore((s) => s.network);
  const streaming = useDashboardStore((s) => s.stream?.outputActive ?? false);
  const [err, setErr] = useState<string | null>(null);

  const probe = net.probe;
  const verdict = VERDICT_STYLE[net.verdict];

  async function runProbe() {
    setErr(null);
    try {
      const res = await fetch("/api/network/probe", { method: "POST" });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        setErr(body.error ?? `測速請求失敗 (${res.status})`);
      }
    } catch (e) {
      setErr(e instanceof Error ? e.message : "測速請求失敗");
    }
  }

  return (
    <div className="flex flex-col gap-3 p-4 rounded-xl bg-card border border-border h-full">
      {/* Header */}
      <div className="flex items-center justify-between">
        <h2 className="text-xs font-semibold uppercase tracking-widest text-muted">
          流量調校
        </h2>
        <span className={`text-[11px] font-bold px-2 py-0.5 rounded ${verdict.cls}`}>
          {verdict.label}
        </span>
      </div>

      {/* Probe row */}
      <div className="flex items-center gap-2">
        <button
          onClick={runProbe}
          disabled={net.probing || streaming}
          className="text-xs font-semibold px-3 py-1.5 rounded-lg bg-[#9146FF] text-white disabled:opacity-40 disabled:cursor-not-allowed hover:bg-[#7c2fff] transition-colors"
        >
          {net.probing ? "測速中…" : "測速"}
        </button>
        {streaming && (
          <span className="text-[10px] text-amber-400">串流中不可測速（會自己造成掉幀）</span>
        )}
      </div>

      {/* Probe result */}
      <div className="grid grid-cols-3 gap-2">
        <Stat label="上傳" value={probe ? `${probe.uplinkMbps.toFixed(1)} Mbps` : "—"} />
        <Stat
          label="建議碼率"
          value={probe ? `${probe.recommendedKbps}` : "—"}
          unit={probe ? "kbps" : ""}
          accent
        />
        <Stat
          label="回應 RPM"
          value={probe?.responsivenessRpm != null ? `${probe.responsivenessRpm}` : "—"}
          warn={probe?.responsivenessRpm != null && probe.responsivenessRpm < 200}
        />
      </div>

      {/* Live stats while streaming */}
      <div className="grid grid-cols-3 gap-2 pt-1 border-t border-border">
        <Stat label="實際送出" value={net.liveKbps ? `${net.liveKbps}` : "—"} unit={net.liveKbps ? "kbps" : ""} />
        <Stat
          label="平均掉幀"
          value={net.sampleCount ? `${net.avgDropRate.toFixed(2)}` : "—"}
          unit={net.sampleCount ? "%" : ""}
          warn={net.avgDropRate >= 1}
        />
        <Stat
          label="峰值掉幀"
          value={net.sampleCount ? `${net.maxDropRate.toFixed(2)}` : "—"}
          unit={net.sampleCount ? "%" : ""}
          warn={net.maxDropRate >= 2}
        />
      </div>

      {/* Suggestion */}
      {net.suggestionKbps != null && (
        <div
          className={`text-sm font-bold rounded-lg px-3 py-2 ${
            net.verdict === "lower"
              ? "bg-red-600/15 text-red-300"
              : "bg-sky-600/15 text-sky-300"
          }`}
        >
          {net.verdict === "lower" ? "↓ 調降到 " : "↑ 可提升到 "}
          <span className="font-mono">{net.suggestionKbps} kbps</span>
        </div>
      )}

      {/* Reason */}
      <p className="text-[11px] leading-relaxed text-muted">{net.reason}</p>

      {err && <p className="text-[11px] text-red-400">{err}</p>}
    </div>
  );
}

function Stat({
  label,
  value,
  unit,
  warn,
  accent,
}: {
  label: string;
  value: string;
  unit?: string;
  warn?: boolean;
  accent?: boolean;
}) {
  return (
    <div className="flex flex-col gap-0.5">
      <span className="text-[10px] text-muted uppercase tracking-wider">{label}</span>
      <span
        className={`text-sm font-mono font-semibold ${
          warn ? "text-red-400" : accent ? "text-[#9146FF]" : "text-[#efeff1]"
        }`}
      >
        {value}
        {unit ? <span className="text-[10px] text-muted ml-0.5">{unit}</span> : null}
      </span>
    </div>
  );
}
