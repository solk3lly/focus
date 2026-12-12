import {clockText, shiftDay} from "../../shared/data.mjs";
import {dayStart} from "../../shared/model.mjs";
import {recoveryBanner} from "./insights-views.mjs";

const lastSlotMarkup = new WeakMap();

function setIfChanged(el, nextMarkup) {
  if (!el) return false;
  const previous = lastSlotMarkup.has(el) ? lastSlotMarkup.get(el) : el.innerHTML;
  if (previous === nextMarkup) {
    lastSlotMarkup.set(el, nextMarkup);
    return false;
  }
  el.innerHTML = nextMarkup;
  lastSlotMarkup.set(el, nextMarkup);
  return true;
}

export function patchRecoverySlot(content, data, state, now, index = null, slotEl = undefined) {
  const slot = slotEl === undefined ? content?.querySelector?.("[data-recovery-slot]") : slotEl;
  if (!slot) return false;
  return setIfChanged(slot, recoveryBanner(data, state, now, index));
}

export function patchCalendarNowLine(content, today, now, lineEl = undefined) {
  const line = lineEl === undefined ? content?.querySelector?.(".calendar-now-line") : lineEl;
  if (!line || !line.style?.setProperty) return false;
  const origin = dayStart(today);
  const dayMinutes = Math.max(60, (dayStart(shiftDay(today, 1)) - origin) / 60000);
  const minutes = (now - origin) / 60000;
  if (minutes < 0 || minutes > dayMinutes) return false;
  const pct = `${(100 * minutes / dayMinutes).toFixed(6)}%`;
  if (line.dataset?.nowStart === pct) return false;
  line.style.setProperty("--now-start", pct);
  if (line.dataset) line.dataset.nowStart = pct;
  return true;
}

function collectNodes(doc, content, selector) {
  const out = [];
  const seen = new Set();
  for (const root of [doc, content]) {
    for (const el of root?.querySelectorAll?.(selector) ?? []) {
      if (seen.has(el)) continue;
      seen.add(el);
      out.push(el);
    }
  }
  return out;
}

export function updateClockElements(doc, content, {reading, active = false, clockEls = null, orbitEls = null}) {
  const formatted = clockText(reading.seconds);
  const clocks = clockEls ?? collectNodes(doc, content, "[data-timer-clock]");
  for (let i = 0; i < clocks.length; i++) {
    const el = clocks[i];
    if (el.textContent !== formatted) el.textContent = formatted;
  }
  const hasProgress = reading.progress != null && active;
  const progressValue = hasProgress ? String(Number(reading.progress.toFixed(4))) : "0";
  const nextFlag = hasProgress ? "true" : "false";
  const orbits = orbitEls ?? collectNodes(doc, content, "[data-timer-orbit]");
  for (let i = 0; i < orbits.length; i++) {
    const orbit = orbits[i];
    if (orbit.dataset && orbit.dataset.hasProgress !== nextFlag) orbit.dataset.hasProgress = nextFlag;
    if (orbit.style?.setProperty && orbit.dataset?.progress !== progressValue) {
      orbit.style.setProperty("--orbit-progress", progressValue);
      if (orbit.dataset) orbit.dataset.progress = progressValue;
    }
  }
}
