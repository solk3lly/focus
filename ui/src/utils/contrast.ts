import type { SwatchTokenKey } from "./builtinThemes";

const DARK_INK = "#161615" as const;
const LIGHT_INK = "#FFFFFF" as const;

export function parseHexRgb(hex: string): [number, number, number] | null {
  const trimmed = hex.trim();
  if (/^#[0-9a-fA-F]{3}$/.test(trimmed)) {
    const r = parseInt(trimmed[1] + trimmed[1], 16);
    const g = parseInt(trimmed[2] + trimmed[2], 16);
    const b = parseInt(trimmed[3] + trimmed[3], 16);
    return [r, g, b];
  }
  if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) {
    const r = parseInt(trimmed.slice(1, 3), 16);
    const g = parseInt(trimmed.slice(3, 5), 16);
    const b = parseInt(trimmed.slice(5, 7), 16);
    return [r, g, b];
  }
  return null;
}

const NUMBER_RE = /^[+-]?(?:\d+\.?\d*|\.\d+)$/;
const PERCENT_RE = /^([+-]?(?:\d+\.?\d*|\.\d+))%$/;
const HUE_RE = /^([+-]?(?:\d+\.?\d*|\.\d+))(deg|rad|grad|turn)?$/i;

function splitColorChannels(rawArgs: string): string[] | null {
  const withoutAlpha = rawArgs.split("/");
  if (withoutAlpha.length > 2) return null;
  const colorPart = withoutAlpha[0].trim();
  if (!colorPart) return null;
  if (colorPart.includes(",")) {
    if (withoutAlpha.length === 2) return null;
    const parts = colorPart.split(",").map((part) => part.trim());
    if (parts.length !== 3 && parts.length !== 4) return null;
    return parts.slice(0, 3);
  }
  const parts = colorPart.split(/\s+/).filter(Boolean);
  if (parts.length !== 3) return null;
  return parts;
}

function parseRgbChannel(raw: string): number | null {
  const pct = PERCENT_RE.exec(raw);
  if (pct) {
    const val = Number(pct[1]);
    if (!Number.isFinite(val)) return null;
    return Math.round((Math.min(100, Math.max(0, val)) / 100) * 255);
  }
  if (!NUMBER_RE.test(raw)) return null;
  const val = Number(raw);
  if (!Number.isFinite(val)) return null;
  return Math.round(Math.min(255, Math.max(0, val)));
}

