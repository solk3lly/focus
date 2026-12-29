import { CURATED_SWATCHES } from "../types";

export type CoreColorTokenKey =
  | "--canvas-bg"
  | "--sidebar-bg"
  | "--sidebar-active"
  | "--surface"
  | "--surface-hover"
  | "--border-subtle"
  | "--border-strong"
  | "--text-primary"
  | "--text-secondary"
  | "--text-muted"
  | "--accent";

export type SwatchTokenKey =
  | "--swatch-1"
  | "--swatch-2"
  | "--swatch-3"
  | "--swatch-4"
  | "--swatch-5"
  | "--swatch-6"
  | "--swatch-7"
  | "--swatch-8";

export interface BuiltinThemeDefinition {
  id: string;
  name: string;
  group: "classic" | "pastel";
  base: "dark" | "light";
  colors: Record<CoreColorTokenKey, string>;
  swatches: Record<SwatchTokenKey, string>;
}

export interface PastelAccentPreset {
  id: string;
  label: string;
  lightHex: string;
  darkHex: string;
}

const CLASSIC_SWATCHES: Record<SwatchTokenKey, string> = {
  "--swatch-1": "#3D6FB3",
  "--swatch-2": "#2E8B84",
  "--swatch-3": "#7A5BB0",
  "--swatch-4": "#B8613B",
  "--swatch-5": "#4A7C59",
  "--swatch-6": "#A85475",
  "--swatch-7": "#8C6D2E",
  "--swatch-8": "#526A82",
};

