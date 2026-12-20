(() => {
  // Appearance and accent are injected onto <html> by the server from PostgreSQL.
  // No browser storage is read or written.
  const THEME_COLORS = {light: "#f5f4ee", dark: "#131715"};
  const VALID_APPEARANCE = new Set(["auto", "light", "dark"]);
  const VALID_ACCENT = new Set(["spruce", "cobalt", "ochre"]);

  const root = document.documentElement;
  if (globalThis.focusSafeMode || root.dataset.safeMode === "1" || /[?&]safe=1(?:&|$)/.test(globalThis.location?.search)) {
    Object.assign(root.dataset,{safeMode:"1",appearance:"auto",accent:"spruce"});
  }
  const appearance = VALID_APPEARANCE.has(root.dataset.appearance) ? root.dataset.appearance : "auto";
  const accent = VALID_ACCENT.has(root.dataset.accent) ? root.dataset.accent : "spruce";

  const prefersDark = Boolean(globalThis.matchMedia?.("(prefers-color-scheme: dark)")?.matches);
  const resolvedMode = appearance === "auto" ? (prefersDark ? "dark" : "light") : appearance;

  root.dataset.appearance = appearance;
  root.dataset.resolvedMode = resolvedMode;
  root.dataset.accent = accent;

  const meta = document.querySelector("[data-theme-color]");
  if (meta) meta.setAttribute("content", THEME_COLORS[resolvedMode]);
})();
