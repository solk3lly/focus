import { getCurrentWindow } from "@tauri-apps/api/window";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api } from "./api";
import { CommandPalette } from "./components/CommandPalette";
import { CompanionWidget } from "./components/CompanionWidget";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { FocusSanctuary } from "./components/FocusSanctuary";
import { SidebarToggleIcon } from "./components/Icons";
import { Sidebar } from "./components/Sidebar";
import { SplashScreen } from "./components/SplashScreen";
import { Titlebar } from "./components/Titlebar";
import { AnalyticsScreen } from "./screens/AnalyticsScreen";
import { LogsScreen } from "./screens/LogsScreen";
import { RoadmapsScreen } from "./screens/RoadmapsScreen";
import { SettingsScreen, type StreakPrefs } from "./screens/SettingsScreen";
import { TimetableScreen } from "./screens/TimetableScreen";
import { TodayScreen } from "./screens/TodayScreen";
import type {
  AppScreen,
  AppearanceSettings,
  CustomThemeRecord,
  NextUpTopicItem,
  OverallStats,
  QuoteOutput,
  ResolvedAppearancePayload,
  RoadmapSummary,
  SettingsRecord,
  TimerActionResult,
  TimerMode,
  TimerSyncPayload,
  TodayOverview,
  UpdateAppearanceInput,
} from "./types";
import { getBuiltinTheme, getThemeDisplayName } from "./utils/builtinThemes";
import { formatError, splitCommaList } from "./utils/format";
import { playCompletionChime } from "./utils/chime";
import {
  APPEARANCE_CACHE_KEY,
  DEFAULT_APPEARANCE_SETTINGS,
  applyAppearanceToDocument,
  persistAppearanceCache,
  readAppearanceCache,
  resolveAppearancePayload,
} from "./utils/theme";
import { usePendingDeletes } from "./utils/delayedDelete";
import { useToasts, type Notify } from "./utils/toasts";
import { isCompanionWindow, isTauriRuntime } from "./utils/runtime";
import { isChecklistRoutine } from "./utils/sessions";
import { useSmokeTest } from "./utils/smokeTest";
import { useUpdateNotice } from "./utils/updateNotice";

const SCREEN_TITLES: Record<AppScreen, string> = {
  today: "Today",
  roadmaps: "Roadmaps",
  timetable: "Timetable",
  analytics: "Analytics",
  logs: "Logs",
  settings: "Settings",
};

const JUST_LOGGED_MS = 5 * 60_000;

/** Every topic that is not done yet. `availableTopics` holds only the suggested ones. */
function openTopics(overview: TodayOverview | null): NextUpTopicItem[] {
  return overview?.allAvailableTopics ?? overview?.availableTopics ?? [];
}

function computeDisplaySeconds(
  payload: TimerSyncPayload,
  receivedAtPerfMs: number,
  nowPerfMs: number,
): number {
  const deltaMs = payload.isRunning ? Math.max(0, nowPerfMs - receivedAtPerfMs) : 0;
  const livePhaseElapsedMs = payload.phaseElapsedMs + deltaMs;

  if (payload.mode === "continuous") {
    return payload.phase === "idle" ? 0 : Math.floor(livePhaseElapsedMs / 1000);
  }
  const remainingMs = Math.max(0, payload.phaseTargetSecs * 1000 - livePhaseElapsedMs);
  return Math.ceil(remainingMs / 1000);
}

