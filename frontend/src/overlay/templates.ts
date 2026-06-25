import type { OverlayLayout, OverlayTheme } from "./types";

export type OverlayTemplatePreset = {
  id: string;
  name: string;
  description: string;
  theme: OverlayTheme;
  layout: OverlayLayout;
  top: number;
  /** OBS Browser Source 建議尺寸 (CSS px) */
  size: string;
  /** 額外 query params (e.g. tint=auto) */
  extraParams?: Readonly<Record<string, string>>;
};

// Mirrors OBS_OVERLAY_SPEC.md §4. Data feeds from the live WS leaderboard, so
// there is no sim/event param — the overlay always shows the currently bound
// race/event the backend is streaming.
export const OBS_OVERLAY_TEMPLATES: readonly OverlayTemplatePreset[] = [
  { id: "zwift-top10", name: "Zwift · Top 10", description: "Zwift 風格透明側欄", theme: "transparent-only", layout: "zwift", top: 10, size: "400×600" },
  { id: "zwift-top20", name: "Zwift · Top 20", description: "Zwift 風格長榜", theme: "transparent-only", layout: "zwift", top: 20, size: "400×900" },
  { id: "squid-dark", name: "Squid Game · Player Status", description: "魷魚遊戲 LED 看板，全選手方塊牆", theme: "dark", layout: "squid", top: 200, size: "1920×1080" },
  { id: "lower-third-top3", name: "Lower-third · Top 3", description: "畫面下方三人榜", theme: "dark", layout: "bottom", top: 3, size: "1920×1080" },
  { id: "ticker-top10", name: "Ticker · Top 10", description: "下緣跑馬燈常駐 Top 10", theme: "dark", layout: "ticker", top: 10, size: "1920×1080" },
  { id: "lap-pill", name: "Lap Pill · Leader", description: "右上角極簡圈數 + leader bib", theme: "transparent-only", layout: "lap-pill", top: 1, size: "540×80" },
  { id: "podium-ceremony", name: "Podium · Top 6", description: "終場 P1/P2/P3 頒獎台 + P4/P5/P6", theme: "dark", layout: "podium", top: 6, size: "1920×1080" },
  { id: "stage-results", name: "Stage Results · Giro", description: "Giro 風賽段結果左側面板，含進場動畫", theme: "transparent-only", layout: "stage-results", top: 10, size: "1920×1080" },
  { id: "stage-results-tinted", name: "Stage Results · Tinted", description: "依組別 hash 自動變色", theme: "transparent-only", layout: "stage-results", top: 10, size: "1920×1080", extraParams: { tint: "auto" } },
] as const;

// Extra layouts available by URL but not headlined as presets.
export const EXTRA_LAYOUTS: readonly { layout: OverlayLayout; name: string; size: string }[] = [
  { layout: "side", name: "Side · 左欄排行", size: "1920×1080" },
  { layout: "full", name: "Full · 整頁大榜", size: "1920×1080" },
  { layout: "mobile", name: "Mobile · 觀眾手機頁", size: "9:16 直式" },
];

/** Path segment all template overlays live under (parsed in App.tsx). */
export const OVERLAY_PATH_PREFIX = "/overlay/race";

// Build the OBS Browser Source path for a preset. Layout goes in the path
// (existing path-routing convention); options ride the query string.
export function buildTemplateUrl(template: OverlayTemplatePreset): string {
  const params = new URLSearchParams();
  if (template.top) params.set("top", String(template.top));
  params.set("theme", template.theme);
  if (template.extraParams) {
    for (const [k, v] of Object.entries(template.extraParams)) params.set(k, v);
  }
  const qs = params.toString();
  return `${OVERLAY_PATH_PREFIX}/${template.layout}${qs ? `?${qs}` : ""}`;
}
