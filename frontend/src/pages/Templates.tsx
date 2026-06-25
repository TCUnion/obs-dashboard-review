import { useState } from "react";
import { Check, Copy, ExternalLink } from "lucide-react";
import { PageHeader } from "../components/PageHeader";
import {
  buildTemplateUrl,
  EXTRA_LAYOUTS,
  OBS_OVERLAY_TEMPLATES,
  OVERLAY_PATH_PREFIX,
  type OverlayTemplatePreset,
} from "../overlay/templates";

interface TemplatesProps {
  onNavigate(page: "dashboard" | "control-hub" | "multiview" | "templates"): void;
}

const PREVIEW_W = 360;

// Parse "400×600" / "9:16 直式" → numeric w/h; fall back to 16:9.
function parseSize(size: string): { w: number; h: number } {
  const m = size.match(/(\d+)\s*[×x]\s*(\d+)/);
  if (m) return { w: Number(m[1]), h: Number(m[2]) };
  return { w: 1920, h: 1080 };
}

function fullUrl(path: string): string {
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  return `${origin}${path}`;
}

function PreviewFrame({ path, size }: { path: string; size: string }) {
  const { w, h } = parseSize(size);
  const scale = PREVIEW_W / w;
  const boxH = Math.min(h * scale, 260);
  return (
    <div
      className="relative w-full overflow-hidden rounded-md border border-border bg-[#050507]"
      style={{ height: boxH }}
    >
      <iframe
        title={path}
        src={`${path}${path.includes("?") ? "&" : "?"}static=1`}
        // OBS-true canvas rendered at natural size, then scaled down to fit.
        style={{
          width: w,
          height: h,
          border: 0,
          transform: `scale(${scale})`,
          transformOrigin: "top left",
          pointerEvents: "none",
        }}
        scrolling="no"
      />
    </div>
  );
}

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard blocked; ignore */
    }
  }
  return (
    <button
      onClick={copy}
      className="flex items-center gap-1.5 px-2.5 py-1.5 rounded bg-[#1f1f23] hover:bg-[#2a2a30] text-xs font-medium transition-colors"
      title="複製 OBS Browser Source URL"
    >
      {copied ? <Check size={13} className="text-green-400" /> : <Copy size={13} />}
      {copied ? "已複製" : "複製 URL"}
    </button>
  );
}

function TemplateCard({ template }: { template: OverlayTemplatePreset }) {
  const path = buildTemplateUrl(template);
  const url = fullUrl(path);
  return (
    <div className="flex flex-col gap-3 rounded-lg border border-border bg-[#18181b] p-4">
      <PreviewFrame path={path} size={template.size} />
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="text-sm font-bold truncate">{template.name}</h3>
          <p className="text-xs text-muted mt-0.5">{template.description}</p>
        </div>
        <span className="flex-shrink-0 rounded bg-accent/20 border border-accent/40 px-2 py-0.5 text-[10px] font-mono font-bold text-accent">
          {template.size}
        </span>
      </div>
      <code className="block truncate rounded bg-[#0e0e10] px-2 py-1.5 text-[11px] text-muted font-mono">
        {url}
      </code>
      <div className="flex items-center gap-2">
        <CopyButton text={url} />
        <a
          href={path}
          target="_blank"
          rel="noreferrer"
          className="flex items-center gap-1.5 px-2.5 py-1.5 rounded bg-accent hover:bg-accent-dim text-xs font-medium text-white transition-colors"
        >
          <ExternalLink size={13} />
          開啟預覽
        </a>
      </div>
    </div>
  );
}

export function Templates({ onNavigate }: TemplatesProps) {
  return (
    <div className="min-h-screen bg-bg text-[#efeff1] flex flex-col">
      <PageHeader activePage="templates" onNavigate={onNavigate} />

      <main className="flex-1 p-4 flex flex-col gap-6">
        <div>
          <p className="text-xs text-muted">
            OBS Browser Source 範本。複製 URL 貼進 OBS「瀏覽器來源」，依卡片標示設定畫布尺寸。
            資料即時來自目前綁定的賽事 / 分組（WebSocket 推播）。
          </p>
        </div>

        <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {OBS_OVERLAY_TEMPLATES.map((t) => (
            <TemplateCard key={t.id} template={t} />
          ))}
        </section>

        <section className="flex flex-col gap-2">
          <h2 className="text-xs font-bold uppercase tracking-wide text-muted">其他版型（直接用 URL）</h2>
          <div className="flex flex-wrap gap-2">
            {EXTRA_LAYOUTS.map((l) => {
              const path = `${OVERLAY_PATH_PREFIX}/${l.layout}`;
              return (
                <a
                  key={l.layout}
                  href={path}
                  target="_blank"
                  rel="noreferrer"
                  className="flex items-center gap-2 rounded-lg border border-border bg-[#18181b] px-3 py-2 text-xs hover:border-accent/50 transition-colors"
                >
                  <span className="font-medium">{l.name}</span>
                  <span className="font-mono text-[10px] text-muted">{l.size}</span>
                  <ExternalLink size={12} className="text-muted" />
                </a>
              );
            })}
          </div>
        </section>
      </main>
    </div>
  );
}
