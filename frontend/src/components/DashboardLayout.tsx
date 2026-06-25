import { ConnectionStatus } from "./ConnectionStatus";
import { AlertBanner } from "./AlertBanner";
import { SceneSelector } from "./SceneSelector";
import { MultiCamGrid } from "./MultiCamGrid";
import { OutputControls } from "./OutputControls";
import { SourcesPanel } from "./SourcesPanel";
import { AudioMixer } from "./AudioMixer";
import { StreamMetrics } from "./StreamMetrics";
import { AiSubtitle } from "./AiSubtitle";
import { AiChat } from "./AiChat";
import { SceneDirector } from "./SceneDirector";
import { StandbyControl } from "./StandbyControl";
import { RaceResults } from "./RaceResults";
import { AthleteHistory } from "./AthleteHistory";
import { SponsorStats } from "./SponsorStats";
import { PageHeader } from "./PageHeader";

interface DashboardLayoutProps {
  onNavigate(page: "dashboard" | "control-hub" | "multiview"): void;
}

export function DashboardLayout({ onNavigate }: DashboardLayoutProps) {
  return (
    <div className="min-h-screen bg-bg text-[#efeff1] flex flex-col">
      <PageHeader activePage="dashboard" onNavigate={onNavigate} />

      <main className="flex-1 p-4 flex flex-col gap-4">
        <AlertBanner />

        <div className="grid grid-cols-12 gap-4 flex-1">
          {/* Left: Switcher */}
          <div className="col-span-3 row-span-2">
            <SceneSelector />
          </div>

          {/* Middle: Multi-cam monitor grid */}
          <div className="col-span-6 row-span-2">
            <div className="flex flex-col gap-2 p-4 rounded-xl bg-card border border-border h-full">
              <h2 className="text-xs font-semibold uppercase tracking-widest text-muted">
                Multi-cam
              </h2>
              <div className="flex-1 min-h-0 overflow-y-auto">
                <MultiCamGrid
                  enableHotkeys={false}
                  gridClass="grid-cols-2 md:grid-cols-3 lg:grid-cols-4"
                  refreshMs={1500}
                  tileWidth={320}
                />
              </div>
            </div>
          </div>

          {/* Right column: status + output controls + sources */}
          <div className="col-span-3 row-span-2 flex flex-col gap-4 min-h-0">
            <ConnectionStatus />
            <OutputControls />
            <div className="flex-1 min-h-0">
              <SourcesPanel />
            </div>
            <StreamMetrics compact />
          </div>

          {/* Audio mixer — full width */}
          <div className="col-span-12 row-span-1">
            <AudioMixer />
          </div>

          <div className="col-span-5 row-span-1">
            <AiSubtitle />
          </div>

          <div className="col-span-7 row-span-1">
            <AiChat />
          </div>

          <div className="col-span-6 row-span-1">
            <SceneDirector />
          </div>

          <div className="col-span-3 row-span-1">
            <StandbyControl />
          </div>

          <div className="col-span-3 row-span-1">
            <SponsorStats />
          </div>

          <div className="col-span-8 row-span-2">
            <RaceResults />
          </div>

          <div className="col-span-4 row-span-2 min-h-0">
            <AthleteHistory />
          </div>
        </div>
      </main>
    </div>
  );
}
