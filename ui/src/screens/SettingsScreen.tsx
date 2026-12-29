import { useCallback, useEffect, useId, useMemo, useRef, useState, type FormEvent } from "react";
import { api } from "../api";
import type {
  AppearancePreviewDraft,
  AppearanceSettings,
  BackupSyncStatus,
  CompletedTaskRetention,
  CustomThemeRecord,
  DesktopPrefs,
  DiagnosticsInfo,
  SettingsRecord,
  StreakPolicyState,
  TimerMode,
  UpdateAppearanceInput,
} from "../types";
import { formatError } from "../utils/format";
import { isTauriRuntime } from "../utils/runtime";
import { AppearanceTab } from "./settings/AppearanceTab";
import { DataBackupTab } from "./settings/DataBackupTab";
import { FocusTab } from "./settings/FocusTab";
import { GeneralTab } from "./settings/GeneralTab";
import { StreaksTab, type StreakPrefs } from "./settings/StreaksTab";
import { SystemTab } from "./settings/SystemTab";

export type { StreakPrefs };

interface SettingsScreenProps {
  settings: SettingsRecord | null;
  initialTab?: "general" | "appearance" | "focus" | "streaks" | "system" | "data" | null;
  onConsumeInitialTab?: () => void;
  timerActive?: boolean;
  appearance: AppearanceSettings;
  customThemes: CustomThemeRecord[];
  onUpdateAppearance: (patch: UpdateAppearanceInput) => void;
  onSelectTheme: (themeId: string, installedOverride?: CustomThemeRecord[]) => void;
  onRefreshThemes: () => Promise<CustomThemeRecord[]>;
  onPreviewChange: (draft: AppearancePreviewDraft | null) => void;
  previewActive?: boolean;
  streakPrefs: StreakPrefs;
  onStreakPrefsChange: (next: StreakPrefs) => void;
  onDirtyChange?: (dirty: boolean) => void;
  saveActionRef?: { current: (() => Promise<boolean>) | null };
  discardActionRef?: { current: (() => void) | null };
  onSaved: () => Promise<void>;
  onNotify: (message: string) => void;
  onError: (message: string) => void;
}

/** Saving trims text. Keeps the draft if only its outer spaces differ, so typing is not disturbed. */
function keepSpaces(draft: string, saved: string | null): string {
  return draft.trim() === (saved ?? "") ? draft : (saved ?? "");
}

