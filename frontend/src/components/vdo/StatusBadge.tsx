import { cn } from "../../lib/cn";
import type { VdoMobileStatus } from "../../types/state";

interface StatusBadgeProps {
  status: VdoMobileStatus;
}

const CONFIG: Record<VdoMobileStatus, { dot: string; text: string; label: string }> = {
  online: {
    dot: "bg-green-500",
    text: "text-green-400",
    label: "Online",
  },
  scanning: {
    dot: "bg-yellow-400 animate-pulse",
    text: "text-yellow-400",
    label: "Scanning",
  },
  offline: {
    dot: "bg-zinc-500",
    text: "text-zinc-500",
    label: "Offline",
  },
};

export function StatusBadge({ status }: StatusBadgeProps) {
  const { dot, text, label } = CONFIG[status];
  return (
    <span className="flex items-center gap-1.5">
      <span className={cn("w-2 h-2 rounded-full flex-shrink-0", dot)} />
      <span className={cn("text-xs font-medium", text)}>{label}</span>
    </span>
  );
}
