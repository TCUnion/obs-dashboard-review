import { useEffect, useState } from "react";
import { useDashboardStore } from "../store/dashboard";
import { cn } from "../lib/cn";
import type { SceneItem } from "../types/state";

export function SourcesPanel() {
  const current = useDashboardStore((s) => s.scenes.current);
  const sceneName = current?.sceneName ?? null;
  const [items, setItems] = useState<SceneItem[]>([]);
  const [loading, setLoading] = useState(false);

  // Refetch item list whenever the program scene changes.
  useEffect(() => {
    if (!sceneName) {
      setItems([]);
      return;
    }
    let alive = true;
    setLoading(true);
    fetch(`/api/scenes/${encodeURIComponent(sceneName)}/items`)
      .then((r) => (r.ok ? r.json() : { items: [] }))
      .then((body: { items?: SceneItem[] }) => {
        if (alive) setItems(body.items ?? []);
      })
      .catch(() => alive && setItems([]))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [sceneName]);

  async function toggle(item: SceneItem) {
    if (!sceneName) return;
    const next = !item.enabled;
    // optimistic
    setItems((prev) =>
      prev.map((it) => (it.sceneItemId === item.sceneItemId ? { ...it, enabled: next } : it))
    );
    try {
      const res = await fetch(
        `/api/scenes/${encodeURIComponent(sceneName)}/items/${item.sceneItemId}/enabled`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ enabled: next }),
        }
      );
      if (!res.ok) throw new Error(String(res.status));
    } catch {
      // revert on failure
      setItems((prev) =>
        prev.map((it) => (it.sceneItemId === item.sceneItemId ? { ...it, enabled: item.enabled } : it))
      );
    }
  }

  return (
    <div className="flex flex-col gap-2 p-4 rounded-xl bg-card border border-border h-full">
      <div className="flex items-center justify-between">
        <h2 className="text-xs font-semibold uppercase tracking-widest text-muted">Sources</h2>
        {sceneName && (
          <span className="text-[10px] text-muted truncate max-w-[50%]" title={sceneName}>
            {sceneName}
          </span>
        )}
      </div>

      {!sceneName ? (
        <p className="text-sm text-muted italic">No active scene</p>
      ) : loading && items.length === 0 ? (
        <p className="text-sm text-muted italic">Loading…</p>
      ) : items.length === 0 ? (
        <p className="text-sm text-muted italic">No sources in this scene</p>
      ) : (
        <ul className="flex flex-col gap-0.5 overflow-y-auto">
          {items.map((item) => (
            <li key={item.sceneItemId}>
              <button
                type="button"
                onClick={() => toggle(item)}
                className={cn(
                  "w-full flex items-center gap-2 px-2 py-1 rounded-md text-sm text-left transition-colors",
                  item.enabled
                    ? "text-[#efeff1] hover:bg-surface"
                    : "text-muted/60 hover:bg-surface"
                )}
              >
                <span
                  className={cn(
                    "w-3.5 h-3.5 rounded-sm border flex items-center justify-center flex-shrink-0 text-[9px]",
                    item.enabled ? "bg-accent border-accent text-white" : "border-border"
                  )}
                >
                  {item.enabled ? "✓" : ""}
                </span>
                <span className="truncate flex-1">{item.sourceName}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
