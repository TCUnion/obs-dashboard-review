// Spec-shaped overlay data contract (from OBS_OVERLAY_SPEC.md §2).
// The TCU layouts were written against THIS shape; `adapter.ts` maps this
// project's WS-store RaceLeaderboardState into it so the layouts drop in
// unchanged.

export type RaceLeaderStatus = "FIN" | "PRG" | "DNS" | "DNF" | "UNK";

export type RaceLeaderRow = {
  rank: number | null;
  raceNo: string;
  name: string;
  team: string | null;
  category: string | null;
  gender: string | null;
  lap: number | null;
  splitId: number | null;
  splitName: string | null;
  raceTime: string | null;
  raceTimeSec: number | null;
  tod: string | null;
  todSec: number | null;
  gapBehindLeader: string | null;
  timeBehindLeaderSec: number | null;
  etaNext: string | null;
  status: RaceLeaderStatus;
};

export type LeaderboardResponse = {
  rows: RaceLeaderRow[];
  totalLaps: number;
  leaderLap: number | null;
  fetchedAt: string;
  eventName: string;
};

export type OverlayTheme = "dark" | "light" | "transparent-only";

export type OverlayLayout =
  | "side"
  | "bottom"
  | "full"
  | "ticker"
  | "zwift"
  | "squid"
  | "lap-pill"
  | "podium"
  | "stage-results"
  | "mobile";

// Render-time options parsed from the overlay URL query string.
export type OverlayOptions = {
  layout: OverlayLayout;
  top: number;
  theme: OverlayTheme;
  accent: string;
  showLap: boolean;
  showEta: boolean;
  showGap: boolean;
  tint: "auto" | null;
  rosterStatuses?: ReadonlyArray<RaceLeaderStatus>;
  rosterCompact?: "auto" | "on" | "off";
  rosterTitle?: string;
  raceName?: string;
  raceDate?: string;
};

// Everything a layout component receives.
export type LayoutInnerProps = OverlayOptions & {
  data: LeaderboardResponse;
  retryCount: number;
  rootVars: React.CSSProperties;
  finished: boolean;
};
