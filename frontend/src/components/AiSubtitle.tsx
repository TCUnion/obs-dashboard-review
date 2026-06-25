import { useDashboardStore } from "../store/dashboard";

export function AiSubtitle() {
  const subtitle = useDashboardStore((s) => s.ai.subtitle);

  const text = subtitle?.text ?? "";
  const fresh = subtitle?.isFresh ?? false;

  return (
    <div className="flex flex-col gap-2 p-4 rounded-xl bg-card border border-border h-full">
      <div className="flex items-center justify-between">
        <h2 className="text-xs font-semibold uppercase tracking-widest text-muted">
          AI Subtitles
        </h2>
        <span
          className={`text-[10px] px-1.5 py-0.5 rounded font-medium ${
            fresh ? "bg-green-900/50 text-green-400" : "bg-surface text-muted"
          }`}
        >
          {fresh ? "Live" : "Idle"}
        </span>
      </div>

      <div className="flex-1 flex items-center justify-center">
        {text ? (
          <p className="text-sm text-[#efeff1] text-center leading-relaxed">
            {text}
          </p>
        ) : (
          <p className="text-sm text-muted italic text-center">
            Waiting for speech…
          </p>
        )}
      </div>
    </div>
  );
}
