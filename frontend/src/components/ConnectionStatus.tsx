import { useDashboardStore } from "../store/dashboard";
import { cn } from "../lib/cn";

export function ConnectionStatus() {
  const wsConnected = useDashboardStore((s) => s.wsConnected);
  const wsReconnecting = useDashboardStore((s) => s.wsReconnecting);
  const conn = useDashboardStore((s) => s.connection);

  const obsConnected = conn?.connected ?? false;
  const obsReconnecting = conn?.reconnecting ?? false;

  return (
    <div className="flex flex-col gap-3 p-4 rounded-xl bg-card border border-border h-full">
      <h2 className="text-xs font-semibold uppercase tracking-widest text-muted">
        Connection
      </h2>

      {/* Dashboard WS */}
      <StatusRow
        label="Dashboard WS"
        connected={wsConnected}
        reconnecting={wsReconnecting}
      />

      {/* OBS WebSocket */}
      <StatusRow
        label="OBS WebSocket"
        connected={obsConnected}
        reconnecting={obsReconnecting}
        retryCount={conn?.retryCount}
      />

      {/* OBS version badge */}
      {conn?.obsWebSocketVersion && (
        <div className="mt-auto pt-2 border-t border-border">
          <span className="text-xs text-muted">
            obs-ws {conn.obsWebSocketVersion}
          </span>
          {conn.lastError && (
            <p className="text-xs text-red-400 mt-1 truncate" title={conn.lastError}>
              {conn.lastError}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

interface StatusRowProps {
  label: string;
  connected: boolean;
  reconnecting: boolean;
  retryCount?: number;
}

function StatusRow({ label, connected, reconnecting, retryCount }: StatusRowProps) {
  const dotColor = connected
    ? "bg-green-500"
    : reconnecting
      ? "bg-yellow-400 animate-pulse"
      : "bg-red-500";

  const statusText = connected
    ? "Connected"
    : reconnecting
      ? `Reconnecting${retryCount ? ` (${retryCount})` : ""}…`
      : "Disconnected";

  return (
    <div className="flex items-center gap-2">
      <span className={cn("w-2 h-2 rounded-full flex-shrink-0", dotColor)} />
      <span className="text-sm text-[#efeff1] flex-1 truncate">{label}</span>
      <span
        className={cn(
          "text-xs font-medium",
          connected ? "text-green-400" : reconnecting ? "text-yellow-400" : "text-red-400"
        )}
      >
        {statusText}
      </span>
    </div>
  );
}
