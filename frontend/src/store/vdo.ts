import { create } from "zustand";
import type { VdoMobileState } from "../types/state";

interface VdoStore {
  sources: Record<string, VdoMobileState>;
  setSource(source: VdoMobileState): void;
  removeSource(mobileId: string): void;
  setSources(sources: VdoMobileState[]): void;
}

export const useVdoStore = create<VdoStore>((set) => ({
  sources: {},

  setSource: (source) =>
    set((s) => ({ sources: { ...s.sources, [source.mobileId]: source } })),

  removeSource: (mobileId) =>
    set((s) => {
      const next = { ...s.sources };
      delete next[mobileId];
      return { sources: next };
    }),

  setSources: (sources) =>
    set({
      sources: Object.fromEntries(sources.map((src) => [src.mobileId, src])),
    }),
}));