function hslToRgbBytes(h: number, s: number, l: number): [number, number, number] {
  const hue = ((h % 360) + 360) % 360;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = l - c / 2;
  let r = 0;
  let g = 0;
  let b = 0;
  if (hue < 60) [r, g, b] = [c, x, 0];
  else if (hue < 120) [r, g, b] = [x, c, 0];
  else if (hue < 180) [r, g, b] = [0, c, x];
  else if (hue < 240) [r, g, b] = [0, x, c];
  else if (hue < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  return [
    Math.min(255, Math.max(0, Math.round((r + m) * 255))),
    Math.min(255, Math.max(0, Math.round((g + m) * 255))),
    Math.min(255, Math.max(0, Math.round((b + m) * 255))),
  ];
}

export function parseColorRgb(color: string): [number, number, number] | null {
  const trimmed = color.trim();
  const hex = parseHexRgb(trimmed);
  if (hex) return hex;
  if (/^#[0-9a-fA-F]{4}$/.test(trimmed)) {
    const r = parseInt(trimmed[1] + trimmed[1], 16);
    const g = parseInt(trimmed[2] + trimmed[2], 16);
    const b = parseInt(trimmed[3] + trimmed[3], 16);
    return [r, g, b];
  }
  if (/^#[0-9a-fA-F]{8}$/.test(trimmed)) {
    const r = parseInt(trimmed.slice(1, 3), 16);
    const g = parseInt(trimmed.slice(3, 5), 16);
    const b = parseInt(trimmed.slice(5, 7), 16);
    return [r, g, b];
  }

  const rgbMatch = /^rgba?\(([^()]+)\)$/i.exec(trimmed);
  if (rgbMatch) {
    const channels = splitColorChannels(rgbMatch[1]);
    if (!channels) return null;
    const r = parseRgbChannel(channels[0]);
    const g = parseRgbChannel(channels[1]);
    const b = parseRgbChannel(channels[2]);
    if (r === null || g === null || b === null) return null;
    return [r, g, b];
  }

  const hslMatch = /^hsla?\(([^()]+)\)$/i.exec(trimmed);
  if (hslMatch) {
    const channels = splitColorChannels(hslMatch[1]);
    if (!channels) return null;
    const hueMatch = HUE_RE.exec(channels[0]);
    const satMatch = PERCENT_RE.exec(channels[1]);
    const lightMatch = PERCENT_RE.exec(channels[2]);
    if (!hueMatch || !satMatch || !lightMatch) return null;
    const rawHue = Number(hueMatch[1]);
    const rawSat = Number(satMatch[1]);
    const rawLight = Number(lightMatch[1]);
    if (!Number.isFinite(rawHue) || !Number.isFinite(rawSat) || !Number.isFinite(rawLight)) {
      return null;
    }
    const unit = (hueMatch[2] ?? "deg").toLowerCase();
    const deg =
      unit === "rad"
        ? (rawHue * 180) / Math.PI
        : unit === "grad"
          ? rawHue * 0.9
          : unit === "turn"
            ? rawHue * 360
            : rawHue;
    const sat = Math.min(100, Math.max(0, rawSat)) / 100;
    const light = Math.min(100, Math.max(0, rawLight)) / 100;
    return hslToRgbBytes(deg, sat, light);
  }

  return null;
}

function srgbToLinear(channel: number): number {
  const c = channel / 255;
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

function linearToSrgb(value: number): number {
  const clamped = Math.min(1, Math.max(0, value));
  const s = clamped <= 0.0031308 ? clamped * 12.92 : 1.055 * Math.pow(clamped, 1 / 2.4) - 0.055;
  return Math.round(s * 255);
}

function rgbToHex(r: number, g: number, b: number): string {
  const toByte = (n: number) => Math.min(255, Math.max(0, Math.round(n))).toString(16).padStart(2, "0");
  return `#${toByte(r)}${toByte(g)}${toByte(b)}`.toUpperCase();
}

export function relativeLuminance(color: string): number {
  const rgb = parseColorRgb(color);
  if (!rgb) return 0;
  return 0.2126 * srgbToLinear(rgb[0]) + 0.7152 * srgbToLinear(rgb[1]) + 0.0722 * srgbToLinear(rgb[2]);
}

export function contrastRatio(hexA: string, hexB: string): number {
  const lumA = relativeLuminance(hexA);
  const lumB = relativeLuminance(hexB);
  const lighter = Math.max(lumA, lumB);
  const darker = Math.min(lumA, lumB);
  return (lighter + 0.05) / (darker + 0.05);
}

export function pickReadableInk(bgHex: string): "#161615" | "#FFFFFF" {
  return contrastRatio(bgHex, DARK_INK) >= contrastRatio(bgHex, LIGHT_INK) ? DARK_INK : LIGHT_INK;
}

export function ensureContrastOnCanvas(
  accentColor: string,
  canvasColor: string,
  textPrimaryColor: string,
  minRatio = 4.5,
): string {
  const accentRgb = parseColorRgb(accentColor);
  const canvasRgb = parseColorRgb(canvasColor);
  const textRgb = parseColorRgb(textPrimaryColor);
  if (!accentRgb || !canvasRgb || !textRgb) return accentColor;

  if (contrastRatio(accentColor, canvasColor) >= minRatio) {
    return accentColor;
  }

  const start = accentRgb.map(srgbToLinear) as [number, number, number];
  const target = textRgb.map(srgbToLinear) as [number, number, number];
  const mixAt = (t: number) =>
    rgbToHex(
      linearToSrgb(start[0] + (target[0] - start[0]) * t),
      linearToSrgb(start[1] + (target[1] - start[1]) * t),
      linearToSrgb(start[2] + (target[2] - start[2]) * t),
    );

  let lo = 0;
  let hi = 1;
  let best = mixAt(1);
  if (contrastRatio(best, canvasColor) < minRatio) {
    return textPrimaryColor;
  }

  for (let i = 0; i < 20; i++) {
    const mid = (lo + hi) / 2;
    const candidate = mixAt(mid);
    if (contrastRatio(candidate, canvasColor) >= minRatio) {
      best = candidate;
      hi = mid;
    } else {
      lo = mid;
    }
  }
  return best;
}

export function contrastGrade(ratio: number): "AAA" | "AA" | "Low" {
  if (ratio >= 7) return "AAA";
  if (ratio >= 4.5) return "AA";
  return "Low";
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === rn) {
    h = (gn - bn) / d + (gn < bn ? 6 : 0);
  } else if (max === gn) {
    h = (bn - rn) / d + 2;
  } else {
    h = (rn - gn) / d + 4;
  }
  return [h * 60, s, l];
}

function hslToHex(h: number, s: number, l: number): string {
  const [r, g, b] = hslToRgbBytes(h, s, l);
  return rgbToHex(r, g, b);
}

const SWATCH_KEYS: readonly SwatchTokenKey[] = [
  "--swatch-1",
  "--swatch-2",
  "--swatch-3",
  "--swatch-4",
  "--swatch-5",
  "--swatch-6",
  "--swatch-7",
  "--swatch-8",
];

export function generateMatchingPastelSwatches(
  accentHex: string,
  base: "dark" | "light",
): Record<SwatchTokenKey, string> {
  const rgb = parseColorRgb(accentHex);
  const [baseHue, baseSat] = rgb ? rgbToHsl(rgb[0], rgb[1], rgb[2]) : [210, 0.45];
  const anchorHue = baseSat < 0.08 ? 210 : baseHue;
  const sat = base === "dark" ? 0.56 : 0.36;
  const light = base === "dark" ? 0.74 : 0.46;

  const swatches = {} as Record<SwatchTokenKey, string>;
  SWATCH_KEYS.forEach((key, index) => {
    const hue = anchorHue + index * 45;
    const toneShift = index === 7 ? -0.14 : index % 2 === 0 ? 0.03 : -0.02;
    const lightShift = index === 7 ? -0.02 : (index % 3) * 0.015;
    swatches[key] = hslToHex(hue, Math.min(0.75, Math.max(0.2, sat + toneShift)), light + lightShift);
  });
  return swatches;
}
