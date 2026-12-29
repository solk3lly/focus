import { afterEach, describe, expect, it, vi } from "vitest";
import themeInit from "../../public/theme-init.js?raw";
import type {
  AppearanceSettings,
  CustomThemeRecord,
  DensityMode,
  SidebarStyleMode,
  SurfaceContrastMode,
  TimerFontId,
  UiFontId,
} from "../types";
import { BUILTIN_THEMES, PASTEL_ACCENT_PRESETS } from "./builtinThemes";
import {
  contrastGrade,
  contrastRatio,
  ensureContrastOnCanvas,
  generateMatchingPastelSwatches,
  parseColorRgb,
  pickReadableInk,
} from "./contrast";
import {
  applyAppearanceToDocument,
  persistAppearanceCache,
  readAppearanceCache,
  resolveAppearancePayload,
} from "./theme";

const UI_FONTS: readonly UiFontId[] = ["inter", "plus-jakarta-sans", "nunito", "lora", "system"];
const TIMER_FONTS: readonly TimerFontId[] = ["jetbrains-mono", "ibm-plex-mono", "match-ui"];
const DENSITIES: readonly DensityMode[] = ["compact", "comfortable", "spacious"];
const CONTRASTS: readonly SurfaceContrastMode[] = ["soft", "default", "crisp"];
const SIDEBAR_STYLES: readonly SidebarStyleMode[] = ["tinted", "flat"];

function resetRootDom() {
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
}

