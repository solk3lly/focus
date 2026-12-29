import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mockApi } from "../../test/mockApi";
import type {
  AppearancePreviewDraft,
  AppearanceSettings,
  CustomThemeRecord,
  DesktopPrefs,
  UpdateAppearanceInput,
} from "../../types";
import { AppearanceTab } from "./AppearanceTab";

const BASE_APPEARANCE: AppearanceSettings = {
  activeThemeId: "dark",
  defaultDarkThemeId: "dark",
  defaultLightThemeId: "light",
  accentOverride: "preset:matcha",
  uiFont: "inter",
  timerFont: "jetbrains-mono",
  density: "comfortable",
  surfaceContrast: "default",
  sidebarStyle: "tinted",
  updatedAt: "2026-12-29T00:00:00Z",
};

const BASE_PREFS: DesktopPrefs = {
  launchAtStartup: false,
  startMinimizedToTray: false,
  minimizeToTrayOnClose: true,
  widgetShortcut: "Ctrl+Shift+Space",
  zoomFactor: 1.0,
  activeTheme: "dark",
  syncThemes: true,
  defaultDarkTheme: "dark",
  defaultLightTheme: "light",
  activeDarkThemeId: "dark",
  activeLightThemeId: "light",
  classReminderMinutes: 10,
  taskRemindersEnabled: true,
  streakNudgeEnabled: true,
  streakNudgeTime: "20:00",
  completionChimeEnabled: true,
  pomodoroNotificationsEnabled: true,
  keepAwakeFullscreen: true,
};

const CUSTOM_THEME: CustomThemeRecord = {
  id: "custom:midnight-tea.focustheme",
  name: "Midnight Tea",
  author: "Alex",
  base: "dark",
  colors: {
    "--canvas-bg": "#14181A",
    "--sidebar-bg": "#1A2023",
    "--sidebar-active": "#283236",
    "--surface": "#1F262A",
    "--surface-hover": "#262F34",
    "--border-subtle": "#2E393F",
    "--border-strong": "#42525B",
    "--text-primary": "#EAEFF2",
    "--text-secondary": "#B6C4CC",
    "--text-muted": "#90A1AB",
    "--accent": "#8CCBC2",
  },
  swatches: {
    "--swatch-1": "#86B3E6",
    "--swatch-2": "#7CC7BD",
    "--swatch-3": "#B3A1E3",
    "--swatch-4": "#E3A38E",
    "--swatch-5": "#8EC7A0",
    "--swatch-6": "#DE99B4",
    "--swatch-7": "#DBC182",
    "--swatch-8": "#9EB3C2",
  },
  createdAt: "2026-12-28T00:00:00Z",
  updatedAt: "2026-12-28T00:00:00Z",
};

function renderTab(overrides?: {
  appearance?: AppearanceSettings;
  customThemes?: CustomThemeRecord[];
  desktopPrefs?: DesktopPrefs | null;
  busyDesktop?: boolean;
  onUpdateDesktopPref?: ReturnType<typeof vi.fn<(patch: Partial<DesktopPrefs>) => Promise<void>>>;
  onUpdateAppearance?: ReturnType<typeof vi.fn<(patch: UpdateAppearanceInput) => void>>;
  onSelectTheme?: ReturnType<
    typeof vi.fn<(themeId: string, installedOverride?: CustomThemeRecord[]) => void>
  >;
  onRefreshThemes?: ReturnType<typeof vi.fn<() => Promise<CustomThemeRecord[]>>>;
  onPreviewChange?: ReturnType<typeof vi.fn<(draft: AppearancePreviewDraft | null) => void>>;
  onNotify?: ReturnType<typeof vi.fn<(message: string) => void>>;
  onError?: ReturnType<typeof vi.fn<(message: string) => void>>;
}) {
  const onUpdateDesktopPref =
    overrides?.onUpdateDesktopPref ??
    vi.fn<(patch: Partial<DesktopPrefs>) => Promise<void>>(async () => {});
  const onUpdateAppearance =
    overrides?.onUpdateAppearance ?? vi.fn<(patch: UpdateAppearanceInput) => void>();
  const onSelectTheme =
    overrides?.onSelectTheme ??
    vi.fn<(themeId: string, installedOverride?: CustomThemeRecord[]) => void>();
  const onRefreshThemes =
    overrides?.onRefreshThemes ??
    vi.fn<() => Promise<CustomThemeRecord[]>>(async () => overrides?.customThemes ?? [CUSTOM_THEME]);
  const onPreviewChange =
    overrides?.onPreviewChange ?? vi.fn<(draft: AppearancePreviewDraft | null) => void>();
  const onNotify = overrides?.onNotify ?? vi.fn<(message: string) => void>();
  const onError = overrides?.onError ?? vi.fn<(message: string) => void>();

  const result = render(
    <AppearanceTab
      appearance={overrides?.appearance ?? BASE_APPEARANCE}
      customThemes={overrides?.customThemes ?? [CUSTOM_THEME]}
      desktopPrefs={overrides && "desktopPrefs" in overrides ? overrides.desktopPrefs! : BASE_PREFS}
      busyDesktop={overrides?.busyDesktop ?? false}
      onUpdateDesktopPref={onUpdateDesktopPref}
      onUpdateAppearance={onUpdateAppearance}
      onSelectTheme={onSelectTheme}
      onRefreshThemes={onRefreshThemes}
      onPreviewChange={onPreviewChange}
      onNotify={onNotify}
      onError={onError}
    />,
  );

  return {
    ...result,
    onUpdateDesktopPref,
    onUpdateAppearance,
    onSelectTheme,
    onRefreshThemes,
    onPreviewChange,
    onNotify,
    onError,
  };
}

