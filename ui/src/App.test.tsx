import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";
import App from "./App";
import { mockApi } from "./test/mockApi";

const { emitEventMock } = vi.hoisted(() => ({
  emitEventMock: vi.fn(async (_event: string, _payload?: unknown) => {}),
}));
vi.mock("@tauri-apps/api/event", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@tauri-apps/api/event")>();
  return {
    ...actual,
    emit: emitEventMock,
  };
});
import {
  APPEARANCE_CACHE_KEY,
  persistAppearanceCache,
  resolveAppearancePayload,
} from "./utils/theme";
import type {
  AppearanceSettings,
  CustomThemeRecord,
  SettingsRecord,
  TimerSyncPayload,
  TodayOverview,
} from "./types";

const idle: TimerSyncPayload = {
  mode: "focus",
  phase: "idle",
  isRunning: false,
  recovered: false,
  focusDurationSecs: 1500,
  breakDurationSecs: 300,
  autoStartPomodoro: false,
  phaseTargetSecs: 1500,
  phaseElapsedMs: 0,
  sessionFocusMs: 0,
  interruptions: 0,
  title: "",
  roadmapId: null,
  topicId: null,
  serverMonoMs: 0,
};

beforeEach(() => {
  localStorage.setItem("focus_seen_splash", "1");
  window.history.replaceState(null, "", "/");
  emitEventMock.mockReset();
  emitEventMock.mockResolvedValue(undefined);
});

it("keeps live updates and the other data when one startup query fails", async () => {
  let emitTimer: ((payload: TimerSyncPayload) => void) | undefined;
  mockApi({
    getTodayOverview: async () => {
      throw { code: "internal", message: "overview is broken" };
    },
    getQuote: async () => ({ text: "Keep going", author: "Ada", isCustom: false }),
    listRoadmaps: async () => [],
    timerGetState: async () => idle,
    onTimerState: async (cb) => {
      emitTimer = cb;
      return () => {};
    },
    onSessionLogged: async () => () => {},
  });
  render(<App />);

  expect(await screen.findByText(/overview is broken/)).toBeInTheDocument();
  expect(await screen.findByText(/Keep going/)).toBeInTheDocument();
  await waitFor(() => expect(emitTimer).toBeDefined());
  act(() => emitTimer?.({ ...idle, phase: "focus", recovered: true }));
  expect(await screen.findByText(/Recovered Focus session/i)).toBeInTheDocument();
});

it("stops listening when it closes before a listener is ready", async () => {
  const unlisten = vi.fn();
  let ready: (fn: () => void) => void = () => {};
  mockApi({
    onTimerState: () => new Promise((resolve) => (ready = resolve)),
    onSessionLogged: async () => () => {},
  });
  const { unmount } = render(<App />);
  await act(async () => {});
  unmount();
  await act(async () => ready(unlisten));
  expect(unlisten).toHaveBeenCalledTimes(1);
});

it("uses the chosen time format and shows errors in the companion widget", async () => {
  window.history.replaceState(null, "", "/?window=float");
  const overview: TodayOverview = {
    todayDate: "2026-12-24",
    dateLabel: "Thursday, Dec 24",
    greetingPeriod: "morning",
    isEmpty: false,
    weekDays: [],
    weekTotalMinutes: 0,
    dailyGoalMinutes: 60,
    nextUp: [
      {
        itemType: "schedule",
        id: "a",
        title: "OS lab",
        date: "2026-12-24",
        staysDue: false,
        skipped: false,
        kind: "study",
        startTime: "14:00",
        endTime: "15:30",
        roadmapId: null,
        roadmapName: null,
        color: null,
        done: false,
      },
    ],
    availableTopics: [],
  };
  mockApi({
    getTodayOverview: async () => overview,
    listRoadmaps: async () => [],
    getSettings: async () => ({ timeFormat: "24h", focusDurationMins: 25 }) as SettingsRecord,
    timerGetState: async () => idle,
    timerStart: async () => {
      throw { code: "internal", message: "database is locked" };
    },
    onTimerState: async () => () => {},
    onSessionLogged: async () => () => {},
  });
  render(<App />);

  await userEvent.click(await screen.findByRole("button", { name: "Expand Today's Plan" }));
  expect(await screen.findByText(/14:00.15:30/)).toBeInTheDocument();

  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: /^start/i }));
  expect(await screen.findByRole("alert")).toHaveTextContent("database is locked");
  await userEvent.click(screen.getByRole("button", { name: "Dismiss error" }));
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});

