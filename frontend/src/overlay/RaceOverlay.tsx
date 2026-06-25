import { useMemo } from "react";
import { useDashboardStore } from "../store/dashboard";
import { toLeaderboardResponse } from "./adapter";
import { isRaceFinished, themeVars } from "./shared";
import type {
  LayoutInnerProps,
  OverlayLayout,
  OverlayOptions,
  OverlayTheme,
  RaceLeaderStatus,
} from "./types";
import { BottomLayout } from "./layouts/BottomLayout";
import { FullLayout } from "./layouts/FullLayout";
import { LapPillLayout } from "./layouts/LapPillLayout";
import { MobileLayout } from "./layouts/MobileLayout";
import { PodiumLayout } from "./layouts/PodiumLayout";
import { SideLayout } from "./layouts/SideLayout";
import { SquidLayout } from "./layouts/SquidLayout";
import { StageResultsLayout } from "./layouts/StageResultsLayout";
import { TickerLayout } from "./layouts/TickerLayout";
import { ZwiftLayout } from "./layouts/ZwiftLayout";
import "./overlay.css";

const ALL_STATUSES: readonly RaceLeaderStatus[] = ["PRG", "FIN", "DNF", "DNS", "UNK"];

const DEFAULT_TOP: Record<OverlayLayout, number> = {
  side: 10,
  bottom: 3,
  full: 20,
  ticker: 10,
  zwift: 10,
  squid: 200,
  "lap-pill": 1,
  podium: 6,
  "stage-results": 10,
  mobile: 500,
};

function clamp(n: number, lo: number, hi: number, fallback: number): number {
  if (!isFinite(n) || n <= 0) return fallback;
  return Math.min(hi, Math.max(lo, n));
}

function asTheme(v: string | null): OverlayTheme {
  if (v === "light" || v === "transparent-only") return v;
  return "dark";
}

function sanitizeAccent(v: string | null): string {
  if (!v) return "#9146FF";
  const trimmed = v.startsWith("#") ? v : `#${v}`;
  return /^#[0-9a-fA-F]{3,8}$/.test(trimmed) ? trimmed : "#9146FF";
}

function parseStatuses(v: string | null): RaceLeaderStatus[] | undefined {
  if (!v) return undefined;
  const set = new Set(v.split(",").map((s) => s.trim().toUpperCase()));
  const filtered = ALL_STATUSES.filter((s) => set.has(s));
  return filtered.length > 0 ? filtered : undefined;
}

function parseCompact(v: string | null): "auto" | "on" | "off" {
  if (v === "on" || v === "off") return v;
  return "auto";
}

// Parse the overlay URL query string into render options. Layout comes from the
// path (see App.tsx); everything else is a query param per OBS_OVERLAY_SPEC §3.
export function parseOverlayOptions(layout: OverlayLayout, search: string): OverlayOptions {
  const q = new URLSearchParams(search);
  const isSquid = layout === "squid";
  const isMobile = layout === "mobile";
  const topMax = isSquid || isMobile ? 500 : 50;
  const fallbackTop = DEFAULT_TOP[layout];
  return {
    layout,
    top: clamp(Number(q.get("top") ?? fallbackTop), 1, topMax, fallbackTop),
    theme: asTheme(q.get("theme")),
    accent: sanitizeAccent(q.get("accent")),
    showLap: q.get("showLap") !== "0",
    showEta: q.get("showEta") !== "0",
    showGap: q.get("showGap") !== "0",
    tint: q.get("tint") === "auto" ? "auto" : null,
    rosterStatuses: parseStatuses(q.get("statuses")),
    rosterCompact: parseCompact(q.get("compact")),
    rosterTitle: q.get("title")?.slice(0, 60),
  };
}

/**
 * Overlay dispatcher. Pulls the live leaderboard from the WS-backed dashboard
 * store (populated by useObsWebSocket in App), maps it into the spec
 * LeaderboardResponse shape, then renders the chosen layout. No polling — the
 * backend race poller owns the data and pushes it over WebSocket.
 */
export function RaceOverlay({ layout }: { layout: OverlayLayout }) {
  const options = useMemo(
    () => parseOverlayOptions(layout, typeof window !== "undefined" ? window.location.search : ""),
    [layout],
  );

  const leaderboard = useDashboardStore((s) => s.race.leaderboard);
  const events = useDashboardStore((s) => s.race.events);
  const binding = useDashboardStore((s) => s.race.binding);
  const races = useDashboardStore((s) => s.race.races);

  const eventMeta = events.find((e) => e.eventId === binding.eventId);
  const fallbackName = eventMeta?.displayName ?? "—";
  const raceMeta = races.find((r) => r.raceId === binding.raceId);

  const data = useMemo(
    () => toLeaderboardResponse(leaderboard, fallbackName),
    [leaderboard, fallbackName],
  );

  const rootVars = themeVars(options.theme, options.accent);
  const finished = isRaceFinished(data);

  const inner: LayoutInnerProps = {
    ...options,
    raceName: raceMeta?.name,
    raceDate: raceMeta?.date,
    data,
    retryCount: 0,
    rootVars,
    finished,
  };

  switch (layout) {
    case "ticker":
      return <TickerLayout {...inner} />;
    case "bottom":
      return <BottomLayout {...inner} />;
    case "full":
      return <FullLayout {...inner} />;
    case "zwift":
      return <ZwiftLayout {...inner} />;
    case "squid":
      return <SquidLayout {...inner} />;
    case "lap-pill":
      return <LapPillLayout {...inner} />;
    case "podium":
      return <PodiumLayout {...inner} />;
    case "stage-results":
      return <StageResultsLayout {...inner} />;
    case "mobile":
      return <MobileLayout {...inner} />;
    default:
      return <SideLayout {...inner} />;
  }
}
