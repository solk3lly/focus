function svgIcon({paper, rule, accent}, playing) {
  const dot = playing ? `<circle cx="25" cy="8" r="3.2" fill="${accent}"/>` : '';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">
    <rect width="32" height="32" rx="8" fill="${paper}"/>
    <circle cx="16" cy="16" r="9.5" fill="none" stroke="${rule}" stroke-width="2"/>
    <path d="M16 6.5a9.5 9.5 0 0 1 8.8 13.1" fill="none" stroke="${playing ? accent : rule}" stroke-width="2.2" stroke-linecap="round"/>
    ${dot}</svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

export function createPeripheralStatus({root, icon}) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const context = canvas.getContext('2d', {willReadFrequently: true});
  let themeKey;
  let activity;
  let colors;
  let artwork;

  function themeColors() {
    // Resolve light-dark() in the document's color scheme before giving the colors to a detached canvas.
    const sample = document.createElement('span');
    sample.hidden = true;
    document.body.append(sample);
    const resolve = (name, fallback) => {
      sample.style.color = `var(${name}, ${fallback})`;
      const color = getComputedStyle(sample).color || fallback;
      if (!context) return color;
      context.fillStyle = fallback;
      context.fillStyle = color;
      context.fillRect(0, 0, 1, 1);
      const rgb = context.getImageData(0, 0, 1, 1).data.slice(0, 3);
      return `#${Array.from(rgb, (channel) => channel.toString(16).padStart(2, '0')).join('')}`;
    };
    const palette = {
      paper: resolve('--color-paper-2', '#101521'),
      rule: resolve('--color-rule-strong', '#526078'),
      accent: resolve('--color-accent', '#d8b57d'),
    };
    sample.remove();
    return palette;
  }

  function mediaArt() {
    if (!context) return [{src: svgIcon(colors, true), sizes: 'any', type: 'image/svg+xml'}];
    context.clearRect(0, 0, 128, 128);
    context.fillStyle = colors.paper;
    context.fillRect(0, 0, 128, 128);
    context.beginPath();
    context.arc(64, 64, 38, 0, 2 * Math.PI);
    context.strokeStyle = colors.rule;
    context.lineWidth = 8;
    context.stroke();
    context.beginPath();
    context.arc(64, 64, 38, -Math.PI / 2, Math.PI / 8);
    context.strokeStyle = colors.accent;
    context.lineCap = 'round';
    context.stroke();
    return [{src: canvas.toDataURL('image/png'), sizes: '128x128', type: 'image/png'}];
  }

  return {
    update(playing) {
      const nextThemeKey = `${root.dataset.theme}/${root.dataset.resolvedMode}`;
      const changedTheme = themeKey !== nextThemeKey;
      if (changedTheme) {
        themeKey = nextThemeKey;
        colors = themeColors();
        artwork = mediaArt();
      }
      if (changedTheme || playing !== activity) {
        activity = playing;
        icon.href = svgIcon(colors, playing);
      }
      return artwork;
    },
  };
}
