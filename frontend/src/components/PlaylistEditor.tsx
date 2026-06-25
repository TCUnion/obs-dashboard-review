import { useEffect, useState } from "react";
import { X, Plus, Trash2, ChevronUp, ChevronDown, AlertTriangle } from "lucide-react";

interface ObsSource {
  name: string;
  kind: string;
  looping: boolean;
  scenes: string[];
}
interface ObsSources {
  scenes: string[];
  sources: ObsSource[];
}

type InterType = "none" | "video" | "image";
interface EditSegment {
  name: string;
  scene: string;
  source: string;
  interType: InterType;
  interScene: string;
  interSource: string;
  holdMs: number;
}

interface RawSegment {
  name?: string;
  scene: string;
  source: string;
  interstitial?:
    | { type: "video"; scene: string; source: string }
    | { type: "image"; scene: string; holdMs: number };
}

const blankSegment = (): EditSegment => ({
  name: "",
  scene: "",
  source: "",
  interType: "none",
  interScene: "",
  interSource: "",
  holdMs: 5000,
});

function toEdit(s: RawSegment): EditSegment {
  const e = blankSegment();
  e.name = s.name ?? "";
  e.scene = s.scene;
  e.source = s.source;
  if (s.interstitial?.type === "video") {
    e.interType = "video";
    e.interScene = s.interstitial.scene;
    e.interSource = s.interstitial.source;
  } else if (s.interstitial?.type === "image") {
    e.interType = "image";
    e.interScene = s.interstitial.scene;
    e.holdMs = s.interstitial.holdMs;
  }
  return e;
}

function toRaw(e: EditSegment): RawSegment {
  const seg: RawSegment = { scene: e.scene.trim(), source: e.source.trim() };
  if (e.name.trim()) seg.name = e.name.trim();
  if (e.interType === "video") {
    seg.interstitial = { type: "video", scene: e.interScene.trim(), source: e.interSource.trim() };
  } else if (e.interType === "image") {
    seg.interstitial = { type: "image", scene: e.interScene.trim(), holdMs: e.holdMs };
  }
  return seg;
}

