import type { AppScreen, RoadmapSummary } from "../types";
import { resolveSwatchColor } from "../utils/builtinThemes";
import { APP_DISPLAY_VERSION } from "../version";
import { NavIcon, SearchIcon, SidebarToggleIcon } from "./Icons";

const PRIMARY_NAV: { id: AppScreen; label: string }[] = [
  { id: "today", label: "Today" },
  { id: "roadmaps", label: "Roadmaps" },
  { id: "timetable", label: "Timetable" },
  { id: "analytics", label: "Analytics" },
  { id: "logs", label: "Logs" },
];

interface SidebarProps {
  activeScreen: AppScreen;
  onSelectScreen: (screen: AppScreen) => void;
  onOpenCommandPalette: () => void;
  onCollapse?: () => void;
  pinnedRoadmaps: RoadmapSummary[];
  dashboardMetric: "topics" | "milestones";
  navCounts: {
    today: number;
    roadmaps: number;
    logs: number;
  };
  onOpenRoadmap: (roadmapId: string) => void;
}

export function Sidebar({
  activeScreen,
  onSelectScreen,
  onOpenCommandPalette,
  onCollapse,
  pinnedRoadmaps,
  dashboardMetric,
  navCounts,
  onOpenRoadmap,
}: SidebarProps) {
  const isMac = typeof navigator !== "undefined" && /mac/i.test(navigator.userAgent);

  return (
    <nav className="focus-sidebar" aria-label="Primary">
      <div className="focus-sidebar-top-row">
        <button
          type="button"
          className="focus-search-trigger flex-1 min-w-0"
          onClick={onOpenCommandPalette}
        >
          <span className="inline-flex items-center gap-2">
            <SearchIcon className="w-3.5 h-3.5 shrink-0" />
            <span>Search</span>
          </span>
          <span className="focus-kbd-group" aria-hidden="true">
            <kbd className="focus-kbd">{isMac ? "Cmd" : "Ctrl"}</kbd>
            <kbd className="focus-kbd">K</kbd>
          </span>
        </button>
        {onCollapse && (
          <button
            type="button"
            className="focus-sidebar-toggle-btn shrink-0"
            data-tip="Collapse sidebar ([)"
            aria-label="Collapse sidebar"
            onClick={onCollapse}
          >
            <SidebarToggleIcon direction="collapse" />
          </button>
        )}
      </div>

      <div className="focus-sidebar-nav-group space-y-0.5">
        {PRIMARY_NAV.map((item) => {
          const badge =
            item.id === "today"
              ? navCounts.today
              : item.id === "roadmaps"
                ? navCounts.roadmaps
                : item.id === "logs"
                  ? navCounts.logs
                  : null;
          return (
            <button
              key={item.id}
              type="button"
              className="focus-nav-link"
              aria-label={`${item.label}${badge !== null ? ` (${badge})` : ""}`}
              aria-current={activeScreen === item.id ? "page" : undefined}
              onClick={() => onSelectScreen(item.id)}
            >
              <span className="focus-nav-left">
                <NavIcon id={item.id} />
                <span>{item.label}</span>
              </span>
              {badge !== null && <span className="focus-nav-badge">{badge}</span>}
            </button>
          );
        })}
      </div>

      <div className="focus-pin-scroll">
        <div className="section-lbl px-2.5 mb-1.5">Pinned</div>
        {pinnedRoadmaps.length === 0 ? (
          <p className="px-2.5 py-2 text-[0.8125rem] text-[var(--sidebar-muted)]">None yet</p>
        ) : (
          <ul>
            {pinnedRoadmaps.map((rm) => {
              const done =
                dashboardMetric === "milestones"
                  ? rm.completedMilestones
                  : rm.completedTopics;
              const total =
                dashboardMetric === "milestones"
                  ? rm.totalMilestones
                  : rm.totalTopics;
              return (
                <li key={rm.id}>
                  <button
                    type="button"
                    className="focus-pin-link"
                    onClick={() => onOpenRoadmap(rm.id)}
                  >
                    <span
                      className="focus-swatch-dot"
                      style={{ backgroundColor: resolveSwatchColor(rm.color) }}
                      aria-hidden="true"
                    />
                    <span className="focus-pin-name">{rm.name}</span>
                    <span className="focus-pin-count tabular">
                      {done}/{total}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <div className="focus-sidebar-footer">
        <div className="flex items-center justify-between px-2.5 py-1 text-[0.75rem] text-[var(--sidebar-muted)]">
          <span>Saved on this device</span>
          <span className="tabular">{APP_DISPLAY_VERSION}</span>
        </div>
      </div>
    </nav>
  );
}
