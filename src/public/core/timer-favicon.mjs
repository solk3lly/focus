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
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="8" fill="${paper}"/><circle cx="16" cy="16" r="9.5" fill="none" stroke="${rule}" stroke-width="2"/><path d="M16 6.5a9.5 9.5 0 0 1 8.8 13.1" fill="none" stroke="${accent}" stroke-width="2.2" stroke-linecap="round"/></svg>`,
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