export function PlaylistEditor({ onClose }: { onClose(): void }) {
  const [loop, setLoop] = useState(true);
  const [segments, setSegments] = useState<EditSegment[]>([blankSegment()]);
  const [obs, setObs] = useState<ObsSources | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      fetch("/api/media-playlist/config").then((r) => r.json()),
      fetch("/api/media-playlist/obs-sources")
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null),
    ])
      .then(([cfg, src]: [{ config: { loop: boolean; segments: RawSegment[] } | null }, ObsSources | null]) => {
        if (cancelled) return;
        if (cfg.config) {
          setLoop(cfg.config.loop);
          setSegments(cfg.config.segments.length ? cfg.config.segments.map(toEdit) : [blankSegment()]);
        }
        setObs(src);
      })
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, []);

  function patch(i: number, p: Partial<EditSegment>) {
    setSegments((segs) => segs.map((s, idx) => (idx === i ? { ...s, ...p } : s)));
  }
  function remove(i: number) {
    setSegments((segs) => segs.filter((_, idx) => idx !== i));
  }
  function move(i: number, dir: -1 | 1) {
    setSegments((segs) => {
      const j = i + dir;
      if (j < 0 || j >= segs.length) return segs;
      const next = [...segs];
      [next[i], next[j]] = [next[j], next[i]];
      return next;
    });
  }

  const invalid =
    segments.length === 0 ||
    segments.some(
      (s) =>
        !s.scene.trim() ||
        !s.source.trim() ||
        (s.interType === "video" && (!s.interScene.trim() || !s.interSource.trim())) ||
        (s.interType === "image" && (!s.interScene.trim() || s.holdMs <= 0))
    );

  async function save() {
    setSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/media-playlist/config", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ loop, segments: segments.map(toRaw) }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(body?.error ?? `HTTP ${res.status}`);
      }
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "儲存失敗");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60" onClick={onClose}>
      <div
        className="w-full max-w-2xl mx-4 max-h-[88vh] bg-card border border-border rounded-xl flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-3 border-b border-border">
          <h2 className="text-sm font-semibold">編輯媒體輪播</h2>
          <div className="flex items-center gap-3">
            <label className="flex items-center gap-1.5 text-xs text-muted cursor-pointer">
              <input type="checkbox" checked={loop} onChange={(e) => setLoop(e.target.checked)} />
              循環播放
            </label>
            <button onClick={onClose} className="p-1 rounded text-zinc-500 hover:text-[#efeff1]">
              <X size={16} />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-4 flex flex-col gap-3">
          {loading ? (
            <p className="text-sm text-muted">載入中…</p>
          ) : (
            <>
              {!obs && (
                <p className="text-[11px] text-amber-300 flex items-center gap-1.5">
                  <AlertTriangle size={12} /> OBS 未連線 — 無法載入場景/來源清單，可手動輸入名稱
                </p>
              )}
              {segments.map((seg, i) => (
                <SegmentCard
                  key={i}
                  i={i}
                  seg={seg}
                  obs={obs}
                  count={segments.length}
                  onPatch={(p) => patch(i, p)}
                  onRemove={() => remove(i)}
                  onMove={(d) => move(i, d)}
                />
              ))}
              <button
                onClick={() => setSegments((s) => [...s, blankSegment()])}
                className="flex items-center justify-center gap-1.5 text-xs py-2 rounded-lg border border-dashed border-border text-muted hover:text-[#efeff1] hover:border-accent"
              >
                <Plus size={13} /> 新增片段
              </button>
            </>
          )}
        </div>

        <div className="flex items-center justify-between gap-3 px-5 py-3 border-t border-border">
          {error ? <p className="text-xs text-red-400 truncate">⚠ {error}</p> : <span />}
          <div className="flex items-center gap-2 shrink-0">
            <button onClick={onClose} className="text-xs px-3 py-1.5 rounded bg-surface text-muted hover:bg-bg border border-border">
              取消
            </button>
            <button
              onClick={save}
              disabled={saving || invalid}
              className="text-xs px-4 py-1.5 rounded bg-accent hover:bg-accent-dim text-white font-medium disabled:opacity-40"
            >
              {saving ? "儲存中…" : "儲存並套用"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function SegmentCard({
  i,
  seg,
  obs,
  count,
  onPatch,
  onRemove,
  onMove,
}: {
  i: number;
  seg: EditSegment;
  obs: ObsSources | null;
  count: number;
  onPatch(p: Partial<EditSegment>): void;
  onRemove(): void;
  onMove(d: -1 | 1): void;
}) {
  const sceneOpts = obs?.scenes ?? [];
  const mediaOpts = obs?.sources ?? [];
  const looping = (name: string) => mediaOpts.find((s) => s.name === name)?.looping;

  return (
    <div className="flex flex-col gap-2 p-3 rounded-lg bg-surface border border-border">
      <div className="flex items-center gap-2">
        <span className="text-[10px] font-mono text-muted">#{i + 1}</span>
        <input
          value={seg.name}
          onChange={(e) => onPatch({ name: e.target.value })}
          placeholder="片段名稱（選填）"
          className="flex-1 bg-bg border border-border rounded px-2 py-1 text-xs text-[#efeff1] placeholder:text-zinc-600 focus:outline-none focus:border-accent"
        />
        <button onClick={() => onMove(-1)} disabled={i === 0} className="p-1 text-muted hover:text-[#efeff1] disabled:opacity-30">
          <ChevronUp size={14} />
        </button>
        <button onClick={() => onMove(1)} disabled={i === count - 1} className="p-1 text-muted hover:text-[#efeff1] disabled:opacity-30">
          <ChevronDown size={14} />
        </button>
        <button onClick={onRemove} disabled={count === 1} className="p-1 text-red-400/70 hover:text-red-400 disabled:opacity-30">
          <Trash2 size={14} />
        </button>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <Field label="正片場景">
          <SceneSelect value={seg.scene} opts={sceneOpts} onChange={(v) => onPatch({ scene: v })} />
        </Field>
        <Field label="正片來源" warn={looping(seg.source)}>
          <SourceSelect value={seg.source} opts={mediaOpts} onChange={(v) => onPatch({ source: v })} />
        </Field>
      </div>

      <div className="flex items-center gap-2">
        <span className="text-[10px] text-muted uppercase tracking-wider w-12">過場</span>
        <select
          value={seg.interType}
          onChange={(e) => onPatch({ interType: e.target.value as InterType })}
          className="text-xs bg-bg border border-border rounded px-2 py-1 text-[#efeff1] focus:outline-none focus:border-accent"
        >
          <option value="none">無</option>
          <option value="video">影片</option>
          <option value="image">背板停留</option>
        </select>
        {seg.interType === "video" && (
          <>
            <SceneSelect value={seg.interScene} opts={sceneOpts} onChange={(v) => onPatch({ interScene: v })} compact />
            <SourceSelect value={seg.interSource} opts={mediaOpts} onChange={(v) => onPatch({ interSource: v })} compact />
            {looping(seg.interSource) && <LoopWarn />}
          </>
        )}
        {seg.interType === "image" && (
          <>
            <SceneSelect value={seg.interScene} opts={sceneOpts} onChange={(v) => onPatch({ interScene: v })} compact />
            <input
              type="number"
              min={100}
              step={500}
              value={seg.holdMs}
              onChange={(e) => onPatch({ holdMs: Number(e.target.value) })}
              className="w-20 text-xs bg-bg border border-border rounded px-2 py-1 text-[#efeff1] focus:outline-none focus:border-accent"
            />
            <span className="text-[10px] text-muted">ms</span>
          </>
        )}
      </div>
    </div>
  );
}

function Field({ label, warn, children }: { label: string; warn?: boolean; children: React.ReactNode }) {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-[10px] text-muted uppercase tracking-wider flex items-center gap-1">
        {label} {warn && <LoopWarn />}
      </span>
      {children}
    </label>
  );
}

