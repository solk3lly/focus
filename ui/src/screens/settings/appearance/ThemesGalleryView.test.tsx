import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AppearanceSettings, CustomThemeRecord, UpdateAppearanceInput } from "../../../types";
import { BUILTIN_THEMES, PASTEL_ACCENT_PRESETS } from "../../../utils/builtinThemes";
import { pickReadableInk } from "../../../utils/contrast";
import { ThemesGalleryView } from "./ThemesGalleryView";

const BASE_APPEARANCE: AppearanceSettings = {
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

const CUSTOM_DARK_THEME: CustomThemeRecord = {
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

function renderControlledGallery(options?: {
  appearance?: AppearanceSettings;
  customThemes?: CustomThemeRecord[];
  initialPreviewThemeId?: string | null;
  onSelectTheme?: ReturnType<typeof vi.fn<(themeId: string) => void>>;
  onPreviewTheme?: ReturnType<typeof vi.fn<(themeId: string | null) => void>>;
  onUpdateAppearance?: ReturnType<typeof vi.fn<(patch: UpdateAppearanceInput) => void>>;
  onEditCustomTheme?: ReturnType<typeof vi.fn<(themeId: string) => void>>;
  onDuplicateCustomTheme?: ReturnType<typeof vi.fn<(themeId: string) => void>>;
}) {
  const onSelectTheme = options?.onSelectTheme ?? vi.fn<(themeId: string) => void>();
  const onPreviewTheme = options?.onPreviewTheme ?? vi.fn<(themeId: string | null) => void>();
  const onUpdateAppearance =
    options?.onUpdateAppearance ?? vi.fn<(patch: UpdateAppearanceInput) => void>();
  const customThemes = options?.customThemes ?? [CUSTOM_DARK_THEME];
  const initialAppearance = options?.appearance ?? BASE_APPEARANCE;

  function Harness() {
    const [previewThemeId, setPreviewThemeId] = useState<string | null>(
      options?.initialPreviewThemeId ?? null,
    );
    return (
      <ThemesGalleryView
        appearance={initialAppearance}
        customThemes={customThemes}
        previewThemeId={previewThemeId}
        onSelectTheme={onSelectTheme}
        onPreviewTheme={(next) => {
          setPreviewThemeId(next);
          onPreviewTheme(next);
        }}
        onUpdateAppearance={onUpdateAppearance}
        onEditCustomTheme={options?.onEditCustomTheme}
        onDuplicateCustomTheme={options?.onDuplicateCustomTheme}
      />
    );
  }

  return {
    ...render(<Harness />),
    onSelectTheme,
    onPreviewTheme,
    onUpdateAppearance,
  };
}

describe("ThemesGalleryView", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("renders all 12 built-in theme mini-cards plus saved custom themes with 8 swatches and live CSS color tokens", () => {
    const onEditCustomTheme = vi.fn();
    const onDuplicateCustomTheme = vi.fn();

    render(
      <ThemesGalleryView
        appearance={BASE_APPEARANCE}
        customThemes={[CUSTOM_DARK_THEME]}
        previewThemeId={null}
        onSelectTheme={vi.fn()}
        onPreviewTheme={vi.fn()}
        onUpdateAppearance={vi.fn()}
        onEditCustomTheme={onEditCustomTheme}
        onDuplicateCustomTheme={onDuplicateCustomTheme}
      />,
    );

    const cards = screen.getAllByRole("article");
    expect(cards).toHaveLength(BUILTIN_THEMES.length + 1);

    for (const theme of BUILTIN_THEMES) {
      const card = cards.find((el) => el.getAttribute("data-theme-id") === theme.id);
      expect(card, `missing card for ${theme.id}`).toBeDefined();
      expect(card!.style.getPropertyValue("--card-canvas")).toBe(theme.colors["--canvas-bg"]);
      expect(card!.style.getPropertyValue("--card-sidebar")).toBe(theme.colors["--sidebar-bg"]);
      expect(card!.style.getPropertyValue("--card-surface")).toBe(theme.colors["--surface"]);
      expect(card!.style.getPropertyValue("--card-border")).toBe(theme.colors["--border-subtle"]);
      expect(card!.style.getPropertyValue("--card-text")).toBe(theme.colors["--text-primary"]);
      expect(card!.style.getPropertyValue("--card-accent")).toBe(theme.colors["--accent"]);
      expect(card!.style.getPropertyValue("--card-accent-ink")).toBe(
        pickReadableInk(theme.colors["--accent"]),
      );
      expect(card!.querySelectorAll("[data-theme-swatch]")).toHaveLength(8);
    }

    const activeCard = cards.find((el) => el.getAttribute("data-theme-id") === "dark")!;
    expect(within(activeCard).getByText("Active")).toBeInTheDocument();

    const customCard = cards.find(
      (el) => el.getAttribute("data-theme-id") === CUSTOM_DARK_THEME.id,
    )!;
    expect(within(customCard).getByText("Midnight Tea")).toBeInTheDocument();
    expect(customCard.querySelectorAll("[data-theme-swatch]")).toHaveLength(8);
    expect(within(customCard).getByRole("button", { name: /edit/i })).toBeInTheDocument();
    expect(within(customCard).getByRole("button", { name: /duplicate/i })).toBeInTheDocument();
    expect(within(activeCard).queryByRole("button", { name: /edit/i })).not.toBeInTheDocument();
  });

  it("filters visible theme cards with All, Light, Dark, and Custom tabs", async () => {
    const user = userEvent.setup();
    renderControlledGallery();

    const filterGroup = screen.getByRole("group", { name: /filter themes/i });
    const lightCount = BUILTIN_THEMES.filter((t) => t.base === "light").length;
    const darkCount = BUILTIN_THEMES.filter((t) => t.base === "dark").length + 1;

    await user.click(within(filterGroup).getByRole("button", { name: "Light" }));
    const lightCards = screen.getAllByRole("article");
    expect(lightCards).toHaveLength(lightCount);
    expect(lightCards.map((c) => c.getAttribute("data-theme-id"))).toContain("matcha-cream");
    expect(lightCards.map((c) => c.getAttribute("data-theme-id"))).not.toContain("lavender-dusk");

    await user.click(within(filterGroup).getByRole("button", { name: "Dark" }));
    const darkCards = screen.getAllByRole("article");
    expect(darkCards).toHaveLength(darkCount);
    expect(darkCards.map((c) => c.getAttribute("data-theme-id"))).toContain("lavender-dusk");
    expect(darkCards.map((c) => c.getAttribute("data-theme-id"))).toContain(CUSTOM_DARK_THEME.id);
    expect(darkCards.map((c) => c.getAttribute("data-theme-id"))).not.toContain("matcha-cream");

    await user.click(within(filterGroup).getByRole("button", { name: "Custom" }));
    const customCards = screen.getAllByRole("article");
    expect(customCards).toHaveLength(1);
    expect(customCards[0]).toHaveAttribute("data-theme-id", CUSTOM_DARK_THEME.id);

    await user.click(within(filterGroup).getByRole("button", { name: "All" }));
    expect(screen.getAllByRole("article")).toHaveLength(BUILTIN_THEMES.length + 1);
  });

  it("invokes onEditCustomTheme and onDuplicateCustomTheme on custom cards", async () => {
    const user = userEvent.setup();
    const onEditCustomTheme = vi.fn();
    const onDuplicateCustomTheme = vi.fn();
    const onSelectTheme = vi.fn();

    renderControlledGallery({
      onSelectTheme,
      onEditCustomTheme,
      onDuplicateCustomTheme,
    });

    const customCard = screen
      .getAllByRole("article")
      .find((el) => el.getAttribute("data-theme-id") === CUSTOM_DARK_THEME.id)!;

    await user.click(within(customCard).getByRole("button", { name: /edit/i }));
    await user.click(within(customCard).getByRole("button", { name: /duplicate/i }));

    expect(onEditCustomTheme).toHaveBeenCalledWith(CUSTOM_DARK_THEME.id);
    expect(onDuplicateCustomTheme).toHaveBeenCalledWith(CUSTOM_DARK_THEME.id);
    expect(onSelectTheme).not.toHaveBeenCalled();
  });

  it("applies a theme immediately when preview toggle is OFF (default)", async () => {
    const user = userEvent.setup();
    const { onSelectTheme, onPreviewTheme } = renderControlledGallery();

    const previewSwitch = screen.getByRole("switch", { name: /preview before applying/i });
    expect(previewSwitch).not.toBeChecked();

    await user.click(screen.getByRole("button", { name: /matcha cream/i }));

    expect(onSelectTheme).toHaveBeenCalledWith("matcha-cream");
    expect(onPreviewTheme).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: /apply theme/i })).not.toBeInTheDocument();
  });

  it("supports optional live preview, applying, cancelling, Escape, toggling off, and unmount cleanup", async () => {
    const user = userEvent.setup();
    const { onSelectTheme, onPreviewTheme, unmount } = renderControlledGallery();

    const previewSwitch = screen.getByRole("switch", { name: /preview before applying/i });
    await user.click(previewSwitch);
    expect(previewSwitch).toBeChecked();

    // Clicking Lavender Dusk previews instead of applying
    await user.click(screen.getByRole("button", { name: /lavender dusk/i }));
    expect(onPreviewTheme).toHaveBeenCalledWith("lavender-dusk");
    expect(onSelectTheme).not.toHaveBeenCalled();
    expect(screen.getByText(/previewing "lavender dusk"/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /apply theme/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^cancel$/i })).toBeInTheDocument();

    // Apply theme commits selection and clears preview
    await user.click(screen.getByRole("button", { name: /apply theme/i }));
    expect(onSelectTheme).toHaveBeenCalledWith("lavender-dusk");
    expect(onPreviewTheme).toHaveBeenLastCalledWith(null);
    expect(screen.queryByText(/previewing "lavender dusk"/i)).not.toBeInTheDocument();

    // Cancel clears preview
    await user.click(screen.getByRole("button", { name: /matcha cream/i }));
    expect(screen.getByText(/previewing "matcha cream"/i)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /^cancel$/i }));
    expect(onPreviewTheme).toHaveBeenLastCalledWith(null);
    expect(screen.queryByText(/previewing "matcha cream"/i)).not.toBeInTheDocument();

    // Escape clears preview
    await user.click(screen.getByRole("button", { name: /sky paper/i }));
    expect(screen.getByText(/previewing "sky paper"/i)).toBeInTheDocument();
    await user.keyboard("{Escape}");
    expect(onPreviewTheme).toHaveBeenLastCalledWith(null);

    // Toggling preview mode OFF clears preview
    await user.click(screen.getByRole("button", { name: /butter linen/i }));
    expect(screen.getByText(/previewing "butter linen"/i)).toBeInTheDocument();
    await user.click(previewSwitch);
    expect(onPreviewTheme).toHaveBeenLastCalledWith(null);

    // Re-enable preview, start previewing, and unmount -> clears preview
    await user.click(previewSwitch);
    await user.click(screen.getByRole("button", { name: /rose cocoa/i }));
    expect(onPreviewTheme).toHaveBeenLastCalledWith("rose-cocoa");
    unmount();
    expect(onPreviewTheme).toHaveBeenLastCalledWith(null);
  });

  it("renders polarity-aware accent presets and emits preset, default, and custom hex updates", async () => {
    const user = userEvent.setup();
    const onUpdateAppearance = vi.fn<(patch: UpdateAppearanceInput) => void>();

    const { rerender } = render(
      <ThemesGalleryView
        appearance={{ ...BASE_APPEARANCE, activeThemeId: "matcha-cream", accentOverride: "preset:sky" }}
        customThemes={[]}
        previewThemeId={null}
        onSelectTheme={vi.fn()}
        onPreviewTheme={vi.fn()}
        onUpdateAppearance={onUpdateAppearance}
      />,
    );

    const skyPreset = PASTEL_ACCENT_PRESETS.find((p) => p.id === "preset:sky")!;
    const skyBtnLight = screen.getByRole("button", { name: "Sky" });
    expect(skyBtnLight).toHaveAttribute("aria-pressed", "true");
    expect(skyBtnLight.getAttribute("data-swatch-hex")).toBe(skyPreset.lightHex);

    await user.click(screen.getByRole("button", { name: "Sky" }));
    expect(onUpdateAppearance).toHaveBeenCalledWith({ accentOverride: "preset:sky" });

    await user.click(screen.getByRole("button", { name: /theme default/i }));
    expect(onUpdateAppearance).toHaveBeenCalledWith({ accentOverride: null });

    const hexInput = screen.getByRole("textbox", { name: /custom accent hex/i });
    // Focusing and blurring the hex input without changing it does not flatten Theme default or preset
    onUpdateAppearance.mockClear();
    await user.click(hexInput);
    await user.tab();
    expect(onUpdateAppearance).not.toHaveBeenCalled();

    await user.clear(hexInput);
    await user.type(hexInput, "#A18CD1");
    expect(onUpdateAppearance).toHaveBeenCalledWith({ accentOverride: "#A18CD1" });

    // Supports #RGB and bare RGB shorthand expansion on Enter/Blur without committing mid-typing
    onUpdateAppearance.mockClear();
    await user.clear(hexInput);
    await user.type(hexInput, "#5a8");
    expect(onUpdateAppearance).not.toHaveBeenCalled();
    await user.keyboard("{Enter}");
    expect(onUpdateAppearance).toHaveBeenCalledWith({ accentOverride: "#55AA88" });

    onUpdateAppearance.mockClear();
    await user.clear(hexInput);
    await user.type(hexInput, "abc");
    await user.tab();
    expect(onUpdateAppearance).toHaveBeenCalledWith({ accentOverride: "#AABBCC" });

    // Switching base to dark renders darkHex for preset buttons
    rerender(
      <ThemesGalleryView
        appearance={{ ...BASE_APPEARANCE, activeThemeId: "dark", accentOverride: "preset:sky" }}
        customThemes={[]}
        previewThemeId={null}
        onSelectTheme={vi.fn()}
        onPreviewTheme={vi.fn()}
        onUpdateAppearance={onUpdateAppearance}
      />,
    );

    expect(screen.getByRole("button", { name: "Sky" }).getAttribute("data-swatch-hex")).toBe(
      skyPreset.darkHex,
    );
  });

  it("debounces native color picker drags by 150ms and cancels pending updates on preset click or theme switch", () => {
    vi.useFakeTimers();
    const onUpdateAppearance = vi.fn<(patch: UpdateAppearanceInput) => void>();

    const { rerender } = render(
      <ThemesGalleryView
        appearance={BASE_APPEARANCE}
        customThemes={[]}
        previewThemeId={null}
        onSelectTheme={vi.fn()}
        onPreviewTheme={vi.fn()}
        onUpdateAppearance={onUpdateAppearance}
      />,
    );

    const colorPicker = screen.getByLabelText(/custom accent color/i);
    fireEvent.input(colorPicker, { target: { value: "#aa6644" } });
    expect(colorPicker).toHaveValue("#aa6644");
    fireEvent.input(colorPicker, { target: { value: "#bb7755" } });
    expect(colorPicker).toHaveValue("#bb7755");
    expect(onUpdateAppearance).not.toHaveBeenCalled();

    vi.advanceTimersByTime(149);
    expect(onUpdateAppearance).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);
    expect(onUpdateAppearance).toHaveBeenCalledTimes(1);
    expect(onUpdateAppearance).toHaveBeenCalledWith({ accentOverride: "#BB7755" });

    // Selecting a preset cancels a pending color picker update
    fireEvent.input(colorPicker, { target: { value: "#cc8866" } });
    fireEvent.click(screen.getByRole("button", { name: /theme default/i }));
    vi.advanceTimersByTime(200);
    expect(onUpdateAppearance).toHaveBeenCalledTimes(2);
    expect(onUpdateAppearance).toHaveBeenLastCalledWith({ accentOverride: null });

    // Typing an incomplete hex string cancels a pending color picker update
    fireEvent.input(colorPicker, { target: { value: "#eeaa88" } });
    const hexInput = screen.getByRole("textbox", { name: /custom accent hex/i });
    fireEvent.change(hexInput, { target: { value: "#12" } });
    vi.advanceTimersByTime(200);
    expect(onUpdateAppearance).toHaveBeenCalledTimes(2);

    // Switching themes externally cancels a pending color picker update
    fireEvent.input(colorPicker, { target: { value: "#dd9977" } });
    rerender(
      <ThemesGalleryView
        appearance={{ ...BASE_APPEARANCE, activeThemeId: "matcha-cream" }}
        customThemes={[]}
        previewThemeId={null}
        onSelectTheme={vi.fn()}
        onPreviewTheme={vi.fn()}
        onUpdateAppearance={onUpdateAppearance}
      />,
    );
    vi.advanceTimersByTime(200);
    expect(onUpdateAppearance).toHaveBeenCalledTimes(2);
  });

  it("disables accent override controls during active preview and re-enables them after Cancel or Apply", async () => {
    const user = userEvent.setup();
    const { onUpdateAppearance } = renderControlledGallery();

    const previewSwitch = screen.getByRole("switch", { name: /preview before applying/i });
    await user.click(previewSwitch);

    // Start previewing Lavender Dusk
    await user.click(screen.getByRole("button", { name: /lavender dusk/i }));
    expect(screen.getByText(/apply or cancel preview to change accent override/i)).toBeInTheDocument();

    const defaultBtn = screen.getByRole("button", { name: /theme default/i });
    const skyBtn = screen.getByRole("button", { name: "Sky" });
    const colorPicker = screen.getByLabelText(/custom accent color/i);
    const hexInput = screen.getByRole("textbox", { name: /custom accent hex/i });

    expect(defaultBtn).toBeDisabled();
    expect(skyBtn).toBeDisabled();
    expect(colorPicker).toBeDisabled();
    expect(hexInput).toBeDisabled();
    expect(onUpdateAppearance).not.toHaveBeenCalled();

    // Cancel re-enables accent controls and removes the inline notice
    await user.click(screen.getByRole("button", { name: /^cancel$/i }));
    expect(screen.queryByText(/apply or cancel preview to change accent override/i)).not.toBeInTheDocument();
    expect(defaultBtn).toBeEnabled();
    expect(skyBtn).toBeEnabled();
    expect(colorPicker).toBeEnabled();
    expect(hexInput).toBeEnabled();

    // Preview again, then Apply re-enables accent controls
    await user.click(screen.getByRole("button", { name: /matcha cream/i }));
    expect(skyBtn).toBeDisabled();
    await user.click(screen.getByRole("button", { name: /apply theme/i }));
    expect(screen.queryByText(/apply or cancel preview to change accent override/i)).not.toBeInTheDocument();
    expect(skyBtn).toBeEnabled();
    await user.click(skyBtn);
    expect(onUpdateAppearance).toHaveBeenCalledWith({ accentOverride: "preset:sky" });
  });

  it("updates Dark/Light quick-toggle dropdowns with a single mutation and clears active preview", async () => {
    const user = userEvent.setup();
    const onSelectTheme = vi.fn<(themeId: string) => void>();
    const onPreviewTheme = vi.fn<(themeId: string | null) => void>();
    const onUpdateAppearance = vi.fn<(patch: UpdateAppearanceInput) => void>();

    const { rerender } = render(
      <ThemesGalleryView
        appearance={BASE_APPEARANCE}
        customThemes={[CUSTOM_DARK_THEME]}
        previewThemeId="matcha-cream"
        onSelectTheme={onSelectTheme}
        onPreviewTheme={onPreviewTheme}
        onUpdateAppearance={onUpdateAppearance}
      />,
    );

    const darkSelect = screen.getByLabelText(/dark mode theme/i);
    const lightSelect = screen.getByLabelText(/light mode theme/i);

    const darkOptions = within(darkSelect).getAllByRole("option");
    expect(darkOptions).toHaveLength(
      BUILTIN_THEMES.filter((t) => t.base === "dark").length + 1,
    );
    const lightOptions = within(lightSelect).getAllByRole("option");
    expect(lightOptions).toHaveLength(BUILTIN_THEMES.filter((t) => t.base === "light").length);

    // Changing dark default while active theme is dark clears preview and calls ONLY onSelectTheme
    await user.selectOptions(darkSelect, "lavender-dusk");
    expect(onPreviewTheme).toHaveBeenCalledWith(null);
    expect(onSelectTheme).toHaveBeenCalledTimes(1);
    expect(onSelectTheme).toHaveBeenCalledWith("lavender-dusk");
    expect(onUpdateAppearance).not.toHaveBeenCalled();

    onPreviewTheme.mockClear();
    onUpdateAppearance.mockClear();
    onSelectTheme.mockClear();

    // Changing light default while active theme is dark updates pref WITHOUT switching active theme
    await user.selectOptions(lightSelect, "matcha-cream");
    expect(onPreviewTheme).toHaveBeenCalledWith(null);
    expect(onUpdateAppearance).toHaveBeenCalledTimes(1);
    expect(onUpdateAppearance).toHaveBeenCalledWith({ defaultLightThemeId: "matcha-cream" });
    expect(onSelectTheme).not.toHaveBeenCalled();

    onUpdateAppearance.mockClear();
    onSelectTheme.mockClear();

    // Changing light default while active theme is a pastel light theme calls ONLY onSelectTheme
    rerender(
      <ThemesGalleryView
        appearance={{ ...BASE_APPEARANCE, activeThemeId: "sky-paper" }}
        customThemes={[CUSTOM_DARK_THEME]}
        previewThemeId={null}
        onSelectTheme={onSelectTheme}
        onPreviewTheme={onPreviewTheme}
        onUpdateAppearance={onUpdateAppearance}
      />,
    );

    await user.selectOptions(lightSelect, "matcha-cream");
    expect(onSelectTheme).toHaveBeenCalledTimes(1);
    expect(onSelectTheme).toHaveBeenCalledWith("matcha-cream");
    expect(onUpdateAppearance).not.toHaveBeenCalled();
  });

  it("shows Open Theme Studio CTA in empty Custom tab, guards redundant active-card clicks, and reverts hex on Escape", async () => {
    const user = userEvent.setup();
    const onOpenStudio = vi.fn();
    const onSelectTheme = vi.fn<(themeId: string) => void>();
    const onPreviewTheme = vi.fn<(themeId: string | null) => void>();

    render(
      <ThemesGalleryView
        appearance={BASE_APPEARANCE}
        customThemes={[]}
        previewThemeId={null}
        onSelectTheme={onSelectTheme}
        onPreviewTheme={onPreviewTheme}
        onUpdateAppearance={vi.fn()}
        onOpenStudio={onOpenStudio}
      />,
    );

    // Clicking already-active theme with no accentOverride is a clean no-op
    await user.click(screen.getByRole("button", { name: /warm carbon/i }));
    expect(onSelectTheme).not.toHaveBeenCalled();

    // Pressing Escape in accent hex input reverts partial edit cleanly
    const hexInput = screen.getByRole("textbox", { name: /custom accent hex/i });
    await user.clear(hexInput);
    await user.type(hexInput, "#12");
    await user.keyboard("{Escape}");
    expect(hexInput).toHaveValue("#DF7443");

    // Empty Custom filter shows Open Theme Studio CTA
    const filterGroup = screen.getByRole("group", { name: /filter themes/i });
    await user.click(within(filterGroup).getByRole("button", { name: "Custom" }));
    await user.click(screen.getByRole("button", { name: /open theme studio/i }));
    expect(onOpenStudio).toHaveBeenCalledTimes(1);
  });
});
