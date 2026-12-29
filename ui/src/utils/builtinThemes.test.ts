import { describe, expect, it } from "vitest";
import { CURATED_SWATCHES } from "../types";
import {
  BUILTIN_THEMES,
  PASTEL_ACCENT_PRESETS,
  getBuiltinTheme,
  getThemeDisplayName,
  resolveAccentOverrideHex,
  resolveSwatchColor,
  type BuiltinThemeDefinition,
  type CoreColorTokenKey,
  type SwatchTokenKey,
} from "./builtinThemes";
import {
  contrastGrade,
  contrastRatio,
  ensureContrastOnCanvas,
  generateMatchingPastelSwatches,
  parseColorRgb,
  parseHexRgb,
  pickReadableInk,
  relativeLuminance,
} from "./contrast";

const EXPECTED_THEME_IDS = [
  "dark",
  "light",
  "matcha-cream",
  "matcha-slate",
  "lavender-mist",
  "lavender-dusk",
  "peach-milk",
  "rose-cocoa",
  "sky-paper",
  "starlight-blue",
  "butter-linen",
  "honey-espresso",
] as const;

const EXPECTED_PRESET_IDS = [
  "preset:matcha",
  "preset:lavender",
  "preset:peach",
  "preset:sky",
  "preset:honey",
  "preset:rose",
  "preset:mint",
  "preset:periwinkle",
] as const;

const CORE_KEYS: CoreColorTokenKey[] = [
  "--canvas-bg",
  "--sidebar-bg",
  "--sidebar-active",
  "--surface",
  "--surface-hover",
  "--border-subtle",
  "--border-strong",
  "--text-primary",
  "--text-secondary",
  "--text-muted",
  "--accent",
];

const SWATCH_KEYS: SwatchTokenKey[] = [
  "--swatch-1",
  "--swatch-2",
  "--swatch-3",
  "--swatch-4",
  "--swatch-5",
  "--swatch-6",
  "--swatch-7",
  "--swatch-8",
];

const HEX_6_RE = /^#[0-9A-F]{6}$/;

