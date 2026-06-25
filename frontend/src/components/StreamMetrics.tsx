import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
} from "recharts";
import { useDashboardStore } from "../store/dashboard";

function fmt(n: number, unit: string) {
  return `${n.toFixed(1)} ${unit}`;
}

export function StreamMetrics({ compact = false }: { compact?: boolean }) {
  const stream = useDashboardStore((s) => s.stream);
  const history = useDashboardStore((s) => s.streamHistory);

  const isLive = stream?.outputActive ?? false;

  return (
    <div className="flex flex-col gap-2 p-4 rounded-xl bg-card border border-border h-full">
      {/* Header */}
      <div className="flex items-center justify-between">
        <h2 className="text-xs font-semibold uppercase tracking-widest text-muted">
          Stream
        </h2>
        {isLive ? (
          <span className="flex items-center gap-1.5 text-xs font-bold text-red-400">
            <span className="w-1.5 h-1.5 rounded-full bg-red-500 animate-pulse" />
            LIVE
          </span>
        ) : (
          <span className="text-xs text-muted">Offline</span>
        )}
      </div>

      {/* Stats row */}
      <div className="grid grid-cols-3 gap-2">
        <Stat label="Bitrate" value={stream ? fmt(stream.kbitsPerSec, "kb/s") : "—"} />
        <Stat label="Drop" value={stream ? fmt(stream.dropRate, "%") : "—"} warn={!!stream && stream.dropRate >= 2} />
        <Stat label="Duration" value={stream ? fmtDuration(Math.floor(stream.outputDuration / 1000)) : "—"} />
      </div>

      {/* Bitrate chart */}
      {!compact && history.length > 1 && (
        <div className="flex-1 min-h-0">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={history} margin={{ top: 0, right: 4, left: -28, bottom: 0 }}>
              <XAxis dataKey="time" hide />
              <YAxis
                tick={{ fontSize: 10, fill: "#ADADB8" }}
                tickFormatter={(v) => `${v}k`}
                width={40}
              />
              <Tooltip
                contentStyle={{
                  background: "#18181B",
                  border: "1px solid #2A2A2E",
                  borderRadius: 6,
                  fontSize: 11,
                  color: "#efeff1",
                }}
                formatter={(v: number) => [`${v.toFixed(0)} kb/s`, "Bitrate"]}
                labelFormatter={() => ""}
              />
              <Line
                type="monotone"
                dataKey="kbitsPerSec"
                stroke="#9146FF"
                strokeWidth={1.5}
                dot={false}
                isAnimationActive={false}
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  );
}

function Stat({ label, value, warn }: { label: string; value: string; warn?: boolean }) {
  return (
    <div className="flex flex-col gap-0.5">
      <span className="text-[10px] text-muted uppercase tracking-wider">{label}</span>
      <span className={`text-sm font-mono font-semibold ${warn ? "text-red-400" : "text-[#efeff1]"}`}>
        {value}
      </span>
    </div>
  );
}

function fmtDuration(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  return `${m}:${String(s).padStart(2, "0")}`;
}
