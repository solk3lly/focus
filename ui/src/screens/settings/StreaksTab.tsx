import { useId, type FormEvent } from "react";
import { Details } from "../../components/Details";
import { Segmented } from "../../components/Segmented";
import { SmartTimeInput } from "../../components/SmartTimeInput";
import type { DesktopPrefs, StreakPolicyState } from "../../types";

export interface StreakPrefs {
  showTitlebarStreak: boolean;
  showFreezes: boolean;
}

const STREAK_MODES = [
  { id: "standard", label: "Standard", detail: "Freezes and one rest day a week." },
  { id: "strict", label: "Strict", detail: "No freezes and no rest days." },
  { id: "flexible", label: "Flexible", detail: "One freeze and up to two rest days a week." },
] as const;

/** How many rest days a week each mode allows. */
const MAX_REST_DAYS = { standard: 1, strict: 0, flexible: 2 } as const;

interface StreaksTabProps {
  streakPrefs: StreakPrefs;
  onStreakPrefsChange: (next: StreakPrefs) => void;
  desktopPrefs: DesktopPrefs | null;
  busyDesktop: boolean;
  timeFormat: "12h" | "24h";
  onUpdateDesktopPref: (patch: Partial<DesktopPrefs>) => Promise<void>;
  policyState: StreakPolicyState | null;
  streakMode: "standard" | "strict" | "flexible";
  onStreakModeChange: (mode: "standard" | "strict" | "flexible") => void;
  minDailyMinutes: string;
  onMinDailyMinutesChange: (value: string) => void;
  restWeekdays: number[];
  onRestWeekdaysChange: (days: number[]) => void;
  isPolicyDirty: boolean;
  saving: boolean;
  onApplyPolicy: (e: FormEvent) => void;
  onResetPolicy: () => void;
}

