const esc = value => String(value ?? "").replace(/[&<>"']/g, c => (
  {"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}[c]
));

export function renderRoadmapGraph({topics = [], prerequisites = {}} = {}) {
  const list = Array.isArray(topics) ? topics : [];
  const depth = new Map();
  const byId = new Map(list.map(t => [t.id, t]));
  const calcDepth = (id, seen = new Set()) => {
    if (depth.has(id)) return depth.get(id);
    if (seen.has(id)) return 0;
    seen.add(id);
    const deps = (prerequisites[id] ?? []).filter(d => byId.has(d));
    const level = deps.length ? Math.max(...deps.map(d => calcDepth(d, seen))) + 1 : 0;
    depth.set(id, level);
    return level;
  };
  list.forEach(t => calcDepth(t.id));

  const layers = new Map();
  for (const t of list) {
    const l = depth.get(t.id) ?? 0;
    if (!layers.has(l)) layers.set(l, []);
    layers.get(l).push(t);
  }
  const positions = new Map();
  const nodeW = 160, nodeH = 40, gapX = 200, gapY = 64;
  let maxRows = 1;
  for (const [col, items] of [...layers.entries()].sort((a, b) => a[0] - b[0])) {
    maxRows = Math.max(maxRows, items.length);
    items.forEach((t, row) => positions.set(t.id, {x: 24 + col * gapX, y: 24 + row * gapY}));
  }
  const width = Math.max(320, (layers.size || 1) * gapX + 24);
  const height = Math.max(120, maxRows * gapY + 24);

  const edges = [];
  for (const [target, deps] of Object.entries(prerequisites ?? {})) {
    const to = positions.get(target);
    if (!to) continue;
    for (const src of deps ?? []) {
      const from = positions.get(src);
      if (!from) continue;
      edges.push(`<line data-edge="${esc(src)}->${esc(target)}" x1="${from.x + nodeW}" y1="${from.y + nodeH / 2}" x2="${to.x}" y2="${to.y + nodeH / 2}" stroke="var(--control-line)" stroke-width="1.5"/>`);
    }
  }
  const nodes = list.map(t => {
    const pos = positions.get(t.id);
    return `<g data-node-id="${esc(t.id)}" transform="translate(${pos.x},${pos.y})"><rect width="${nodeW}" height="${nodeH}" rx="8" fill="var(--panel)" stroke="var(--line)"/><text x="${nodeW / 2}" y="25" text-anchor="middle" fill="var(--ink)" font-size="12">${esc(String(t.title ?? "").slice(0, 22))}</text></g>`;
  }).join("");

  return `<svg data-roadmap-graph viewBox="0 0 ${width} ${height}" role="img" aria-label="Roadmap dependency graph">${edges.join("")}${nodes}</svg>`;
}