it("reports to a smoke test only when Home shows its data", async () => {
  const reportSmokeTest = vi.fn(async () => {});
  const start = (isSmokeTest: boolean, getTodayOverview: () => Promise<TodayOverview>) => {
    window.__FOCUS_SMOKE_TEST__ = isSmokeTest;
    mockApi({
      reportSmokeTest,
      getTodayOverview,
      getSettings: async () => ({ timezone: "UTC" }) as SettingsRecord,
      getStats: async () => ({}) as never,
      listRoadmaps: async () => [],
      getQuote: async () => ({ text: "Keep going", author: "Ada", isCustom: false }),
      timerGetState: async () => idle,
      onTimerState: async () => () => {},
      onSessionLogged: async () => () => {},
    });
    return render(<App />);
  };
  const overview = { todayDate: "2026-12-24", nextUp: [], weekDays: [], availableTopics: [] };
  const works = async () => overview as unknown as TodayOverview;
  const wait = () => act(() => new Promise((resolve) => setTimeout(resolve, 1200)));

  let app = start(false, works);
  await wait();
  expect(reportSmokeTest).not.toHaveBeenCalled();
  app.unmount();

  app = start(true, works);
  await waitFor(() => expect(reportSmokeTest).toHaveBeenCalledWith(null), { timeout: 2000 });
  app.unmount();

  reportSmokeTest.mockClear();
  start(true, async () => {
    throw { code: "internal", message: "database is broken" };
  });
  await waitFor(() => expect(reportSmokeTest).toHaveBeenCalledTimes(1), { timeout: 2000 });
  expect(reportSmokeTest).toHaveBeenCalledWith(expect.stringContaining("database is broken"));
  delete window.__FOCUS_SMOKE_TEST__;
}, 10_000);

it("does not offer to add time to a topic that was just logged, and stops asking about it", async () => {
  const topic = {
    itemType: "topic" as const,
    topicId: "a",
    milestoneId: "m1",
    milestoneTitle: "Trees",
    roadmapId: "r1",
    roadmapName: "Algorithms",
    color: "#3D6FB3",
    title: "Heaps",
    done: false,
  };
  const other = { ...topic, topicId: "c", roadmapId: "r2", title: "Joins" };
  const done = new Set<string>();
  let logged: (session: never) => void = () => {};
  mockApi({
    getTodayOverview: async () => {
      const open = [topic, other].filter((t) => !done.has(t.topicId));
      return { todayDate: "2026-12-26", nextUp: open, weekDays: [], availableTopics: open } as never;
    },
    getSettings: async () => ({ timezone: "UTC" }) as SettingsRecord,
    getStats: async () => ({}) as never,
    getQuote: async () => ({ text: "Keep going", author: "Ada", isCustom: false }),
    listRoadmaps: async () => [],
    toggleTopic: (async (id: string) => void done.add(id)) as never,
    timerGetState: async () => idle,
    onTimerState: async () => () => {},
    onSessionLogged: (async (cb: typeof logged) => {
      logged = cb;
      return () => {};
    }) as never,
  });
  render(<App />);
  const box = await screen.findByRole("checkbox", { name: "Mark Heaps done" });
  await act(async () => logged({ id: "s1", topicId: "a", title: "Heaps", durationMinutes: 25 } as never));
  expect(await screen.findByText(/Mark topic completed\?/)).toBeInTheDocument();

  await userEvent.click(box);
  await waitFor(() => expect(screen.queryByText(/Mark topic completed\?/)).not.toBeInTheDocument());
  expect(screen.getByRole("checkbox", { name: "Mark Heaps not done" })).toBeChecked();
  expect(screen.queryByRole("button", { name: "Add time" })).not.toBeInTheDocument();

  await userEvent.click(screen.getByRole("checkbox", { name: "Mark Joins done" }));
  expect(screen.getByRole("button", { name: "Add time" })).toBeInTheDocument();
});

