import { getCurrentWindow } from "@tauri-apps/api/window";
import type { MouseEvent } from "react";
import type { AppScreen } from "../types";
import { BrandMark } from "./BrandMark";
import {
  ContrastThemeIcon,
  FlameIcon,
  FloatingWidgetIcon,
  SettingsGearIcon,
  SnowflakeFreezeIcon,
  WindowCloseIcon,
  WindowMaximizeIcon,
  WindowMinimizeIcon,
} from "./Icons";
import { formatClock } from "../utils/format";
import { isTauriRuntime } from "../utils/runtime";

interface TitlebarProps {
  activeScreen: AppScreen;
  displayStreak: number;
  freezesRemaining: number;
  showStreakPill?: boolean;
  showFreezes?: boolean;
  floatOpen?: boolean;
  timerActive?: boolean;
  timerRunning?: boolean;
  timerDisplaySecs?: number;
  onGoToToday?: () => void;
  theme: "light" | "dark";
  nextThemeLabel?: string;
  onToggleTheme: () => void;
  onToggleFloat: () => void;
  onOpenAnalytics: () => void;
  onOpenSettings: () => void;
}

export function Titlebar({
  activeScreen,
  displayStreak,
  freezesRemaining,
  showStreakPill = true,
  showFreezes = true,
  floatOpen = false,
  timerActive = false,
  timerRunning = false,
  timerDisplaySecs = 0,
  onGoToToday,
  theme,
  nextThemeLabel,
  onToggleTheme,
  onToggleFloat,
  onOpenAnalytics,
  onOpenSettings,
}: TitlebarProps) {
  const handleStartDrag = (e: MouseEvent<HTMLDivElement>) => {
    if (e.buttons !== 1 || !isTauriRuntime()) return;
    if (e.detail === 2) {
      void getCurrentWindow().toggleMaximize().catch(() => {});
      return;
    }
    void getCurrentWindow().startDragging().catch(() => {});
  };

  const handleMinimize = () => {
    if (!isTauriRuntime()) return;
    void getCurrentWindow().minimize().catch(() => {});
  };

  const handleMaximize = () => {
    if (!isTauriRuntime()) return;
    void getCurrentWindow().toggleMaximize().catch(() => {});
  };

  const handleClose = () => {
    if (!isTauriRuntime()) return;
    void getCurrentWindow().close().catch(() => {});
  };

  const freezeText = `${freezesRemaining} freeze${freezesRemaining === 1 ? "" : "s"} available`;

  return (
    <header className="focus-topbar">
      {/* Left Brand Region — aligns with sidebar when expanded */}
      <div
        className="focus-topbar-brand"
        data-tauri-drag-region
        onMouseDown={handleStartDrag}
      >
        <div className="focus-brand-mark" aria-hidden="true">
          <BrandMark size={18} />
        </div>
        <span className="focus-brand-name">Focus</span>
      </div>

      {/* Center Drag Region */}
      <div
        className="focus-drag-region"
        data-tauri-drag-region
        onMouseDown={handleStartDrag}
      />

      {/* Right Status, Utility & Window Controls */}
      <div className="focus-topbar-actions">
        {timerActive && activeScreen !== "today" && !floatOpen && onGoToToday && (
          <button
            type="button"
            className="focus-streak-pill tabular-nums"
            data-tip="Back to the running timer"
            aria-label={`Active timer ${formatClock(timerDisplaySecs)}, return to Today`}
            onClick={onGoToToday}
          >
            <span
              className="w-1.5 h-1.5 rounded-full shrink-0"
              style={{
                backgroundColor: timerRunning ? "var(--accent)" : "var(--text-muted)",
              }}
              aria-hidden="true"
            />
            <span className="focus-timer-font text-[0.75rem]">{formatClock(timerDisplaySecs)}</span>
          </button>
        )}
        {(showStreakPill || showFreezes) && (
          <button
            type="button"
            className="focus-streak-pill"
            data-tip={
              showStreakPill && showFreezes
                ? `${displayStreak} day streak · ${freezeText}`
                : showStreakPill
                  ? `${displayStreak} day streak`
                  : `${freezeText}`
            }
            aria-label={
              showStreakPill && showFreezes
                ? `${displayStreak} day streak, ${freezeText}`
                : showStreakPill
                  ? `${displayStreak} day streak`
                  : `${freezeText}`
            }
            onClick={onOpenAnalytics}
          >
            {showStreakPill && (
              <>
                <FlameIcon
                  size={14}
                  style={{ color: displayStreak > 0 ? "var(--accent-fg)" : "var(--text-muted)" }}
                />
                <span>{displayStreak}</span>
              </>
            )}
            {showStreakPill && showFreezes && (
              <span className="opacity-40" aria-hidden="true">
                ·
              </span>
            )}
            {showFreezes && (
              <>
                <SnowflakeFreezeIcon size={14} style={{ color: "var(--text-muted)" }} />
                <span>{freezesRemaining}</span>
              </>
            )}
          </button>
        )}

        <button
          type="button"
          className="focus-topbar-icon-btn"
          data-active={floatOpen ? "true" : "false"}
          aria-pressed={floatOpen}
          data-tip="Floating widget"
          aria-label="Toggle Floating Companion Widget"
          onClick={onToggleFloat}
        >
          <FloatingWidgetIcon size={15} />
        </button>

        <button
          type="button"
          className="focus-topbar-icon-btn"
          data-tip={
            nextThemeLabel
              ? `Switch to ${nextThemeLabel}`
              : `Switch to ${theme === "dark" ? "light" : "dark"} theme`
          }
          aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} theme`}
          onClick={onToggleTheme}
        >
          <ContrastThemeIcon size={15} />
        </button>

        <button
          type="button"
          className="focus-topbar-icon-btn"
          data-active={activeScreen === "settings" ? "true" : "false"}
          aria-current={activeScreen === "settings" ? "page" : undefined}
          data-tip="Settings"
          aria-label="Settings"
          onClick={onOpenSettings}
        >
          <SettingsGearIcon size={15} />
        </button>

        <div className="focus-topbar-divider" aria-hidden="true" />

        <div className="focus-win-controls">
          <button
            type="button"
            className="focus-win-btn"
            data-tip="Minimize"
            aria-label="Minimize window"
            onClick={handleMinimize}
          >
            <WindowMinimizeIcon />
          </button>
          <button
            type="button"
            className="focus-win-btn"
            data-tip="Maximize"
            aria-label="Maximize or restore window"
            onClick={handleMaximize}
          >
            <WindowMaximizeIcon />
          </button>
          <button
            type="button"
            className="focus-win-btn close"
            data-tip="Close"
            aria-label="Close window"
            onClick={handleClose}
          >
            <WindowCloseIcon />
          </button>
        </div>
      </div>
    </header>
  );
}
