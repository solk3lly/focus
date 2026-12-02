function escape(value) {
  return String(value).replace(/[&<>"']/g, character => ({"&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&apos;"}[character]));
}

function svgIcon(colors, playing) {
  const {paper, rule, accent} = Object.fromEntries(Object.entries(colors).map(([key, value]) => [key, escape(value)]));
  const dot = playing ? `<circle cx="25" cy="8" r="3.2" fill="${accent}"/>` : "";
  return `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="8" fill="${paper}"/><circle cx="16" cy="16" r="9.5" fill="none" stroke="${rule}" stroke-width="2"/><path d="M16 6.5a9.5 9.5 0 0 1 8.8 13.1" fill="none" stroke="${playing ? accent : rule}" stroke-width="2.2" stroke-linecap="round"/>${dot}</svg>`)}`;
}

export function createPeripheralStatus({
  root = globalThis.document?.documentElement, icon = globalThis.document?.querySelector('link[rel="icon"]'),
  document = globalThis.document, getStyle = globalThis.getComputedStyle?.bind(globalThis),
} = {}) {
  const original = icon?.href;
  const canvas = document?.createElement?.("canvas");
  if (canvas) canvas.width = canvas.height = 128;
  let context;
  try { context = canvas?.getContext("2d"); } catch {}
  let lastKey, lastPlaying, artwork = [];
  let colors = {paper: "#17231d", rule: "#34473d", accent: "#d9e8b8"};
  function readColors() {
    const style = root && getStyle?.(root);
    return {
      paper: style?.getPropertyValue("--stage").trim() || "#17231d",
      rule: style?.getPropertyValue("--stage-rule").trim() || "#34473d",
      accent: style?.getPropertyValue("--stage-key").trim() || "#d9e8b8",
    };
  }
  function mediaArtwork() {
    if (!context) return [{src: svgIcon(colors, true), sizes: "any", type: "image/svg+xml"}];
    context.fillStyle = colors.paper;
    context.fillRect(0, 0, 128, 128);
    context.beginPath(); context.arc(64, 64, 38, 0, Math.PI * 2);
    context.strokeStyle = colors.rule; context.lineWidth = 8; context.stroke();
    context.beginPath(); context.arc(64, 64, 38, -Math.PI / 2, Math.PI / 8);
    context.strokeStyle = colors.accent; context.lineCap = "round"; context.stroke();
    return [{src: canvas.toDataURL("image/png"), sizes: "128x128", type: "image/png"}];
  }
  return {
    update(playing) {
      const key = `${root?.dataset.appearance}/${root?.dataset.resolvedMode}/${root?.dataset.accent}`;
      if (key !== lastKey) {
        lastKey = key;
        colors = readColors();
        artwork = mediaArtwork();
        lastPlaying = undefined;
      }
      if (icon && lastPlaying !== !!playing) icon.href = svgIcon(colors, !!playing);
      lastPlaying = !!playing;
      return artwork;
    },
    dispose() { if (icon && original !== undefined) icon.href = original; },
  };
}
