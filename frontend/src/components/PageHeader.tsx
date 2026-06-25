import { cn } from "../lib/cn";

type Page = "dashboard" | "control-hub" | "multiview" | "network" | "templates" | "schedule";

interface PageHeaderProps {
  activePage: Page;
  onNavigate(page: Page): void;
}

const TABS: { id: Page; label: string }[] = [
  { id: "dashboard", label: "Dashboard" },
  { id: "multiview", label: "Multiview" },
  { id: "control-hub", label: "Control Hub" },
  { id: "network", label: "流量調校" },
  { id: "templates", label: "範本" },
  { id: "schedule", label: "流程表" },
];

export function PageHeader({ activePage, onNavigate }: PageHeaderProps) {
  return (
    <header className="px-6 py-3 border-b border-border flex items-center gap-4">
      <span className="w-2.5 h-2.5 rounded-full bg-accent flex-shrink-0" />
      <h1 className="text-sm font-bold tracking-wide uppercase">OBS Dashboard</h1>
      <nav className="flex gap-1 ml-4">
        {TABS.map(({ id, label }) => (
          <button
            key={id}
            onClick={() => onNavigate(id)}
            className={cn(
              "px-3 py-1 rounded text-xs font-medium transition-colors",
              activePage === id
                ? "bg-accent text-white"
                : "text-muted hover:text-[#efeff1]"
            )}
          >
            {label}
          </button>
        ))}
      </nav>
      <a
        href="/system-overview.html"
        target="_blank"
        rel="noopener noreferrer"
        title="系統說明"
        className="ml-auto px-2.5 py-1 rounded-full text-[11px] font-medium border border-border text-muted hover:text-[#efeff1] hover:border-accent transition-colors"
      >
        說明
      </a>
    </header>
  );
}