describe("App Customization stress & fuzz suite", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    localStorage.clear();
    resetRootDom();
  });

  it("maintains WCAG contrast guarantees across all 12 built-in themes x 8 accent presets x extreme edge colors", () => {
    const extremeAccents = [
      "#000000",
      "#FFFFFF",
      "#808080",
      "#F7E8EC",
      "#FFF9D6",
      "#0A0A0A",
      "#FF00FF",
      "#00FF00",
      "#0000FF",
      "#FFFF00",
      "#5A8",
      "#123456CC",
      "rgb(255, 250, 240)",
      "rgba(10, 20, 30, 0.8)",
      "hsl(0, 0%, 98%)",
      "hsl(340deg, 85%, 92%)",
      "hsl(0.5turn 60% 45%)",
      "hsla(210, 70%, 15%, 0.9)",
    ];

    for (const theme of BUILTIN_THEMES) {
      const canvas = theme.colors["--canvas-bg"];
      const textPrimary = theme.colors["--text-primary"];
      expect(contrastRatio(textPrimary, canvas)).toBeGreaterThanOrEqual(7);

      const candidateAccents = [
        theme.colors["--accent"],
        ...PASTEL_ACCENT_PRESETS.map((p) => (theme.base === "light" ? p.lightHex : p.darkHex)),
        ...extremeAccents,
      ];

      for (const accent of candidateAccents) {
        const ink = pickReadableInk(accent);
        const inkRatio = contrastRatio(ink, accent);
        expect(Number.isFinite(inkRatio)).toBe(true);
        expect(inkRatio).toBeGreaterThanOrEqual(4.5);

        const fg = ensureContrastOnCanvas(accent, canvas, textPrimary, 4.5);
        const fgRatio = contrastRatio(fg, canvas);
        expect(Number.isFinite(fgRatio)).toBe(true);
        expect(fgRatio).toBeGreaterThanOrEqual(4.5);
        expect(["AA", "AAA"]).toContain(contrastGrade(fgRatio));
      }
    }
  });

  it("generates 8 distinct valid hex pastel swatches for extreme, non-hex, and invalid accents", () => {
    const inputs = [
      "#000000",
      "#FFFFFF",
      "#777777",
      "#DF7443",
      "#3E7659",
      "#C2AEF2",
      "rgb(120, 180, 220)",
      "hsl(280, 50%, 60%)",
      "hsl(0, 0%, 50%)",
      "not-a-color",
      "",
    ];

    for (const base of ["dark", "light"] as const) {
      for (const accent of inputs) {
        const swatches = generateMatchingPastelSwatches(accent, base);
        const values = Object.values(swatches);
        expect(values).toHaveLength(8);
        for (const hex of values) {
          expect(hex).toMatch(/^#[0-9A-F]{6}$/);
          expect(parseColorRgb(hex)).not.toBeNull();
        }
        expect(new Set(values).size).toBe(8);
      }
    }
  });

  it("rejects CSS injection payloads in both runtime theme application and pre-paint theme-init.js", () => {
    vi.stubGlobal("matchMedia", () => ({ matches: false }));
    const hostileValues = [
      "url(https://evil.test/exfil.png)",
      "expression(alert(1))",
      "#FFF; background: url(https://evil.test/x)",
      "var(--other-token)",
      "rgb(1,2,3); color: red",
      "<script>alert(1)</script>",
      "color-mix(in srgb, url(https://evil.test/x) 50%, black)",
    ];

    for (const bad of hostileValues) {
      const hostileCustom: CustomThemeRecord = {
        id: "custom:hostile.focustheme",
        name: "Hostile",
        author: null,
        base: "dark",
        colors: {
          "--canvas-bg": bad,
          "--accent": bad,
          "--text-primary": bad,
        },
        swatches: {
          "--swatch-1": bad,
        },
        createdAt: "2026-12-29T00:00:00Z",
        updatedAt: "2026-12-29T00:00:00Z",
      };

      const payload = resolveAppearancePayload(
        {
          activeThemeId: hostileCustom.id,
          defaultDarkThemeId: "dark",
          defaultLightThemeId: "light",
          accentOverride: bad,
          uiFont: "inter",
          timerFont: "jetbrains-mono",
          density: "comfortable",
          surfaceContrast: "default",
          sidebarStyle: "tinted",
          updatedAt: "2026-12-29T00:00:00Z",
        },
        [hostileCustom],
      );

      applyAppearanceToDocument(payload);
      expect(document.documentElement.getAttribute("style") ?? "").not.toContain("evil.test");
      expect(document.documentElement.getAttribute("style") ?? "").not.toContain("expression(");
      expect(document.documentElement.getAttribute("style") ?? "").not.toContain("<script>");

      // Directly poison localStorage and execute theme-init.js
      resetRootDom();
      localStorage.setItem(
        "focus_appearance_payload",
        JSON.stringify({
          ...payload,
          colors: { "--canvas-bg": bad, "--accent": bad },
          swatches: { "--swatch-1": bad },
          derived: {
            accentText: bad,
            accentFg: bad,
            accentHover: bad,
            accentSoft: bad,
          },
        }),
      );
      expect(() => new Function(themeInit)()).not.toThrow();
      const applied = document.documentElement.getAttribute("style") ?? "";
      expect(applied).not.toContain("evil.test");
      expect(applied).not.toContain("expression(");
      expect(applied).not.toContain("<script>");
    }
  });

  it("handles 250 rapid appearance switches with exact parity between applyAppearanceToDocument and theme-init.js", () => {
    vi.stubGlobal("matchMedia", () => ({ matches: false }));

    const customThemes: CustomThemeRecord[] = Array.from({ length: 24 }, (_, idx) => ({
      id: `custom:stress-${idx}.focustheme`,
      name: `Stress ${idx}`,
      author: null,
      base: idx % 2 === 0 ? "dark" : "light",
      colors: {
        "--canvas-bg": idx % 2 === 0 ? `#1${(idx % 9) + 1}1820` : `#F${(idx % 6) + 1}F4F8`,
        "--accent":
          idx % 3 === 0
            ? `hsl(${(idx * 29) % 360}, 45%, ${idx % 2 === 0 ? 72 : 42}%)`
            : `#${((idx * 37) % 200 + 30).toString(16).padStart(2, "0")}7A9C`,
      },
      swatches: {
        "--swatch-1": "#5B87B3",
        "--swatch-8": "#637C8E",
      },
      createdAt: "2026-12-29T00:00:00Z",
      updatedAt: `2026-12-29T00:00:${String(idx).padStart(2, "0")}Z`,
    }));

    for (let step = 0; step < 250; step++) {
      const themeId =
        step % 2 === 0
          ? BUILTIN_THEMES[step % BUILTIN_THEMES.length].id
          : customThemes[step % customThemes.length].id;
      const accentOverride =
        step % 3 === 0
          ? null
          : step % 3 === 1
            ? PASTEL_ACCENT_PRESETS[step % PASTEL_ACCENT_PRESETS.length].id
            : `#${((step * 53) % 256).toString(16).padStart(2, "0")}${((step * 97) % 256)
                .toString(16)
                .padStart(2, "0")}88`.toUpperCase();

      const settings: AppearanceSettings = {
        activeThemeId: themeId,
        defaultDarkThemeId: "dark",
        defaultLightThemeId: "light",
        accentOverride,
        uiFont: UI_FONTS[step % UI_FONTS.length],
        timerFont: TIMER_FONTS[step % TIMER_FONTS.length],
        density: DENSITIES[step % DENSITIES.length],
        surfaceContrast: CONTRASTS[step % CONTRASTS.length],
        sidebarStyle: SIDEBAR_STYLES[step % SIDEBAR_STYLES.length],
        updatedAt: `2026-12-29T01:${String(Math.floor(step / 60)).padStart(2, "0")}:${String(
          step % 60,
        ).padStart(2, "0")}Z`,
      };

      const resolved = resolveAppearancePayload(settings, customThemes);
      applyAppearanceToDocument(resolved);
      persistAppearanceCache(resolved);

      const roundTripped = readAppearanceCache();
      expect(roundTripped).not.toBeNull();
      expect(roundTripped?.themeId).toBe(resolved.themeId);
      expect(roundTripped?.accentOverride).toBe(accentOverride);
      expect(roundTripped?.updatedAt).toBe(settings.updatedAt);

      // Every 25th iteration, verify cold-boot theme-init.js reproduces exact DOM tokens & attributes.
      if (step % 25 === 0) {
        const root = document.documentElement;
        const expectedAttrs = {
          theme: root.dataset.theme,
          uiFont: root.dataset.uiFont,
          timerFont: root.dataset.timerFont,
          density: root.dataset.density,
          contrast: root.dataset.contrast,
          sidebarStyle: root.dataset.sidebarStyle,
        };
        const expectedCanvas = root.style.getPropertyValue("--canvas-bg");
        const expectedAccent = root.style.getPropertyValue("--accent");
        const expectedAccentText = root.style.getPropertyValue("--accent-text");
        const expectedAccentFg = root.style.getPropertyValue("--accent-fg");

        resetRootDom();
        new Function(themeInit)();

        expect(root.dataset.theme).toBe(expectedAttrs.theme);
        expect(root.dataset.uiFont).toBe(expectedAttrs.uiFont);
        expect(root.dataset.timerFont).toBe(expectedAttrs.timerFont);
        expect(root.dataset.density).toBe(expectedAttrs.density);
        expect(root.dataset.contrast).toBe(expectedAttrs.contrast);
        expect(root.dataset.sidebarStyle).toBe(expectedAttrs.sidebarStyle);
        expect(root.style.getPropertyValue("--canvas-bg")).toBe(expectedCanvas);
        expect(root.style.getPropertyValue("--accent")).toBe(expectedAccent);
        expect(root.style.getPropertyValue("--accent-text")).toBe(expectedAccentText);
        expect(root.style.getPropertyValue("--accent-fg")).toBe(expectedAccentFg);
      }
    }
  });
});
