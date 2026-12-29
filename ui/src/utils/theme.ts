import type {
  AppearanceSettings,
  CustomThemeRecord,
  DensityMode,
  ResolvedAppearancePayload,
  SidebarStyleMode,
  SurfaceContrastMode,
  TimerFontId,
  UiFontId,
} from "../types";
import { getBuiltinTheme, resolveAccentOverrideHex } from "./builtinThemes";
import { ensureContrastOnCanvas, pickReadableInk } from "./contrast";

export const APPEARANCE_CACHE_KEY = "focus_appearance_payload";

export const DEFAULT_APPEARANCE_SETTINGS: AppearanceSettings = {
  activeThemeId: "dark",
  defaultDarkThemeId: "dark",
  defaultLightThemeId: "light",
  accentOverride: null,
  uiFont: "inter",
  timerFont: "jetbrains-mono",
  density: "comfortable",
  surfaceContrast: "default",
  sidebarStyle: "tinted",
  updatedAt: "",
};

const UI_FONTS = new Set<UiFontId>(["inter", "plus-jakarta-sans", "nunito", "lora", "system"]);
const TIMER_FONTS = new Set<TimerFontId>(["jetbrains-mono", "ibm-plex-mono", "match-ui"]);
const DENSITIES = new Set<DensityMode>(["compact", "comfortable", "spacious"]);
const SURFACE_CONTRASTS = new Set<SurfaceContrastMode>(["soft", "default", "crisp"]);
const SIDEBAR_STYLES = new Set<SidebarStyleMode>(["tinted", "flat"]);

const CORE_TOKEN_KEYS = new Set([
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
]);

const SWATCH_TOKEN_KEYS = new Set([
  "--swatch-1",
  "--swatch-2",
  "--swatch-3",
  "--swatch-4",
  "--swatch-5",
  "--swatch-6",
  "--swatch-7",
  "--swatch-8",
]);

const MANAGED_VARS = [
  "--canvas-bg",
  "--sidebar-bg",
  "--sidebar-active",
  "--surface",
  "--surface-hover",
  "--surface-active",
  "--border-subtle",
  "--border",
  "--border-strong",
  "--raw-border-subtle",
  "--raw-border-strong",
  "--text-primary",
  "--text-main",
  "--text-secondary",
  "--text-muted",
  "--raw-text-muted",
  "--accent",
  "--accent-hover",
  "--accent-soft",
  "--accent-text",
  "--accent-fg",
  "--btn-primary-bg",
  "--btn-primary-ink",
  "--btn-primary-hover",
  "--card-bg",
  "--surface-subtle",
  "--hover-bg",
  "--active-nav-bg",
  "--ink",
  "--ink-secondary",
  "--ink-muted",
  "--muted-soft",
  "--sidebar-surface",
  "--sidebar-ink",
  "--sidebar-secondary",
  "--sidebar-muted",
  "--sidebar-hover",
  "--sidebar-border",
  "--sidebar-border-strong",
  "--bg",
  "--bg-subtle",
  "--bg-hover",
  "--bg-active",
  "--muted",
  "--running",
  "--surface-inverse",
  "--ink-inverse",
  "--swatch-1",
  "--swatch-2",
  "--swatch-3",
  "--swatch-4",
  "--swatch-5",
  "--swatch-6",
  "--swatch-7",
  "--swatch-8",
] as const;

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

const SAFE_COLOR_BODY =
  "(?:#[0-9a-fA-F]{3,8}|rgba?\\(\\s*[0-9.%\\s,/]+\\)|hsla?\\(\\s*[0-9.%\\s,/+-]+(?:deg|rad|grad|turn)?[0-9.%\\s,/]*\\))";
const SAFE_COLOR_RE = new RegExp(`^${SAFE_COLOR_BODY}$`, "i");
const SAFE_COLOR_MIX_RE = new RegExp(
  `^color-mix\\(\\s*in srgb,\\s*(?:${SAFE_COLOR_BODY}|transparent|black|white)(?:\\s+[0-9.]+%)?\\s*,\\s*(?:${SAFE_COLOR_BODY}|transparent|black|white)(?:\\s+[0-9.]+%)?\\s*\\)$`,
  "i",
);