function LoopWarn() {
  return (
    <span title="此來源 loop 開著 → 不會發出播放結束事件，會卡住序列。請在 OBS 關掉 loop。" className="text-amber-400">
      <AlertTriangle size={11} />
    </span>
  );
}

const selCls =
  "bg-bg border border-border rounded px-2 py-1 text-xs text-[#efeff1] focus:outline-none focus:border-accent";

function SceneSelect({ value, opts, onChange, compact }: { value: string; opts: string[]; onChange(v: string): void; compact?: boolean }) {
  const list = value && !opts.includes(value) ? [value, ...opts] : opts;
  if (opts.length === 0)
    return (
      <input value={value} onChange={(e) => onChange(e.target.value)} placeholder="場景名" className={`${selCls} ${compact ? "w-28" : "w-full"}`} />
    );
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)} className={`${selCls} ${compact ? "w-28" : "w-full"}`}>
      <option value="">— 選場景 —</option>
      {list.map((s) => (
        <option key={s} value={s}>{s}</option>
      ))}
    </select>
  );
}

function SourceSelect({ value, opts, onChange, compact }: { value: string; opts: ObsSource[]; onChange(v: string): void; compact?: boolean }) {
  const names = opts.map((o) => o.name);
  const list = value && !names.includes(value) ? [value, ...names] : names;
  if (opts.length === 0)
    return (
      <input value={value} onChange={(e) => onChange(e.target.value)} placeholder="來源名" className={`${selCls} ${compact ? "w-28" : "w-full"}`} />
    );
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)} className={`${selCls} ${compact ? "w-28" : "w-full"}`}>
      <option value="">— 選來源 —</option>
      {list.map((n) => {
        const o = opts.find((x) => x.name === n);
        return (
          <option key={n} value={n}>
            {o?.looping ? "⚠ " : ""}{n}
          </option>
        );
      })}
    </select>
  );
}