export const BUILTIN_THEMES: readonly BuiltinThemeDefinition[] = [
  {
    id: "dark",
    name: "Warm Carbon",
    group: "classic",
    base: "dark",
    colors: {
      "--canvas-bg": "#161615",
      "--sidebar-bg": "#1C1C1B",
      "--sidebar-active": "#30302C",
      "--surface": "#232321",
      "--surface-hover": "#2B2B28",
      "--border-subtle": "#33332F",
      "--border-strong": "#474741",
      "--text-primary": "#ECEAE4",
      "--text-secondary": "#BBB8AE",
      "--text-muted": "#9E9B91",
      "--accent": "#DF7443",
    },
    swatches: { ...CLASSIC_SWATCHES },
  },
  {
    id: "light",
    name: "Warm Alabaster",
    group: "classic",
    base: "light",
    colors: {
      "--canvas-bg": "#F4F2ED",
      "--sidebar-bg": "#EAE7DF",
      "--sidebar-active": "#E6E3DC",
      "--surface": "#EAE7DF",
      "--surface-hover": "#E1DDD4",
      "--border-subtle": "#E5E1D8",
      "--border-strong": "#C6C1B5",
      "--text-primary": "#181817",
      "--text-secondary": "#4A4945",
      "--text-muted": "#5F5D57",
      "--accent": "#C84B31",
    },
    swatches: { ...CLASSIC_SWATCHES },
  },
  {
    id: "matcha-cream",
    name: "Matcha Cream",
    group: "pastel",
    base: "light",
    colors: {
      "--canvas-bg": "#F4F8F5",
      "--sidebar-bg": "#E9F1EC",
      "--sidebar-active": "#DCE9E1",
      "--surface": "#ECF3EE",
      "--surface-hover": "#E1ECE5",
      "--border-subtle": "#D6E3DB",
      "--border-strong": "#B9CEC1",
      "--text-primary": "#1D2A23",
      "--text-secondary": "#43564B",
      "--text-muted": "#53675C",
      "--accent": "#3E7659",
    },
    swatches: {
      "--swatch-1": "#5B87B3",
      "--swatch-2": "#4A8E80",
      "--swatch-3": "#846EB2",
      "--swatch-4": "#B87358",
      "--swatch-5": "#568A62",
      "--swatch-6": "#AF6780",
      "--swatch-7": "#9B7F42",
      "--swatch-8": "#637C8E",
    },
  },
  {
    id: "matcha-slate",
    name: "Matcha Slate",
    group: "pastel",
    base: "dark",
    colors: {
      "--canvas-bg": "#161B18",
      "--sidebar-bg": "#1B221E",
      "--sidebar-active": "#2B362F",
      "--surface": "#212924",
      "--surface-hover": "#28322C",
      "--border-subtle": "#2F3B34",
      "--border-strong": "#43534A",
      "--text-primary": "#EBF2ED",
      "--text-secondary": "#B7C6BC",
      "--text-muted": "#93A69A",
      "--accent": "#94D1B0",
    },
    swatches: {
      "--swatch-1": "#8FB8E3",
      "--swatch-2": "#7EC8B8",
      "--swatch-3": "#B8A2E6",
      "--swatch-4": "#E6A48A",
      "--swatch-5": "#92CC9E",
      "--swatch-6": "#E09AB3",
      "--swatch-7": "#DFC37E",
      "--swatch-8": "#9EB6C9",
    },
  },
  {
    id: "lavender-mist",
    name: "Lavender Mist",
    group: "pastel",
    base: "light",
    colors: {
      "--canvas-bg": "#F6F4FA",
      "--sidebar-bg": "#ECE8F5",
      "--sidebar-active": "#E1DAF0",
      "--surface": "#EFEBF7",
      "--surface-hover": "#E5DFF2",
      "--border-subtle": "#DDD6EC",
      "--border-strong": "#C3B8DB",
      "--text-primary": "#231E2E",
      "--text-secondary": "#4B435D",
      "--text-muted": "#5E5670",
      "--accent": "#6D57AE",
    },
    swatches: {
      "--swatch-1": "#5E80B5",
      "--swatch-2": "#4C8B8A",
      "--swatch-3": "#7D63B5",
      "--swatch-4": "#B67166",
      "--swatch-5": "#5A876A",
      "--swatch-6": "#AD6288",
      "--swatch-7": "#9A7C4A",
      "--swatch-8": "#6A7592",
    },
  },
  {
    id: "lavender-dusk",
    name: "Lavender Dusk",
    group: "pastel",
    base: "dark",
    colors: {
      "--canvas-bg": "#181620",
      "--sidebar-bg": "#1F1C29",
      "--sidebar-active": "#312C40",
      "--surface": "#252231",
      "--surface-hover": "#2E2A3C",
      "--border-subtle": "#363147",
      "--border-strong": "#4C4563",
      "--text-primary": "#EFEBF7",
      "--text-secondary": "#C0B9D1",
      "--text-muted": "#9C94B2",
      "--accent": "#C2AEF2",
    },
    swatches: {
      "--swatch-1": "#94B2E6",
      "--swatch-2": "#82C5C4",
      "--swatch-3": "#BEA0ED",
      "--swatch-4": "#E5A194",
      "--swatch-5": "#96C8A5",
      "--swatch-6": "#E397BD",
      "--swatch-7": "#DEC083",
      "--swatch-8": "#A5B0CC",
    },
  },
  {
    id: "peach-milk",
    name: "Peach Milk",
    group: "pastel",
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
      "--accent": "#AD534D",
    },
    swatches: {
      "--swatch-1": "#647FA8",
      "--swatch-2": "#4F8A82",
      "--swatch-3": "#886DA8",
      "--swatch-4": "#B56B52",
      "--swatch-5": "#608660",
      "--swatch-6": "#AE6076",
      "--swatch-7": "#9D783E",
      "--swatch-8": "#707482",
    },
  },
  {
    id: "rose-cocoa",
    name: "Rose Cocoa",
    group: "pastel",
    base: "dark",
    colors: {
      "--canvas-bg": "#1E1818",
      "--sidebar-bg": "#261F1F",
      "--sidebar-active": "#3A2F2F",
      "--surface": "#2C2424",
      "--surface-hover": "#352B2B",
      "--border-subtle": "#3F3434",
      "--border-strong": "#574848",
      "--text-primary": "#F5ECEA",
      "--text-secondary": "#CCBDBA",
      "--text-muted": "#A89794",
      "--accent": "#F0A69E",
    },
    swatches: {
      "--swatch-1": "#9AB4DE",
      "--swatch-2": "#86C4BC",
      "--swatch-3": "#C2A4DE",
      "--swatch-4": "#E8A088",
      "--swatch-5": "#9CC59C",
      "--swatch-6": "#E596AC",
      "--swatch-7": "#E3BC7A",
      "--swatch-8": "#AEAFBC",
    },
  },
  {
    id: "sky-paper",
    name: "Sky Paper",
    group: "pastel",
    base: "light",
    colors: {
      "--canvas-bg": "#F2F6FA",
      "--sidebar-bg": "#E6EEF6",
      "--sidebar-active": "#D9E6F2",
      "--surface": "#EAF1F8",
      "--surface-hover": "#DFEAF4",
      "--border-subtle": "#D3E1EE",
      "--border-strong": "#B4CAE0",
      "--text-primary": "#1A2530",
      "--text-secondary": "#405264",
      "--text-muted": "#526679",
      "--accent": "#3F72A3",
    },
    swatches: {
      "--swatch-1": "#4E7EB5",
      "--swatch-2": "#448C8E",
      "--swatch-3": "#7E6AB2",
      "--swatch-4": "#B2745D",
      "--swatch-5": "#52876B",
      "--swatch-6": "#A86787",
      "--swatch-7": "#967E46",
      "--swatch-8": "#5D7894",
    },
  },
  {
    id: "starlight-blue",
    name: "Starlight Blue",
    group: "pastel",
    base: "dark",
    colors: {
      "--canvas-bg": "#151A21",
      "--sidebar-bg": "#1B212A",
      "--sidebar-active": "#2B3442",
      "--surface": "#202732",
      "--surface-hover": "#27303E",
      "--border-subtle": "#2F3A4A",
      "--border-strong": "#445369",
      "--text-primary": "#EBF1F7",
      "--text-secondary": "#B5C2D1",
      "--text-muted": "#91A1B5",
      "--accent": "#94C2ED",
    },
    swatches: {
      "--swatch-1": "#89B8EB",
      "--swatch-2": "#78C7C9",
      "--swatch-3": "#B2A0E8",
      "--swatch-4": "#E2A58D",
      "--swatch-5": "#8BC8A7",
      "--swatch-6": "#DC9AB9",
      "--swatch-7": "#D9C182",
      "--swatch-8": "#98B2CE",
    },
  },
  {
    id: "butter-linen",
    name: "Butter Linen",
    group: "pastel",
    base: "light",
    colors: {
      "--canvas-bg": "#FAF7EE",
      "--sidebar-bg": "#F2ECDD",
      "--sidebar-active": "#EAE1CC",
      "--surface": "#F4EFE1",
      "--surface-hover": "#ECE4D2",
      "--border-subtle": "#E4DAC4",
      "--border-strong": "#CEC1A5",
      "--text-primary": "#29241A",
      "--text-secondary": "#544B3A",
      "--text-muted": "#675D4A",
      "--accent": "#8F6726",
    },
    swatches: {
      "--swatch-1": "#6080A6",
      "--swatch-2": "#4E8A7D",
      "--swatch-3": "#866EA6",
      "--swatch-4": "#B56E4C",
      "--swatch-5": "#628558",
      "--swatch-6": "#AA6378",
      "--swatch-7": "#977434",
      "--swatch-8": "#6C7680",
    },
  },
  {
    id: "honey-espresso",
    name: "Honey Espresso",
    group: "pastel",
    base: "dark",
    colors: {
      "--canvas-bg": "#1C1915",
      "--sidebar-bg": "#23201B",
      "--sidebar-active": "#363129",
      "--surface": "#29251F",
      "--surface-hover": "#322D26",
      "--border-subtle": "#3C362E",
      "--border-strong": "#524A3E",
      "--text-primary": "#F5F0E6",
      "--text-secondary": "#C9C0B1",
      "--text-muted": "#A69B8B",
      "--accent": "#EBC87D",
    },
    swatches: {
      "--swatch-1": "#96B5DB",
      "--swatch-2": "#84C4B7",
      "--swatch-3": "#BDA3DD",
      "--swatch-4": "#E6A382",
      "--swatch-5": "#9BC592",
      "--swatch-6": "#E098AD",
      "--swatch-7": "#E3BF73",
      "--swatch-8": "#ABAFA9",
    },
  },
];

