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

export function createTimerFavicon({
  root = globalThis.document?.documentElement,
  icon = globalThis.document?.querySelector?.('link[rel="icon"]'),
  getStyle = globalThis.getComputedStyle?.bind(globalThis),
} = {}) {
  const original = icon?.href;
  let running = false;
  let disposed = false;
  let lastKey;
  let lastActive;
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
    lastActive = undefined;
  }

  function syncIcon() {
    if (disposed || !icon) return;
    syncColors();
    if (running === lastActive) return;
    const href = running ? activeSvgIcon(colors) : original;
    if (href !== undefined && icon.href !== href) icon.href = href;
    lastActive = running;
  }

  return {
    setTimerRunning(active) {
      if (disposed) return;
      running = Boolean(active);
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
      lastActive = false;
      if (icon && original !== undefined) icon.href = original;
    },
  };
}
