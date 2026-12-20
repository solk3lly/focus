import {SETTINGS_REGISTRY} from "../../shared/settings-registry.mjs";
import {PAGES} from "../core/app-forms.mjs";

const esc = value => String(value ?? "").replace(/[&<>"']/g, c => (
  {"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}[c]
));

export function searchPaletteItems(query = "", {profiles = [], presets = [], subjects = []} = {}) {
  const items = [];
  for (const [view, label] of Object.entries(PAGES)) {
    items.push({id: `nav:${view}`, kind: "navigation", label: `Go to ${label}`, keywords: `${view} navigate open`});
  }
  items.push({id: "action:privacy", kind: "action", label: "Toggle Privacy Mode", keywords: "streamer mask blur hide email"});
  items.push({id: "action:safe-mode", kind: "action", label: "Open Safe Mode", keywords: "reset bypass safe=1"});
  for (const p of Array.isArray(profiles) ? profiles : []) {
    if (p?.id && p?.name) items.push({id: `profile:${p.id}`, kind: "profile", label: `Profile: ${p.name}`, keywords: `${p.id} mode`});
  }
  for (const preset of Array.isArray(presets) ? presets : []) {
    if (preset?.id && preset?.name) items.push({id: `preset:${preset.id}`, kind: "preset", label: `Timer preset: ${preset.name}`, keywords: `${preset.id} timer`});
  }
  for (const subj of Array.isArray(subjects) ? subjects : []) {
    if (subj?.id && subj?.name) items.push({id: `subject:${subj.id}`, kind: "subject", label: `Subject: ${subj.name}`, keywords: subj.name});
  }
  for (const def of SETTINGS_REGISTRY) {
    items.push({
      id: `setting:${def.key}`,
      kind: "setting",
      label: def.label,
      keywords: `${def.key} ${def.section} ${(def.keywords ?? []).join(" ")}`,
    });
  }
  const words = String(query ?? "").trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return items.slice(0, 40);
  return items.filter(item => {
    const hay = `${item.id} ${item.label} ${item.keywords}`.toLowerCase();
    return words.every(w => hay.includes(w));
  }).slice(0, 40);
}

export function renderCommandPalette(query = "", context = {}) {
  const results = searchPaletteItems(query, context);
  const rows = results.map(item => (
    `<li role="option" data-palette-id="${esc(item.id)}" data-palette-kind="${esc(item.kind)}"><span>${esc(item.label)}</span><small>${esc(item.kind)}</small></li>`
  )).join("");
  return `<div class="command-palette" role="dialog" aria-modal="true" aria-label="Command palette">
    <input type="search" data-control="palette-search" value="${esc(query)}" placeholder="Search actions, settings, presets, or profiles" autofocus>
    <ul role="listbox">${rows || '<li class="muted">No matching commands</li>'}</ul>
  </div>`;
}
