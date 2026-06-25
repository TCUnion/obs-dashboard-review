import { useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { Copy, Check, Trash2 } from "lucide-react";
import { cn } from "../../lib/cn";
import { StatusBadge } from "./StatusBadge";
import type { VdoMobileState } from "../../types/state";

interface MobileSourceCardProps {
  source: VdoMobileState;
  onRemove(mobileId: string): void;
}

export function MobileSourceCard({ source, onRemove }: MobileSourceCardProps) {
  return (
    <div
      className={cn(
        "flex flex-col gap-3 p-4 rounded-xl bg-card border transition-colors",
        source.status === "online" ? "border-green-500/40" : "border-border"
      )}
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-2">
        <div className="flex flex-col gap-1 min-w-0">
          <span className="text-sm font-semibold truncate">{source.label}</span>
          <StatusBadge status={source.status} />
        </div>
        <button
          onClick={() => onRemove(source.mobileId)}
          className="flex-shrink-0 p-1 rounded text-zinc-500 hover:text-red-400 hover:bg-red-400/10 transition-colors"
          title="Remove source"
        >
          <Trash2 size={14} />
        </button>
      </div>

      {/* QR code */}
      <div className="flex justify-center py-1">
        <div className="p-2 bg-white rounded-lg">
          <QRCodeSVG value={source.pushLandingUrl} size={120} />
        </div>
      </div>

      {/* URL copy buttons */}
      <div className="flex flex-col gap-1.5">
        <CopyRow label="Landing" value={source.pushLandingUrl} />
        <CopyRow label="Push URL" value={source.pushUrl} />
        <CopyRow label="View URL" value={source.viewUrl} />
      </div>

      {/* Timestamps */}
      {source.lastSeenAt && (
        <p className="text-xs text-muted">
          Last seen {formatAgo(source.lastSeenAt)}
        </p>
      )}
    </div>
  );
}

function CopyRow({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);

  function handleCopy() {
    navigator.clipboard.writeText(value).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  }

  return (
    <div className="flex items-center gap-2">
      <span className="text-xs text-muted w-16 flex-shrink-0">{label}</span>
      <span className="flex-1 text-xs text-[#efeff1] truncate font-mono">{value}</span>
      <button
        onClick={handleCopy}
        className="flex-shrink-0 p-1 rounded text-zinc-500 hover:text-accent transition-colors"
        title={`Copy ${label}`}
      >
        {copied ? <Check size={12} className="text-green-400" /> : <Copy size={12} />}
      </button>
    </div>
  );
}

function formatAgo(ts: number): string {
  const secs = Math.floor((Date.now() - ts) / 1000);
  if (secs < 60) return `${secs}s ago`;
  const mins = Math.floor(secs / 60);
  if (mins < 60) return `${mins}m ago`;
  return `${Math.floor(mins / 60)}h ago`;
}