describe("contrast utilities", () => {
  it("parses 3-digit and 6-digit hex strings and rejects invalid inputs", () => {
    expect(parseHexRgb("#161615")).toEqual([22, 22, 21]);
    expect(parseHexRgb("#fff")).toEqual([255, 255, 255]);
    expect(parseHexRgb("  #0a1b2c  ")).toEqual([10, 27, 44]);
    expect(parseHexRgb("#12345")).toBeNull();
    expect(parseHexRgb("#12345678")).toBeNull();
    expect(parseHexRgb("rgb(0,0,0)")).toBeNull();
    expect(parseHexRgb("")).toBeNull();
  });

  it("parses hex, rgb/rgba, and hsl/hsla color syntaxes in parseColorRgb", () => {
    expect(parseColorRgb("#fff")).toEqual([255, 255, 255]);
    expect(parseColorRgb("#abcd")).toEqual([170, 187, 204]);
    expect(parseColorRgb("#11223380")).toEqual([17, 34, 51]);
    expect(parseColorRgb("rgb(255, 255, 255)")).toEqual([255, 255, 255]);
    expect(parseColorRgb("rgba(10, 20, 30, 0.4)")).toEqual([10, 20, 30]);
    expect(parseColorRgb("rgb(100% 0% 50% / 80%)")).toEqual([255, 0, 128]);
    expect(parseColorRgb("hsl(0.5turn, 100%, 50%)")).toEqual([0, 255, 255]);
    expect(parseColorRgb("hsl(200grad 100% 50% / 0.5)")).toEqual([0, 255, 255]);
    expect(parseColorRgb("hsl(3.14159265rad, 100%, 50%)")).toEqual([0, 255, 255]);
    expect(parseColorRgb("hsla(-20deg, 80%, 50%, 0.7)")).toEqual(parseColorRgb("hsl(340, 80%, 50%)"));
    expect(parseColorRgb("rgb(255, 255)")).toBeNull();
    expect(parseColorRgb("rgb(10px, 0, 0)")).toBeNull();
    expect(parseColorRgb("hsl(10, 50, 50)")).toBeNull();
    expect(parseColorRgb("not-a-color")).toBeNull();
  });

  it("picks readable ink and accessible accent foregrounds for rgb() and hsl() colors", () => {
    expect(pickReadableInk("rgb(255, 255, 255)")).toBe("#161615");
    expect(pickReadableInk("rgb(10, 10, 10)")).toBe("#FFFFFF");
    expect(pickReadableInk("hsl(340, 80%, 92%)")).toBe("#161615");
    const resolvedFg = ensureContrastOnCanvas("hsl(340, 80%, 92%)", "#FBF5F2", "#2C201E");
    expect(contrastRatio(resolvedFg, "#FBF5F2")).toBeGreaterThanOrEqual(4.5);
  });

  it("computes WCAG relative luminance and contrast ratio accurately", () => {
    expect(relativeLuminance("#000000")).toBeCloseTo(0, 6);
    expect(relativeLuminance("#FFFFFF")).toBeCloseTo(1, 6);
    expect(contrastRatio("#000000", "#FFFFFF")).toBeCloseTo(21, 5);
    expect(contrastRatio("#C84B31", "#F4F2ED")).toBeCloseTo(4.17, 1);
  });

  it("grades contrast ratios against WCAG thresholds", () => {
    expect(contrastGrade(7.0)).toBe("AAA");
    expect(contrastGrade(9.5)).toBe("AAA");
    expect(contrastGrade(4.5)).toBe("AA");
    expect(contrastGrade(6.99)).toBe("AA");
    expect(contrastGrade(4.49)).toBe("Low");
    expect(contrastGrade(1.2)).toBe("Low");
  });

  it("handles pale custom accent edge case on light canvas", () => {
    expect(pickReadableInk("#F7E8EC")).toBe("#161615");
    expect(contrastRatio(pickReadableInk("#F7E8EC"), "#F7E8EC")).toBeGreaterThanOrEqual(4.5);
    const resolvedFg = ensureContrastOnCanvas("#F7E8EC", "#FBF5F2", "#2C201E");
    expect(resolvedFg).toMatch(HEX_6_RE);
    expect(contrastRatio(resolvedFg, "#FBF5F2")).toBeGreaterThanOrEqual(4.5);
  });

  it("picks white ink for deep accents and preserves already-accessible accents", () => {
    expect(pickReadableInk("#3E7659")).toBe("#FFFFFF");
    expect(pickReadableInk("#161615")).toBe("#FFFFFF");
    expect(ensureContrastOnCanvas("#94D1B0", "#161B18", "#EBF2ED")).toBe("#94D1B0");
  });

  it("generates 8 distinct valid pastel swatches for dark and light bases", () => {
    for (const [accent, base] of [
      ["#94D1B0", "dark"],
      ["#3E7659", "light"],
      ["#808080", "dark"],
    ] as const) {
      const swatches = generateMatchingPastelSwatches(accent, base);
      const values = SWATCH_KEYS.map((key) => swatches[key]);
      expect(values).toHaveLength(8);
      for (const hex of values) {
        expect(hex).toMatch(HEX_6_RE);
      }
      expect(new Set(values).size).toBe(8);
    }
  });
});

describe("BUILTIN_THEMES", () => {
  it("contains all 12 expected themes with complete core and swatch token maps", () => {
    expect(BUILTIN_THEMES.map((t) => t.id)).toEqual([...EXPECTED_THEME_IDS]);
    for (const theme of BUILTIN_THEMES) {
      expect(getBuiltinTheme(theme.id)).toBe(theme);
      for (const key of CORE_KEYS) {
        expect(theme.colors[key]).toMatch(HEX_6_RE);
      }
      for (const key of SWATCH_KEYS) {
        expect(theme.swatches[key]).toMatch(HEX_6_RE);
      }
    }
    expect(getBuiltinTheme("missing-theme")).toBeUndefined();
  });

  it("preserves classic Warm Carbon and Warm Alabaster hex values unchanged", () => {
    const dark = getBuiltinTheme("dark")!;
    const light = getBuiltinTheme("light")!;
    expect(dark.group).toBe("classic");
    expect(dark.colors["--canvas-bg"]).toBe("#161615");
    expect(dark.colors["--accent"]).toBe("#DF7443");
    expect(light.group).toBe("classic");
    expect(light.colors["--canvas-bg"]).toBe("#F4F2ED");
    expect(light.colors["--accent"]).toBe("#C84B31");
  });

  it.each(BUILTIN_THEMES.map((t) => [t.id, t] as [string, BuiltinThemeDefinition]))(
    "meets WCAG AA contrast requirements for %s",
    (_id, theme) => {
      const canvas = theme.colors["--canvas-bg"];
      const surface = theme.colors["--surface"];
      const textPrimary = theme.colors["--text-primary"];
      const textSecondary = theme.colors["--text-secondary"];
      const textMuted = theme.colors["--text-muted"];
      const accent = theme.colors["--accent"];

      expect(contrastRatio(textPrimary, canvas)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(textPrimary, surface)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(textSecondary, canvas)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(textMuted, canvas)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(pickReadableInk(accent), accent)).toBeGreaterThanOrEqual(4.5);
      expect(
        contrastRatio(ensureContrastOnCanvas(accent, canvas, textPrimary), canvas),
      ).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(accent, canvas)).toBeGreaterThanOrEqual(3.0);

      if (theme.id !== "light") {
        expect(contrastRatio(accent, canvas)).toBeGreaterThanOrEqual(4.5);
        expect(ensureContrastOnCanvas(accent, canvas, textPrimary)).toBe(accent);
      }
    },
  );
});

