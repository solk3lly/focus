import { useId } from "react";
import type { DesktopPrefs, SettingsRecord, TimerMode } from "../../types";
import { TIMER_MODES } from "../../utils/sessions";

interface FocusTabProps {
  settings: SettingsRecord | null;
  desktopPrefs: DesktopPrefs | null;
  busyDesktop: boolean;
  defaultTimerStyle: TimerMode;
  onDefaultTimerStyleChange: (value: TimerMode) => void;
  timerIncrementMins: string;
  onTimerIncrementMinsChange: (value: string) => void;
  focusDurationMins: string;
  onFocusDurationMinsChange: (value: string) => void;
  breakDurationMins: string;
  onBreakDurationMinsChange: (value: string) => void;
  autoStartPomodoro: boolean;
  onAutoStartPomodoroChange: (value: boolean) => void;
  strictFocus: boolean;
  onStrictFocusChange: (value: boolean) => void;
  onUpdateDesktopPref: (patch: Partial<DesktopPrefs>) => Promise<void>;
}

export function FocusTab({
  settings,
  desktopPrefs,
  busyDesktop,
  defaultTimerStyle,
  onDefaultTimerStyleChange,
  timerIncrementMins,
  onTimerIncrementMinsChange,
  focusDurationMins,
  onFocusDurationMinsChange,
  breakDurationMins,
  onBreakDurationMinsChange,
  autoStartPomodoro,
  onAutoStartPomodoroChange,
  strictFocus,
  onStrictFocusChange,
  onUpdateDesktopPref,
}: FocusTabProps) {
  const styleId = useId();
  const focusId = useId();
  const breakId = useId();
  const incId = useId();

  return (
    <div className="focus-settings-form">
      <div className="focus-settings-grid">
        {/* LEFT COLUMN: TIMER DEFAULTS */}
        <section className="min-w-0" aria-label="Timer defaults">
          <h2 className="focus-settings-heading">Timer defaults</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label htmlFor={styleId} className="block section-lbl mb-1">
                Default timer style
              </label>
              <select
                id={styleId}
                className="focus-input"
                value={defaultTimerStyle}
                onChange={(e) => onDefaultTimerStyleChange(e.target.value as TimerMode)}
              >
                {TIMER_MODES.map((mode) => (
                  <option key={mode.id} value={mode.id}>
                    {mode.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor={incId} className="block section-lbl mb-1">
                Minutes per “+” press
              </label>
              <input
                autoComplete="off"
                id={incId}
                type="text"
                inputMode="numeric"
                required
                className="focus-input tabular-nums"
                value={timerIncrementMins}
                onChange={(e) => onTimerIncrementMinsChange(e.target.value.replace(/\D+/g, ""))}
                onBlur={() => {
                  if (!timerIncrementMins.trim() && settings) {
                    onTimerIncrementMinsChange(String(settings.timerIncrementMins));
                  }
                }}
              />
            </div>

            <div>
              <label htmlFor={focusId} className="block section-lbl mb-1">
                Focus duration (minutes)
              </label>
              <input
                autoComplete="off"
                id={focusId}
                type="text"
                inputMode="numeric"
                required
                className="focus-input tabular-nums"
                value={focusDurationMins}
                onChange={(e) => onFocusDurationMinsChange(e.target.value.replace(/\D+/g, ""))}
                onBlur={() => {
                  if (!focusDurationMins.trim() && settings) {
                    onFocusDurationMinsChange(String(settings.focusDurationMins));
                  }
                }}
              />
            </div>

            <div>
              <label htmlFor={breakId} className="block section-lbl mb-1">
                Pomodoro break (minutes)
              </label>
              <input
                autoComplete="off"
                id={breakId}
                type="text"
                inputMode="numeric"
                required
                className="focus-input tabular-nums"
                value={breakDurationMins}
                onChange={(e) => onBreakDurationMinsChange(e.target.value.replace(/\D+/g, ""))}
                onBlur={() => {
                  if (!breakDurationMins.trim() && settings) {
                    onBreakDurationMinsChange(String(settings.breakDurationMins));
                  }
                }}
              />
            </div>
          </div>

          <div className="mt-3 flex flex-col gap-0.5">
            <label className="flex items-center gap-2 cursor-pointer min-h-[40px]">
              <span className="focus-chk">
                <input
                  type="checkbox"
                  checked={autoStartPomodoro}
                  onChange={(e) => onAutoStartPomodoroChange(e.target.checked)}
                />
                <span className="focus-chk-box" aria-hidden="true" />
              </span>
              <span className="text-[0.875rem]">
                Start the next focus round when a break ends
              </span>
            </label>

            <label className="flex items-center gap-2 cursor-pointer min-h-[40px]">
              <span className="focus-chk">
                <input
                  type="checkbox"
                  checked={strictFocus}
                  onChange={(e) => onStrictFocusChange(e.target.checked)}
                />
                <span className="focus-chk-box" aria-hidden="true" />
              </span>
              <span className="text-[0.875rem]">
                Strict focus: fullscreen, and counts when you leave the app
              </span>
            </label>
          </div>
        </section>

        <div className="focus-vertical-rule" aria-hidden="true" />

        {/* RIGHT COLUMN: FOCUS AUDIO & SCREEN */}
        <section className="min-w-0" aria-label="Focus audio and screen">
          <h2 className="focus-settings-heading">Sound &amp; screen</h2>
          <div className="flex flex-col gap-0.5">
            <label className="flex items-center gap-2 cursor-pointer min-h-[40px]">
              <span className="focus-chk">
                <input
                  type="checkbox"
                  disabled={busyDesktop || !desktopPrefs}
                  checked={desktopPrefs?.keepAwakeFullscreen ?? true}
                  onChange={(e) =>
                    void onUpdateDesktopPref({ keepAwakeFullscreen: e.target.checked })
                  }
                />
                <span className="focus-chk-box" aria-hidden="true" />
              </span>
              <span className="text-[0.875rem]">Keep the screen on in fullscreen focus</span>
            </label>

            <label className="flex items-center gap-2 cursor-pointer min-h-[40px]">
              <span className="focus-chk">
                <input
                  type="checkbox"
                  checked={desktopPrefs?.completionChimeEnabled ?? true}
                  disabled={busyDesktop || !desktopPrefs}
                  onChange={(e) =>
                    void onUpdateDesktopPref({ completionChimeEnabled: e.target.checked })
                  }
                />
                <span className="focus-chk-box" aria-hidden="true" />
              </span>
              <span className="text-[0.875rem]">Play a sound when a round ends</span>
            </label>

            <label className="flex items-center gap-2 cursor-pointer min-h-[40px]">
              <span className="focus-chk">
                <input
                  type="checkbox"
                  checked={desktopPrefs?.pomodoroNotificationsEnabled ?? true}
                  disabled={busyDesktop || !desktopPrefs}
                  onChange={(e) =>
                    void onUpdateDesktopPref({ pomodoroNotificationsEnabled: e.target.checked })
                  }
                />
                <span className="focus-chk-box" aria-hidden="true" />
              </span>
              <span className="text-[0.875rem]">
                Notify me when Pomodoro switches between focus and break
              </span>
            </label>
          </div>
        </section>
      </div>
    </div>
  );
}
