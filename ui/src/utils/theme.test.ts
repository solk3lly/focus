import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { AppearanceSettings, CustomThemeRecord } from "../types";
import { getBuiltinTheme } from "./builtinThemes";
import { contrastRatio } from "./contrast";
import {
  DEFAULT_APPEARANCE_SETTINGS,
  applyAppearanceToDocument,
  persistAppearanceCache,
  readAppearanceCache,
  resolveAppearancePayload,
} from "./theme";

function makeSettings(overrides: Partial<AppearanceSettings> = {}): AppearanceSettings {
  return {
    ...DEFAULT_APPEARANCE_SETTINGS,
    ...overrides,
  };
}

describe("atomic appearance resolver and DOM writer", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    localStorage.clear();
    const root = document.documentElement;
    root.removeAttribute("style");
    for (const attr of [
      "data-theme",
      "data-density",
      "data-contrast",
      "data-sidebar-style",
      "data-ui-font",
      "data-timer-font",
    ]) {
      root.removeAttribute(attr);
    }
  });

  it("resolves builtin pastel theme with matching swatches and WCAG contrast ink", () => {
    const matchaSlate = resolveAppearancePayload(
      makeSettings({ activeThemeId: "matcha-slate" }),
      [],
    );
    expect(matchaSlate.themeId).toBe("matcha-slate");
    expect(matchaSlate.base).toBe("dark");
    expect(matchaSlate.derived.accentText).toBe("#161615");
    expect(matchaSlate.swatches).toEqual(getBuiltinTheme("matcha-slate")!.swatches);

    const matchaCream = resolveAppearancePayload(
      makeSettings({ activeThemeId: "matcha-cream" }),
      [],
    );
    expect(matchaCream.themeId).toBe("matcha-cream");
    expect(matchaCream.base).toBe("light");
    expect(matchaCream.derived.accentText).toBe("#FFFFFF");
    expect(matchaCream.swatches).toEqual(getBuiltinTheme("matcha-cream")!.swatches);
  });

  it("applies preset accent override calibrated to base polarity", () => {
    const lightSky = resolveAppearancePayload(
      makeSettings({ activeThemeId: "matcha-cream", accentOverride: "preset:sky" }),
      [],
    );
    expect(lightSky.colors["--accent"]).toBe("#3F72A3");

    const darkSky = resolveAppearancePayload(
      makeSettings({ activeThemeId: "matcha-slate", accentOverride: "preset:sky" }),
      [],
    );
    expect(darkSky.colors["--accent"]).toBe("#94C2ED");
    expect(darkSky.derived.accentText).toBe("#161615");
  });

  it("handles pale custom accent override with dark ink and readable accentFg", () => {
    const payload = resolveAppearancePayload(
      makeSettings({ activeThemeId: "peach-milk", accentOverride: "#F7E8EC" }),
      [],
    );
    expect(payload.colors["--accent"]).toBe("#F7E8EC");
    expect(payload.derived.accentText).toBe("#161615");
    expect(contrastRatio(payload.derived.accentFg, "#FBF5F2")).toBeGreaterThanOrEqual(4.5);

    applyAppearanceToDocument(payload);
    const style = document.documentElement.style;
    expect(style.getPropertyValue("--accent")).toBe("#F7E8EC");
    expect(style.getPropertyValue("--accent-text")).toBe("#161615");
    expect(style.getPropertyValue("--btn-primary-ink")).toBe("#161615");
    expect(style.getPropertyValue("--accent-fg")).toBe(payload.derived.accentFg);
  });

  it("falls back cleanly to dark when activeThemeId is unknown or deleted", () => {
    const darkTheme = getBuiltinTheme("dark")!;
    const payload = resolveAppearancePayload(
      makeSettings({ activeThemeId: "custom:deleted.focustheme" }),
      [],
    );
    expect(payload.themeId).toBe("dark");
    expect(payload.base).toBe("dark");
    expect(payload.colors).toEqual(darkTheme.colors);
    expect(payload.swatches).toEqual(darkTheme.swatches);
  });

  it("resolves custom theme merged over its base builtin defaults", () => {
    const custom: CustomThemeRecord = {
      id: "custom:studio.focustheme",
      name: "Studio",
      author: "Ada",
      base: "light",
      colors: {
        "--canvas-bg": "#FAF8F6",
        "--accent": "#4A6FA5",
      },
      swatches: {
        "--swatch-1": "#336699",
      },
      createdAt: "2026-12-29T00:00:00Z",
      updatedAt: "2026-12-29T00:00:00Z",
    };

    const payload = resolveAppearancePayload(
      makeSettings({ activeThemeId: custom.id }),
      [custom],
    );
    const lightDefaults = getBuiltinTheme("light")!;
    expect(payload.themeId).toBe(custom.id);
    expect(payload.base).toBe("light");
    expect(payload.colors["--canvas-bg"]).toBe("#FAF8F6");
    expect(payload.colors["--accent"]).toBe("#4A6FA5");
    expect(payload.colors["--sidebar-bg"]).toBe(lightDefaults.colors["--sidebar-bg"]);
    expect(payload.swatches["--swatch-1"]).toBe("#336699");
    expect(payload.swatches["--swatch-2"]).toBe(lightDefaults.swatches["--swatch-2"]);
  });

  it("applyAppearanceToDocument clears stale properties and sets all data attributes atomically", () => {
    const custom: CustomThemeRecord = {
      id: "custom:warm.focustheme",
      name: "Warm",
      author: null,
      base: "light",
      colors: {
        "--canvas-bg": "#FEF9F3",
        "--accent": "#5A7D7C",
        "--border-subtle": "#E6DDD3",
      },
      swatches: {
        "--swatch-1": "#112233",
      },
      createdAt: "2026-12-29T00:00:00Z",
      updatedAt: "2026-12-29T00:00:00Z",
    };

    const customPayload = resolveAppearancePayload(
      makeSettings({
        activeThemeId: custom.id,
        density: "compact",
        surfaceContrast: "crisp",
        sidebarStyle: "flat",
        uiFont: "lora",
        timerFont: "match-ui",
      }),
      [custom],
    );
    applyAppearanceToDocument(customPayload);
    const root = document.documentElement;
    expect(root.dataset.theme).toBe("light");
    expect(root.dataset.density).toBe("compact");
    expect(root.dataset.contrast).toBe("crisp");
    expect(root.dataset.sidebarStyle).toBe("flat");
    expect(root.dataset.uiFont).toBe("lora");
    expect(root.dataset.timerFont).toBe("match-ui");
    expect(root.style.colorScheme).toBe("light");
    expect(root.style.getPropertyValue("--canvas-bg")).toBe("#FEF9F3");
    expect(root.style.getPropertyValue("--swatch-1")).toBe("#112233");

    // Simulate a stale managed CSS property left from a prior update.
    root.style.setProperty("--sidebar-active", "#ABCDEF");

    const darkPayload = resolveAppearancePayload(DEFAULT_APPEARANCE_SETTINGS, []);
    const darkDefaults = getBuiltinTheme("dark")!;
    applyAppearanceToDocument(darkPayload);

    expect(root.dataset.theme).toBe("dark");
    expect(root.dataset.density).toBe("comfortable");
    expect(root.dataset.contrast).toBe("default");
    expect(root.dataset.sidebarStyle).toBe("tinted");
    expect(root.dataset.uiFont).toBe("inter");
    expect(root.dataset.timerFont).toBe("jetbrains-mono");
    expect(root.style.colorScheme).toBe("dark");
    expect(root.style.getPropertyValue("--canvas-bg")).toBe(darkDefaults.colors["--canvas-bg"]);
    expect(root.style.getPropertyValue("--accent")).toBe(darkDefaults.colors["--accent"]);
    expect(root.style.getPropertyValue("--sidebar-active")).toBe(
      darkDefaults.colors["--sidebar-active"],
    );
    expect(root.style.getPropertyValue("--swatch-1")).toBe(darkDefaults.swatches["--swatch-1"]);
  });

  it("persists and reads appearance cache safely", () => {
    const payload = resolveAppearancePayload(
      makeSettings({ activeThemeId: "sky-paper", density: "spacious" }),
      [],
    );
    persistAppearanceCache(payload);
    expect(readAppearanceCache()).toEqual(payload);
    expect(localStorage.getItem("focus_theme")).toBe("light");

    localStorage.setItem("focus_appearance_payload", "{broken");
    expect(readAppearanceCache()).toBeNull();
  });

  it("ensures accentFg on Warm Alabaster meets 4.5:1 while keeping raw accent", () => {
    const payload = resolveAppearancePayload(makeSettings({ activeThemeId: "light" }), []);
    expect(payload.colors["--accent"]).toBe("#C84B31");
    expect(contrastRatio(payload.derived.accentFg, "#F4F2ED")).toBeGreaterThanOrEqual(4.5);
  });

  it("rejects valid-JSON malformed cache shapes and guards applyAppearanceToDocument", () => {
    const malformedPayloads = [
      { themeId: "dark", base: "dark", colors: {}, swatches: {}, derived: {} },
      { themeId: "dark", base: "dark", colors: {}, swatches: {}, derived: [] },
      {
        themeId: "dark",
        base: "dark",
        colors: [],
        swatches: {},
        derived: {
          accentText: "#161615",
          accentFg: "#DF7443",
          accentHover: "#EA8556",
          accentSoft: "rgba(223, 116, 67, 0.15)",
        },
      },
      {
        themeId: "dark",
        base: "dark",
        colors: {},
        swatches: null,
        derived: {
          accentText: "#161615",
          accentFg: 123,
          accentHover: "#EA8556",
          accentSoft: "rgba(223, 116, 67, 0.15)",
        },
      },
    ];

    for (const candidate of malformedPayloads) {
      localStorage.setItem("focus_appearance_payload", JSON.stringify(candidate));
      expect(readAppearanceCache()).toBeNull();
    }

    const basePayload = resolveAppearancePayload(DEFAULT_APPEARANCE_SETTINGS, []);
    expect(() =>
      applyAppearanceToDocument({ ...basePayload, derived: {} as never }),
    ).not.toThrow();
    expect(() =>
      applyAppearanceToDocument({
        ...basePayload,
        colors: null as never,
        swatches: [] as never,
        derived: null as never,
      }),
    ).not.toThrow();
  });

  it("resolves and applies custom themes using rgb() and hsl() accents with readable derived colors", () => {
    const rgbCustom: CustomThemeRecord = {
      id: "custom:rgb.focustheme",
      name: "RGB Light",
      author: null,
      base: "light",
      colors: {
        "--canvas-bg": "rgb(251, 245, 242)",
        "--accent": "rgb(255, 255, 255)",
      },
      swatches: {},
      createdAt: "2026-12-29T00:00:00Z",
      updatedAt: "2026-12-29T00:00:00Z",
    };
    const rgbPayload = resolveAppearancePayload(
      makeSettings({ activeThemeId: rgbCustom.id }),
      [rgbCustom],
    );
    expect(rgbPayload.derived.accentText).toBe("#161615");
    expect(contrastRatio(rgbPayload.derived.accentFg, rgbCustom.colors["--canvas-bg"])).toBeGreaterThanOrEqual(4.5);
    applyAppearanceToDocument(rgbPayload);
    expect(document.documentElement.style.getPropertyValue("--accent-text")).toBe("#161615");
    expect(document.documentElement.style.getPropertyValue("--accent-hover")).toBe(
      "color-mix(in srgb, rgb(255, 255, 255) 88%, black)",
    );
    expect(document.documentElement.style.getPropertyValue("--accent-soft")).toBe(
      "color-mix(in srgb, rgb(255, 255, 255) 14%, transparent)",
    );

    const hslCustom: CustomThemeRecord = {
      id: "custom:hsl.focustheme",
      name: "HSL Pastel",
      author: null,
      base: "light",
      colors: {
        "--canvas-bg": "#FBF5F2",
        "--accent": "hsl(340, 80%, 92%)",
      },
      swatches: {},
      createdAt: "2026-12-29T00:00:00Z",
      updatedAt: "2026-12-29T00:00:00Z",
    };
    const hslPayload = resolveAppearancePayload(
      makeSettings({ activeThemeId: hslCustom.id }),
      [hslCustom],
    );
    expect(hslPayload.derived.accentText).toBe("#161615");
    expect(contrastRatio(hslPayload.derived.accentFg, "#FBF5F2")).toBeGreaterThanOrEqual(4.5);
    applyAppearanceToDocument(hslPayload);
    expect(document.documentElement.style.getPropertyValue("--accent-hover")).toBe(
      "color-mix(in srgb, hsl(340, 80%, 92%) 88%, black)",
    );
    expect(document.documentElement.style.getPropertyValue("--accent-soft")).toBe(
      "color-mix(in srgb, hsl(340, 80%, 92%) 14%, transparent)",
    );
  });
});
