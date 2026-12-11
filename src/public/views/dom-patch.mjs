import {clockText, shiftDay} from "../../shared/data.mjs";
import {dayStart} from "../../shared/model.mjs";
import {recoveryBanner} from "./insights-views.mjs";

function setIfChanged(el, nextMarkup) {
  if (!el || el.innerHTML === nextMarkup) return false;
  el.innerHTML = nextMarkup;
  return true;
}

export function patchRecoverySlot(content, data, state, now, index = null) {
  const slot = content?.querySelector?.("[data-recovery-slot]");
  if (!slot) return false;
  return setIfChanged(slot, recoveryBanner(data, state, now, index));
}

export function patchCalendarNowLine(content, today, now) {
  const line = content?.querySelector?.(".calendar-now-line");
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

export function updateClockElements(doc, content, {reading, active = false}) {
  const formatted = clockText(reading.seconds);
  const seen = new Set();
  for (const root of [doc, content]) {
    for (const el of root?.querySelectorAll?.("[data-timer-clock]") ?? []) {
      if (seen.has(el)) continue;
      seen.add(el);
      if (el.textContent !== formatted) el.textContent = formatted;
    }
  }
  const hasProgress = reading.progress != null && active;
  const progressValue = hasProgress ? String(Number(reading.progress.toFixed(4))) : "0";
  const orbitSeen = new Set();
  for (const root of [doc, content]) {
    for (const orbit of root?.querySelectorAll?.("[data-timer-orbit]") ?? []) {
      if (orbitSeen.has(orbit)) continue;
      orbitSeen.add(orbit);
      const nextFlag = hasProgress ? "true" : "false";
      if (orbit.dataset && orbit.dataset.hasProgress !== nextFlag) orbit.dataset.hasProgress = nextFlag;
      if (orbit.style?.setProperty && orbit.dataset?.progress !== progressValue) {
        orbit.style.setProperty("--orbit-progress", progressValue);
        if (orbit.dataset) orbit.dataset.progress = progressValue;
      }
    }
  }
}
