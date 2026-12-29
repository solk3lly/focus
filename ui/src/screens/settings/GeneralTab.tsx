import { useEffect, useId, useMemo, useRef, useState } from "react";
import type { Update } from "@tauri-apps/plugin-updater";
import type { CompletedTaskRetention, SettingsRecord } from "../../types";
import { formatError, formatTimestamp } from "../../utils/format";
import { isTauriRuntime } from "../../utils/runtime";
import {
  APP_DISPLAY_VERSION,
  checkForAppUpdate,
  downloadAppUpdate,
  formatUpdateBytes,
  installAndRestartUpdate,
  type UpdateCheckState,
} from "../../utils/updater";
import { setUpdateNoticesEnabled, updateNoticesEnabled } from "../../utils/updateNotice";

const FALLBACK_TIMEZONES = [
  "UTC",
  "America/New_York",
  "America/Chicago",
  "America/Denver",
  "America/Los_Angeles",
  "America/Toronto",
  "Europe/London",
  "Europe/Berlin",
  "Europe/Paris",
  "Asia/Dhaka",
  "Asia/Kolkata",
  "Asia/Singapore",
  "Asia/Tokyo",
  "Australia/Sydney",
];

function getAvailableTimezones(currentTz: string): string[] {
  const intlAny = Intl as unknown as {
    supportedValuesOf?: (key: string) => string[];
  };
  const base =
    typeof intlAny.supportedValuesOf === "function"
      ? intlAny.supportedValuesOf("timeZone")
      : FALLBACK_TIMEZONES;
  if (currentTz && !base.includes(currentTz)) {
    return [currentTz, ...base];
  }
  return base;
}

interface GeneralTabProps {
  settings: SettingsRecord | null;
  timerActive: boolean;
  name: string;
  onNameChange: (value: string) => void;
  nickname: string;
  onNicknameChange: (value: string) => void;
  showQuote: boolean;
  onShowQuoteChange: (value: boolean) => void;
  customQuoteText: string;
  onCustomQuoteTextChange: (value: string) => void;
  customQuoteAuthor: string;
  onCustomQuoteAuthorChange: (value: string) => void;
  timezone: string;
  onTimezoneChange: (value: string) => void;
  timeFormat: "12h" | "24h";
  onTimeFormatChange: (value: "12h" | "24h") => void;
  dailyGoalMinutes: string;
  onDailyGoalMinutesChange: (value: string) => void;
  yearlyGoalHours: string;
  onYearlyGoalHoursChange: (value: string) => void;
  dashboardMetric: "topics" | "milestones";
  onDashboardMetricChange: (value: "topics" | "milestones") => void;
  completedTaskRetention: CompletedTaskRetention;
  onCompletedTaskRetentionChange: (value: CompletedTaskRetention) => void;
}