describe("AppearanceTab", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("switches cleanly between Themes, Theme Studio, and Display sub-views", () => {
    renderTab();

    const nav = screen.getByRole("group", { name: "Appearance views" });
    expect(within(nav).getByRole("button", { name: "Themes" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(screen.getByRole("switch", { name: /preview before applying/i })).toBeInTheDocument();

    fireEvent.click(within(nav).getByRole("button", { name: "Theme Studio" }));
    expect(within(nav).getByRole("button", { name: "Theme Studio" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(screen.getByLabelText("Theme name")).toBeInTheDocument();

    fireEvent.click(within(nav).getByRole("button", { name: "Display" }));
    expect(within(nav).getByRole("button", { name: "Display" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(screen.getByRole("group", { name: "UI font" })).toBeInTheDocument();
  });

  it("clears live preview when switching from Themes (with Preview mode active) to Display, and passes null accentOverride while previewing", () => {
    const { onPreviewChange } = renderTab();

    fireEvent.click(screen.getByRole("switch", { name: /preview before applying/i }));
    fireEvent.click(screen.getByRole("button", { name: /matcha cream/i }));

    expect(onPreviewChange).toHaveBeenLastCalledWith({
      appearance: {
        ...BASE_APPEARANCE,
        activeThemeId: "matcha-cream",
        accentOverride: null,
      },
    });

    const nav = screen.getByRole("group", { name: "Appearance views" });
    fireEvent.click(within(nav).getByRole("button", { name: "Display" }));

    expect(onPreviewChange).toHaveBeenLastCalledWith(null);
  });

  it("clears live preview when unmounting while previewing", () => {
    const { unmount, onPreviewChange } = renderTab();

    fireEvent.click(screen.getByRole("switch", { name: /preview before applying/i }));
    fireEvent.click(screen.getByRole("button", { name: /lavender mist/i }));
    expect(onPreviewChange).toHaveBeenLastCalledWith({
      appearance: {
        ...BASE_APPEARANCE,
        activeThemeId: "lavender-mist",
        accentOverride: null,
      },
    });

    unmount();
    expect(onPreviewChange).toHaveBeenLastCalledWith(null);
  });

  it("clears gallery preview when appearance.activeThemeId changes externally", () => {
    const onPreviewChange = vi.fn<(draft: AppearancePreviewDraft | null) => void>();
    const { rerender } = render(
      <AppearanceTab
        appearance={BASE_APPEARANCE}
        customThemes={[CUSTOM_THEME]}
        desktopPrefs={BASE_PREFS}
        busyDesktop={false}
        onUpdateDesktopPref={vi.fn(async () => {})}
        onUpdateAppearance={vi.fn()}
        onSelectTheme={vi.fn()}
        onRefreshThemes={vi.fn(async () => [CUSTOM_THEME])}
        onPreviewChange={onPreviewChange}
        onNotify={vi.fn()}
        onError={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole("switch", { name: /preview before applying/i }));
    fireEvent.click(screen.getByRole("button", { name: /lavender mist/i }));
    expect(screen.getByText(/previewing "lavender mist"/i)).toBeInTheDocument();

    rerender(
      <AppearanceTab
        appearance={{ ...BASE_APPEARANCE, activeThemeId: "light" }}
        customThemes={[CUSTOM_THEME]}
        desktopPrefs={BASE_PREFS}
        busyDesktop={false}
        onUpdateDesktopPref={vi.fn(async () => {})}
        onUpdateAppearance={vi.fn()}
        onSelectTheme={vi.fn()}
        onRefreshThemes={vi.fn(async () => [CUSTOM_THEME])}
        onPreviewChange={onPreviewChange}
        onNotify={vi.fn()}
        onError={vi.fn()}
      />,
    );

    expect(screen.queryByText(/previewing "lavender mist"/i)).not.toBeInTheDocument();
    expect(onPreviewChange).toHaveBeenLastCalledWith(null);
  });

  it("previews draft custom themes in Theme Studio and clears preview on Escape", () => {
    const { onPreviewChange } = renderTab();

    const nav = screen.getByRole("group", { name: "Appearance views" });
    fireEvent.click(within(nav).getByRole("button", { name: "Theme Studio" }));

    const previewCheckbox = screen.getByRole("checkbox", { name: /preview across whole app/i });
    fireEvent.click(previewCheckbox);

    expect(previewCheckbox).toBeChecked();
    expect(onPreviewChange).toHaveBeenLastCalledWith(
      expect.objectContaining({
        appearance: expect.objectContaining({
          activeThemeId: "__studio_draft__",
          accentOverride: null,
        }),
        customTheme: expect.objectContaining({ id: "__studio_draft__" }),
      }),
    );

    fireEvent.keyDown(window, { key: "Escape" });

    expect(previewCheckbox).not.toBeChecked();
    expect(onPreviewChange).toHaveBeenLastCalledWith(null);
  });

  it("opens Theme Studio preloaded with a custom theme when clicking Edit on its card", () => {
    renderTab();

    fireEvent.click(screen.getByRole("button", { name: "Edit Midnight Tea" }));

    const nav = screen.getByRole("group", { name: "Appearance views" });
    expect(within(nav).getByRole("button", { name: "Theme Studio" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(screen.getByLabelText("Theme name")).toHaveValue("Midnight Tea");
  });

  it("updates UI font, timer font, density, surface contrast, sidebar style, and zoom immediately in Display", () => {
    const { onUpdateAppearance, onUpdateDesktopPref } = renderTab({
      desktopPrefs: { ...BASE_PREFS, zoomFactor: 1.2 },
    });

    const nav = screen.getByRole("group", { name: "Appearance views" });
    fireEvent.click(within(nav).getByRole("button", { name: "Display" }));

    const uiFonts = screen.getByRole("group", { name: "UI font" });
    const uiFontButtons = within(uiFonts).getAllByRole("button");
    expect(uiFontButtons).toHaveLength(5);
    expect(within(uiFonts).getAllByText("Focus on what matters — 25:00")).toHaveLength(5);
    expect(within(uiFonts).getByRole("button", { name: /nunito/i }).style.fontFamily).toContain(
      "Nunito",
    );
    expect(within(uiFonts).getByRole("button", { name: /lora/i }).style.fontFamily).toContain(
      "Lora",
    );

    const timerFonts = screen.getByRole("group", { name: "Timer clock font" });
    expect(within(timerFonts).getAllByRole("button")).toHaveLength(3);
    expect(within(timerFonts).getAllByText("25:00")).toHaveLength(3);
    expect(
      within(timerFonts).getByRole("button", { name: /ibm plex mono/i }).style.fontFamily,
    ).toContain("IBM Plex Mono");

    fireEvent.click(within(uiFonts).getByRole("button", { name: /nunito/i }));
    expect(onUpdateAppearance).toHaveBeenCalledWith({ uiFont: "nunito" });

    fireEvent.click(within(timerFonts).getByRole("button", { name: /ibm plex mono/i }));
    expect(onUpdateAppearance).toHaveBeenCalledWith({ timerFont: "ibm-plex-mono" });

    fireEvent.click(
      within(screen.getByRole("group", { name: "Interface density" })).getByRole("button", {
        name: "Compact",
      }),
    );
    expect(onUpdateAppearance).toHaveBeenCalledWith({ density: "compact" });

    fireEvent.click(
      within(screen.getByRole("group", { name: "Surface contrast" })).getByRole("button", {
        name: "Crisp",
      }),
    );
    expect(onUpdateAppearance).toHaveBeenCalledWith({ surfaceContrast: "crisp" });

    fireEvent.click(
      within(screen.getByRole("group", { name: "Sidebar style" })).getByRole("button", {
        name: "Flat",
      }),
    );
    expect(onUpdateAppearance).toHaveBeenCalledWith({ sidebarStyle: "flat" });

    fireEvent.click(screen.getByRole("button", { name: "Zoom in" }));
    expect(onUpdateDesktopPref).toHaveBeenCalledWith({ zoomFactor: 1.3 });

    fireEvent.click(screen.getByRole("button", { name: "Zoom out" }));
    expect(onUpdateDesktopPref).toHaveBeenCalledWith({ zoomFactor: 1.1 });

    fireEvent.click(screen.getByRole("button", { name: "Reset" }));
    expect(onUpdateDesktopPref).toHaveBeenCalledWith({ zoomFactor: 1.0 });
  });

  it("shows Reset display defaults when display settings differ from defaults and navigates from empty Custom tab to Theme Studio", () => {
    const { onUpdateAppearance } = renderTab({
      appearance: {
        ...BASE_APPEARANCE,
        uiFont: "lora",
        density: "compact",
        sidebarStyle: "flat",
      },
      customThemes: [],
    });

    // Empty Custom tab CTA opens Theme Studio
    const filterGroup = screen.getByRole("group", { name: /filter themes/i });
    fireEvent.click(within(filterGroup).getByRole("button", { name: "Custom" }));
    fireEvent.click(screen.getByRole("button", { name: /open theme studio/i }));
    expect(screen.getByLabelText("Theme name")).toBeInTheDocument();

    // Display tab offers Reset display defaults
    const nav = screen.getByRole("group", { name: "Appearance views" });
    fireEvent.click(within(nav).getByRole("button", { name: "Display" }));
    fireEvent.click(screen.getByRole("button", { name: /reset display defaults/i }));
    expect(onUpdateAppearance).toHaveBeenCalledWith({
      uiFont: "inter",
      timerFont: "jetbrains-mono",
      density: "comfortable",
      surfaceContrast: "default",
      sidebarStyle: "tinted",
    });
  });

  it("wires Theme Studio create/export through api and refreshes themes", async () => {
    const created: CustomThemeRecord = {
      ...CUSTOM_THEME,
      id: "custom:01jtest.focustheme",
      name: "Warm Carbon Copy",
    };
    const createCustomTheme = vi.fn(async () => created);
    const exportCustomThemeFile = vi.fn(async () => '{"name":"Midnight Tea"}');
    const saveJsonFile = vi.fn(async () => "C:/Themes/midnight-tea.focustheme");
    mockApi({
      createCustomTheme: createCustomTheme as never,
      exportCustomThemeFile: exportCustomThemeFile as never,
      saveJsonFile: saveJsonFile as never,
    });

    const onRefreshThemes = vi.fn(async () => [CUSTOM_THEME, created]);
    const onSelectTheme = vi.fn();
    const onNotify = vi.fn();
    renderTab({ onRefreshThemes, onSelectTheme, onNotify });

    const nav = screen.getByRole("group", { name: "Appearance views" });
    fireEvent.click(within(nav).getByRole("button", { name: "Theme Studio" }));

    fireEvent.click(screen.getByRole("button", { name: "Save theme" }));
    await waitFor(() => expect(createCustomTheme).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(onRefreshThemes).toHaveBeenCalledTimes(1));
    expect(onSelectTheme).toHaveBeenCalledWith(created.id);

    fireEvent.change(screen.getByLabelText("Saved custom theme"), {
      target: { value: CUSTOM_THEME.id },
    });
    fireEvent.click(screen.getByRole("button", { name: "Export" }));
    await waitFor(() => expect(exportCustomThemeFile).toHaveBeenCalledWith(CUSTOM_THEME.id));
    await waitFor(() =>
      expect(saveJsonFile).toHaveBeenCalledWith(
        "midnight-tea.focustheme",
        '{"name":"Midnight Tea"}',
        "focustheme",
        "Export custom theme",
      ),
    );
    expect(onNotify).toHaveBeenCalledWith("Saved theme to C:/Themes/midnight-tea.focustheme");
  });
});
