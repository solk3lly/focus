(function () {
  try {
    var root = document.documentElement;
    var systemIsLight = window.matchMedia("(prefers-color-scheme: light)").matches;
    var saved = localStorage.getItem("focus_theme");
    var base = saved ? (saved === "light" ? "light" : "dark") : systemIsLight ? "light" : "dark";

    var safeColorBody =
      "(?:#[0-9a-fA-F]{3,8}|rgba?\\(\\s*[0-9.%\\s,/]+\\)|hsla?\\(\\s*[0-9.%\\s,/+-]+(?:deg|rad|grad|turn)?[0-9.%\\s,/]*\\))";
    var safeColorRe = new RegExp("^" + safeColorBody + "$", "i");
    var safeMixRe = new RegExp(
      "^color-mix\\(\\s*in srgb,\\s*(?:" +
        safeColorBody +
        "|transparent|black|white)(?:\\s+[0-9.]+%)?\\s*,\\s*(?:" +
        safeColorBody +
        "|transparent|black|white)(?:\\s+[0-9.]+%)?\\s*\\)$",
      "i",
    );
    var unsafeRe = /[;{}<>]|url\(|var\(|expression\(/i;
    var coreKeys = {
      "--canvas-bg": 1,
      "--sidebar-bg": 1,
      "--sidebar-active": 1,
      "--surface": 1,
      "--surface-hover": 1,
      "--border-subtle": 1,
      "--border-strong": 1,
      "--text-primary": 1,
      "--text-secondary": 1,
      "--text-muted": 1,
      "--accent": 1,
    };
    var swatchKeys = {
      "--swatch-1": 1,
      "--swatch-2": 1,
      "--swatch-3": 1,
      "--swatch-4": 1,
      "--swatch-5": 1,
      "--swatch-6": 1,
      "--swatch-7": 1,
      "--swatch-8": 1,
    };
    var uiFonts = {
      inter: 1,
      "plus-jakarta-sans": 1,
      nunito: 1,
      lora: 1,
      system: 1,
    };
    var timerFonts = {
      "jetbrains-mono": 1,
      "ibm-plex-mono": 1,
      "match-ui": 1,
    };
    var densities = { compact: 1, comfortable: 1, spacious: 1 };
    var contrasts = { soft: 1, default: 1, crisp: 1 };
    var sidebarStyles = { tinted: 1, flat: 1 };

    function isSafeColor(val) {
      return typeof val === "string" && val.length <= 64 && !unsafeRe.test(val) && safeColorRe.test(val.trim());
    }

    function isSafeDerived(val) {
      return (
        typeof val === "string" &&
        val.length <= 128 &&
        !unsafeRe.test(val) &&
        (safeColorRe.test(val.trim()) || safeMixRe.test(val.trim()))
      );
    }

    function setTokenWithAliases(k, v, mode) {
      root.style.setProperty(k, v);
      switch (k) {
        case "--canvas-bg":
          root.style.setProperty("--bg", v);
          root.style.setProperty("--sidebar-surface", v);
          root.style.setProperty("--ink-inverse", v);
          break;
        case "--sidebar-active":
          root.style.setProperty("--surface-active", v);
          root.style.setProperty("--active-nav-bg", v);
          root.style.setProperty("--bg-active", v);
          break;
        case "--surface":
          root.style.setProperty("--card-bg", v);
          root.style.setProperty("--surface-subtle", v);
          root.style.setProperty("--bg-subtle", v);
          break;
        case "--surface-hover":
          root.style.setProperty("--hover-bg", v);
          root.style.setProperty("--bg-hover", v);
          root.style.setProperty("--sidebar-hover", v);
          break;
        case "--border-subtle":
          root.style.setProperty("--border", v);
          root.style.setProperty("--sidebar-border", v);
          root.style.setProperty("--raw-border-subtle", v);
          break;
        case "--border-strong":
          root.style.setProperty("--sidebar-border-strong", v);
          root.style.setProperty("--raw-border-strong", v);
          break;
        case "--text-primary":
          root.style.setProperty("--text-main", v);
          root.style.setProperty("--ink", v);
          root.style.setProperty("--sidebar-ink", v);
          root.style.setProperty("--surface-inverse", v);
          break;
        case "--text-secondary":
          root.style.setProperty("--ink-secondary", v);
          root.style.setProperty("--sidebar-secondary", v);
          break;
        case "--text-muted":
          root.style.setProperty("--ink-muted", v);
          root.style.setProperty("--muted", v);
          root.style.setProperty("--muted-soft", v);
          root.style.setProperty("--sidebar-muted", v);
          root.style.setProperty("--raw-text-muted", v);
          break;
        case "--accent":
          root.style.setProperty("--running", v);
          root.style.setProperty("--btn-primary-bg", v);
          root.style.setProperty(
            "--accent-hover",
            "color-mix(in srgb, " + v + " 88%, " + (mode === "light" ? "black" : "white") + ")",
          );
          root.style.setProperty(
            "--btn-primary-hover",
            "color-mix(in srgb, " + v + " 88%, " + (mode === "light" ? "black" : "white") + ")",
          );
          root.style.setProperty("--accent-soft", "color-mix(in srgb, " + v + " 14%, transparent)");
          break;
      }
    }

    var appearance = null;
    var rawAppearance = localStorage.getItem("focus_appearance_payload");
    if (rawAppearance) {
      try {
        var parsedAppearance = JSON.parse(rawAppearance);
        if (parsedAppearance && (parsedAppearance.base === "light" || parsedAppearance.base === "dark")) {
          appearance = parsedAppearance;
        }
      } catch (err) {
        appearance = null;
      }
    }

    if (appearance) {
      base = appearance.base;
      root.setAttribute("data-theme", base);
      root.style.colorScheme = base;
      root.setAttribute("data-ui-font", uiFonts[appearance.uiFont] ? appearance.uiFont : "inter");
      root.setAttribute(
        "data-timer-font",
        timerFonts[appearance.timerFont] ? appearance.timerFont : "jetbrains-mono",
      );
      root.setAttribute(
        "data-density",
        densities[appearance.density] ? appearance.density : "comfortable",
      );
      root.setAttribute(
        "data-contrast",
        contrasts[appearance.surfaceContrast] ? appearance.surfaceContrast : "default",
      );
      root.setAttribute(
        "data-sidebar-style",
        sidebarStyles[appearance.sidebarStyle] ? appearance.sidebarStyle : "tinted",
      );

      if (appearance.colors && typeof appearance.colors === "object") {
        Object.keys(appearance.colors).forEach(function (k) {
          var v = appearance.colors[k];
          if (coreKeys[k] && isSafeColor(v)) {
            setTokenWithAliases(k, v.trim(), base);
          }
        });
      }

      if (appearance.swatches && typeof appearance.swatches === "object") {
        Object.keys(appearance.swatches).forEach(function (k) {
          var v = appearance.swatches[k];
          if (swatchKeys[k] && isSafeColor(v)) {
            root.style.setProperty(k, v.trim());
          }
        });
      }

      if (appearance.derived && typeof appearance.derived === "object") {
        if (isSafeColor(appearance.derived.accentText)) {
          root.style.setProperty("--accent-text", appearance.derived.accentText.trim());
          root.style.setProperty("--btn-primary-ink", appearance.derived.accentText.trim());
        }
        if (isSafeColor(appearance.derived.accentFg)) {
          root.style.setProperty("--accent-fg", appearance.derived.accentFg.trim());
        }
        if (isSafeDerived(appearance.derived.accentHover)) {
          root.style.setProperty("--accent-hover", appearance.derived.accentHover.trim());
          root.style.setProperty("--btn-primary-hover", appearance.derived.accentHover.trim());
        }
        if (isSafeDerived(appearance.derived.accentSoft)) {
          root.style.setProperty("--accent-soft", appearance.derived.accentSoft.trim());
        }
      }
      return;
    }

    // Legacy fallback: focus_active_theme_payload / focus_theme / OS preference.
    var raw = localStorage.getItem("focus_active_theme_payload");
    var state = null;
    if (raw) {
      try {
        state = JSON.parse(raw);
        if (state && (state.base === "light" || state.base === "dark")) {
          base = state.base;
        }
      } catch (e) {
        state = null;
      }
    }
    root.setAttribute("data-theme", base);
    root.style.colorScheme = base;

    if (state && state.colors && typeof state.colors === "object") {
      var hexRe = /^#[0-9a-fA-F]{6}$/;
      Object.keys(state.colors).forEach(function (k) {
        var v = state.colors[k];
        if (k.indexOf("--") === 0 && typeof v === "string" && hexRe.test(v)) {
          root.style.setProperty(k, v);
        }
      });
      if (state.colors["--canvas-bg"] && hexRe.test(state.colors["--canvas-bg"])) {
        root.style.setProperty("--bg", state.colors["--canvas-bg"]);
      }
      if (state.colors["--text-primary"] && hexRe.test(state.colors["--text-primary"])) {
        root.style.setProperty("--text-main", state.colors["--text-primary"]);
        root.style.setProperty("--ink", state.colors["--text-primary"]);
      }
    }
  } catch (e) {
    // Ignore storage errors on restricted contexts.
  }
})();
