import enGB from "./en-GB.mjs";

const merge = (base, patch) => {
  const out = structuredClone(base);
  for (const [k, v] of Object.entries(patch)) {
    if (v && typeof v === "object" && !Array.isArray(v) && out[k] && typeof out[k] === "object") {
      out[k] = merge(out[k], v);
    } else {
      out[k] = v;
    }
  }
  return out;
};

export default merge(enGB, {
  ui: {
    colorPickerLabel: "Pick color for {label}",
    accentColour: "Accent color",
    backgroundColour: "Background color",
    foregroundColour: "Primary text color",
    mutedColour: "Secondary text color",
    canvasColour: "Page background color",
    surfaceColour: "Elevated surface color",
    headerColour: "Navigation header color",
    borderColour: "Divider border color",
    controlBorderColour: "Input border color",
    dangerColour: "Alert and danger color",
    lightModeTitle: "Light mode colors",
    darkModeTitle: "Dark mode colors",
    separateThemesDisabledNote: "Turn on Separate Light and Dark Themes above to customize Light and Dark modes independently.",
    themeEdit: "Edit colors",
    themeStudioCancel: "Close color editor",
    customTokenHint: "Enter one declaration per line using --token: value. If colors become unreadable, open {link} to start in safe mode.",
    subjectVisualsEmpty: "Create subjects in Focus to customize their calendar colors and icons here.",
  },
  categories: {
    appearance: {
      description: "Customize color modes, theme packs, typography, layout spacing, and style tokens across Focus and Odd Subject.",
    },
    calendar: {
      description: "Adjust week layout, starting hours, intensity heatmap colors, subject appearance, and task defaults.",
    },
    reading: {
      description: "Personalize the Odd Subject starting view, book reader typography and surface theme, and spaced repetition review intervals.",
    },
  },
  settings: {
    appearance: {
      label: "Color mode",
      description: "Choose Light, Dark, or follow your operating system color scheme automatically.",
    },
    accent: {
      label: "Base accent color",
      description: "Select a built-in Focus accent palette. Choosing a base accent clears any selected theme pack.",
    },
    themeId: {
      description: "Apply a coordinated Light and Dark color palette across Focus and Odd Subject.",
    },
    separateModeThemes: {
      description: "Pick independent theme packs and color overrides for Light mode and Dark mode.",
    },
    oddThemeMode: {
      description: "Keep Odd Subject synchronized with your main theme or assign an independent theme to Odd Subject.",
    },
    accentHex: {
      label: "Custom accent color",
      description: "Override the accent color used for primary buttons, active tabs, and highlights.",
    },
    bgHex: {
      label: "Custom background color",
      description: "Override the main canvas and panel background color.",
    },
    fgHex: {
      label: "Custom primary text color",
      description: "Override the main foreground text color.",
    },
    mutedHex: {
      label: "Custom secondary text color",
      description: "Override the color used for supporting labels and notes.",
    },
    lightOverrides: {
      label: "Light mode color overrides",
      description: "Optional accent, background, and text color overrides used only in Light mode.",
    },
    darkOverrides: {
      label: "Dark mode color overrides",
      description: "Optional accent, background, and text color overrides used only in Dark mode.",
    },
    autoAdjustContrast: {
      description: "Automatically nudge custom text and accent colors so they remain legible against your background.",
    },
    overtimeMode: {
      label: "Behavior when target time ends",
    },
    heatmapPalette: {
      label: "Calendar heatmap color scale",
      description: "Color palette used to shade daily study intensity on the monthly calendar.",
    },
    subjectVisuals: {
      label: "Subject calendar colors and icons",
      description: "Assign a custom color code and icon to each Focus subject on the Calendar.",
    },
  },
});