describe("PASTEL_ACCENT_PRESETS", () => {
  const lightThemes = BUILTIN_THEMES.filter((t) => t.base === "light");
  const darkThemes = BUILTIN_THEMES.filter((t) => t.base === "dark");

  it("defines the exact 8 backend-validated preset IDs", () => {
    expect(PASTEL_ACCENT_PRESETS.map((p) => p.id)).toEqual([...EXPECTED_PRESET_IDS]);
  });

  it.each(PASTEL_ACCENT_PRESETS.map((p) => [p.id, p] as const))(
    "passes >= 4.5:1 on all same-polarity canvases and with readable ink for %s",
    (_id, preset) => {
      expect(preset.lightHex).toMatch(HEX_6_RE);
      expect(preset.darkHex).toMatch(HEX_6_RE);

      expect(contrastRatio(pickReadableInk(preset.lightHex), preset.lightHex)).toBeGreaterThanOrEqual(4.5);
      for (const theme of lightThemes) {
        expect(
          contrastRatio(preset.lightHex, theme.colors["--canvas-bg"]),
          `${preset.id} lightHex on ${theme.id}`,
        ).toBeGreaterThanOrEqual(4.5);
      }

      expect(contrastRatio(pickReadableInk(preset.darkHex), preset.darkHex)).toBeGreaterThanOrEqual(4.5);
      for (const theme of darkThemes) {
        expect(
          contrastRatio(preset.darkHex, theme.colors["--canvas-bg"]),
          `${preset.id} darkHex on ${theme.id}`,
        ).toBeGreaterThanOrEqual(4.5);
      }
    },
  );
});

describe("theme helpers", () => {
  it("resolves accent overrides for presets, hex values, and empty/invalid inputs", () => {
    const matcha = PASTEL_ACCENT_PRESETS.find((p) => p.id === "preset:matcha")!;
    expect(resolveAccentOverrideHex("preset:matcha", "light")).toBe(matcha.lightHex);
    expect(resolveAccentOverrideHex("preset:matcha", "dark")).toBe(matcha.darkHex);
    expect(resolveAccentOverrideHex("#ab12cd", "dark")).toBe("#AB12CD");
    expect(resolveAccentOverrideHex("preset:unknown", "dark")).toBeNull();
    expect(resolveAccentOverrideHex("not-a-color", "light")).toBeNull();
    expect(resolveAccentOverrideHex(null, "dark")).toBeNull();
    expect(resolveAccentOverrideHex(undefined, "light")).toBeNull();
  });

  it("maps all 8 canonical swatches case-insensitively and passes unknown hexes through", () => {
    CURATED_SWATCHES.forEach((swatch, index) => {
      expect(resolveSwatchColor(swatch.hex)).toBe(`var(--swatch-${index + 1})`);
      expect(resolveSwatchColor(swatch.hex.toLowerCase())).toBe(`var(--swatch-${index + 1})`);
    });
    expect(resolveSwatchColor("#123456")).toBe("#123456");
    expect(resolveSwatchColor(null)).toBe("var(--accent)");
    expect(resolveSwatchColor(undefined)).toBe("var(--accent)");
    expect(resolveSwatchColor("")).toBe("var(--accent)");
  });

  it("returns display names for built-in, custom, and missing themes", () => {
    const custom = [{ id: "custom:abc.focustheme", name: "Midnight Tea" }];
    expect(getThemeDisplayName("matcha-cream", custom)).toBe("Matcha Cream");
    expect(getThemeDisplayName("custom:abc.focustheme", custom)).toBe("Midnight Tea");
    expect(getThemeDisplayName("custom:missing.focustheme", custom)).toBe("Warm Carbon");
  });
});
