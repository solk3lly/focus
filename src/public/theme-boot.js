(() => {
  const THEME_COLORS = {light: "#f5f4ee", dark: "#131715"};
  const VALID_APPEARANCE = new Set(["auto", "light", "dark"]);
  const LEGACY_THEME_MAP = {dark: "dark", paper: "light", light: "light", lavender: "light"};
  const ACCENT_MAP = {
    spruce: "spruce",
    cobalt: "cobalt",
    ochre: "ochre",
    hijau: "spruce",
    biru: "cobalt",
    jingga: "ochre",
    ungu: "spruce",
  };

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

  let appearance = null;
  let accent = null;

  const canonical = parseJsonObject(readStorage(storage, "focus:appearance"));
  if (canonical) {
    if (VALID_APPEARANCE.has(canonical.appearance)) appearance = canonical.appearance;
    if (Object.hasOwn(ACCENT_MAP, canonical.accent)) accent = ACCENT_MAP[canonical.accent];
  }

  for (const legacyKey of ["ruang-fokus:appearance", "ruang-utbk:appearance"]) {
    if (appearance && accent) break;
    const legacy = parseJsonObject(readStorage(storage, legacyKey));
    if (!legacy) continue;
    if (!appearance && Object.hasOwn(LEGACY_THEME_MAP, legacy.theme)) {
      appearance = LEGACY_THEME_MAP[legacy.theme];
    }
    if (!accent && Object.hasOwn(ACCENT_MAP, legacy.accent)) {
      accent = ACCENT_MAP[legacy.accent];
    }
  }

  if (!appearance) {
    const legacyAudioAppearance = readStorage(storage, "undertone.appearance");
    if (VALID_APPEARANCE.has(legacyAudioAppearance)) {
      appearance = legacyAudioAppearance;
    }
  }

  appearance = appearance ?? "auto";
  accent = accent ?? "spruce";

  const prefersDark = Boolean(globalThis.matchMedia?.("(prefers-color-scheme: dark)")?.matches);
  const resolvedMode = appearance === "auto" ? (prefersDark ? "dark" : "light") : appearance;

  const root = document.documentElement;
  root.dataset.appearance = appearance;
  root.dataset.resolvedMode = resolvedMode;
  root.dataset.accent = accent;

  const meta = document.querySelector("[data-theme-color]");
  if (meta) meta.setAttribute("content", THEME_COLORS[resolvedMode]);
})();