export function App() {
  const [showSplash, setShowSplash] = useState(() => {
    try {
      return localStorage.getItem("focus_seen_splash") !== "1";
    } catch {
      return false;
    }
  });
  const [isFloatWindow] = useState(isCompanionWindow);
  const [screen, setScreen] = useState<AppScreen>("today");
  const [initialSettingsTab, setInitialSettingsTab] = useState<"appearance" | null>(null);
  const [selectedRoadmapId, setSelectedRoadmapId] = useState<string | null>(null);
  const [initialRoadmapTopicId, setInitialRoadmapTopicId] = useState<string | null>(null);
  const [initialRoadmapTab, setInitialRoadmapTab] = useState<"list" | "notes" | null>(null);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [customThemes, setCustomThemes] = useState<CustomThemeRecord[]>([]);
  const [cachedPayload, setCachedPayload] = useState<ResolvedAppearancePayload | null>(() => {
    const cached = readAppearanceCache();
    if (cached) {
      applyAppearanceToDocument(cached);
    }
    return cached;
  });
  const [appearance, setAppearance] = useState<AppearanceSettings>(() => {
    if (cachedPayload) {
      return {
        ...DEFAULT_APPEARANCE_SETTINGS,
        activeThemeId: cachedPayload.themeId,
        defaultDarkThemeId: cachedPayload.base === "dark" ? cachedPayload.themeId : "dark",
        defaultLightThemeId: cachedPayload.base === "light" ? cachedPayload.themeId : "light",
        uiFont: cachedPayload.uiFont,
        timerFont: cachedPayload.timerFont,
        density: cachedPayload.density,
        surfaceContrast: cachedPayload.surfaceContrast,
        sidebarStyle: cachedPayload.sidebarStyle,
      };
    }
    // theme-init.js has already picked the base theme, so the first paint does not change color.
    const base = document.documentElement.dataset.theme === "light" ? "light" : "dark";
    return { ...DEFAULT_APPEARANCE_SETTINGS, activeThemeId: base };
  });
  const [previewDraft, setPreviewDraft] = useState<{
    appearance?: AppearanceSettings;
    customTheme?: CustomThemeRecord;
  } | null>(null);
  const appearanceRef = useRef<AppearanceSettings>(appearance);
  appearanceRef.current = appearance;
  const cachedPayloadRef = useRef<ResolvedAppearancePayload | null>(cachedPayload);
  cachedPayloadRef.current = cachedPayload;
  const customThemesRef = useRef<CustomThemeRecord[]>(customThemes);
  customThemesRef.current = customThemes;
  const previewDraftRef = useRef(previewDraft);
  previewDraftRef.current = previewDraft;
  const appearanceMutationSeqRef = useRef(0);

  const mergedThemes = useMemo(() => {
    const draftTheme = previewDraft?.customTheme;
    if (!draftTheme) return customThemes;
    const idx = customThemes.findIndex((t) => t.id === draftTheme.id);
    if (idx === -1) return [...customThemes, draftTheme];
    const copy = customThemes.slice();
    copy[idx] = draftTheme;
    return copy;
  }, [customThemes, previewDraft?.customTheme]);

  const effectivePayload = useMemo(() => {
    if (previewDraft) {
      return resolveAppearancePayload(previewDraft.appearance ?? appearance, mergedThemes);
    }
    if (cachedPayload) {
      return cachedPayload;
    }
    return resolveAppearancePayload(appearance, mergedThemes);
  }, [appearance, cachedPayload, mergedThemes, previewDraft]);

  const baseTheme: "light" | "dark" = effectivePayload.base;

  const persistedBase: "light" | "dark" = useMemo(
    () => (cachedPayload ?? resolveAppearancePayload(appearance, customThemes)).base,
    [appearance, cachedPayload, customThemes],
  );

  const nextThemeLabel = useMemo(() => {
    const targetId =
      persistedBase === "dark" ? appearance.defaultLightThemeId : appearance.defaultDarkThemeId;
    const builtin = getBuiltinTheme(targetId);
    const custom = builtin ? undefined : customThemes.find((t) => t.id === targetId);
    const targetName = getThemeDisplayName(targetId, customThemes);
    const targetBase = builtin?.base ?? custom?.base ?? "dark";
    return `${targetName} (${targetBase === "light" ? "Light" : "Dark"})`;
  }, [appearance.defaultDarkThemeId, appearance.defaultLightThemeId, persistedBase, customThemes]);

  useEffect(() => {
    applyAppearanceToDocument(effectivePayload);
  }, [effectivePayload]);
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem("focus_sidebar_collapsed") === "true";
    } catch {
      return false;
    }
  });
  const [streakPrefs, setStreakPrefs] = useState<StreakPrefs>(() => {
    try {
      const raw = localStorage.getItem("focus_streak_prefs");
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<StreakPrefs>;
        return {
          showTitlebarStreak: parsed.showTitlebarStreak ?? true,
          showFreezes: parsed.showFreezes ?? true,
        };
      }
    } catch {
      // Ignore storage failures.
    }
    return { showTitlebarStreak: true, showFreezes: true };
  });
  const [settingsDirty, setSettingsDirty] = useState(false);
  const settingsSaveRef = useRef<(() => Promise<boolean>) | null>(null);
  const settingsDiscardRef = useRef<(() => void) | null>(null);
  const [fullscreenFocus, setFullscreenFocus] = useState(false);
  const [strictExitSignal, setStrictExitSignal] = useState(0);
  const [floatOpen, setFloatOpen] = useState(false);
  const [pendingNav, setPendingNav] = useState<{
    screen: AppScreen;
    roadmapId: string | null;
  } | null>(null);

  const commitAppearance = useCallback(
    (
      nextAppearance: AppearanceSettings,
      opts?: { themes?: CustomThemeRecord[]; bumpSeq?: boolean },
    ) => {
      if (opts?.bumpSeq) {
        appearanceMutationSeqRef.current += 1;
      }
      const nextThemes = opts?.themes ?? customThemesRef.current;
      if (opts?.themes) {
        customThemesRef.current = opts.themes;
        setCustomThemes(opts.themes);
      }
      appearanceRef.current = nextAppearance;
      setAppearance(nextAppearance);
      cachedPayloadRef.current = null;
      setCachedPayload(null);
      const nextPayload = resolveAppearancePayload(nextAppearance, nextThemes);
      persistAppearanceCache(nextPayload);
      if (!previewDraftRef.current) {
        applyAppearanceToDocument(nextPayload);
      }
    },
    [],
  );

  const applyRefreshedAppearance = useCallback(
    (
      fetchSeq: number,
      nextAppearance: AppearanceSettings,
      installed: CustomThemeRecord[],
    ) => {
      if (fetchSeq === appearanceMutationSeqRef.current) {
        commitAppearance(nextAppearance, { themes: installed, bumpSeq: true });
        return;
      }
      // A newer mutation started while fetching: keep its state and seq intact, only refresh themes.
      customThemesRef.current = installed;
      setCustomThemes(installed);
      const nextPayload = resolveAppearancePayload(appearanceRef.current, installed);
      persistAppearanceCache(nextPayload);
      if (!previewDraftRef.current) {
        applyAppearanceToDocument(nextPayload);
      }
    },
    [commitAppearance],
  );

  const updateAppearance = useCallback(
    async (patch: UpdateAppearanceInput, opts?: { preview?: boolean }) => {
      if (opts?.preview) {
        setPreviewDraft((prev) => ({
          ...prev,
          appearance: { ...(prev?.appearance ?? appearanceRef.current), ...patch },
        }));
        return;
      }
      const seq = ++appearanceMutationSeqRef.current;
      const prev = appearanceRef.current;
      const next: AppearanceSettings = { ...prev, ...patch };
      commitAppearance(next);
      if (!isTauriRuntime()) return;
      try {
        const saved = await api.updateAppearanceSettings(patch);
        if (seq === appearanceMutationSeqRef.current) {
          commitAppearance(saved);
        }
      } catch (err) {
        if (seq === appearanceMutationSeqRef.current) {
          commitAppearance(prev);
        }
        setErrorBanner(formatError(err));
      }
    },
    [commitAppearance],
  );

  const selectThemeById = useCallback(
    (themeId: string, installedOverride?: CustomThemeRecord[]) => {
      const list = installedOverride ?? customThemesRef.current;
      if (installedOverride) {
        customThemesRef.current = installedOverride;
        setCustomThemes(installedOverride);
      }
      const resolved = resolveAppearancePayload(
        { ...appearanceRef.current, activeThemeId: themeId, accentOverride: null },
        list,
      );
      void updateAppearance({
        activeThemeId: resolved.themeId,
        accentOverride: null,
        ...(resolved.base === "light"
          ? { defaultLightThemeId: resolved.themeId }
          : { defaultDarkThemeId: resolved.themeId }),
      });
    },
    [updateAppearance],
  );

  const toggleBaseTheme = useCallback(() => {
    const current = appearanceRef.current;
    if (previewDraftRef.current) {
      previewDraftRef.current = null;
      setPreviewDraft(null);
    }
    const currentBase =
      cachedPayloadRef.current?.base ??
      resolveAppearancePayload(current, customThemesRef.current).base;
    const targetId =
      currentBase === "dark" ? current.defaultLightThemeId : current.defaultDarkThemeId;
    void updateAppearance({ activeThemeId: targetId });
  }, [updateAppearance]);

  useEffect(() => {
    try {
      localStorage.setItem("focus_sidebar_collapsed", String(sidebarCollapsed));
    } catch {
      // Ignore storage failures in restricted contexts.
    }
  }, [sidebarCollapsed]);

  useEffect(() => {
    try {
      localStorage.setItem("focus_streak_prefs", JSON.stringify(streakPrefs));
    } catch {
      // Ignore storage failures in restricted contexts.
    }
  }, [streakPrefs]);

  const [settings, setSettings] = useState<SettingsRecord | null>(null);
  const [stats, setStats] = useState<OverallStats | null>(null);
  const [overview, setOverview] = useState<TodayOverview | null>(null);
  const [quote, setQuote] = useState<QuoteOutput | null>(null);
  const [roadmaps, setRoadmaps] = useState<RoadmapSummary[]>([]);
  const [sessionCount, setSessionCount] = useState(0);
  const [dataVersion, setDataVersion] = useState(0);
  const [timer, setTimer] = useState<TimerSyncPayload | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  useSmokeTest(!isFloatWindow && Boolean(overview && settings && stats), errorBanner);
  const { toast, showToast, dismissToast, pauseToast, resumeToast, undoToast } = useToasts();
  const [nowPerfMs, setNowPerfMs] = useState<number>(() => performance.now());

  const anchorRef = useRef<{ payload: TimerSyncPayload; receivedAtPerfMs: number } | null>(null);
  const lastRenderedSecsRef = useRef<number>(-1);
  const notifiedSessionIdsRef = useRef<Set<string | number>>(new Set());
  const zoomRef = useRef<number>(1.0);
  const completionChimeEnabledRef = useRef<boolean>(true);
  const [keepAwakeFullscreen, setKeepAwakeFullscreen] = useState<boolean>(true);
  const overviewRef = useRef<TodayOverview | null>(null);
  overviewRef.current = overview;

  const lastBlurMsRef = useRef<number>(0);

  const pushToast = useCallback<Notify>(
    (message, undo, group) => showToast({ message, undo, group }, undo ? 8000 : 5000),
    [showToast],
  );

  const syncTimerState = useCallback((next: TimerSyncPayload) => {
    const now = performance.now();
    anchorRef.current = { payload: next, receivedAtPerfMs: now };
    lastRenderedSecsRef.current = computeDisplaySeconds(next, now, now);
    setNowPerfMs(now);
    setTimer(next);
  }, []);

  const prevFullscreenRef = useRef(false);
  const fullscreenFromWidgetRef = useRef(false);
  const prevPhaseRef = useRef<TimerSyncPayload["phase"] | undefined>(undefined);

  // Sync OS fullscreen with FocusSanctuary only when state changes (skip initial mount).
  useEffect(() => {
    if (prevFullscreenRef.current === fullscreenFocus) return;
    prevFullscreenRef.current = fullscreenFocus;
    // Suppress Windows fullscreen transition blur events for 1.2s.
    lastBlurMsRef.current = Date.now() + 400;

    if (isFloatWindow || !isTauriRuntime()) {
      return;
    }
    void getCurrentWindow().setFullscreen(fullscreenFocus).catch(() => {});
  }, [fullscreenFocus, isFloatWindow]);

  /** Goes back to where fullscreen was opened: the widget, or this window. */
  const exitFullscreen = useCallback(() => {
    if (!fullscreenFromWidgetRef.current) {
      setFullscreenFocus(false);
      return;
    }
    fullscreenFromWidgetRef.current = false;
    // Opening the widget hides this window and then ends fullscreen, so Home never shows.
    void api.toggleFloatWindow().catch(() => setFullscreenFocus(false));
  }, []);

  /** For when the window itself is changed by the backend, as part of switching to or from the widget. */
  const markFullscreen = useCallback((on: boolean) => {
    prevFullscreenRef.current = on;
    lastBlurMsRef.current = Date.now() + 400;
    setFullscreenFocus(on);
  }, []);

  const openFullscreenFromWidget = useCallback(() => {
    fullscreenFromWidgetRef.current = true;
    markFullscreen(true);
    void api.closeFloatWindow(true).catch(() => {});
  }, [markFullscreen]);

  // Auto-exit fullscreen only when an active session stops/completes back to idle.
  useEffect(() => {
    const prevPhase = prevPhaseRef.current;
    const nextPhase = timer?.phase;
    prevPhaseRef.current = nextPhase;
    if (prevPhase && prevPhase !== "idle" && nextPhase === "idle" && fullscreenFocus) {
      exitFullscreen();
    }
  }, [timer?.phase, fullscreenFocus, exitFullscreen]);

  // Strict Focus: count window blur events as interruptions while focusing (never in floating widget).
  useEffect(() => {
    if (isFloatWindow || !settings?.strictFocus || !timer?.isRunning || timer.phase !== "focus") {
      return;
    }
    const onBlur = () => {
      const now = Date.now();
      if (now - lastBlurMsRef.current < 800) return;
      lastBlurMsRef.current = now;
      void api
        .timerRecordInterruption()
        .then((res) => {
          syncTimerState(res.timer);
          // Using the companion widget does not count.
          if (res.timer.interruptions > timer.interruptions) {
            pushToast("Strict focus: window lost focus (interruption recorded)");
          }
        })
        .catch(() => {});
    };
    window.addEventListener("blur", onBlur);
    return () => window.removeEventListener("blur", onBlur);
  }, [isFloatWindow, settings?.strictFocus, timer, syncTimerState, pushToast]);

  // One failed query must not hold back the others. The first error is still thrown at the end.
  const refreshData = useCallback(async () => {
    const [nextOverview, nextRoadmaps, nextSettings, nextStats, nextQuote] =
      await Promise.allSettled([
        api.getTodayOverview(),
        api.listRoadmaps(),
        api.getSettings(),
        // The companion widget does not use these.
        isFloatWindow ? null : api.getStats(),
        isFloatWindow ? null : api.getQuote(),
      ]);
    if (nextOverview.status === "fulfilled") setOverview(nextOverview.value);
    if (nextRoadmaps.status === "fulfilled") setRoadmaps(nextRoadmaps.value);
    if (nextSettings.status === "fulfilled") setSettings(nextSettings.value);
    if (nextStats.status === "fulfilled" && nextStats.value) {
      setStats(nextStats.value);
      setSessionCount(nextStats.value.totalSessions ?? 0);
    }
    if (nextQuote.status === "fulfilled" && nextQuote.value) setQuote(nextQuote.value);
    setDataVersion((v) => v + 1);
    for (const result of [nextOverview, nextRoadmaps, nextSettings, nextStats, nextQuote]) {
      if (result.status === "rejected") throw result.reason;
    }
  }, [isFloatWindow]);

  const lastLoggedRef = useRef<{ topicId: string | null; atMs: number } | null>(null);
  const timerIdle = (timer?.phase ?? "idle") === "idle";
  /** Adding time by hand would count it twice during a session, or right after one was logged. */
  const canAddTime = useCallback(
    (topicId: string) => {
      const last = lastLoggedRef.current;
      const justLogged = last?.topicId === topicId && Date.now() - last.atMs < JUST_LOGGED_MS;
      return timerIdle && !justLogged;
    },
    [timerIdle],
  );

  // The topic was completed somewhere else, so there is nothing left to ask.
  const askedTopicId = toast?.markDoneTopic?.topicId;
  useEffect(() => {
    if (!toast || !askedTopicId || !overview) return;
    if (!openTopics(overview).some((t) => t.topicId === askedTopicId)) dismissToast(toast.id);
  }, [askedTopicId, dismissToast, overview, toast]);

  const handleLoggedSession = useCallback(
    (logged: NonNullable<TimerActionResult["loggedSession"]>) => {
      if (notifiedSessionIdsRef.current.has(logged.id)) {
        return;
      }
      notifiedSessionIdsRef.current.add(logged.id);
      lastLoggedRef.current = { topicId: logged.topicId, atMs: Date.now() };
      if (notifiedSessionIdsRef.current.size > 30) {
        const oldest = notifiedSessionIdsRef.current.values().next().value;
        if (oldest !== undefined) {
          notifiedSessionIdsRef.current.delete(oldest);
        }
      }

      if (!isFloatWindow && completionChimeEnabledRef.current) {
        playCompletionChime("complete");
      }
      const incompleteTopic =
        logged.durationMinutes >= 5 && logged.topicId
          ? openTopics(overviewRef.current).find((t) => t.topicId === logged.topicId)
          : undefined;
      if (incompleteTopic) {
        showToast(
          {
            message: `Logged ${logged.durationMinutes}m on "${incompleteTopic.title}". Mark topic completed?`,
            markDoneTopic: {
              topicId: incompleteTopic.topicId,
              title: incompleteTopic.title,
            },
          },
          10000,
        );
      } else {
        pushToast(`Logged ${logged.durationMinutes}m — ${logged.title}`);
      }
      void refreshData();
    },
    [isFloatWindow, pushToast, refreshData, showToast],
  );

  useEffect(() => {
    document.title = `${SCREEN_TITLES[screen]} | Focus`;
  }, [screen]);

  const tellAboutUpdate = useCallback(
    (version: string) =>
      showToast({ message: `Focus ${version} is out. Install it in Settings → General.` }, 10000),
    [showToast],
  );
  useUpdateNotice(!isFloatWindow && isTauriRuntime(), tellAboutUpdate);

  useEffect(() => {
    let mounted = true;
    const unlisteners: (() => void)[] = [];

    const onStorage = (e: StorageEvent) => {
      if (e.key === APPEARANCE_CACHE_KEY && e.newValue) {
        const cached = readAppearanceCache();
        if (!cached) return;
        const themeKnownLocally =
          Boolean(getBuiltinTheme(cached.themeId)) ||
          customThemesRef.current.some((t) => t.id === cached.themeId);
        // Ignore stale or duplicate storage echoes when a canonical revision is already newer/equal.
        if (
          themeKnownLocally &&
          cached.updatedAt &&
          appearanceRef.current.updatedAt &&
          cached.updatedAt <= appearanceRef.current.updatedAt
        ) {
          return;
        }
        appearanceMutationSeqRef.current += 1;
        const next: AppearanceSettings = {
          ...appearanceRef.current,
          activeThemeId: cached.themeId,
          accentOverride:
            cached.accentOverride !== undefined
              ? cached.accentOverride
              : appearanceRef.current.accentOverride,
          uiFont: cached.uiFont,
          timerFont: cached.timerFont,
          density: cached.density,
          surfaceContrast: cached.surfaceContrast,
          sidebarStyle: cached.sidebarStyle,
          updatedAt: cached.updatedAt ?? appearanceRef.current.updatedAt,
        };
        appearanceRef.current = next;
        setAppearance(next);
        const nextCached = themeKnownLocally ? null : cached;
        cachedPayloadRef.current = nextCached;
        setCachedPayload(nextCached);
        if (!previewDraftRef.current) {
          applyAppearanceToDocument(
            themeKnownLocally ? resolveAppearancePayload(next, customThemesRef.current) : cached,
          );
        }
      }
    };
    window.addEventListener("storage", onStorage);

    const syncDesktopPrefs = async () => {
      try {
        const prefs = await api.getDesktopPrefs();
        if (!mounted) return;
        zoomRef.current = prefs.zoomFactor;
        completionChimeEnabledRef.current = prefs.completionChimeEnabled ?? true;
        setKeepAwakeFullscreen(prefs.keepAwakeFullscreen ?? true);
      } catch {
        // Ignore outside Tauri.
      }
    };

    const syncAppearanceFromDesktop = async () => {
      try {
        const fetchSeq = appearanceMutationSeqRef.current;
        const [nextAppearance, installed] = await Promise.all([
          api.getAppearanceSettings(),
          api.listCustomThemes(),
        ]);
        if (!mounted) return;
        applyRefreshedAppearance(fetchSeq, nextAppearance, installed);
      } catch {
        // Ignore outside Tauri.
      }
    };

    const showError = (err: unknown) => {
      if (mounted) setErrorBanner(formatError(err));
    };
    const refresh = () => refreshData().catch(showError);
    const register = async (registration: Promise<() => void>) => {
      try {
        const unlisten = await registration;
        if (mounted) unlisteners.push(unlisten);
        else unlisten();
      } catch (err) {
        showError(err);
      }
    };

    async function bootstrap() {
      // Listen before loading, so a failed query cannot stop live updates and no change is missed.
      const registrations = [
        register(
          api.onTimerState((payload) => {
            if (mounted) syncTimerState(payload);
          }),
        ),
        register(
          api.onSessionLogged((logged) => {
            if (mounted) handleLoggedSession(logged);
          }),
        ),
      ];
      const inTauri = isTauriRuntime();
      if (inTauri) {
        registrations.push(
          register(
            api.onDataChanged(() => {
              if (mounted) void refresh();
            }),
          ),
          register(
            api.onThemesChanged(() => {
              if (mounted) void syncAppearanceFromDesktop();
            }),
          ),
          register(
            api.onFloatState((open) => {
              if (!mounted) return;
              setFloatOpen(open);
              // This window is hidden now, and comes back without fullscreen.
              if (open && !isFloatWindow) {
                fullscreenFromWidgetRef.current = false;
                markFullscreen(false);
              }
            }),
          ),
          register(
            api.onAppearanceChanged((incoming) => {
              if (!mounted || !incoming || typeof incoming.activeThemeId !== "string") return;
              if (
                incoming.activeThemeId.startsWith("custom:") &&
                !customThemesRef.current.some((t) => t.id === incoming.activeThemeId)
              ) {
                void syncAppearanceFromDesktop();
                return;
              }
              commitAppearance(incoming, { bumpSeq: true });
            }),
          ),
        );
        if (!isFloatWindow) {
          registrations.push(
            register(
              api.onPhaseTransition((payload) => {
                if (mounted && completionChimeEnabledRef.current) {
                  playCompletionChime(
                    payload.kind === "focus_to_break" ? "break" : "focus",
                  );
                }
              }),
            ),
            register(
              api.onFullscreenRequested(() => {
                if (mounted) openFullscreenFromWidget();
              }),
            ),
            register(
              api.onStrictExitRequested(() => {
                if (mounted) setStrictExitSignal((n) => n + 1);
              }),
            ),
            register(
              api.onDesktopPrefsChanged((prefs) => {
                if (!mounted) return;
                zoomRef.current = prefs.zoomFactor;
                completionChimeEnabledRef.current = prefs.completionChimeEnabled ?? true;
                setKeepAwakeFullscreen(prefs.keepAwakeFullscreen ?? true);
              }),
            ),
          );
        }
      }
      await Promise.all(registrations);
      if (!mounted) return;

      void refresh();
      void api
        .timerGetState()
        .then((state) => {
          if (mounted) syncTimerState(state);
        })
        .catch(showError);
      if (inTauri) {
        void api
          .isFloatWindowOpen()
          .then((open) => {
            if (mounted) setFloatOpen(open);
          })
          .catch(() => {});
        void syncDesktopPrefs();
        void syncAppearanceFromDesktop();
      }
    }

    void bootstrap();
    return () => {
      mounted = false;
      window.removeEventListener("storage", onStorage);
      for (const unlisten of unlisteners) unlisten();
    };
  }, [applyRefreshedAppearance, commitAppearance, handleLoggedSession, isFloatWindow, markFullscreen, openFullscreenFromWidget, refreshData, syncTimerState]);

  const applyZoom = useCallback(
    (next: number) => {
      if (isFloatWindow || !isTauriRuntime()) {
        return;
      }
      const clamped = Math.round(Math.min(1.5, Math.max(0.8, next)) * 10) / 10;
      if (clamped === zoomRef.current && next !== 1.0) return;
      zoomRef.current = clamped;
      void api
        .updateDesktopPrefs({ zoomFactor: clamped })
        .then((prefs) => {
          zoomRef.current = prefs.zoomFactor;
          pushToast(`Zoom ${Math.round(prefs.zoomFactor * 100)}%`);
        })
        .catch((err) => setErrorBanner(formatError(err)));
    },
    [isFloatWindow, pushToast],
  );

  // Bind Ctrl+K / Cmd+K for search, [ for sidebar collapse, and Ctrl/Cmd + / - / 0 for native zoom.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!isFloatWindow && (e.ctrlKey || e.metaKey) && !e.altKey) {
        if (e.key === "=" || e.key === "+" || e.code === "Equal" || e.code === "NumpadAdd") {
          e.preventDefault();
          applyZoom(zoomRef.current + 0.1);
          return;
        }
        if (e.key === "-" || e.key === "_" || e.code === "Minus" || e.code === "NumpadSubtract") {
          e.preventDefault();
          applyZoom(zoomRef.current - 0.1);
          return;
        }
        if ((e.key === "0" || e.code === "Digit0" || e.code === "Numpad0") && !e.shiftKey) {
          e.preventDefault();
          applyZoom(1.0);
          return;
        }
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        if (isFloatWindow) return;
        if (fullscreenFocus && settings?.strictFocus && timer?.phase === "focus") {
          return;
        }
        setPaletteOpen((open) => !open);
        return;
      }
      if (
        e.key === "[" &&
        !isFloatWindow &&
        !fullscreenFocus &&
        !paletteOpen &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey &&
        !(e.target instanceof HTMLInputElement) &&
        !(e.target instanceof HTMLTextAreaElement) &&
        !(e.target instanceof HTMLSelectElement) &&
        !(e.target instanceof HTMLElement && e.target.isContentEditable)
      ) {
        e.preventDefault();
        setSidebarCollapsed((prev) => !prev);
      }
    };
    let lastWheelZoomMs = 0;
    const onWheel = (e: WheelEvent) => {
      if (isFloatWindow || !(e.ctrlKey || e.metaKey) || e.altKey || e.deltaY === 0) {
        return;
      }
      e.preventDefault();
      const now = performance.now();
      if (now - lastWheelZoomMs < 80) return;
      lastWheelZoomMs = now;
      applyZoom(zoomRef.current + (e.deltaY < 0 ? 0.1 : -0.1));
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("wheel", onWheel);
    };
  }, [applyZoom, fullscreenFocus, isFloatWindow, paletteOpen, settings?.strictFocus, timer?.phase]);

  // Compute MM:SS locally on a 250 ms check while running, updating React state only on 1s changes.
  useEffect(() => {
    if (!timer?.isRunning) return;
    const id = window.setInterval(() => {
      const now = performance.now();
      const anchor = anchorRef.current;
      if (!anchor) return;
      const nextSecs = computeDisplaySeconds(anchor.payload, anchor.receivedAtPerfMs, now);
      if (nextSecs !== lastRenderedSecsRef.current) {
        lastRenderedSecsRef.current = nextSecs;
        setNowPerfMs(now);
      }
    }, 250);
    return () => window.clearInterval(id);
  }, [timer?.isRunning]);

  const applyActionResult = useCallback(
    async (res: TimerActionResult) => {
      setErrorBanner(null);
      syncTimerState(res.timer);
      if (res.loggedSession) {
        handleLoggedSession(res.loggedSession);
      } else if (res.discardedShortSecs !== null) {
        pushToast(`Discarded ${res.discardedShortSecs}s session (< 60s)`);
      }
    },
    [handleLoggedSession, pushToast, syncTimerState],
  );

  const runTimerCommand = useCallback(
    async (fn: () => Promise<TimerActionResult>) => {
      try {
        const res = await fn();
        await applyActionResult(res);
      } catch (err) {
        setErrorBanner(formatError(err));
      }
    },
    [applyActionResult],
  );

  /** Every way to start or resume goes through here, so strict focus always opens fullscreen. */
  const startTimer = useCallback(async () => {
    if (settings?.strictFocus && timer?.mode !== "continuous" && !isFloatWindow) {
      setFullscreenFocus(true);
    }
    await runTimerCommand(api.timerStart);
  }, [isFloatWindow, runTimerCommand, settings?.strictFocus, timer?.mode]);

  const startOrPause = () => void (timer?.isRunning ? runTimerCommand(api.timerPause) : startTimer());

  const handleFocusTopic = useCallback(
    async (topic: NextUpTopicItem) => {
      try {
        setErrorBanner(null);
        // Changing the topic of a session logs the time spent on the old one.
        await applyActionResult(
          await api.timerConfigureSession({
            roadmapId: topic.roadmapId,
            topicId: topic.topicId,
            title: topic.title,
          }),
        );
        if (!timer?.isRunning) await startTimer();
        setScreen("today");
      } catch (err) {
        setErrorBanner(formatError(err));
      }
    },
    [applyActionResult, startTimer, timer?.isRunning],
  );

  const handleDeleteError = useCallback((err: unknown) => setErrorBanner(formatError(err)), []);
  const pendingDeletes = usePendingDeletes({
    screen,
    showToast,
    onDeleted: refreshData,
    onError: handleDeleteError,
  });

  const toggleOneOff = (id: string, done: boolean) =>
    void api
      .toggleOneOffTask(id, done)
      .then(refreshData)
      .catch((err) => setErrorBanner(formatError(err)));

  const toggleSchedule = (id: string, date: string, done: boolean) =>
    void api
      .toggleScheduleCompletion(id, date, done)
      .then(refreshData)
      .catch((err) => setErrorBanner(formatError(err)));

  const handleCreateOneOff = useCallback(
    async (title: string, time?: string | null, date?: string | null) => {
      try {
        await api.createOneOffTask(title, time ?? null, date ?? null);
        await refreshData();
        return true;
      } catch (err) {
        setErrorBanner(formatError(err));
        return false;
      }
    },
    [refreshData],
  );

  const handleCreateFirstRoadmap = useCallback(
    async (input: { name: string; color: string; targetDays: number; topicsText: string }) => {
      try {
        const topics = splitCommaList(input.topicsText).map((title) => ({ title }));

        await api.createRoadmap({
          name: input.name,
          color: input.color,
          targetDays: input.targetDays,
          isPinned: true,
          milestones:
            topics.length > 0
              ? [{ title: "Milestone 1", topics }]
              : [{ title: "Getting Started", topics: [{ title: "First topic" }] }],
        });
        await refreshData();
        return true;
      } catch (err) {
        setErrorBanner(formatError(err));
        return false;
      }
    },
    [pushToast, refreshData],
  );

  const pinnedRoadmaps = useMemo(
    () => roadmaps.filter((r) => r.isPinned && !r.archivedAt),
    [roadmaps],
  );

  const displaySecs = useMemo(() => {
    if (!timer || !anchorRef.current) return (settings?.focusDurationMins ?? 25) * 60;
    return computeDisplaySeconds(
      anchorRef.current.payload,
      anchorRef.current.receivedAtPerfMs,
      nowPerfMs,
    );
  }, [timer, nowPerfMs, settings?.focusDurationMins]);

  const navigateTo = useCallback(
    (nextScreen: AppScreen, nextRoadmapId: string | null) => {
      setErrorBanner(null);
      if (screen === "settings" && nextScreen !== "settings" && settingsDirty) {
        setPendingNav({ screen: nextScreen, roadmapId: nextRoadmapId });
        return;
      }
      setPendingNav(null);
      setSelectedRoadmapId(nextRoadmapId);
      setScreen(nextScreen);
    },
    [screen, settingsDirty],
  );

  const handleToggleFloat = useCallback(async () => {
    try {
      const open = await api.toggleFloatWindow();
      setFloatOpen(open);
    } catch (err) {
      setErrorBanner(formatError(err));
    }
  }, []);

  const handleSplashComplete = useCallback(() => {
    try {
      localStorage.setItem("focus_seen_splash", "1");
    } catch {
      // ignore storage errors
    }
    setShowSplash(false);
  }, []);

  if (isFloatWindow) {
    return (
      <CompanionWidget
        timer={timer}
        displaySecs={displaySecs}
        overview={overview}
        roadmaps={roadmaps}
        timeFormat={settings?.timeFormat ?? "12h"}
        timezone={settings?.timezone ?? "UTC"}
        error={errorBanner}
        onDismissError={() => setErrorBanner(null)}
        toast={toast}
        onDismissToast={dismissToast}
        onMarkDoneTopic={(topicId, title) =>
          void api
            .toggleTopic(topicId, true)
            .then(() => {
              pushToast(`Marked "${title}" completed`);
              void refreshData();
            })
            .catch((err) => setErrorBanner(formatError(err)))
        }
        onUndoToast={(id) =>
          void undoToast(id).catch((err) => setErrorBanner(formatError(err)))
        }
        theme={baseTheme}
        onToggleTheme={toggleBaseTheme}
        onStartOrPause={startOrPause}
        onStop={() => void runTimerCommand(api.timerStop)}
        onSkipBreak={() => void runTimerCommand(api.timerSkipBreak)}
        onToggleOneOff={toggleOneOff}
        onToggleSchedule={toggleSchedule}
        onToggleTopic={(topicId, done) =>
          void api
            .toggleTopic(topicId, done)
            .then(() => refreshData())
            .catch((err) => setErrorBanner(formatError(err)))
        }
        onCreateOneOff={handleCreateOneOff}
        onDataChanged={refreshData}
        canAddTime={canAddTime}
        onError={setErrorBanner}
        onFocusTopic={(topic) => void handleFocusTopic(topic)}
        onNamePersonal={(title) =>
          void runTimerCommand(() =>
            api.timerConfigureSession({ roadmapId: null, topicId: null, title }),
          )
        }
      />
    );
  }

  return (
    <div
      className="focus-app-shell"
      data-sidebar-collapsed={sidebarCollapsed ? "true" : "false"}
    >
      {showSplash && <SplashScreen onComplete={handleSplashComplete} />}
      <Titlebar
        activeScreen={screen}
        displayStreak={stats?.displayStreak ?? 0}
        freezesRemaining={stats?.freezesBanked ?? 0}
        showStreakPill={streakPrefs.showTitlebarStreak}
        showFreezes={streakPrefs.showFreezes}
        floatOpen={floatOpen}
        timerActive={Boolean(timer && timer.phase !== "idle")}
        timerRunning={Boolean(timer?.isRunning)}
        timerDisplaySecs={displaySecs}
        onGoToToday={() => navigateTo("today", null)}
        theme={persistedBase}
        nextThemeLabel={nextThemeLabel}
        onToggleTheme={toggleBaseTheme}
        onToggleFloat={() => void handleToggleFloat()}
        onOpenAnalytics={() => navigateTo("analytics", null)}
        onOpenSettings={() => navigateTo("settings", null)}
      />

      <div className="focus-workspace">
        <Sidebar
          activeScreen={screen}
          onSelectScreen={(next) => navigateTo(next, next === "roadmaps" ? null : selectedRoadmapId)}
          onOpenCommandPalette={() => setPaletteOpen(true)}
          onCollapse={() => setSidebarCollapsed(true)}
          pinnedRoadmaps={pinnedRoadmaps}
          dashboardMetric={settings?.dashboardMetric ?? "topics"}
          navCounts={{
            today:
              overview?.nextUp.filter(
                (item) =>
                  item.itemType !== "ics" &&
                  (item.itemType !== "schedule" || isChecklistRoutine(item)) &&
                  !item.done,
              ).length ?? 0,
            roadmaps: roadmaps.filter((rm) => !rm.archivedAt).length,
            logs: sessionCount,
          }}
          onOpenRoadmap={(id) => navigateTo("roadmaps", id)}
        />

        <main className="focus-main">
        {sidebarCollapsed && (
          <button
            type="button"
            className="focus-sidebar-expand-btn"
            aria-label="Expand sidebar"
            data-tip="Expand sidebar ([)"
            onClick={() => setSidebarCollapsed(false)}
          >
            <SidebarToggleIcon direction="expand" />
          </button>
        )}
        {pendingNav && (
          <div
            role="alert"
            className="focus-banner-warning mb-6 flex flex-wrap items-center justify-between gap-3"
          >
            <div>
              <strong>Unsaved Settings changes.</strong> Discard changes and leave this screen?
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className="focus-btn focus-btn-primary"
                onClick={() => {
                  const target = pendingNav;
                  void (async () => {
                    const ok = settingsSaveRef.current ? await settingsSaveRef.current() : true;
                    if (!ok) return;
                    setSettingsDirty(false);
                    setPendingNav(null);
                    setSelectedRoadmapId(target.roadmapId);
                    setScreen(target.screen);
                  })();
                }}
              >
                Save &amp; leave
              </button>
              <button
                type="button"
                className="focus-btn focus-btn-danger"
                onClick={() => {
                  const target = pendingNav;
                  settingsDiscardRef.current?.();
                  setSettingsDirty(false);
                  setPendingNav(null);
                  setSelectedRoadmapId(target.roadmapId);
                  setScreen(target.screen);
                }}
              >
                Discard &amp; leave
              </button>
              <button
                type="button"
                className="focus-btn"
                onClick={() => setPendingNav(null)}
              >
                Stay on Settings
              </button>
            </div>
          </div>
        )}
        {errorBanner && (
          <div
            role="alert"
            className="focus-banner-error mb-6 flex flex-wrap items-center justify-between gap-3"
          >
            <div className="min-w-0 break-words">
              <strong>Error:</strong> {errorBanner}
            </div>
            <button
              type="button"
              className="focus-btn shrink-0"
              onClick={() => setErrorBanner(null)}
            >
              Dismiss
            </button>
          </div>
        )}

        <ErrorBoundary key={screen} onReset={() => void refreshData()}>
        {screen === "today" && (
          <TodayScreen
            pendingDeletes={pendingDeletes}
            settings={settings}
            stats={stats}
            overview={overview}
            quote={quote}
            roadmaps={roadmaps}
            timer={timer}
            displaySecs={displaySecs}
            onSetMode={(mode: TimerMode) =>
              void runTimerCommand(() => api.timerSetMode(mode))
            }
            onStartTimer={() => void startTimer()}
            showStreakProgress={streakPrefs.showTitlebarStreak}
            onPauseTimer={() => void runTimerCommand(api.timerPause)}
            onStopTimer={() => void runTimerCommand(api.timerStop)}
            onResetTimer={() => void runTimerCommand(api.timerReset)}
            onDiscardTimer={() => void runTimerCommand(api.timerDiscard)}
            onSetSessionDurations={async (focusMins, breakMins) =>
              syncTimerState(await api.timerSetSessionDurations(focusMins, breakMins))
            }
            onAddTime={(mins) => void runTimerCommand(() => api.timerAddTime(mins))}
            onSkipBreak={() => void runTimerCommand(api.timerSkipBreak)}
            onEnterFullscreen={() => setFullscreenFocus(true)}
            onConfigureSession={(inp) =>
              void runTimerCommand(() => api.timerConfigureSession(inp))
            }
            onFocusTopic={(topic) => void handleFocusTopic(topic)}
            canAddTime={canAddTime}
            onToggleOneOff={toggleOneOff}
            onToggleSchedule={toggleSchedule}
            onCreateOneOff={handleCreateOneOff}
            onCreateFirstRoadmap={handleCreateFirstRoadmap}
            onDataChanged={refreshData}
            onNotify={pushToast}
            onError={setErrorBanner}
          />
        )}

        {screen === "roadmaps" && (
          <RoadmapsScreen
            pendingDeletes={pendingDeletes}
            selectedRoadmapId={selectedRoadmapId}
            initialTopicId={initialRoadmapTopicId}
            initialDetailTab={initialRoadmapTab}
            onClearInitialTarget={() => {
              setInitialRoadmapTopicId(null);
              setInitialRoadmapTab(null);
            }}
            refreshSignal={dataVersion}
            onSelectRoadmap={(id) => {
              setInitialRoadmapTopicId(null);
              setInitialRoadmapTab(null);
              setSelectedRoadmapId(id);
            }}
            onDataChanged={refreshData}
            onFocusTopic={(topic) => void handleFocusTopic(topic)}
            canAddTime={canAddTime}
            onNotify={pushToast}
            onError={setErrorBanner}
          />
        )}

        {screen === "timetable" && (
          <TimetableScreen
            pendingDeletes={pendingDeletes}
            settings={settings}
            roadmaps={roadmaps}
            refreshSignal={dataVersion}
            onDataChanged={refreshData}
            onNotify={pushToast}
            onError={setErrorBanner}
          />
        )}

        {screen === "analytics" && (
          <AnalyticsScreen
            overview={overview}
            roadmaps={roadmaps}
            timezone={settings?.timezone}
            refreshSignal={dataVersion}
            onOpenRoadmap={(id) => {
              setSelectedRoadmapId(id);
              setScreen("roadmaps");
            }}
            onError={setErrorBanner}
          />
        )}

        {screen === "logs" && (
          <LogsScreen
            pendingDeletes={pendingDeletes}
            roadmaps={roadmaps}
            todayDate={overview?.todayDate}
            timezone={settings?.timezone}
            refreshSignal={dataVersion}
            onDataChanged={refreshData}
            onNotify={pushToast}
            onError={setErrorBanner}
          />
        )}

        {screen === "settings" && (
          <SettingsScreen
            settings={settings}
            initialTab={initialSettingsTab}
            onConsumeInitialTab={() => setInitialSettingsTab(null)}
            timerActive={Boolean(timer && timer.phase !== "idle")}
            appearance={appearance}
            customThemes={customThemes}
            onUpdateAppearance={updateAppearance}
            onSelectTheme={(id, installedOverride) => selectThemeById(id, installedOverride)}
            onRefreshThemes={async () => {
              const fetchSeq = appearanceMutationSeqRef.current;
              const [list, nextAppearance] = await Promise.all([
                api.listCustomThemes(),
                api.getAppearanceSettings().catch(() => appearanceRef.current),
              ]);
              applyRefreshedAppearance(fetchSeq, nextAppearance, list);
              return list;
            }}
            onPreviewChange={setPreviewDraft}
            previewActive={previewDraft !== null}
            streakPrefs={streakPrefs}
            onStreakPrefsChange={setStreakPrefs}
            onDirtyChange={setSettingsDirty}
            saveActionRef={settingsSaveRef}
            discardActionRef={settingsDiscardRef}
            onSaved={async () => {
              setSettingsDirty(false);
              setPendingNav(null);
              await refreshData();
              syncTimerState(await api.timerGetState());
            }}
            onNotify={pushToast}
            onError={setErrorBanner}
          />
        )}
        </ErrorBoundary>
      </main>
      </div>

      <FocusSanctuary
        open={fullscreenFocus}
        keepAwakeFullscreen={keepAwakeFullscreen}
        timer={timer}
        settings={settings}
        activeRoadmap={
          timer?.roadmapId ? roadmaps.find((r) => r.id === timer.roadmapId) : undefined
        }
        displaySecs={displaySecs}
        onStartTimer={() => void runTimerCommand(api.timerStart)}
        onPauseTimer={() => void runTimerCommand(api.timerPause)}
        onStopTimer={() => void runTimerCommand(api.timerStop)}
        onAddTime={(mins) => void runTimerCommand(() => api.timerAddTime(mins))}
        onSkipBreak={() => void runTimerCommand(api.timerSkipBreak)}
        theme={baseTheme}
        onToggleTheme={toggleBaseTheme}
        onExitFullscreen={exitFullscreen}
        strictExitSignal={strictExitSignal}
      />

      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        onSelectScreen={(next) => {
          setInitialRoadmapTopicId(null);
          setInitialRoadmapTab(null);
          navigateTo(next, next === "roadmaps" ? null : selectedRoadmapId);
        }}
        onOpenRoadmap={(id) => {
          setInitialRoadmapTopicId(null);
          setInitialRoadmapTab(null);
          navigateTo("roadmaps", id);
        }}
        onOpenRoadmapNotes={(id) => {
          setInitialRoadmapTopicId(null);
          setInitialRoadmapTab("notes");
          navigateTo("roadmaps", id);
        }}
        onOpenTopicNotes={(roadmapId, topicId) => {
          setInitialRoadmapTab(null);
          setInitialRoadmapTopicId(topicId);
          navigateTo("roadmaps", roadmapId);
        }}
        roadmaps={roadmaps}
        availableTopics={overview?.availableTopics ?? []}
        allTopics={openTopics(overview)}
        todayDate={overview?.todayDate}
        timer={timer}
        timerIncrementMins={settings?.timerIncrementMins ?? 10}
        onStartOrPauseTimer={startOrPause}
        onStopTimer={() => void runTimerCommand(api.timerStop)}
        onSetTimerMode={(mode) => void runTimerCommand(() => api.timerSetMode(mode))}
        onSkipBreak={() => void runTimerCommand(api.timerSkipBreak)}
        onAddTime={(mins) => void runTimerCommand(() => api.timerAddTime(mins))}
        onEnterFullscreen={() => setFullscreenFocus(true)}
        onOpenFloat={() => void handleToggleFloat()}
        onSyncBackupsNow={() => {
          void api
            .syncBackupsNow("all")
            .then(() => pushToast("Backups synced."))
            .catch((err) => setErrorBanner(formatError(err)));
        }}
        theme={persistedBase}
        nextThemeLabel={nextThemeLabel}
        onToggleTheme={toggleBaseTheme}
        onOpenAppearance={() => {
          setInitialSettingsTab("appearance");
          navigateTo("settings", null);
        }}
        onFocusTopic={(topic) => void handleFocusTopic(topic)}
        onAddQuickTask={async (title, time, date) => {
          const added = await handleCreateOneOff(title, time, date);
          if (added && screen !== "today") {
            const suffix = time ? ` (${time})` : "";
            pushToast(`Added "${title}"${suffix}`);
          }
        }}
      />

      <div
        className="focus-toast-host"
        data-full-width={sidebarCollapsed || fullscreenFocus}
        aria-live="polite"
      >
        {toast && (
          <div
            key={toast.id}
            className="focus-toast"
            onMouseEnter={() => pauseToast(toast.id)}
            onMouseLeave={() => resumeToast(toast.id, toast.undo ? 4000 : 2500)}
            onFocus={() => pauseToast(toast.id)}
            onBlur={() => resumeToast(toast.id, toast.undo ? 4000 : 2500)}
          >
            <span
              className="min-w-0 truncate"
              data-tip={toast.message.length > 45 ? toast.message : undefined}
            >
              {toast.message}
            </span>
            <div className="ms-auto flex items-center gap-1 shrink-0">
              {toast.markDoneTopic && (
                <>
                  <button
                    type="button"
                    className="focus-btn-quiet"
                    onClick={() => dismissToast(toast.id)}
                  >
                    Keep Active
                  </button>
                  <button
                    type="button"
                    className="focus-btn-quiet font-semibold"
                    onClick={() => {
                      const target = toast.markDoneTopic!;
                      dismissToast(toast.id);
                      void api
                        .toggleTopic(target.topicId, true)
                        .then(() => {
                          pushToast(`Marked "${target.title}" completed`);
                          void refreshData();
                        })
                        .catch((err) => setErrorBanner(formatError(err)));
                    }}
                  >
                    Mark Done
                  </button>
                </>
              )}
              {toast.undo && (
                <button
                  type="button"
                  className="focus-btn-quiet"
                  onClick={() => {
                    void undoToast(toast.id).catch((err) => setErrorBanner(formatError(err)));
                  }}
                >
                  Undo
                </button>
              )}
              <button
                type="button"
                className="focus-btn-quiet"
                aria-label="Dismiss notification"
                onClick={() => {
                  dismissToast(toast.id);
                }}
              >
                ×
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export default App;
