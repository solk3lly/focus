function escapeXml(value) {
  return String(value).replace(/[&<>"']/g, char => (
    {"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;"}[char]
  ));
}

function activeSvgIcon(colors) {
  const paper = escapeXml(colors.paper);
  const rule = escapeXml(colors.rule);
  const accent = escapeXml(colors.accent);
  return `data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">
      <rect width="32" height="32" rx="8" fill="${accent}"/>
      <g fill="${paper}" transform="translate(2 2) scale(.28)">
        <g transform="translate(16 0) skewX(-18)">
          <rect x="13" y="35" width="20" height="52" rx="10" fill="${rule}"/>
          <rect x="40" y="12" width="20" height="75" rx="10"/>
          <rect x="67" y="23" width="20" height="46" rx="10"/>
        </g>
      </g>
    </svg>`,
  )}`;
}

function ringSvgIcon(colors, progress = 0) {
  const paper = escapeXml(colors.paper);
  const rule = escapeXml(colors.rule);
  const accent = escapeXml(colors.accent);
  const clamped = Math.max(0, Math.min(1, Number(progress) || 0));
  const c = 2 * Math.PI * 11;
  const offset = (c * (1 - clamped)).toFixed(2);
  return `data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">
      <rect width="32" height="32" rx="8" fill="${paper}"/>
      <circle cx="16" cy="16" r="11" fill="none" stroke="${rule}" stroke-width="3.5"/>
      <circle cx="16" cy="16" r="11" fill="none" stroke="${accent}" stroke-width="3.5" stroke-dasharray="${c.toFixed(2)}" stroke-dashoffset="${offset}" transform="rotate(-90 16 16)"/>
    </svg>`,
  )}`;
}

function minutesSvgIcon(colors, seconds = 0) {
  const paper = escapeXml(colors.paper);
  const accent = escapeXml(colors.accent);
  const mins = Math.max(0, Math.min(99, Math.ceil((Number(seconds) || 0) / 60)));
  return `data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">
      <rect width="32" height="32" rx="8" fill="${accent}"/>
      <text x="16" y="21" text-anchor="middle" font-family="system-ui,sans-serif" font-size="16" font-weight="700" fill="${paper}">${mins}</text>
    </svg>`,
  )}`;
}

export function createTimerFavicon({
  root = globalThis.document?.documentElement,
  icon = globalThis.document?.querySelector?.('link[rel="icon"]'),
  getStyle = globalThis.getComputedStyle?.bind(globalThis),
  mode: initialMode = "bar",
} = {}) {
  const original = icon?.href;
  let running = false;
  let disposed = false;
  let mode = ["bar", "ring", "minutes", "off"].includes(initialMode) ? initialMode : "bar";
  let lastMeta = {progress: 0, seconds: 0};
  let lastKey;
  let lastRendered;
  let colors = {paper: "#17231d", rule: "#34473d", accent: "#d9e8b8"};

  function readColors() {
    const style = root && getStyle?.(root);
    return {
      paper: style?.getPropertyValue("--stage")?.trim() || "#17231d",
      rule: style?.getPropertyValue("--stage-rule")?.trim() || "#34473d",
      accent: style?.getPropertyValue("--stage-key")?.trim() || "#d9e8b8",
    };
  }

  function syncColors() {
    const key = root ? `${root.dataset?.appearance}/${root.dataset?.resolvedMode}/${root.dataset?.accent}` : "default";
    if (key === lastKey) return;
    lastKey = key;
    colors = readColors();
    lastRendered = undefined;
  }

  function renderHref() {
    if (!running || mode === "off") return original;
    if (mode === "ring") return ringSvgIcon(colors, lastMeta.progress);
    if (mode === "minutes") return minutesSvgIcon(colors, lastMeta.seconds);
    return activeSvgIcon(colors);
  }

  function syncIcon() {
    if (disposed || !icon) return;
    syncColors();
    const renderKey = `${running}:${mode}:${mode === "ring" ? Math.round((lastMeta.progress ?? 0) * 100) : mode === "minutes" ? Math.ceil((lastMeta.seconds ?? 0) / 60) : 0}`;
    if (renderKey === lastRendered) return;
    const href = renderHref();
    if (href !== undefined && icon.href !== href) icon.href = href;
    lastRendered = renderKey;
  }

  return {
    setMode(nextMode) {
      if (disposed) return;
      mode = ["bar", "ring", "minutes", "off"].includes(nextMode) ? nextMode : "bar";
      lastRendered = undefined;
      syncIcon();
    },
    setTimerRunning(active, meta = {}) {
      if (disposed) return;
      running = Boolean(active);
      if (meta && typeof meta === "object") {
        lastMeta = {
          progress: meta.progress ?? lastMeta.progress,
          seconds: meta.seconds ?? lastMeta.seconds,
        };
      }
      syncIcon();
    },
    refreshAppearance() {
      if (disposed) return;
      lastKey = undefined;
      syncIcon();
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      running = false;
      lastRendered = undefined;
      if (icon && original !== undefined) icon.href = original;
    },
  };
}
