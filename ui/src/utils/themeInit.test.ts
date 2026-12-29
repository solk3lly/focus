import themeInit from "../../public/theme-init.js?raw";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** Runs theme-init.js as the page does, on a computer set to light or dark. */
function start(system: "light" | "dark") {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query === `(prefers-color-scheme: ${system})`,
  }));
  new Function(themeInit)();
  return document.documentElement.dataset.theme;
}

describe("theme before the app loads", () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => {
    vi.unstubAllGlobals();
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

  it("follows the computer on the first launch", () => {
    expect(start("light")).toBe("light");
    expect(start("dark")).toBe("dark");
  });

  it("keeps a saved theme whatever the computer uses", () => {
    localStorage.setItem("focus_theme", "dark");
    expect(start("light")).toBe("dark");
    localStorage.setItem("focus_theme", "light");
    expect(start("dark")).toBe("light");
  });

  it("keeps the base of a saved custom theme", () => {
    localStorage.setItem(
      "focus_active_theme_payload",
      JSON.stringify({ id: "midnight", base: "dark" }),
    );
    expect(start("light")).toBe("dark");
  });

  it("restores full focus_appearance_payload attributes and CSS tokens before paint", () => {
    localStorage.setItem(
      "focus_appearance_payload",
      JSON.stringify({
        themeId: "peach-milk",
        base: "light",
        colors: {
          "--canvas-bg": "#FBF5F2",
          "--sidebar-bg": "#F5E9E3",
          "--sidebar-active": "#EEDBD2",
          "--surface": "#F6ECE7",
          "--surface-hover": "#EFE1DA",
          "--border-subtle": "#E8D6CE",
          "--border-strong": "#D4BCB2",
          "--text-primary": "#2C201E",
          "--text-secondary": "#5A4642",
          "--text-muted": "#6D5752",
          "--accent": "#F7E8EC",
        },
        swatches: {
          "--swatch-1": "#647FA8",
        },
        derived: {
          accentText: "#161615",
          accentFg: "#8B4E5E",
          accentHover: "color-mix(in srgb, #F7E8EC 88%, black)",
          accentSoft: "color-mix(in srgb, #F7E8EC 14%, transparent)",
        },
        uiFont: "lora",
        timerFont: "ibm-plex-mono",
        density: "compact",
        surfaceContrast: "crisp",
        sidebarStyle: "flat",
      }),
    );

    expect(start("dark")).toBe("light");
    const root = document.documentElement;
    expect(root.dataset.density).toBe("compact");
    expect(root.dataset.contrast).toBe("crisp");
    expect(root.dataset.sidebarStyle).toBe("flat");
    expect(root.dataset.uiFont).toBe("lora");
    expect(root.dataset.timerFont).toBe("ibm-plex-mono");
    expect(root.style.colorScheme).toBe("light");
    expect(root.style.getPropertyValue("--canvas-bg")).toBe("#FBF5F2");
    expect(root.style.getPropertyValue("--accent")).toBe("#F7E8EC");
    expect(root.style.getPropertyValue("--accent-text")).toBe("#161615");
    expect(root.style.getPropertyValue("--btn-primary-ink")).toBe("#161615");
    expect(root.style.getPropertyValue("--accent-fg")).toBe("#8B4E5E");
    expect(root.style.getPropertyValue("--swatch-1")).toBe("#647FA8");
  });

  it("ignores corrupted JSON in focus_appearance_payload and falls back to OS theme", () => {
    localStorage.setItem("focus_appearance_payload", "{not-valid-json");
    expect(() => start("light")).not.toThrow();
    expect(document.documentElement.dataset.theme).toBe("light");
  });

  it("ignores corrupted JSON in legacy focus_active_theme_payload and still sets data-theme", () => {
    localStorage.setItem("focus_active_theme_payload", "{broken-legacy");
    expect(() => start("light")).not.toThrow();
    expect(document.documentElement.dataset.theme).toBe("light");
    expect(document.documentElement.style.colorScheme).toBe("light");
  });

  it("ignores unsafe color values in focus_appearance_payload", () => {
    localStorage.setItem(
      "focus_appearance_payload",
      JSON.stringify({
        themeId: "dark",
        base: "dark",
        colors: {
          "--canvas-bg": "url(https://evil.test/x)",
          "--accent": "#94D1B0",
        },
        swatches: {
          "--swatch-1": "expression(alert(1))",
        },
        derived: {
          accentText: "#161615",
          accentFg: "#94D1B0",
          accentHover: "url(https://evil.test/y)",
          accentSoft: "color-mix(in srgb, #94D1B0 14%, transparent)",
        },
        uiFont: "inter",
        timerFont: "jetbrains-mono",
        density: "comfortable",
        surfaceContrast: "default",
        sidebarStyle: "tinted",
      }),
    );

    expect(start("light")).toBe("dark");
    expect(document.documentElement.style.getPropertyValue("--canvas-bg")).toBe("");
    expect(document.documentElement.style.getPropertyValue("--swatch-1")).toBe("");
    expect(document.documentElement.style.getPropertyValue("--accent-hover")).toBe(
      "color-mix(in srgb, #94D1B0 88%, white)",
    );
    expect(document.documentElement.style.getPropertyValue("--accent")).toBe("#94D1B0");
  });

  it("accepts rgb() and hsl() inside derived color-mix() values and rejects unsafe expressions", () => {
    localStorage.setItem(
      "focus_appearance_payload",
      JSON.stringify({
        themeId: "custom:hsl.focustheme",
        base: "light",
        colors: { "--accent": "hsl(340, 80%, 92%)" },
        swatches: {},
        derived: {
          accentText: "#161615",
          accentFg: "#7A4252",
          accentHover: "color-mix(in srgb, hsl(340, 80%, 92%) 88%, black)",
          accentSoft: "color-mix(in srgb, rgb(255, 255, 255) 14%, transparent)",
        },
        uiFont: "inter",
        timerFont: "jetbrains-mono",
        density: "comfortable",
        surfaceContrast: "default",
        sidebarStyle: "tinted",
      }),
    );

    expect(start("dark")).toBe("light");
    expect(document.documentElement.style.getPropertyValue("--accent-hover")).toBe(
      "color-mix(in srgb, hsl(340, 80%, 92%) 88%, black)",
    );
    expect(document.documentElement.style.getPropertyValue("--accent-soft")).toBe(
      "color-mix(in srgb, rgb(255, 255, 255) 14%, transparent)",
    );

    localStorage.setItem(
      "focus_appearance_payload",
      JSON.stringify({
        themeId: "custom:bad.focustheme",
        base: "light",
        colors: { "--accent": "#3E7659" },
        swatches: {},
        derived: {
          accentText: "#FFFFFF",
          accentFg: "#3E7659",
          accentHover: "color-mix(in srgb, url(https://evil.test/x) 88%, black)",
          accentSoft: "color-mix(in srgb, var(--evil) 14%, transparent)",
        },
        uiFont: "inter",
        timerFont: "jetbrains-mono",
        density: "comfortable",
        surfaceContrast: "default",
        sidebarStyle: "tinted",
      }),
    );
    start("dark");
    expect(document.documentElement.style.getPropertyValue("--accent-hover")).toBe(
      "color-mix(in srgb, #3E7659 88%, black)",
    );
    expect(document.documentElement.style.getPropertyValue("--accent-soft")).toBe(
      "color-mix(in srgb, #3E7659 14%, transparent)",
    );
  });
});
