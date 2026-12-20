export function normalizeHex(value) {
  if (typeof value !== "string" || !/^#(?:[a-f\d]{3}|[a-f\d]{6})$/i.test(value)) return null;
  return (value.length === 4 ? value.replace(/[a-f\d]/gi, c => c+c) : value).toLowerCase();
}

function parseHex(value) {
  const hex = normalizeHex(value);
  if (!hex) throw new TypeError("Invalid RGB color");
  return [1,3,5].map(i => parseInt(hex.slice(i,i+2),16));
}

function srgbToLinear(channel) {
  const value = channel / 255;
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
}
export function hexToOklch(hex) {
  const [r, g, b] = parseHex(hex).map(srgbToLinear);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const L = 0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s;
  const a = 1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s;
  const b2 = 0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s;
  const C = Math.hypot(a, b2);
  let h = (Math.atan2(b2, a) * 180) / Math.PI;
  if (h < 0) h += 360;
  return {L, C, h};
}

export function isBannedViolet(hex) {
  const {C,h} = hexToOklch(hex);
  return C >= .025 && h >= 270 && h <= 330;
}

export function relativeLuminance(hex) {
  const [r,g,b] = parseHex(hex).map(srgbToLinear);
  return .2126*r + .7152*g + .0722*b;
}

export function contrastRatio(a,b) {
  const x = relativeLuminance(a), y = relativeLuminance(b);
  return (Math.max(x,y)+.05)/(Math.min(x,y)+.05);
}

export function mixHex(a,b,fraction) {
  const rgb = parseHex(b);
  return "#" + parseHex(a).map((x,i) =>
    Math.round(x+(rgb[i]-x)*fraction).toString(16).padStart(2,"0")).join("");
}

function strongest(background) {
  return contrastRatio("#000",background) > contrastRatio("#fff",background) ? "#000000" : "#ffffff";
}

export function ensureReadableColor(fg,bg,minRatio=4.5) {
  const target = strongest(bg);
  let hex = normalizeHex(fg), ratio = contrastRatio(hex,bg);
  for (let i=1; i<=100 && ratio<minRatio; i++) {
    hex = mixHex(fg,target,i/100);
    ratio = contrastRatio(hex,bg);
  }
  return {hex,ratio,adjusted:hex!==normalizeHex(fg)};
}

export function deriveAccentTokens(color,mode,panel) {
  const accent = normalizeHex(color);
  return {accent,accentInk:strongest(accent),accentHover:mixHex(accent,mode==="dark"?"#fff":"#000",.14),
    accentTint:mixHex(panel,accent,.1),accentBar:mixHex(panel,accent,.7)};
}
