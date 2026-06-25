import { useState } from "react";
import { X } from "lucide-react";

interface AddStreamModalProps {
  onClose(): void;
  onCreated(): void;
}

export function AddStreamModal({ onClose, onCreated }: AddStreamModalProps) {
  const [label, setLabel] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = label.trim();
    if (!trimmed) return;

    setLoading(true);
    setError(null);

    try {
      const res = await fetch("/api/vdo/sources", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ label: trimmed }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(body?.error ?? `HTTP ${res.status}`);
      }
      onCreated();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unknown error");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60"
      onClick={onClose}
    >
      <div
        className="w-full max-w-sm mx-4 bg-card border border-border rounded-xl p-5 flex flex-col gap-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold">Add Mobile Source</h2>
          <button
            onClick={onClose}
            className="p-1 rounded text-zinc-500 hover:text-[#efeff1] transition-colors"
          >
            <X size={16} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col gap-3">
          <div className="flex flex-col gap-1.5">
            <label htmlFor="stream-label" className="text-xs text-muted">
              Label
            </label>
            <input
              id="stream-label"
              type="text"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="e.g. iPhone 1"
              maxLength={64}
              autoFocus
              className="w-full bg-surface border border-border rounded-lg px-3 py-2 text-sm text-[#efeff1] placeholder:text-zinc-600 focus:outline-none focus:border-accent transition-colors"
            />
          </div>

          {error && <p className="text-xs text-red-400">{error}</p>}

          <button
            type="submit"
            disabled={loading || !label.trim()}
            className="w-full py-2 rounded-lg bg-accent hover:bg-accent-dim disabled:opacity-40 disabled:cursor-not-allowed text-sm font-medium text-white transition-colors"
          >
            {loading ? "Creating…" : "Create"}
          </button>
        </form>
      </div>
    </div>
  );
}