it("preserves accentOverride and adapts preset:* on toggleBaseTheme, clears it on selectThemeById, and refreshes active theme on themes:changed", async () => {
  const saved: AppearanceSettings = {
    activeThemeId: "matcha-slate",
    defaultDarkThemeId: "matcha-slate",
    defaultLightThemeId: "matcha-cream",
    accentOverride: "preset:rose",
    uiFont: "inter",
    timerFont: "jetbrains-mono",
    density: "comfortable",
    surfaceContrast: "default",
    sidebarStyle: "tinted",
    updatedAt: "2026-12-29T00:00:00Z",
  };
  let currentAppearance = { ...saved };
  let customThemes: CustomThemeRecord[] = [];
  let emitThemesChanged: (() => void) | undefined;
  const updateAppearanceSettings = vi.fn(async (patch: Partial<AppearanceSettings>) => {
    currentAppearance = { ...currentAppearance, ...patch };
    return currentAppearance;
  });
  const listCustomThemes = vi.fn(async () => customThemes);
  const getAppearanceSettings = vi.fn(async () => currentAppearance);

  (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {};
  try {
    mockApi({
      getTodayOverview: async () =>
        ({
          todayDate: "2026-12-29",
          dateLabel: "Tuesday, Dec 29",
          greetingPeriod: "morning",
          isEmpty: false,
          weekDays: [],
          weekTotalMinutes: 0,
          dailyGoalMinutes: 60,
          nextUp: [],
          availableTopics: [],
        }) as TodayOverview,
      getSettings: async () =>
        ({
          id: "s",
          timezone: "UTC",
          timeFormat: "24h",
          defaultTimerStyle: "focus",
          focusDurationMins: 25,
          breakDurationMins: 5,
          strictFocus: false,
          timerIncrementMins: 5,
          autoConsumeFreeze: true,
          autoStartPomodoro: false,
          showQuote: false,
          dashboardMetric: "topics",
          dailyGoalMinutes: 60,
          yearlyGoalHours: 100,
          completedTaskRetention: "next_day",
        }) as SettingsRecord,
      getStats: async () =>
        ({
          displayStreak: 0,
          freezesBanked: 0,
          todayMinutes: 0,
          minDailyMinutes: 15,
          todayQualified: false,
          totalSessions: 0,
        }) as never,
      getQuote: async () => null,
      listRoadmaps: async () => [],
      timerGetState: async () => idle,
      isFloatWindowOpen: async () => false,
      getDesktopPrefs: async () =>
        ({
          zoomFactor: 1,
          completionChimeEnabled: true,
          keepAwakeFullscreen: true,
        }) as never,
      getDiagnosticsInfo: async () => ({ logsDir: "", crashCount: 0 }) as never,
      getBackupSyncStatus: async () =>
        ({
          localSyncEnabled: false,
          localSyncDir: null,
          localPausedAfterClear: false,
          localSnapshotCount: 0,
          suggestedFolders: [],
        }) as never,
      getStreakPolicy: async () =>
        ({
          streakMode: "standard",
          minDailyMinutes: 15,
          restWeekdays: [],
          effectiveFrom: "2026-01-01",
          pendingPolicy: null,
        }) as never,
      getAppearanceSettings,
      updateAppearanceSettings,
      listCustomThemes,
      onTimerState: async () => () => {},
      onSessionLogged: async () => () => {},
      onDataChanged: async () => () => {},
      onFloatState: async () => () => {},
      onPhaseTransition: async () => () => {},
      onFullscreenRequested: async () => () => {},
      onStrictExitRequested: async () => () => {},
      onDesktopPrefsChanged: async () => () => {},
      onAppearanceChanged: async () => () => {},
      onThemesChanged: async (cb) => {
        emitThemesChanged = cb;
        return () => {};
      },
      onBackupSyncChanged: async () => () => {},
    });

    render(<App />);

    // Initial boot applies matcha-slate (dark) with preset:rose dark hex (#ECA1BD).
    await waitFor(() => {
      expect(document.documentElement.dataset.theme).toBe("dark");
      expect(document.documentElement.style.getPropertyValue("--accent")).toBe("#ECA1BD");
    });

    // Quick-toggle Dark -> Light preserves preset:rose and adapts to its light hex (#A14D6E).
    await userEvent.click(screen.getByRole("button", { name: "Switch to light theme" }));
    await waitFor(() => {
      expect(updateAppearanceSettings).toHaveBeenCalledWith({
        activeThemeId: "matcha-cream",
      });
      expect(document.documentElement.dataset.theme).toBe("light");
      expect(document.documentElement.style.getPropertyValue("--canvas-bg")).toBe("#F4F8F5");
      expect(document.documentElement.style.getPropertyValue("--accent")).toBe("#A14D6E");
    });
    expect(emitEventMock).not.toHaveBeenCalledWith("appearance:changed", expect.anything());

    // Selecting a theme explicitly clears accentOverride to null and updates the polarity slot.
    await userEvent.click(screen.getByRole("button", { name: "Settings" }));
    await userEvent.click(await screen.findByRole("tab", { name: "Appearance" }));
    await userEvent.click(await screen.findByRole("button", { name: /warm carbon/i }));

    await waitFor(() => {
      expect(updateAppearanceSettings).toHaveBeenLastCalledWith({
        activeThemeId: "dark",
        accentOverride: null,
        defaultDarkThemeId: "dark",
      });
      expect(document.documentElement.dataset.theme).toBe("dark");
      expect(document.documentElement.style.getPropertyValue("--accent")).toBe("#DF7443");
    });

    // When themes:changed fires (e.g., backup restore / theme edit), re-fetch and re-apply live.
    customThemes = [
      {
        id: "custom:minty.focustheme",
        name: "Minty",
        author: null,
        base: "dark",
        colors: { "--canvas-bg": "#111A16", "--accent": "#55CC99" },
        swatches: {},
        createdAt: "2026-12-29T00:00:00Z",
        updatedAt: "2026-12-29T00:00:00Z",
      },
    ];
    currentAppearance = { ...currentAppearance, activeThemeId: "custom:minty.focustheme" };
    const listCallsBefore = listCustomThemes.mock.calls.length;
    await waitFor(() => expect(emitThemesChanged).toBeDefined());
    await act(async () => emitThemesChanged?.());

    await waitFor(() => {
      expect(listCustomThemes.mock.calls.length).toBeGreaterThan(listCallsBefore);
      expect(document.documentElement.style.getPropertyValue("--canvas-bg")).toBe("#111A16");
      expect(document.documentElement.style.getPropertyValue("--accent")).toBe("#55CC99");
    });
  } finally {
    delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;
  }
});

it("reverts appearance state and shows error banner when updateAppearanceSettings fails", async () => {
  const saved: AppearanceSettings = {
    activeThemeId: "dark",
    defaultDarkThemeId: "dark",
    defaultLightThemeId: "light",
    accentOverride: null,
    uiFont: "inter",
    timerFont: "jetbrains-mono",
    density: "comfortable",
    surfaceContrast: "default",
    sidebarStyle: "tinted",
    updatedAt: "2026-12-29T00:00:00Z",
  };
  let appearanceListener: ((s: AppearanceSettings) => void) | undefined;
  emitEventMock.mockImplementation(async (event, payload) => {
    if (event === "appearance:changed" && appearanceListener && payload) {
      appearanceListener(payload as AppearanceSettings);
    }
  });
  (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {};
  try {
    mockApi({
      getTodayOverview: async () =>
        ({
          todayDate: "2026-12-29",
          dateLabel: "Tuesday, Dec 29",
          greetingPeriod: "morning",
          isEmpty: false,
          weekDays: [],
          weekTotalMinutes: 0,
          dailyGoalMinutes: 60,
          nextUp: [],
          availableTopics: [],
        }) as TodayOverview,
      getSettings: async () => ({ timezone: "UTC", timeFormat: "24h" }) as SettingsRecord,
      getStats: async () => ({ displayStreak: 0, freezesBanked: 0 }) as never,
      getQuote: async () => null,
      listRoadmaps: async () => [],
      timerGetState: async () => idle,
      isFloatWindowOpen: async () => false,
      getDesktopPrefs: async () => ({ zoomFactor: 1 }) as never,
      getAppearanceSettings: async () => saved,
      updateAppearanceSettings: async () => {
        throw { code: "internal", message: "failed to write appearance" };
      },
      listCustomThemes: async () => [],
      onTimerState: async () => () => {},
      onSessionLogged: async () => () => {},
      onDataChanged: async () => () => {},
      onFloatState: async () => () => {},
      onPhaseTransition: async () => () => {},
      onFullscreenRequested: async () => () => {},
      onStrictExitRequested: async () => () => {},
      onDesktopPrefsChanged: async () => () => {},
      onAppearanceChanged: async (cb) => {
        appearanceListener = cb;
        return () => {
          appearanceListener = undefined;
        };
      },
      onThemesChanged: async () => () => {},
    });

    render(<App />);
    await waitFor(() => {
      expect(appearanceListener).toBeDefined();
      expect(document.documentElement.dataset.theme).toBe("dark");
      expect(document.documentElement.style.getPropertyValue("--canvas-bg")).toBe("#161615");
    });

    await userEvent.click(screen.getByRole("button", { name: "Switch to light theme" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("failed to write appearance");
    expect(emitEventMock).not.toHaveBeenCalledWith("appearance:changed", expect.anything());
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(document.documentElement.style.getPropertyValue("--canvas-bg")).toBe("#161615");
  } finally {
    delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;
  }
});

it("preserves cross-window storage payload across re-renders and ignores stale in-flight mutations", async () => {
  const initial: AppearanceSettings = {
    activeThemeId: "matcha-slate",
    defaultDarkThemeId: "matcha-slate",
    defaultLightThemeId: "matcha-cream",
    accentOverride: "preset:rose",
    uiFont: "inter",
    timerFont: "jetbrains-mono",
    density: "comfortable",
    surfaceContrast: "default",
    sidebarStyle: "tinted",
    updatedAt: "2026-12-29T00:00:00Z",
  };
  let emitAppearanceChanged: ((s: AppearanceSettings) => void) | undefined;
  let rejectPendingUpdate: ((err: unknown) => void) | undefined;
  const updateAppearanceSettings = vi.fn(
    () =>
      new Promise<AppearanceSettings>((_resolve, reject) => {
        rejectPendingUpdate = reject;
      }),
  );

  (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {};
  try {
    mockApi({
      getTodayOverview: async () =>
        ({
          todayDate: "2026-12-29",
          dateLabel: "Tuesday, Dec 29",
          greetingPeriod: "morning",
          isEmpty: false,
          weekDays: [],
          weekTotalMinutes: 0,
          dailyGoalMinutes: 60,
          nextUp: [],
          availableTopics: [],
        }) as TodayOverview,
      getSettings: async () => ({ timezone: "UTC", timeFormat: "24h" }) as SettingsRecord,
      getStats: async () => ({ displayStreak: 0, freezesBanked: 0 }) as never,
      getQuote: async () => null,
      listRoadmaps: async () => [],
      timerGetState: async () => idle,
      isFloatWindowOpen: async () => false,
      getDesktopPrefs: async () => ({ zoomFactor: 1 }) as never,
      getAppearanceSettings: async () => initial,
      updateAppearanceSettings,
      listCustomThemes: async () => [],
      onTimerState: async () => () => {},
      onSessionLogged: async () => () => {},
      onDataChanged: async () => () => {},
      onFloatState: async () => () => {},
      onPhaseTransition: async () => () => {},
      onFullscreenRequested: async () => () => {},
      onStrictExitRequested: async () => () => {},
      onDesktopPrefsChanged: async () => () => {},
      onAppearanceChanged: async (cb) => {
        emitAppearanceChanged = cb;
        return () => {};
      },
      onThemesChanged: async () => () => {},
    });

    render(<App />);
    await waitFor(() => {
      expect(document.documentElement.dataset.theme).toBe("dark");
      expect(document.documentElement.style.getPropertyValue("--accent")).toBe("#ECA1BD");
    });

    // Cross-window storage event with a custom theme not yet in customThemes and no accent override.
    const incomingPayload = resolveAppearancePayload(
      { ...initial, activeThemeId: "custom:other.focustheme", accentOverride: null },
      [
        {
          id: "custom:other.focustheme",
          name: "Other",
          author: null,
          base: "light",
          colors: { "--canvas-bg": "#FAFAFA", "--accent": "#226688" },
          swatches: {},
          createdAt: "2026-12-29T00:00:00Z",
          updatedAt: "2026-12-29T00:00:00Z",
        },
      ],
    );
    persistAppearanceCache(incomingPayload);
    await act(async () => {
      window.dispatchEvent(
        new StorageEvent("storage", {
          key: APPEARANCE_CACHE_KEY,
          newValue: JSON.stringify(incomingPayload),
        }),
      );
    });

    // Force a re-render via sidebar collapse toggle and verify incoming storage payload sticks.
    await userEvent.click(screen.getByRole("button", { name: "Collapse sidebar" }));
    expect(document.documentElement.dataset.theme).toBe("light");
    expect(document.documentElement.style.getPropertyValue("--canvas-bg")).toBe("#FAFAFA");
    expect(document.documentElement.style.getPropertyValue("--accent")).toBe("#226688");

    // Trigger an in-flight update, then deliver a newer onAppearanceChanged event before it rejects.
    await userEvent.click(screen.getByRole("button", { name: "Switch to dark theme" }));
    await waitFor(() => expect(rejectPendingUpdate).toBeDefined());
    emitEventMock.mockClear();

    const newer: AppearanceSettings = {
      ...initial,
      activeThemeId: "sky-paper",
      defaultLightThemeId: "sky-paper",
      accentOverride: null,
    };
    await waitFor(() => expect(emitAppearanceChanged).toBeDefined());
    await act(async () => emitAppearanceChanged?.(newer));

    expect(document.documentElement.dataset.theme).toBe("light");
    expect(document.documentElement.style.getPropertyValue("--canvas-bg")).toBe("#F2F6FA");
    expect(document.documentElement.style.getPropertyValue("--accent")).toBe("#3F72A3");

    // Stale rejection shows the error banner but must NOT roll back or re-emit the old state.
    await act(async () => rejectPendingUpdate?.({ code: "internal", message: "stale failure" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("stale failure");
    expect(document.documentElement.dataset.theme).toBe("light");
    expect(document.documentElement.style.getPropertyValue("--canvas-bg")).toBe("#F2F6FA");
    expect(document.documentElement.style.getPropertyValue("--accent")).toBe("#3F72A3");
    expect(emitEventMock).not.toHaveBeenCalledWith("appearance:changed", expect.anything());
  } finally {
    delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;
  }
});

it("does not let a slow startup syncAppearanceFromDesktop overwrite a newer toggleBaseTheme or drop its saved row", async () => {
  const staleServerAppearance: AppearanceSettings = {
    activeThemeId: "dark",
    defaultDarkThemeId: "dark",
    defaultLightThemeId: "light",
    accentOverride: null,
    uiFont: "inter",
    timerFont: "jetbrains-mono",
    density: "comfortable",
    surfaceContrast: "default",
    sidebarStyle: "tinted",
    updatedAt: "2026-12-29T00:00:00Z",
  };
  let resolveStartupAppearance: ((s: AppearanceSettings) => void) | undefined;
  let resolveToggleSave: ((s: AppearanceSettings) => void) | undefined;

  (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {};
  try {
    localStorage.removeItem(APPEARANCE_CACHE_KEY);
    document.documentElement.dataset.theme = "dark";
    mockApi({
      getTodayOverview: async () =>
        ({
          todayDate: "2026-12-29",
          dateLabel: "Tuesday, Dec 29",
          greetingPeriod: "morning",
          isEmpty: false,
          weekDays: [],
          weekTotalMinutes: 0,
          dailyGoalMinutes: 60,
          nextUp: [],
          availableTopics: [],
        }) as TodayOverview,
      getSettings: async () => ({ timezone: "UTC", timeFormat: "24h" }) as SettingsRecord,
      getStats: async () => ({ displayStreak: 0, freezesBanked: 0 }) as never,
      getQuote: async () => null,
      listRoadmaps: async () => [],
      timerGetState: async () => idle,
      isFloatWindowOpen: async () => false,
      getDesktopPrefs: async () => ({ zoomFactor: 1 }) as never,
      getAppearanceSettings: () =>
        new Promise<AppearanceSettings>((resolve) => {
          resolveStartupAppearance = resolve;
        }),
      updateAppearanceSettings: () =>
        new Promise<AppearanceSettings>((resolve) => {
          resolveToggleSave = resolve;
        }),
      listCustomThemes: async () => [],
      onTimerState: async () => () => {},
      onSessionLogged: async () => () => {},
      onDataChanged: async () => () => {},
      onFloatState: async () => () => {},
      onPhaseTransition: async () => () => {},
      onFullscreenRequested: async () => () => {},
      onStrictExitRequested: async () => () => {},
      onDesktopPrefsChanged: async () => () => {},
      onAppearanceChanged: async () => () => {},
      onThemesChanged: async () => () => {},
    });

    render(<App />);
    await waitFor(() => expect(resolveStartupAppearance).toBeDefined());

    // User toggles Dark -> Light while startup getAppearanceSettings is still in flight.
    await userEvent.click(screen.getByRole("button", { name: "Switch to light theme" }));
    await waitFor(() => expect(resolveToggleSave).toBeDefined());
    expect(document.documentElement.dataset.theme).toBe("light");
    expect(document.documentElement.style.getPropertyValue("--canvas-bg")).toBe("#F4F2ED");

    // Slow startup fetch returns older "dark" state: must NOT overwrite optimistic "light" or bump seq.
    await act(async () => resolveStartupAppearance?.(staleServerAppearance));
    expect(document.documentElement.dataset.theme).toBe("light");
    expect(document.documentElement.style.getPropertyValue("--canvas-bg")).toBe("#F4F2ED");

    // Toggle save resolves with canonical saved row (including an accent override from server/normalizer):
    // seq was preserved, so this saved confirmation MUST be applied.
    await act(async () =>
      resolveToggleSave?.({
        ...staleServerAppearance,
        activeThemeId: "matcha-cream",
        defaultLightThemeId: "matcha-cream",
        updatedAt: "2026-12-29T00:00:05Z",
      }),
    );
    expect(document.documentElement.dataset.theme).toBe("light");
    expect(document.documentElement.style.getPropertyValue("--canvas-bg")).toBe("#F4F8F5");
  } finally {
    delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;
  }
});

it("cancels active gallery or studio preview when clicking Titlebar Dark/Light toggle and syncs custom themes on appearance:changed", async () => {
  const initial: AppearanceSettings = {
    activeThemeId: "dark",
    defaultDarkThemeId: "dark",
    defaultLightThemeId: "matcha-cream",
    accentOverride: null,
    uiFont: "inter",
    timerFont: "jetbrains-mono",
    density: "comfortable",
    surfaceContrast: "default",
    sidebarStyle: "tinted",
    updatedAt: "2026-12-29T00:00:00Z",
  };
  let currentAppearance = { ...initial };
  let customThemes: CustomThemeRecord[] = [];
  let emitAppearanceChanged: ((s: AppearanceSettings) => void) | undefined;

  const updateAppearanceSettings = vi.fn(async (patch: Partial<AppearanceSettings>) => {
    currentAppearance = {
      ...currentAppearance,
      ...patch,
      updatedAt: "2026-12-29T00:01:00Z",
    };
    return currentAppearance;
  });

  (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {};
  try {
    mockApi({
      getTodayOverview: async () =>
        ({
          todayDate: "2026-12-29",
          dateLabel: "Tuesday, Dec 29",
          greetingPeriod: "morning",
          isEmpty: false,
          weekDays: [],
          weekTotalMinutes: 0,
          dailyGoalMinutes: 60,
          nextUp: [],
          availableTopics: [],
        }) as TodayOverview,
      getSettings: async () =>
        ({
          id: "s",
          timezone: "UTC",
          timeFormat: "24h",
          defaultTimerStyle: "focus",
          focusDurationMins: 25,
          breakDurationMins: 5,
          strictFocus: false,
          timerIncrementMins: 5,
          autoConsumeFreeze: true,
          autoStartPomodoro: false,
          showQuote: false,
          dashboardMetric: "topics",
          dailyGoalMinutes: 60,
          yearlyGoalHours: 100,
          completedTaskRetention: "next_day",
        }) as SettingsRecord,
      getStats: async () =>
        ({
          displayStreak: 0,
          freezesBanked: 0,
          todayMinutes: 0,
          minDailyMinutes: 15,
          todayQualified: false,
          totalSessions: 0,
        }) as never,
      getQuote: async () => null,
      listRoadmaps: async () => [],
      timerGetState: async () => idle,
      isFloatWindowOpen: async () => false,
      getDesktopPrefs: async () => ({ zoomFactor: 1 }) as never,
      getDiagnosticsInfo: async () => ({ logsDir: "", crashCount: 0 }) as never,
      getBackupSyncStatus: async () =>
        ({
          localSyncEnabled: false,
          localSyncDir: null,
          localPausedAfterClear: false,
          localSnapshotCount: 0,
          suggestedFolders: [],
        }) as never,
      getStreakPolicy: async () =>
        ({
          streakMode: "standard",
          minDailyMinutes: 15,
          restWeekdays: [],
          effectiveFrom: "2026-01-01",
          pendingPolicy: null,
        }) as never,
      getAppearanceSettings: async () => currentAppearance,
      updateAppearanceSettings,
      listCustomThemes: async () => customThemes,
      onTimerState: async () => () => {},
      onSessionLogged: async () => () => {},
      onDataChanged: async () => () => {},
      onFloatState: async () => () => {},
      onPhaseTransition: async () => () => {},
      onFullscreenRequested: async () => () => {},
      onStrictExitRequested: async () => () => {},
      onDesktopPrefsChanged: async () => () => {},
      onAppearanceChanged: async (cb) => {
        emitAppearanceChanged = cb;
        return () => {};
      },
      onThemesChanged: async () => () => {},
      onBackupSyncChanged: async () => () => {},
    });

    render(<App />);
    await waitFor(() => {
      expect(document.documentElement.dataset.theme).toBe("dark");
    });

    // Open Appearance -> enable preview mode -> preview a light theme ("Sky Paper")
    await userEvent.click(screen.getByRole("button", { name: "Settings" }));
    await userEvent.click(await screen.findByRole("tab", { name: "Appearance" }));
    await userEvent.click(screen.getByRole("switch", { name: /preview before applying/i }));
    await userEvent.click(screen.getByRole("button", { name: /sky paper/i }));
    expect(screen.getByText(/previewing "sky paper"/i)).toBeInTheDocument();
    expect(document.documentElement.dataset.theme).toBe("light");

    // Clicking Titlebar Dark/Light toggle cancels preview and toggles persisted Dark -> Light (matcha-cream)
    const toggleBtn = screen.getByRole("button", { name: "Switch to light theme" });
    expect(toggleBtn).toHaveAttribute("data-tip", "Switch to Matcha Cream (Light)");
    await userEvent.click(toggleBtn);
    await waitFor(() => {
      expect(updateAppearanceSettings).toHaveBeenCalledWith({
        activeThemeId: "matcha-cream",
      });
      expect(screen.queryByText(/previewing "sky paper"/i)).not.toBeInTheDocument();
      expect(document.documentElement.style.getPropertyValue("--canvas-bg")).toBe("#F4F8F5");
    });

    // Stale cross-window storage echo with older updatedAt must NOT clobber current appearance or default slots
    const stalePayload = resolveAppearancePayload(
      { ...initial, activeThemeId: "butter-linen", updatedAt: "2026-12-29T00:00:00Z" },
      [],
    );
    persistAppearanceCache(stalePayload);
    await act(async () => {
      window.dispatchEvent(
        new StorageEvent("storage", {
          key: APPEARANCE_CACHE_KEY,
          newValue: JSON.stringify(stalePayload),
        }),
      );
    });
    expect(document.documentElement.style.getPropertyValue("--canvas-bg")).toBe("#F4F8F5");

    // appearance:changed arriving for an unknown custom theme fetches customThemes instead of flashing dark
    customThemes = [
      {
        id: "custom:restored.focustheme",
        name: "Restored Pastel",
        author: null,
        base: "light",
        colors: { "--canvas-bg": "#F9F4FF", "--accent": "#7755AA" },
        swatches: {},
        createdAt: "2026-12-29T00:00:00Z",
        updatedAt: "2026-12-29T00:02:00Z",
      },
    ];
    currentAppearance = {
      ...currentAppearance,
      activeThemeId: "custom:restored.focustheme",
      updatedAt: "2026-12-29T00:02:00Z",
    };
    await act(async () => emitAppearanceChanged?.(currentAppearance));
    await waitFor(() => {
      expect(document.documentElement.dataset.theme).toBe("light");
      expect(document.documentElement.style.getPropertyValue("--canvas-bg")).toBe("#F9F4FF");
      expect(document.documentElement.style.getPropertyValue("--accent")).toBe("#7755AA");
    });
  } finally {
    delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;
  }
});
