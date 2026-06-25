import { useDashboardStore } from "../store/dashboard";
import { cn } from "../lib/cn";

export function AlertBanner() {
  const alerts = useDashboardStore((s) => s.alerts);
  const active = Object.values(alerts).filter((a) => a.active);

  if (active.length === 0) return null;

  return (
    <div className="flex flex-col gap-1">
      {active.map((alert) => (
        <div
          key={alert.code}
          className={cn(
            "flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium",
            alert.level === "error"
              ? "bg-red-900/60 border border-red-500 text-red-300"
              : "bg-yellow-900/60 border border-yellow-500 text-yellow-300"
          )}
        >
          <span className="w-2 h-2 rounded-full flex-shrink-0 bg-current animate-pulse" />
          <span className="flex-1">{alert.message}</span>
          <span className="text-xs opacity-60 uppercase tracking-wider">
            {alert.level}
          </span>
        </div>
      ))}
    </div>
  );
}
