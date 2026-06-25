import { useState } from "react";
import { useObsWebSocket } from "./hooks/useObsWebSocket";
import { DashboardLayout } from "./components/DashboardLayout";
import { ControlHub } from "./pages/ControlHub";
import { Multiview } from "./pages/Multiview";
import { Templates } from "./pages/Templates";
import { Schedule } from "./pages/Schedule";
import { Network } from "./pages/Network";
import { OverlayLeaderboard } from "./pages/OverlayLeaderboard";
import { OverlayStatus } from "./pages/OverlayStatus";
import { OverlayTicker } from "./pages/OverlayTicker";
import { RaceOverlay } from "./overlay/RaceOverlay";
import { DirectorOverlay } from "./overlay/DirectorOverlay";
import { AthleteOverlay } from "./overlay/AthleteOverlay";
import type { OverlayLayout } from "./overlay/types";

type Page = "dashboard" | "control-hub" | "multiview" | "network" | "templates" | "schedule";

const VALID_LAYOUTS: readonly OverlayLayout[] = [
  "side",
  "bottom",
  "full",
  "ticker",
  "zwift",
  "squid",
  "lap-pill",
  "podium",
  "stage-results",
  "mobile",
];

const path = typeof window !== "undefined" ? window.location.pathname : "";

// TCU template overlays: /overlay/race/<layout> — see overlay/templates.ts.
const raceLayoutSeg = path.startsWith("/overlay/race/")
  ? decodeURIComponent(path.slice("/overlay/race/".length).split("/")[0])
  : null;
const raceOverlayLayout: OverlayLayout | null =
  raceLayoutSeg && (VALID_LAYOUTS as readonly string[]).includes(raceLayoutSeg)
    ? (raceLayoutSeg as OverlayLayout)
    : null;

const overlayPage: "leaderboard" | "status" | "ticker" | null = path.startsWith("/overlay/leaderboard")
  ? "leaderboard"
  : path.startsWith("/overlay/status")
    ? "status"
    : path.startsWith("/overlay/ticker")
      ? "ticker"
      : null;

export default function App() {
  useObsWebSocket();
  const [page, setPage] = useState<Page>("dashboard");

  if (raceOverlayLayout) return <RaceOverlay layout={raceOverlayLayout} />;
  if (path.startsWith("/overlay/director")) return <DirectorOverlay />;
  if (path.startsWith("/overlay/athlete")) return <AthleteOverlay />;
  if (overlayPage === "leaderboard") return <OverlayLeaderboard />;
  if (overlayPage === "status") return <OverlayStatus />;
  if (overlayPage === "ticker") return <OverlayTicker />;

  if (page === "multiview") return <Multiview onNavigate={setPage} />;
  if (page === "control-hub") return <ControlHub onNavigate={setPage} />;
  if (page === "templates") return <Templates onNavigate={setPage} />;
  if (page === "schedule") return <Schedule onNavigate={setPage} />;
  if (page === "network") return <Network onNavigate={setPage} />;
  return <DashboardLayout onNavigate={setPage} />;
}
