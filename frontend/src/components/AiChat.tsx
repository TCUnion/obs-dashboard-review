import { useDashboardStore } from "../store/dashboard";

export function AiChat() {
  const chat = useDashboardStore((s) => s.ai.chat);

  const status = chat?.status ?? "idle";
  const question = chat?.question ?? "";
  const answer = chat?.answer ?? "";
  const history = chat?.recentHistory ?? [];

  return (
    <div className="flex flex-col gap-3 p-4 rounded-xl bg-card border border-border h-full">
      <div className="flex items-center justify-between">
        <h2 className="text-xs font-semibold uppercase tracking-widest text-muted">
          AI Chat Assistant
        </h2>
        <StatusPill status={status} />
      </div>

      {/* Current Q&A */}
      {(question || answer) && (
        <div className="flex flex-col gap-2 p-3 rounded-lg bg-surface border border-border">
          {question && (
            <div className="flex gap-2">
              <span className="text-[10px] font-bold text-accent uppercase flex-shrink-0 pt-0.5">Q</span>
              <p className="text-xs text-[#efeff1] leading-relaxed">{question}</p>
            </div>
          )}
          {answer && (
            <div className="flex gap-2">
              <span className="text-[10px] font-bold text-green-400 uppercase flex-shrink-0 pt-0.5">A</span>
              <p className="text-xs text-[#efeff1] leading-relaxed">{answer}</p>
            </div>
          )}
        </div>
      )}

      {/* History */}
      {history.length > 0 && (
        <div className="flex flex-col gap-1.5 overflow-y-auto flex-1 min-h-0">
          <p className="text-[10px] text-muted uppercase tracking-wider">Recent</p>
          {history.slice(-5).reverse().map((item) => (
            <div key={item.observedAt} className="flex flex-col gap-0.5 text-xs opacity-70">
              <span className="text-muted truncate" title={item.question}>
                Q: {item.question}
              </span>
              <span className="text-[#efeff1] truncate" title={item.answer}>
                A: {item.answer}
              </span>
            </div>
          ))}
        </div>
      )}

      {!question && !answer && history.length === 0 && (
        <p className="text-sm text-muted italic">No questions yet…</p>
      )}
    </div>
  );
}

function StatusPill({ status }: { status: string }) {
  const map: Record<string, { label: string; cls: string }> = {
    ready:      { label: "Ready",      cls: "bg-green-900/50 text-green-400" },
    processing: { label: "Processing", cls: "bg-yellow-900/50 text-yellow-400 animate-pulse" },
    idle:       { label: "Idle",       cls: "bg-surface text-muted" },
  };
  const { label, cls } = map[status] ?? map.idle;
  return (
    <span className={`text-[10px] px-1.5 py-0.5 rounded font-medium ${cls}`}>
      {label}
    </span>
  );
}
