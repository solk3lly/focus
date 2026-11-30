export const themeNames = {paper: "Paper", lavender: "Lavender", light: "Neutral Light", dark: "Dark"};
export const accentNames = {ungu: "Purple", biru: "Blue", hijau: "Green", jingga: "YPT Orange"};
export const noiseNames = {off: "Off", brown: "Warm Brown Noise", pink: "Gentle Rain (Pink)", white: "White Noise"};
export const deskFaceNames = {
  minimal: "Minimal Mono",
  flip: "Flip Classic",
  halo: "Solar Halo",
  oled: "OLED Drift",
};
export const cards = {
  duration: "Study Time",
  sessions: "Focus Sessions",
  days: "Active Days",
  streak: "Streak",
  avgDay: "Daily Average",
  progress: "Imported Results",
};

export const defaultPreferences = () => ({
  theme: "paper",
  accent: "hijau",
  noise: "off",
  deskFace: "minimal",
  paceEcho: true,
  customWork: 45,
  customRest: 10,
  order: Object.keys(cards),
});

export function readLocal(key, fallback, legacyKey = null) {
  try {
    const raw = localStorage.getItem(key) ?? (legacyKey ? localStorage.getItem(legacyKey) : null);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

export function saveLocal(key, value) {
  localStorage.setItem(key, JSON.stringify(value));
}

function clampMinutes(value, min, max, fallback) {
  const num = Number(value);
  return Number.isFinite(num) ? Math.max(min, Math.min(max, Math.round(num))) : fallback;
}

function normalizeOrder(order) {
  if (!Array.isArray(order)) return Object.keys(cards);
  const unique = [...new Set(order.filter(key => Object.hasOwn(cards, key)))];
  return [...unique, ...Object.keys(cards).filter(key => !unique.includes(key))];
}

function pickKey(map, candidate, fallback) {
  return Object.hasOwn(map, candidate) ? candidate : fallback;
}

const pickBool = (candidate, fallback) => typeof candidate === "boolean" ? candidate : fallback;

export function settings(value) {
  const raw = value ?? {};
  const base = defaultPreferences();
  return {
    theme: pickKey(themeNames, raw.theme, base.theme),
    accent: pickKey(accentNames, raw.accent, base.accent),
    noise: pickKey(noiseNames, raw.noise, base.noise),
    deskFace: pickKey(deskFaceNames, raw.deskFace, base.deskFace),
    paceEcho: pickBool(raw.paceEcho, base.paceEcho),
    customWork: clampMinutes(raw.customWork, 1, 240, base.customWork),
    customRest: clampMinutes(raw.customRest, 0, 180, base.customRest),
    order: normalizeOrder(raw.order),
  };
}
