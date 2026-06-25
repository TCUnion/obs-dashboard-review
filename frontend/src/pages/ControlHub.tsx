import { useEffect, useRef, useState } from "react";
import { Plus } from "lucide-react";
import { useVdoStore } from "../store/vdo";
import { MobileSourceCard } from "../components/vdo/MobileSourceCard";
import { AddStreamModal } from "../components/vdo/AddStreamModal";
import { PageHeader } from "../components/PageHeader";
import type { VdoMobileState } from "../types/state";

interface ControlHubProps {
  onNavigate(page: "dashboard" | "control-hub" | "multiview"): void;
}

export function ControlHub({ onNavigate }: ControlHubProps) {
  const sources = useVdoStore((s) => s.sources);
  const setSources = useVdoStore((s) => s.setSources);
  const removeSource = useVdoStore((s) => s.removeSource);

  const [showModal, setShowModal] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const mounted = useRef(true);

  async function loadSources() {
    try {
      const res = await fetch("/api/vdo/sources");
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as { sources: VdoMobileState[] };
      if (!mounted.current) return; // component gone before fetch resolved
      setSources(data.sources);
      setFetchError(null);
    } catch (err) {
      if (!mounted.current) return;
      setFetchError(err instanceof Error ? err.message : "Failed to load sources");
    }
  }

  useEffect(() => {
    mounted.current = true;
    void loadSources();
    return () => {
      mounted.current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleRemove(mobileId: string) {
    try {
      const res = await fetch(`/api/vdo/sources/${mobileId}`, { method: "DELETE" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      removeSource(mobileId);
    } catch {
      // silently ignore; WS will eventually sync state
    }
  }

  const sourceList = Object.values(sources).sort((a, b) => a.createdAt - b.createdAt);
  const onlineCount = sourceList.filter((s) => s.status === "online").length;

  return (
    <div className="min-h-screen bg-bg text-[#efeff1] flex flex-col">
      <PageHeader activePage="control-hub" onNavigate={onNavigate} />

      <main className="flex-1 p-4 flex flex-col gap-4">
        {fetchError && (
          <div className="rounded-lg border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-red-400">
            {fetchError}
          </div>
        )}

        <div className="flex items-center justify-between">
          <p className="text-xs text-muted">
            {onlineCount}/{sourceList.length} online
          </p>
          <button
            onClick={() => setShowModal(true)}
            className="flex items-center gap-2 px-3 py-2 rounded-lg bg-accent hover:bg-accent-dim text-sm font-medium text-white transition-colors"
          >
            <Plus size={14} />
            Add Source
          </button>
        </div>

        {sourceList.length === 0 ? (
          <div className="flex-1 flex items-center justify-center text-sm text-muted">
            No mobile sources yet — add one to get started.
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
            {sourceList.map((source) => (
              <MobileSourceCard
                key={source.mobileId}
                source={source}
                onRemove={handleRemove}
              />
            ))}
          </div>
        )}
      </main>

      {showModal && (
        <AddStreamModal
          onClose={() => setShowModal(false)}
          onCreated={loadSources}
        />
      )}
    </div>
  );
}
