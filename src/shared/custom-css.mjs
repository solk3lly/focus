const MAX_CUSTOM_CSS_BYTES = 8192;
const MAX_CUSTOM_CSS_TOKENS = 64;

export const ALLOWED_CUSTOM_CSS_TOKENS = Object.freeze(new Set([
  "--canvas", "--panel", "--raised", "--chrome", "--ink", "--muted", "--line", "--control-line", "--overlay",
  "--accent", "--accent-hover", "--accent-tint", "--accent-bar", "--accent-ink",
  "--danger", "--danger-tint", "--success", "--success-tint", "--caution", "--caution-tint",
  "--stage", "--stage-lift", "--stage-rule", "--stage-edge", "--stage-wash",
  "--stage-ink", "--stage-muted", "--stage-key", "--stage-key-hover", "--stage-warm",
  "--r-inset", "--r-control", "--r-panel", "--r-frame", "--r-inner", "--r-segment", "--r-pill",
  "--frame-pad", "--segment-pad", "--control-height", "--gutter", "--space", "--measure", "--rail-width", "--topbar-height",
  "--font-display", "--font-body", "--font-mono", "--content-font", "--timer-font",
  "--ui-scale", "--content-scale", "--timer-scale",
  "--shadow-float", "--glass-opacity",
  "--m-press", "--m-out", "--m-in", "--m-panel", "--ease-ui", "--ease-settle",
  "--heat-strong", "--paper", "--surface-input", "--surface-raised", "--surface-selected",
  "--header-surface", "--text-main", "--text-subtle", "--accent-main",
]));

const FORBIDDEN_VALUE = /(?:@import|@font-face|url\s*\(|expression\s*\(|javascript:|behavior\s*:|-moz-binding|[{}<>\\])/i;
const SAFE_VALUE = /^[#a-zA-Z0-9\s.,()%+\-/'"]+$/;

function stripCommentsPreservingLines(input) {
  return String(input).replace(/\/\*[\s\S]*?\*\//g, match => match.replace(/[^\n]/g, " "));
}

export function parseCustomCssTokens(input) {
  const errors = [];
  const tokens = {};
  if (typeof input !== "string") {
    return {tokens, errors: [{line: 1, message: "Custom CSS must be text."}], cssText: ""};
  }
  const byteLen = new TextEncoder().encode(input).length;
  if (byteLen > MAX_CUSTOM_CSS_BYTES) {
    return {
      tokens,
      errors: [{line: 1, message: `Custom CSS exceeds ${MAX_CUSTOM_CSS_BYTES} bytes.`}],
      cssText: "",
    };
  }

  const cleaned = stripCommentsPreservingLines(input);
  const lines = cleaned.split(/\r?\n/);
  let count = 0;

  for (let i = 0; i < lines.length; i++) {
    const lineNo = i + 1;
    const rawLine = lines[i].trim();
    if (!rawLine) continue;

    if (/[{}]/.test(rawLine) || /@(?:import|font-face|media|keyframes|supports)/i.test(rawLine)) {
      errors.push({line: lineNo, message: "Only bare --token: value declarations are allowed."});
      continue;
    }

    const parts = rawLine.split(";").map(s => s.trim()).filter(Boolean);
    for (const part of parts) {
      const colon = part.indexOf(":");
      if (colon <= 0) {
        errors.push({line: lineNo, message: `Invalid declaration "${part.slice(0, 40)}".`});
        continue;
      }
      const name = part.slice(0, colon).trim();
      const value = part.slice(colon + 1).trim();
      if (!name.startsWith("--") || !ALLOWED_CUSTOM_CSS_TOKENS.has(name)) {
        errors.push({line: lineNo, message: `Token "${name}" is not allowed.`});
        continue;
      }
      if (!value || value.length > 240 || FORBIDDEN_VALUE.test(value) || !SAFE_VALUE.test(value)) {
        errors.push({line: lineNo, message: `Value for "${name}" is not allowed.`});
        continue;
      }
      count += 1;
      if (count > MAX_CUSTOM_CSS_TOKENS) {
        errors.push({line: lineNo, message: `Exceeded maximum of ${MAX_CUSTOM_CSS_TOKENS} token declarations.`});
        continue;
      }
      tokens[name] = value;
    }
  }

  const entries = Object.entries(tokens);
  const cssText = entries.length
    ? `:root {\n${entries.map(([k, v]) => `  ${k}: ${v};`).join("\n")}\n}`
    : "";
  return {tokens, errors, cssText};
}
