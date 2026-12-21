export const clampZoom = (percent,max=200) =>
  Number.isFinite(percent) ? Math.min(max,Math.max(50,Math.round(percent/10)*10)) : 100
