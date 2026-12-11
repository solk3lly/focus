(() => {
  const THEME_COLORS = {light: "#f5f4ee", dark: "#131715"};
  const VALID_APPEARANCE = new Set(["auto", "light", "dark"]);
  const VALID_ACCENT = new Set(["spruce", "cobalt", "ochre"]);

  function readStorage(storage, key) {
    try {
      return storage ? storage.getItem(key) : null;
    } catch {
      return null;
    }
  }

  function parseJsonObject(raw) {
    if (typeof raw !== "string" || !raw) return null;
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : null;
    } catch {
      return null;
    }
  }

  let storage = null;
  try {
    storage = globalThis.localStorage ?? null;
  } catch {
    storage = null;
  }

  const canonical = parseJsonObject(readStorage(storage, "focus:appearance"));
  const appearance = canonical && VALID_APPEARANCE.has(canonical.appearance) ? canonical.appearance : "auto";
  const accent = canonical && VALID_ACCENT.has(canonical.accent) ? canonical.accent : "spruce";

  const prefersDark = Boolean(globalThis.matchMedia?.("(prefers-color-scheme: dark)")?.matches);
  const resolvedMode = appearance === "auto" ? (prefersDark ? "dark" : "light") : appearance;

  const root = document.documentElement;
  root.dataset.appearance = appearance;
  root.dataset.resolvedMode = resolvedMode;
  root.dataset.accent = accent;

  const meta = document.querySelector("[data-theme-color]");
  if (meta) meta.setAttribute("content", THEME_COLORS[resolvedMode]);
})();