export function GeneralTab({
  settings,
  timerActive,
  name,
  onNameChange,
  nickname,
  onNicknameChange,
  showQuote,
  onShowQuoteChange,
  customQuoteText,
  onCustomQuoteTextChange,
  customQuoteAuthor,
  onCustomQuoteAuthorChange,
  timezone,
  onTimezoneChange,
  timeFormat,
  onTimeFormatChange,
  dailyGoalMinutes,
  onDailyGoalMinutesChange,
  yearlyGoalHours,
  onYearlyGoalHoursChange,
  dashboardMetric,
  onDashboardMetricChange,
  completedTaskRetention,
  onCompletedTaskRetentionChange,
}: GeneralTabProps) {
  const [tzSearch, setTzSearch] = useState("");
  const [updateState, setUpdateState] = useState<UpdateCheckState>({ status: "idle" });
  const pendingUpdateRef = useRef<Update | null>(null);
  const [updateNotices, setUpdateNotices] = useState(updateNoticesEnabled);

  const timezones = useMemo(() => getAvailableTimezones(timezone), [timezone]);

  const nameId = useId();
  const nickId = useId();
  const tzId = useId();
  const fmtId = useId();
  const dailyId = useId();
  const yearlyId = useId();
  const metricId = useId();
  const taskRetentionId = useId();
  const quoteTextId = useId();
  const quoteAuthorId = useId();

  useEffect(() => {
    return () => {
      if (pendingUpdateRef.current) {
        void pendingUpdateRef.current.close().catch(() => {});
        pendingUpdateRef.current = null;
      }
    };
  }, []);

  async function handleCheckForUpdates() {
    if (!isTauriRuntime()) {
      setUpdateState({
        status: "error",
        message: "In-app updates are only available in the desktop app.",
      });
      return;
    }
    try {
      setUpdateState({ status: "checking" });
      if (pendingUpdateRef.current) {
        await pendingUpdateRef.current.close().catch(() => {});
        pendingUpdateRef.current = null;
      }
      const update = await checkForAppUpdate(10000);
      if (!update) {
        setUpdateState({ status: "up-to-date", checkedAt: new Date() });
        return;
      }
      pendingUpdateRef.current = update;
      setUpdateState({
        status: "available",
        version: update.version,
        body: update.body,
        date: update.date,
      });
    } catch (err) {
      setUpdateState({ status: "error", message: formatError(err) });
    }
  }

  async function handleDownloadUpdate() {
    const update = pendingUpdateRef.current;
    if (!update) return;
    try {
      setUpdateState({
        status: "downloading",
        version: update.version,
        downloaded: 0,
        total: undefined,
      });
      await downloadAppUpdate(update, (downloaded, total) => {
        setUpdateState({
          status: "downloading",
          version: update.version,
          downloaded,
          total,
        });
      });
      setUpdateState({ status: "ready", version: update.version });
    } catch (err) {
      if (pendingUpdateRef.current) {
        await pendingUpdateRef.current.close().catch(() => {});
        pendingUpdateRef.current = null;
      }
      setUpdateState({ status: "error", message: formatError(err) });
    }
  }

  async function handleInstallUpdate() {
    const update = pendingUpdateRef.current;
    if (!update) return;
    try {
      await installAndRestartUpdate(update);
    } catch (err) {
      setUpdateState({ status: "error", message: formatError(err) });
    }
  }

  return (
    <div className="focus-settings-form">
      <div className="focus-settings-grid">
        {/* LEFT COLUMN: PROFILE + DAILY QUOTE */}
        <div className="min-w-0 space-y-4">
          <section className="min-w-0" aria-label="Profile">
            <h2 className="focus-settings-heading">Profile</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor={nameId} className="block section-lbl mb-1">
                  Full name
                </label>
                <input
                  autoComplete="off"
                  id={nameId}
                  type="text"
                  className="focus-input"
                  placeholder="Optional"
                  value={name}
                  onChange={(e) => onNameChange(e.target.value)}
                />
              </div>

              <div>
                <label htmlFor={nickId} className="block section-lbl mb-1">
                  Greeting nickname
                </label>
                <input
                  autoComplete="off"
                  id={nickId}
                  type="text"
                  className="focus-input"
                  placeholder="Shown on Home"
                  value={nickname}
                  onChange={(e) => onNicknameChange(e.target.value)}
                />
              </div>
            </div>
          </section>

          <section className="focus-settings-divider min-w-0" aria-label="Daily quote">
            <h2 className="focus-settings-heading">Daily quote</h2>
            <label className="flex items-center gap-2 cursor-pointer min-h-[36px] mb-2">
              <span className="focus-chk">
                <input
                  type="checkbox"
                  checked={showQuote}
                  onChange={(e) => onShowQuoteChange(e.target.checked)}
                />
                <span className="focus-chk-box" aria-hidden="true" />
              </span>
              <span className="text-[0.875rem]">Show a daily quote on Home</span>
            </label>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2">
                <label htmlFor={quoteTextId} className="block section-lbl mb-1">
                  Custom quote text (optional)
                </label>
                <input
                  autoComplete="off"
                  id={quoteTextId}
                  type="text"
                  className="focus-input"
                  placeholder="Leave empty to use the app's quotes"
                  value={customQuoteText}
                  onChange={(e) => onCustomQuoteTextChange(e.target.value)}
                />
              </div>

              <div>
                <label htmlFor={quoteAuthorId} className="block section-lbl mb-1">
                  Author
                </label>
                <input
                  autoComplete="off"
                  id={quoteAuthorId}
                  type="text"
                  className="focus-input"
                  placeholder="Optional"
                  value={customQuoteAuthor}
                  onChange={(e) => onCustomQuoteAuthorChange(e.target.value)}
                />
              </div>
            </div>
          </section>
        </div>

        <div className="focus-vertical-rule" aria-hidden="true" />

        {/* RIGHT COLUMN: TIMEZONE & GOALS */}
        <section className="min-w-0" aria-label="Timezone and goals">
          <h2 className="focus-settings-heading">Timezone &amp; goals</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <div className="flex items-center justify-between gap-2 mb-1">
                <label htmlFor={tzId} className="block section-lbl">
                  Timezone
                </label>
                <button
                  type="button"
                  className="text-[0.75rem] text-[var(--accent-fg)] hover:underline cursor-pointer"
                  onClick={() => {
                    const sysTz = Intl.DateTimeFormat().resolvedOptions().timeZone;
                    if (sysTz) onTimezoneChange(sysTz);
                  }}
                >
                  Use system timezone
                </button>
              </div>
              <input
                autoComplete="off"
                type="text"
                className="focus-input mb-1.5 text-xs"
                placeholder="Filter timezones (e.g. Chicago, Tokyo, Europe)…"
                aria-label="Filter timezones"
                value={tzSearch}
                onChange={(e) => setTzSearch(e.target.value)}
              />
              <select
                id={tzId}
                className="focus-input"
                value={timezone}
                onChange={(e) => onTimezoneChange(e.target.value)}
              >
                {timezones
                  .filter(
                    (tz) =>
                      !tzSearch.trim() ||
                      tz.toLowerCase().includes(tzSearch.trim().toLowerCase()) ||
                      tz === timezone,
                  )
                  .map((tz) => (
                    <option key={tz} value={tz}>
                      {tz}
                    </option>
                  ))}
              </select>
            </div>

            <div>
              <label htmlFor={fmtId} className="block section-lbl mb-1">
                Clock format
              </label>
              <select
                id={fmtId}
                className="focus-input"
                value={timeFormat}
                onChange={(e) => onTimeFormatChange(e.target.value as "12h" | "24h")}
              >
                <option value="24h">24-hour (14:30)</option>
                <option value="12h">12-hour (2:30 PM)</option>
              </select>
            </div>

            <div>
              <label htmlFor={dailyId} className="block section-lbl mb-1">
                Daily goal (minutes)
              </label>
              <input
                autoComplete="off"
                id={dailyId}
                type="text"
                inputMode="numeric"
                required
                className="focus-input tabular-nums"
                value={dailyGoalMinutes}
                onChange={(e) => onDailyGoalMinutesChange(e.target.value.replace(/\D+/g, ""))}
                onBlur={() => {
                  if (!dailyGoalMinutes.trim() && settings) {
                    onDailyGoalMinutesChange(String(settings.dailyGoalMinutes));
                  }
                }}
              />
            </div>

            <div>
              <label htmlFor={yearlyId} className="block section-lbl mb-1">
                Yearly goal (hours)
              </label>
              <input
                autoComplete="off"
                id={yearlyId}
                type="text"
                inputMode="numeric"
                required
                className="focus-input tabular-nums"
                value={yearlyGoalHours}
                onChange={(e) => onYearlyGoalHoursChange(e.target.value.replace(/\D+/g, ""))}
                onBlur={() => {
                  if (!yearlyGoalHours.trim() && settings) {
                    onYearlyGoalHoursChange(String(settings.yearlyGoalHours));
                  }
                }}
              />
            </div>

            <div>
              <label htmlFor={metricId} className="block section-lbl mb-1">
                Sidebar progress metric
              </label>
              <select
                id={metricId}
                className="focus-input"
                value={dashboardMetric}
                onChange={(e) =>
                  onDashboardMetricChange(e.target.value as "topics" | "milestones")
                }
              >
                <option value="topics">Topics completed</option>
                <option value="milestones">Milestones completed</option>
              </select>
            </div>

            <div>
              <label htmlFor={taskRetentionId} className="block section-lbl mb-1">
                Auto-clear completed tasks
              </label>
              <select
                id={taskRetentionId}
                className="focus-input"
                value={completedTaskRetention}
                onChange={(e) =>
                  onCompletedTaskRetentionChange(e.target.value as CompletedTaskRetention)
                }
              >
                <option value="next_day">Next day</option>
                <option value="after_7_days">After 7 days</option>
                <option value="never">Never</option>
              </select>
            </div>
          </div>
        </section>
      </div>

      <div className="focus-settings-divider">
        <section className="min-w-0 max-w-2xl" aria-label="About Focus">
          <h2 className="focus-settings-heading">About</h2>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0 flex-1">
              <div className="text-[0.875rem] font-medium text-[var(--text-primary)]">
                Focus <span className="text-[0.8125rem]">{APP_DISPLAY_VERSION}</span>
              </div>
              <p className="text-[0.8125rem] text-[var(--text-secondary)]">
                {/Linux/.test(navigator.userAgent)
                  ? "Only the AppImage updates itself. For .deb and .rpm, download the new version."
                  : "New versions install from here."}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                className="focus-btn"
                disabled={
                  updateState.status === "checking" || updateState.status === "downloading"
                }
                onClick={() => void handleCheckForUpdates()}
              >
                {updateState.status === "checking" ? "Checking…" : "Check for updates"}
              </button>

              {updateState.status === "available" && (
                <button
                  type="button"
                  className="focus-btn focus-btn-primary"
                  onClick={() => void handleDownloadUpdate()}
                >
                  Download v{updateState.version}
                </button>
              )}

              {updateState.status === "ready" && (
                <button
                  type="button"
                  className="focus-btn focus-btn-primary"
                  onClick={() => void handleInstallUpdate()}
                >
                  {timerActive
                    ? `Save session and restart (v${updateState.version})`
                    : `Restart to install v${updateState.version}`}
                </button>
              )}
            </div>
          </div>

          {updateState.status === "up-to-date" && (
            <p className="text-[0.8125rem] text-[var(--text-secondary)] mt-2">
              You&apos;re up to date (checked {formatTimestamp(updateState.checkedAt, timeFormat)}).
            </p>
          )}

          {updateState.status === "available" && (
            <div className="mt-2 text-[0.8125rem] text-[var(--text-primary)]">
              <span className="font-medium">v{updateState.version}</span> is ready to download.
              {updateState.body && (
                <p className="text-[0.8125rem] text-[var(--text-secondary)] mt-1 line-clamp-3 whitespace-pre-line">
                  {updateState.body}
                </p>
              )}
            </div>
          )}

          {updateState.status === "downloading" && (
            <div className="mt-2.5 space-y-1.5">
              <div className="flex items-center justify-between text-[0.75rem] text-[var(--muted)]">
                <span>Downloading v{updateState.version}…</span>
                <span>
                  {updateState.total
                    ? `${Math.min(100, Math.round((updateState.downloaded / updateState.total) * 100))}% (${formatUpdateBytes(updateState.downloaded)} / ${formatUpdateBytes(updateState.total)})`
                    : formatUpdateBytes(updateState.downloaded)}
                </span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-[3px] bg-[var(--surface-subtle)]">
                <div
                  className="h-full bg-[var(--accent)] transition-all duration-150"
                  style={{
                    width: updateState.total
                      ? `${Math.min(100, Math.round((updateState.downloaded / updateState.total) * 100))}%`
                      : "35%",
                  }}
                />
              </div>
            </div>
          )}

          {updateState.status === "ready" && (
            <p className="text-[0.8125rem] text-[var(--text-primary)] mt-2">
              v{updateState.version} downloaded.{" "}
              {timerActive ? (
                "A timer is running. Restarting saves your session first."
              ) : (
                <>
                  Click <strong>Restart to install</strong> to apply.
                </>
              )}
            </p>
          )}

          {updateState.status === "error" && (
            <p className="text-[0.8125rem] text-[var(--danger)] mt-2">{updateState.message}</p>
          )}

          <label className="mt-2 flex items-center gap-2 cursor-pointer min-h-[40px]">
            <span className="focus-chk">
              <input
                type="checkbox"
                checked={updateNotices}
                onChange={(e) => {
                  setUpdateNotices(e.target.checked);
                  setUpdateNoticesEnabled(e.target.checked);
                }}
              />
              <span className="focus-chk-box" aria-hidden="true" />
            </span>
            <span className="text-[0.875rem]">Tell me about new versions</span>
          </label>
        </section>
      </div>
    </div>
  );
}