export const PASTEL_ACCENT_PRESETS: readonly PastelAccentPreset[] = [
  { id: "preset:matcha", label: "Matcha", lightHex: "#3E7659", darkHex: "#94D1B0" },
  { id: "preset:lavender", label: "Lavender", lightHex: "#6D57AE", darkHex: "#C2AEF2" },
  { id: "preset:peach", label: "Peach", lightHex: "#AD534D", darkHex: "#F0A69E" },
  { id: "preset:sky", label: "Sky", lightHex: "#3F72A3", darkHex: "#94C2ED" },
  { id: "preset:honey", label: "Honey", lightHex: "#8F6726", darkHex: "#EBC87D" },
  { id: "preset:rose", label: "Rose", lightHex: "#A14D6E", darkHex: "#ECA1BD" },
  { id: "preset:mint", label: "Mint", lightHex: "#2F7570", darkHex: "#85CFC8" },
  { id: "preset:periwinkle", label: "Periwinkle", lightHex: "#5363AD", darkHex: "#A7B4F2" },
];

const BUILTIN_THEME_MAP = new Map<string, BuiltinThemeDefinition>(
  BUILTIN_THEMES.map((theme) => [theme.id, theme]),
);

const PASTEL_PRESET_MAP = new Map<string, PastelAccentPreset>(
  PASTEL_ACCENT_PRESETS.map((preset) => [preset.id, preset]),
);

const CANONICAL_SWATCH_VAR_MAP = new Map<string, string>(
  CURATED_SWATCHES.map((swatch, index) => [swatch.hex.toUpperCase(), `var(--swatch-${index + 1})`]),
);

export function getBuiltinTheme(id: string): BuiltinThemeDefinition | undefined {
  return BUILTIN_THEME_MAP.get(id);
}

export function resolveAccentOverrideHex(
  override: string | null | undefined,
  base: "dark" | "light",
): string | null {
  if (!override) return null;
  const trimmed = override.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("preset:")) {
    const preset = PASTEL_PRESET_MAP.get(trimmed);
    if (!preset) return null;
    return base === "light" ? preset.lightHex : preset.darkHex;
  }
  if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) {
    return trimmed.toUpperCase();
  }
  return null;
}

export function resolveSwatchColor(hex: string | null | undefined): string {
  if (!hex || !hex.trim()) return "var(--accent)";
  return CANONICAL_SWATCH_VAR_MAP.get(hex.trim().toUpperCase()) ?? hex;
}

export function getThemeDisplayName(
  id: string,
  customThemes: readonly { id: string; name: string }[],
): string {
  const builtin = BUILTIN_THEME_MAP.get(id);
  if (builtin) return builtin.name;
  const custom = customThemes.find((theme) => theme.id === id);
  if (custom) return custom.name;
  return "Warm Carbon";
}