export function StreaksTab({
  streakPrefs,
  onStreakPrefsChange,
  desktopPrefs,
  busyDesktop,
  timeFormat,
  onUpdateDesktopPref,
  policyState,
  streakMode,
  onStreakModeChange,
  minDailyMinutes,
  onMinDailyMinutesChange,
  restWeekdays,
  onRestWeekdaysChange,
  isPolicyDirty,
  saving,
  onApplyPolicy,
  onResetPolicy,
}: StreaksTabProps) {
  const freezeCapId = useId();

  return (
    <form onSubmit={onApplyPolicy} className="focus-settings-form">
      <div className="focus-settings-grid">
        <div className="min-w-0">
          <h2 className="focus-settings-heading">Shown in the title bar</h2>
          <div className="flex flex-col gap-0.5">
            <label className="flex items-center gap-2 cursor-pointer min-h-[44px]">
              <span className="focus-chk">
                <input
                  type="checkbox"
                  checked={streakPrefs.showTitlebarStreak}
                  onChange={(e) =>
                    onStreakPrefsChange({
                      ...streakPrefs,
                      showTitlebarStreak: e.target.checked,
                    })
                  }
                />
                <span className="focus-chk-box" aria-hidden="true" />
              </span>
              <span className="text-[0.875rem]">Streak</span>
            </label>

            <label className="flex items-center gap-2 cursor-pointer min-h-[44px]">
              <span className="focus-chk">
                <input
                  type="checkbox"
                  checked={streakPrefs.showFreezes}
                  onChange={(e) =>
                    onStreakPrefsChange({
                      ...streakPrefs,
                      showFreezes: e.target.checked,
                    })
                  }
                />
                <span className="focus-chk-box" aria-hidden="true" />
              </span>
              <span className="text-[0.875rem]">Freezes</span>
            </label>
          </div>
          <div className="focus-settings-divider space-y-1">
            <h2 className="focus-settings-heading">Reminder</h2>
            <label className="flex items-center gap-2 cursor-pointer min-h-[36px]">
              <span className="focus-chk">
                <input
                  type="checkbox"
                  checked={desktopPrefs?.streakNudgeEnabled ?? false}
                  disabled={busyDesktop || !desktopPrefs}
                  onChange={(e) =>
                    void onUpdateDesktopPref({ streakNudgeEnabled: e.target.checked })
                  }
                />
                <span className="focus-chk-box" aria-hidden="true" />
              </span>
              <span className="text-[0.875rem]">
                Remind me when today&apos;s minimum isn&apos;t met
              </span>
            </label>
            {(desktopPrefs?.streakNudgeEnabled ?? false) && (
              <div className="pl-6 pt-1 flex items-center gap-2">
                <label htmlFor="focus-nudge-time" className="section-lbl">
                  Reminder time
                </label>
                <SmartTimeInput
                  id="focus-nudge-time"
                  compact
                  timeFormat={timeFormat}
                  disabled={!desktopPrefs}
                  value={desktopPrefs?.streakNudgeTime ?? "20:00"}
                  onChange={(time) => void onUpdateDesktopPref({ streakNudgeTime: time })}
                />
              </div>
            )}
          </div>

          <div className="focus-settings-divider">
            <Details summary="How streaks and freezes work">
              <li>A day counts once you reach your minimum daily minutes.</li>
              <li>
                A freeze covers a missed day. With Standard you earn one for every 7 days in a row
                and can hold 3. They cover up to 2 missed days in a row.
              </li>
              <li>Rest days don&apos;t break your streak.</li>
              <li>
                Stricter rules start now. Looser ones start tomorrow, so they can&apos;t save a day
                you already missed.
              </li>
            </Details>
          </div>
        </div>

        <div className="focus-vertical-rule" aria-hidden="true" />

        <div className="min-w-0 space-y-4">
          <div>
            <h2 className="focus-settings-heading">Streak rules</h2>
            <Segmented
              label="Streak rules"
              options={STREAK_MODES}
              value={streakMode}
              onChange={(mode) => {
                onStreakModeChange(mode);
                onRestWeekdaysChange(restWeekdays.slice(0, MAX_REST_DAYS[mode]));
              }}
            />
            <p className="mt-1.5 text-[0.8125rem] text-[var(--text-secondary)]">
              {STREAK_MODES.find((mode) => mode.id === streakMode)?.detail}
            </p>
          </div>

          <div className="max-w-xs">
            <label htmlFor={freezeCapId} className="block section-lbl mb-1">
              Minimum daily minutes (10 or more)
            </label>
            <input
              autoComplete="off"
              id={freezeCapId}
              type="text"
              inputMode="numeric"
              className="focus-input tabular-nums"
              value={minDailyMinutes}
              onChange={(e) => onMinDailyMinutesChange(e.target.value.replace(/\D+/g, ""))}
              onBlur={() => {
                const n = Number(minDailyMinutes);
                if (!minDailyMinutes.trim() || Number.isNaN(n) || n < 10) {
                  onMinDailyMinutesChange(String(Math.max(10, policyState?.minDailyMinutes ?? 15)));
                } else if (n > 240) {
                  onMinDailyMinutesChange("240");
                }
              }}
            />
          </div>

          <div>
            <div className="section-lbl mb-1.5">
              Rest days (up to {MAX_REST_DAYS[streakMode]} a week)
            </div>
            <div className="flex flex-wrap gap-1.5">
              {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((label, idx) => {
                const activeDay = restWeekdays.includes(idx);
                const maxDays = MAX_REST_DAYS[streakMode];
                const disabled = !activeDay && restWeekdays.length >= maxDays;
                return (
                  <button
                    key={label}
                    type="button"
                    disabled={disabled}
                    className="focus-tt-day-toggle"
                    aria-pressed={activeDay}
                    onClick={() => {
                      if (activeDay) {
                        onRestWeekdaysChange(restWeekdays.filter((d) => d !== idx));
                      } else if (restWeekdays.length < maxDays) {
                        onRestWeekdaysChange([...restWeekdays, idx].sort((a, b) => a - b));
                      }
                    }}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          </div>

          {policyState?.pendingPolicy && (
            <p className="text-[0.8125rem] text-[var(--amber)]">
              From {policyState.pendingPolicy.effectiveFrom}:{" "}
              {policyState.pendingPolicy.streakMode}, {policyState.pendingPolicy.minDailyMinutes}{" "}
              minutes a day. Applying stricter rules today cancels this.
            </p>
          )}

          <div className="pt-2 flex flex-wrap items-center gap-3">
            <button
              type="submit"
              className="focus-btn focus-btn-primary"
              disabled={saving || !isPolicyDirty}
            >
              {saving ? "Applying…" : "Apply"}
            </button>
            {isPolicyDirty && policyState && (
              <button type="button" className="focus-btn" disabled={saving} onClick={onResetPolicy}>
                Reset
              </button>
            )}
          </div>
        </div>
      </div>
    </form>
  );
}