export function SettingsScreen({
  settings,
  initialTab = null,
  onConsumeInitialTab,
  timerActive = false,
  appearance,
  customThemes,
  onUpdateAppearance,
  onSelectTheme,
  onRefreshThemes,
  onPreviewChange,
  previewActive,
  streakPrefs,
  onStreakPrefsChange,
  onDirtyChange,
  saveActionRef,
  discardActionRef,
  onSaved,
  onNotify,
  onError,
}: SettingsScreenProps) {
  const [settingsTab, setSettingsTab] = useState<
    "general" | "appearance" | "focus" | "streaks" | "system" | "data"
  >(initialTab ?? "general");

  useEffect(() => {
    if (!initialTab) return;
    setSettingsTab(initialTab);
    onConsumeInitialTab?.();
  }, [initialTab, onConsumeInitialTab]);
  const [name, setName] = useState("");
  const [nickname, setNickname] = useState("");
  const [timezone, setTimezone] = useState("UTC");
  const [timeFormat, setTimeFormat] = useState<"12h" | "24h">("24h");
  const [defaultTimerStyle, setDefaultTimerStyle] = useState<TimerMode>("focus");
  const [focusDurationMins, setFocusDurationMins] = useState("25");
  const [breakDurationMins, setBreakDurationMins] = useState("5");
  const [timerIncrementMins, setTimerIncrementMins] = useState("5");
  const [strictFocus, setStrictFocus] = useState(false);
  const [autoStartPomodoro, setAutoStartPomodoro] = useState(false);
  const [showQuote, setShowQuote] = useState(true);
  const [customQuoteText, setCustomQuoteText] = useState("");
  const [customQuoteAuthor, setCustomQuoteAuthor] = useState("");
  const [dashboardMetric, setDashboardMetric] = useState<"topics" | "milestones">("topics");
  const [dailyGoalMinutes, setDailyGoalMinutes] = useState("120");
  const [yearlyGoalHours, setYearlyGoalHours] = useState("300");
  const [completedTaskRetention, setCompletedTaskRetention] =
    useState<CompletedTaskRetention>("next_day");
  const [saving, setSaving] = useState(false);

  const [desktopPrefs, setDesktopPrefs] = useState<DesktopPrefs | null>(null);
  const [busyDesktop, setBusyDesktop] = useState(false);
  const [diagnostics, setDiagnostics] = useState<DiagnosticsInfo | null>(null);
  const [syncStatus, setSyncStatus] = useState<BackupSyncStatus | null>(null);

  const [autoSaveState, setAutoSaveState] = useState<
    "Saved" | "Saving…" | "Save failed" | "Invalid value"
  >("Saved");
  const hydratedSettingsRef = useRef(false);
  const isSettingsDirtyRef = useRef(false);
  /** Whether the user had unsaved edits before the latest settings arrived. */
  const hadEditsRef = useRef(false);
  const autoSaveTimerRef = useRef<number | null>(null);

  const [policyState, setPolicyState] = useState<StreakPolicyState | null>(null);
  const [streakMode, setStreakMode] = useState<"standard" | "strict" | "flexible">("standard");
  const [minDailyMinutes, setMinDailyMinutes] = useState("15");
  const [restWeekdays, setRestWeekdays] = useState<number[]>([]);

  const headingId = useId();

  function syncDraftFromSettings(src: SettingsRecord) {
    setName((draft) => keepSpaces(draft, src.name));
    setNickname((draft) => keepSpaces(draft, src.nickname));
    setTimezone(src.timezone);
    setTimeFormat(src.timeFormat);
    setDefaultTimerStyle(src.defaultTimerStyle);
    setFocusDurationMins(String(src.focusDurationMins));
    setBreakDurationMins(String(src.breakDurationMins));
    setTimerIncrementMins(String(src.timerIncrementMins));
    setStrictFocus(src.strictFocus);
    setAutoStartPomodoro(src.autoStartPomodoro);
    setShowQuote(src.showQuote);
    setCustomQuoteText((draft) => keepSpaces(draft, src.customQuoteText));
    setCustomQuoteAuthor((draft) => keepSpaces(draft, src.customQuoteAuthor));
    setDashboardMetric(src.dashboardMetric);
    setDailyGoalMinutes(String(src.dailyGoalMinutes));
    setYearlyGoalHours(String(src.yearlyGoalHours));
    setCompletedTaskRetention(src.completedTaskRetention ?? "next_day");
  }

  useEffect(() => {
    if (!settings) return;
    if (!hydratedSettingsRef.current || !hadEditsRef.current) {
      hydratedSettingsRef.current = true;
      syncDraftFromSettings(settings);
    }
  }, [settings]);

  useEffect(() => {
    let active = true;
    let unlistenPrefs: (() => void) | undefined;
    let unlistenSync: (() => void) | undefined;
    void Promise.all([
      api.getDesktopPrefs(),
      api.getDiagnosticsInfo(),
      api.getBackupSyncStatus(),
      api.getStreakPolicy(),
    ])
      .then(([prefs, diag, sync, pol]) => {
        if (!active) return;
        setDesktopPrefs(prefs);
        setDiagnostics(diag);
        setSyncStatus(sync);
        setPolicyState(pol);
        setStreakMode(pol.streakMode);
        setMinDailyMinutes(String(pol.minDailyMinutes));
        setRestWeekdays(pol.restWeekdays);
      })
      .catch(() => {
        // Ignore if running outside Tauri shell
      });
    if (isTauriRuntime()) {
      void api
        .onDesktopPrefsChanged((prefs) => {
          if (active) {
            setDesktopPrefs(prefs);
          }
        })
        .then((fn) => {
          unlistenPrefs = fn;
        })
        .catch(() => {});
      void api
        .onBackupSyncChanged(() => {
          if (!active) return;
          void api
            .getBackupSyncStatus()
            .then((s) => {
              if (active) setSyncStatus(s);
            })
            .catch(() => {});
        })
        .then((fn) => {
          unlistenSync = fn;
        })
        .catch(() => {});
    }
    return () => {
      active = false;
      unlistenPrefs?.();
      unlistenSync?.();
    };
  }, []);

  const parsedNumeric = useMemo(() => {
    const parsePos = (raw: string, min: number, max: number): number | null => {
      if (!raw.trim()) return null;
      const n = Number(raw);
      if (!Number.isFinite(n)) return null;
      const rounded = Math.round(n);
      if (rounded < min || rounded > max) return null;
      return rounded;
    };
    return {
      focus: parsePos(focusDurationMins, 1, 360),
      brk: parsePos(breakDurationMins, 1, 120),
      inc: parsePos(timerIncrementMins, 1, 60),
      daily: parsePos(dailyGoalMinutes, 1, 1440),
      yearly: parsePos(yearlyGoalHours, 1, 8760),
      minDaily: parsePos(minDailyMinutes, 10, 240),
    };
  }, [
    breakDurationMins,
    dailyGoalMinutes,
    focusDurationMins,
    minDailyMinutes,
    timerIncrementMins,
    yearlyGoalHours,
  ]);

  const hasInvalidNumeric =
    parsedNumeric.focus === null ||
    parsedNumeric.brk === null ||
    parsedNumeric.inc === null ||
    parsedNumeric.daily === null ||
    parsedNumeric.yearly === null;
  const hasInvalidValue = hasInvalidNumeric || parsedNumeric.minDaily === null;

  const isSettingsDirty = useMemo(() => {
    if (!settings || hasInvalidNumeric) return false;
    return (
      name.trim() !== (settings.name ?? "") ||
      nickname.trim() !== (settings.nickname ?? "") ||
      timezone !== settings.timezone ||
      timeFormat !== settings.timeFormat ||
      defaultTimerStyle !== settings.defaultTimerStyle ||
      parsedNumeric.focus !== settings.focusDurationMins ||
      parsedNumeric.brk !== settings.breakDurationMins ||
      parsedNumeric.inc !== settings.timerIncrementMins ||
      strictFocus !== settings.strictFocus ||
      autoStartPomodoro !== settings.autoStartPomodoro ||
      showQuote !== settings.showQuote ||
      customQuoteText.trim() !== (settings.customQuoteText ?? "") ||
      customQuoteAuthor.trim() !== (settings.customQuoteAuthor ?? "") ||
      dashboardMetric !== settings.dashboardMetric ||
      parsedNumeric.daily !== settings.dailyGoalMinutes ||
      parsedNumeric.yearly !== settings.yearlyGoalHours ||
      completedTaskRetention !== (settings.completedTaskRetention ?? "next_day")
    );
  }, [
    autoStartPomodoro,
    completedTaskRetention,
    customQuoteAuthor,
    customQuoteText,
    dashboardMetric,
    defaultTimerStyle,
    hasInvalidNumeric,
    name,
    nickname,
    parsedNumeric,
    settings,
    showQuote,
    strictFocus,
    timeFormat,
    timezone,
  ]);

  isSettingsDirtyRef.current = isSettingsDirty;
  // Runs after the effect that loads new settings, which needs the value from before they arrived.
  useEffect(() => {
    hadEditsRef.current = isSettingsDirty;
  }, [isSettingsDirty, settings]);

  useEffect(() => {
    if (hasInvalidValue) {
      setAutoSaveState("Invalid value");
    } else if (
      !isSettingsDirty &&
      (autoSaveState === "Invalid value" || autoSaveState === "Saving…")
    ) {
      setAutoSaveState("Saved");
    }
  }, [autoSaveState, hasInvalidValue, isSettingsDirty]);

  const isPolicyDirty = useMemo(() => {
    if (!policyState) return false;
    return (
      streakMode !== policyState.streakMode ||
      (parsedNumeric.minDaily ?? policyState.minDailyMinutes) !== policyState.minDailyMinutes ||
      JSON.stringify([...restWeekdays].sort()) !==
        JSON.stringify([...policyState.restWeekdays].sort())
    );
  }, [parsedNumeric.minDaily, policyState, restWeekdays, streakMode]);

  useEffect(() => {
    // An invalid value cannot be saved, so leaving would drop it.
    onDirtyChange?.(isPolicyDirty || isSettingsDirty || hasInvalidValue);
  }, [hasInvalidValue, isPolicyDirty, isSettingsDirty, onDirtyChange]);

  /** Resolves to false if saving failed. */
  const commitSettings = useCallback(async (): Promise<boolean> => {
    if (!settings || hasInvalidNumeric) return false;
    try {
      setAutoSaveState("Saving…");
      await api.updateSettings({
        name: name.trim() || null,
        nickname: nickname.trim() || null,
        timezone,
        timeFormat,
        defaultTimerStyle,
        focusDurationMins: parsedNumeric.focus ?? settings.focusDurationMins,
        breakDurationMins: parsedNumeric.brk ?? settings.breakDurationMins,
        timerIncrementMins: parsedNumeric.inc ?? settings.timerIncrementMins,
        strictFocus,
        autoStartPomodoro,
        showQuote,
        customQuoteText: customQuoteText.trim() || null,
        customQuoteAuthor: customQuoteAuthor.trim() || null,
        dashboardMetric,
        dailyGoalMinutes: parsedNumeric.daily ?? settings.dailyGoalMinutes,
        yearlyGoalHours: parsedNumeric.yearly ?? settings.yearlyGoalHours,
        completedTaskRetention,
      });
      await onSaved();
      setAutoSaveState("Saved");
      return true;
    } catch (err) {
      setAutoSaveState("Save failed");
      onError(formatError(err));
      return false;
    }
  }, [
    autoStartPomodoro,
    completedTaskRetention,
    customQuoteAuthor,
    customQuoteText,
    dashboardMetric,
    defaultTimerStyle,
    hasInvalidNumeric,
    name,
    nickname,
    onError,
    onSaved,
    parsedNumeric,
    settings,
    showQuote,
    strictFocus,
    timeFormat,
    timezone,
  ]);

  const commitSettingsRef = useRef(commitSettings);
  commitSettingsRef.current = commitSettings;
  const discardingRef = useRef(false);

  useEffect(() => {
    if (!hydratedSettingsRef.current || !isSettingsDirty || discardingRef.current) return;
    if (autoSaveTimerRef.current !== null) {
      window.clearTimeout(autoSaveTimerRef.current);
    }
    setAutoSaveState("Saving…");
    autoSaveTimerRef.current = window.setTimeout(() => {
      autoSaveTimerRef.current = null;
      if (!discardingRef.current) void commitSettings();
    }, 400);
    return () => {
      if (autoSaveTimerRef.current !== null) {
        window.clearTimeout(autoSaveTimerRef.current);
        autoSaveTimerRef.current = null;
      }
    };
  }, [commitSettings, isSettingsDirty]);

  useEffect(() => {
    return () => {
      if (autoSaveTimerRef.current !== null) {
        window.clearTimeout(autoSaveTimerRef.current);
        autoSaveTimerRef.current = null;
      }
      if (!discardingRef.current && isSettingsDirtyRef.current) {
        void commitSettingsRef.current();
      }
    };
  }, []);

  /** Resolves to false if anything could not be saved. */
  async function saveDirtyChanges(): Promise<boolean> {
    if (hasInvalidValue) {
      onError("Some values are out of range. Correct them before saving.");
      return false;
    }
    if (isSettingsDirtyRef.current && !(await commitSettingsRef.current())) return false;
    return !isPolicyDirty || savePolicy();
  }

  async function savePolicy(): Promise<boolean> {
    if (parsedNumeric.minDaily === null) {
      onError("Minimum daily minutes must be between 10 and 240.");
      return false;
    }
    try {
      setSaving(true);
      const nextPolicy = await api.updateStreakPolicy({
        streakMode,
        minDailyMinutes: parsedNumeric.minDaily,
        restWeekdays,
      });
      setPolicyState(nextPolicy);
      setStreakMode(nextPolicy.streakMode);
      setMinDailyMinutes(String(nextPolicy.minDailyMinutes));
      setRestWeekdays(nextPolicy.restWeekdays);
      await onSaved();
      onNotify("Streak rules updated.");
      return true;
    } catch (err) {
      onError(formatError(err));
      return false;
    } finally {
      setSaving(false);
    }
  }

  useEffect(() => {
    if (!saveActionRef) return;
    saveActionRef.current = saveDirtyChanges;
    return () => {
      saveActionRef.current = null;
    };
  });

  useEffect(() => {
    if (!discardActionRef) return;
    discardActionRef.current = () => {
      discardingRef.current = true;
      isSettingsDirtyRef.current = false;
      if (autoSaveTimerRef.current !== null) {
        window.clearTimeout(autoSaveTimerRef.current);
        autoSaveTimerRef.current = null;
      }
    };
    return () => {
      discardActionRef.current = null;
    };
  }, [discardActionRef]);

  function handleApplyPolicy(e: FormEvent) {
    e.preventDefault();
    void savePolicy();
  }

  async function updateDesktopPref(patch: Partial<DesktopPrefs>) {
    try {
      setBusyDesktop(true);
      const next = await api.updateDesktopPrefs(patch);
      setDesktopPrefs(next);
      onNotify("Setting saved.");
    } catch (err) {
      onError(formatError(err));
    } finally {
      setBusyDesktop(false);
    }
  }

  async function handleAfterClearData(): Promise<BackupSyncStatus | null> {
    await onSaved();
    const [nextSync, nextPolicy] = await Promise.all([
      api.getBackupSyncStatus().catch(() => null),
      api.getStreakPolicy().catch(() => null),
    ]);
    if (nextSync) setSyncStatus(nextSync);
    if (nextPolicy) {
      setPolicyState(nextPolicy);
      setStreakMode(nextPolicy.streakMode);
      setMinDailyMinutes(String(nextPolicy.minDailyMinutes));
      setRestWeekdays(nextPolicy.restWeekdays);
    }
    return nextSync;
  }

  return (
    <section className="focus-screen-fit" aria-labelledby={headingId}>
      <header className="pb-2 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 id={headingId} className="focus-page-title">
            Settings
          </h1>
          <p className="mt-0.5 text-[0.8125rem] text-[var(--text-secondary)]">
            Changes save by themselves. Only streak rules need Apply.
          </p>
        </div>
        <span
          className={`inline-flex items-center rounded-[var(--radius-sm)] border px-2.5 py-1 text-[0.75rem] ${
            autoSaveState === "Save failed" || autoSaveState === "Invalid value"
              ? "border-[var(--danger)] bg-[var(--surface)] text-[var(--danger)]"
              : "border-[var(--border)] bg-[var(--surface)] text-[var(--muted)]"
          }`}
        >
          {autoSaveState}
        </span>
      </header>

      <div role="tablist" aria-label="Settings sections" className="focus-mode-bar mb-3">
        {(
          [
            { id: "general", label: "General" },
            { id: "appearance", label: "Appearance" },
            { id: "focus", label: "Focus" },
            { id: "streaks", label: "Streaks" },
            { id: "system", label: "System" },
            { id: "data", label: "Data & Backup" },
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={settingsTab === t.id}
            className="focus-mode-tab"
            onClick={() => setSettingsTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div className="focus-settings-body">
        {settingsTab === "general" && (
          <GeneralTab
            settings={settings}
            timerActive={timerActive}
            name={name}
            onNameChange={setName}
            nickname={nickname}
            onNicknameChange={setNickname}
            showQuote={showQuote}
            onShowQuoteChange={setShowQuote}
            customQuoteText={customQuoteText}
            onCustomQuoteTextChange={setCustomQuoteText}
            customQuoteAuthor={customQuoteAuthor}
            onCustomQuoteAuthorChange={setCustomQuoteAuthor}
            timezone={timezone}
            onTimezoneChange={setTimezone}
            timeFormat={timeFormat}
            onTimeFormatChange={setTimeFormat}
            dailyGoalMinutes={dailyGoalMinutes}
            onDailyGoalMinutesChange={setDailyGoalMinutes}
            yearlyGoalHours={yearlyGoalHours}
            onYearlyGoalHoursChange={setYearlyGoalHours}
            dashboardMetric={dashboardMetric}
            onDashboardMetricChange={setDashboardMetric}
            completedTaskRetention={completedTaskRetention}
            onCompletedTaskRetentionChange={setCompletedTaskRetention}
          />
        )}

        {settingsTab === "appearance" && (
          <AppearanceTab
            appearance={appearance}
            customThemes={customThemes}
            desktopPrefs={desktopPrefs}
            busyDesktop={busyDesktop}
            onUpdateDesktopPref={updateDesktopPref}
            onUpdateAppearance={onUpdateAppearance}
            onSelectTheme={onSelectTheme}
            onRefreshThemes={onRefreshThemes}
            onPreviewChange={onPreviewChange}
            previewActive={previewActive}
            onNotify={onNotify}
            onError={onError}
          />
        )}

        {settingsTab === "focus" && (
          <FocusTab
            settings={settings}
            desktopPrefs={desktopPrefs}
            busyDesktop={busyDesktop}
            defaultTimerStyle={defaultTimerStyle}
            onDefaultTimerStyleChange={setDefaultTimerStyle}
            timerIncrementMins={timerIncrementMins}
            onTimerIncrementMinsChange={setTimerIncrementMins}
            focusDurationMins={focusDurationMins}
            onFocusDurationMinsChange={setFocusDurationMins}
            breakDurationMins={breakDurationMins}
            onBreakDurationMinsChange={setBreakDurationMins}
            autoStartPomodoro={autoStartPomodoro}
            onAutoStartPomodoroChange={setAutoStartPomodoro}
            strictFocus={strictFocus}
            onStrictFocusChange={setStrictFocus}
            onUpdateDesktopPref={updateDesktopPref}
          />
        )}

        {settingsTab === "system" && (
          <SystemTab
            desktopPrefs={desktopPrefs}
            diagnostics={diagnostics}
            busyDesktop={busyDesktop}
            onUpdateDesktopPref={updateDesktopPref}
            onNotify={onNotify}
            onError={onError}
          />
        )}

        {settingsTab === "streaks" && (
          <StreaksTab
            streakPrefs={streakPrefs}
            onStreakPrefsChange={onStreakPrefsChange}
            desktopPrefs={desktopPrefs}
            busyDesktop={busyDesktop}
            timeFormat={timeFormat}
            onUpdateDesktopPref={updateDesktopPref}
            policyState={policyState}
            streakMode={streakMode}
            onStreakModeChange={setStreakMode}
            minDailyMinutes={minDailyMinutes}
            onMinDailyMinutesChange={setMinDailyMinutes}
            restWeekdays={restWeekdays}
            onRestWeekdaysChange={setRestWeekdays}
            isPolicyDirty={isPolicyDirty}
            saving={saving}
            onApplyPolicy={handleApplyPolicy}
            onResetPolicy={() => {
              if (!policyState) return;
              setStreakMode(policyState.streakMode);
              setMinDailyMinutes(String(policyState.minDailyMinutes));
              setRestWeekdays(policyState.restWeekdays);
            }}
          />
        )}

        {settingsTab === "data" && (
          <DataBackupTab
            timeFormat={timeFormat}
            customThemes={customThemes}
            desktopPrefs={desktopPrefs}
            onDesktopPrefsChange={setDesktopPrefs}
            syncStatus={syncStatus}
            onSyncStatusChange={setSyncStatus}
            onAfterClearData={handleAfterClearData}
            onSaved={onSaved}
            onNotify={onNotify}
            onError={onError}
          />
        )}
      </div>
    </section>
  );
}
