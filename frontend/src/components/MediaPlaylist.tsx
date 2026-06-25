import { useState } from "react";
import { useDashboardStore } from "../store/dashboard";
import { PlaylistEditor } from "./PlaylistEditor";
import type { MediaPlaylistState, MediaPlaylistSegmentInfo } from "../types/state";

type Tone = "green" | "amber" | "muted" | "red";

function statusOf(m: MediaPlaylistState): { label: string; tone: Tone } {
  if (!m.configured) return { label: "未設定", tone: "muted" };
  if (!m.started) return { label: "已停止", tone: "muted" };
  if (m.finished) return { label: "已播畢", tone: "muted" };
  if (m.raceGated) return { label: "賽事進行中 · 插播暫停", tone: "amber" };
  if (m.paused) return { label: "已暫停", tone: "amber" };
  if (m.active) return { label: "播放中", tone: "green" };
  return { label: "閒置", tone: "muted" };
}

const TONE: Record<Tone, string> = {
  green: "bg-green-900/50 text-green-400 border-green-900/60",
  amber: "bg-amber-900/30 text-amber-300 border-amber-900/50",
  muted: "bg-surface text-muted border-border",
  red: "bg-red-900/30 text-red-300 border-red-900/50",
};

export function MediaPlaylist() {
  const media = useDashboardStore((s) => s.media);
  const [busy, setBusy] = useState(false);
  const [showEditor, setShowEditor] = useState(false);

  const status = statusOf(media);
  const canControl = media.configured && media.started;

  async function post(path: string, body?: unknown) {
    setBusy(true);
    try {
      await fetch(`/api/media-playlist/${path}`, {
        method: "POST",
        headers: body ? { "content-type": "application/json" } : undefined,
        body: body ? JSON.stringify(body) : undefined,
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-3 p-4 rounded-xl bg-card border border-border h-full">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <h2 className="text-xs font-semibold uppercase tracking-widest text-muted">媒體輪播</h2>
        <div className="flex items-center gap-2">
          <span className={`text-[10px] px-2 py-0.5 rounded border font-medium ${TONE[status.tone]}`}>
            {status.label}
          </span>
          {media.loop && (
            <span className="text-[10px] px-1.5 py-0.5 rounded bg-surface border border-border text-muted">
              ↻ loop
            </span>
          )}
          <button
            onClick={() => setShowEditor(true)}
            className="text-[10px] px-2 py-0.5 rounded bg-surface text-muted hover:text-[#efeff1] border border-border"
          >
            ✎ 編輯
          </button>
        </div>
      </div>

      {!media.configured ? (
        <p className="text-sm text-muted italic">
          未設定 — 點右上 <span className="text-[#efeff1]">✎ 編輯</span> 建立輪播清單
        </p>
      ) : (
        <>
          {/* Current clip */}
          <div className="flex flex-col gap-1.5 p-3 rounded-lg bg-surface border border-border">
            <div className="flex items-center gap-2">
              <span className="text-[10px] font-mono text-muted">
                {media.segmentCount > 0 ? `${media.index + 1}/${media.segmentCount}` : "—"}
              </span>
              <span className="text-sm font-medium text-[#efeff1] truncate">
                {media.current?.name ?? media.current?.scene ?? "—"}
              </span>
              <span
                className={`ml-auto text-[10px] px-1.5 py-0.5 rounded border ${
                  media.phase === "interstitial"
                    ? "bg-accent/15 text-accent border-accent/40"
                    : "bg-bg text-muted border-border"
                }`}
              >
                {media.phase === "interstitial" ? "過場" : "正片"}
              </span>
            </div>
            {media.current && (
              <p className="text-[10px] text-muted font-mono truncate">
                場景 {media.current.scene} · 來源 {media.current.source}
              </p>
            )}
          </div>

          {/* Transport controls */}
          <div className="flex items-center gap-2 flex-wrap">
            {media.paused ? (
              <button
                onClick={() => post("resume")}
                disabled={busy || !canControl}
                className="text-xs px-3 py-1.5 rounded bg-green-900/40 text-green-300 hover:bg-green-900/60 border border-green-900/60 font-medium disabled:opacity-50"
              >
                ▶ 繼續
              </button>
            ) : (
              <button
                onClick={() => post("pause")}
                disabled={busy || !canControl}
                className="text-xs px-3 py-1.5 rounded bg-surface text-muted hover:bg-card border border-border disabled:opacity-50"
              >
                ⏸ 暫停
              </button>
            )}
            <button
              onClick={() => post("skip")}
              disabled={busy || !canControl}
              className="text-xs px-3 py-1.5 rounded bg-surface text-[#efeff1] hover:bg-card border border-border disabled:opacity-50"
            >
              ⏭ 跳過
            </button>
            <button
              onClick={() => post("restart")}
              disabled={busy || !canControl}
              className="text-xs px-3 py-1.5 rounded bg-surface text-[#efeff1] hover:bg-card border border-border disabled:opacity-50"
            >
              ⏮ 重頭
            </button>
            <button
              onClick={() => post("race-gate", { enabled: !media.raceGateEnabled })}
              disabled={busy || !canControl}
              title="開啟後，只在賽事空檔播插播；比賽進行中自動暫停，空檔自動接手"
              className={`ml-auto text-[10px] px-2 py-1 rounded font-medium border transition-colors disabled:opacity-50 ${
                media.raceGateEnabled
                  ? "bg-accent/25 text-accent border-accent/50 hover:bg-accent/35"
                  : "bg-surface text-muted border-border hover:bg-card"
              }`}
            >
              🏁 賽事連動 {media.raceGateEnabled ? "ON" : "OFF"}
            </button>
          </div>

          {/* Segment list */}
          {media.segments.length > 0 && (
            <div className="flex flex-col gap-1 overflow-y-auto flex-1 min-h-0 mt-1 pt-2 border-t border-border">
              {media.segments.map((seg) => (
                <SegmentRow
                  key={seg.index}
                  seg={seg}
                  current={seg.index === media.index}
                  phase={media.phase}
                />
              ))}
            </div>
          )}
        </>
      )}

      {showEditor && <PlaylistEditor onClose={() => setShowEditor(false)} />}
    </div>
  );
}

function SegmentRow({
  seg,
  current,
  phase,
}: {
  seg: MediaPlaylistSegmentInfo;
  current: boolean;
  phase: "content" | "interstitial";
}) {
  return (
    <div
      className={`flex items-center gap-2 text-[11px] px-2 py-1 rounded ${
        current ? "bg-accent/10 border border-accent/30" : "border border-transparent"
      }`}
    >
      <span className={`w-3 ${current ? "text-accent" : "text-muted"}`}>{current ? "▶" : "·"}</span>
      <span className="font-mono text-[10px] text-muted w-6">{seg.index + 1}</span>
      <span className={`truncate flex-1 ${current ? "text-[#efeff1]" : "text-muted"}`}>
        {seg.name ?? seg.scene}
      </span>
      {seg.hasInterstitial && (
        <span
          className={`text-[9px] px-1 py-0.5 rounded border ${
            current && phase === "interstitial"
              ? "bg-accent/20 text-accent border-accent/40"
              : "bg-bg text-muted border-border"
          }`}
          title={`過場：${seg.interstitialType === "image" ? "背板" : "影片"}${
            seg.interstitialScene ? ` · ${seg.interstitialScene}` : ""
          }`}
        >
          {seg.interstitialType === "image" ? "背板" : "過場"}
        </span>
      )}
    </div>
  );
}