function isSafeCssColor(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const v = value.trim();
  if (!v || v.length > 64) return false;
  if (/[;{}<>]|url\(|var\(|expression\(/i.test(v)) return false;
  return SAFE_COLOR_RE.test(v);
}

function isSafeDerivedColor(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const v = value.trim();
  if (!v || v.length > 128) return false;
  if (/[;{}<>]|url\(|var\(|expression\(/i.test(v)) return false;
  return isSafeCssColor(v) || SAFE_COLOR_MIX_RE.test(v);
}

function setCoreTokenWithAliases(
  root: HTMLElement,
  token: string,
  value: string,
  base: "dark" | "light",
): void {
  root.style.setProperty(token, value);
  switch (token) {
    case "--canvas-bg":
      root.style.setProperty("--bg", value);
      root.style.setProperty("--sidebar-surface", value);
      root.style.setProperty("--ink-inverse", value);
      break;
    case "--sidebar-active":
      root.style.setProperty("--surface-active", value);
      root.style.setProperty("--active-nav-bg", value);
      root.style.setProperty("--bg-active", value);
      break;
    case "--surface":
      root.style.setProperty("--card-bg", value);
      root.style.setProperty("--surface-subtle", value);
      root.style.setProperty("--bg-subtle", value);
      break;
    case "--surface-hover":
      root.style.setProperty("--hover-bg", value);
      root.style.setProperty("--bg-hover", value);
      root.style.setProperty("--sidebar-hover", value);
      break;
    case "--border-subtle":
      root.style.setProperty("--border", value);
      root.style.setProperty("--sidebar-border", value);
      root.style.setProperty("--raw-border-subtle", value);
      break;
    case "--border-strong":
      root.style.setProperty("--sidebar-border-strong", value);
      root.style.setProperty("--raw-border-strong", value);
      break;
    case "--text-primary":
      root.style.setProperty("--text-main", value);
      root.style.setProperty("--ink", value);
      root.style.setProperty("--sidebar-ink", value);
      root.style.setProperty("--surface-inverse", value);
      break;
    case "--text-secondary":
      root.style.setProperty("--ink-secondary", value);
      root.style.setProperty("--sidebar-secondary", value);
      break;
    case "--text-muted":
      root.style.setProperty("--ink-muted", value);
      root.style.setProperty("--muted", value);
      root.style.setProperty("--muted-soft", value);
      root.style.setProperty("--sidebar-muted", value);
      root.style.setProperty("--raw-text-muted", value);
      break;
    case "--accent":
      root.style.setProperty("--running", value);
      root.style.setProperty("--btn-primary-bg", value);
      root.style.setProperty(
        "--accent-hover",
        `color-mix(in srgb, ${value} 88%, ${base === "light" ? "black" : "white"})`,
      );
      root.style.setProperty(
        "--btn-primary-hover",
        `color-mix(in srgb, ${value} 88%, ${base === "light" ? "black" : "white"})`,
      );
      root.style.setProperty(
        "--accent-soft",
        `color-mix(in srgb, ${value} 14%, transparent)`,
      );
      break;
  }
}

export function resolveAppearancePayload(
  settings: AppearanceSettings,
  customThemes: readonly CustomThemeRecord[],
): ResolvedAppearancePayload {
  const builtin = getBuiltinTheme(settings.activeThemeId);
  const custom = builtin
    ? undefined
    : customThemes.find((theme) => theme.id === settings.activeThemeId);
  const fallback = getBuiltinTheme("dark")!;

  const base: "dark" | "light" = builtin
    ? builtin.base
    : custom
      ? custom.base === "light"
        ? "light"
        : "dark"
      : fallback.base;
  const themeId = builtin ? builtin.id : custom ? custom.id : fallback.id;
  const baseDefaults = getBuiltinTheme(base)!;

  const colors: Record<string, string> = { ...baseDefaults.colors };
  const swatches: Record<string, string> = { ...baseDefaults.swatches };

  const sourceColors = builtin ? builtin.colors : custom?.colors;
  if (sourceColors) {
    for (const [token, value] of Object.entries(sourceColors)) {
      if (CORE_TOKEN_KEYS.has(token) && typeof value === "string" && isSafeCssColor(value)) {
        colors[token] = value.trim();
      }
    }
  }

  const sourceSwatches = builtin ? builtin.swatches : custom?.swatches;
  if (sourceSwatches) {
    for (const [token, value] of Object.entries(sourceSwatches)) {
      if (SWATCH_TOKEN_KEYS.has(token) && typeof value === "string" && isSafeCssColor(value)) {
        swatches[token] = value.trim();
      }
    }
  }

  const overrideAccent = resolveAccentOverrideHex(settings.accentOverride, base);
  if (overrideAccent) {
    colors["--accent"] = overrideAccent;
  }

  const accent = colors["--accent"];
  const canvasBg = colors["--canvas-bg"];
  const textPrimary = colors["--text-primary"];
  const accentText = pickReadableInk(accent);
  const accentFg = ensureContrastOnCanvas(accent, canvasBg, textPrimary, 4.5);
  const accentHover = `color-mix(in srgb, ${accent} 88%, ${base === "light" ? "black" : "white"})`;
  const accentSoft = `color-mix(in srgb, ${accent} 14%, transparent)`;

  return {
    themeId,
    base,
    accentOverride: settings.accentOverride,
    updatedAt: settings.updatedAt,
    colors,
    swatches,
    derived: {
      accentText,
      accentFg,
      accentHover,
      accentSoft,
    },
    uiFont: UI_FONTS.has(settings.uiFont) ? settings.uiFont : "inter",
    timerFont: TIMER_FONTS.has(settings.timerFont) ? settings.timerFont : "jetbrains-mono",
    density: DENSITIES.has(settings.density) ? settings.density : "comfortable",
    surfaceContrast: SURFACE_CONTRASTS.has(settings.surfaceContrast)
      ? settings.surfaceContrast
      : "default",
    sidebarStyle: SIDEBAR_STYLES.has(settings.sidebarStyle) ? settings.sidebarStyle : "tinted",
  };
}

export function applyAppearanceToDocument(payload: ResolvedAppearancePayload): void {
  const root = document.documentElement;
  for (const key of MANAGED_VARS) {
    root.style.removeProperty(key);
  }

  const base = payload.base === "light" ? "light" : "dark";
  root.dataset.theme = base;
  root.dataset.density = DENSITIES.has(payload.density) ? payload.density : "comfortable";
  root.dataset.contrast = SURFACE_CONTRASTS.has(payload.surfaceContrast)
    ? payload.surfaceContrast
    : "default";
  root.dataset.sidebarStyle = SIDEBAR_STYLES.has(payload.sidebarStyle)
    ? payload.sidebarStyle
    : "tinted";
  root.dataset.uiFont = UI_FONTS.has(payload.uiFont) ? payload.uiFont : "inter";
  root.dataset.timerFont = TIMER_FONTS.has(payload.timerFont)
    ? payload.timerFont
    : "jetbrains-mono";
  root.style.colorScheme = base;

  if (isPlainRecord(payload.colors)) {
    for (const [token, value] of Object.entries(payload.colors)) {
      if (!CORE_TOKEN_KEYS.has(token) || !isSafeCssColor(value)) {
        continue;
      }
      setCoreTokenWithAliases(root, token, value.trim(), base);
    }
  }

  if (isPlainRecord(payload.derived)) {
    if (isSafeCssColor(payload.derived.accentText)) {
      const accentText = payload.derived.accentText.trim();
      root.style.setProperty("--accent-text", accentText);
      root.style.setProperty("--btn-primary-ink", accentText);
    }
    if (isSafeCssColor(payload.derived.accentFg)) {
      root.style.setProperty("--accent-fg", payload.derived.accentFg.trim());
    }
    if (isSafeDerivedColor(payload.derived.accentHover)) {
      const accentHover = payload.derived.accentHover.trim();
      root.style.setProperty("--accent-hover", accentHover);
      root.style.setProperty("--btn-primary-hover", accentHover);
    }
    if (isSafeDerivedColor(payload.derived.accentSoft)) {
      root.style.setProperty("--accent-soft", payload.derived.accentSoft.trim());
    }
  }

  if (isPlainRecord(payload.swatches)) {
    for (const [token, value] of Object.entries(payload.swatches)) {
      if (!SWATCH_TOKEN_KEYS.has(token) || !isSafeCssColor(value)) {
        continue;
      }
      root.style.setProperty(token, value.trim());
    }
  }
}

export function persistAppearanceCache(payload: ResolvedAppearancePayload): void {
  try {
    localStorage.setItem("focus_theme", payload.base);
    localStorage.setItem(APPEARANCE_CACHE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage failures in restricted contexts.
  }
}

export function readAppearanceCache(): ResolvedAppearancePayload | null {
  try {
    const raw = localStorage.getItem(APPEARANCE_CACHE_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!isPlainRecord(parsed)) return null;
    if (
      typeof parsed.themeId !== "string" ||
      (parsed.base !== "dark" && parsed.base !== "light") ||
      !isPlainRecord(parsed.colors) ||
      !isPlainRecord(parsed.swatches) ||
      !isPlainRecord(parsed.derived)
    ) {
      return null;
    }
    const { accentText, accentFg, accentHover, accentSoft } = parsed.derived;
    if (
      typeof accentText !== "string" ||
      typeof accentFg !== "string" ||
      typeof accentHover !== "string" ||
      typeof accentSoft !== "string"
    ) {
      return null;
    }
    return parsed as unknown as ResolvedAppearancePayload;
  } catch {
    return null;
  }
}
