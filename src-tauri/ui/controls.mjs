const t = (id, en) => document.documentElement.lang.startsWith("id") ? id : en;

export async function readyToLeave(desktop, client, writes, {quit = false} = {}) {
  if (desktop?.settingsBusy?.() || (desktop?.flushNotes && !await desktop.flushNotes())) return false;
  if (desktop?.app && !await desktop.app.prepareQuit()) return false;
  if (client && (!await client.flushClientState() || !await client.clientStateSaved())) return false;
  if (quit && client?.getClientState().timer_pending.length) return false;
  return !writes() && !desktop?.librarySaving?.() && !desktop?.timerBusy?.();
}

export async function connectSharedTimer(desktop, client) {
  const {timerReading} = await import("./core/timer.mjs");
  const {createPostgresClient} = await import("./core/postgres-client.mjs");
  const {transitionStartOrToggle, transitionFinishStudy, transitionEndRest, serializeRemoteDraft} = await import("./core/timer-session.mjs");
  const {studyDay} = await import("./shared/model.mjs");
  const api = createPostgresClient({storage: null});
  let draft, busy = false, problem = false, snapshot, saving = false;
  desktop.timerBusy = () => saving;
  desktop.sharedActive = () => draft?.timer?.active;
  desktop.loadStudyDay = day => api.loadProgress({view:"calendar",day});

  function timerOpts() {
    const ui = client.getClientState().ui_preferences || {};
    return {
      overtimeMode: ui.overtimeMode ?? "stop",
      timerDirection: ui.timerDirection ?? "auto",
      sparkWarmupMinutes: ui.sparkWarmupMinutes ?? 5,
      timerPresets: Array.isArray(ui.timerPresets) ? ui.timerPresets : [],
      minSessionSeconds: ui.minSessionSeconds ?? 1,
      strictMode: ui.strictMode ?? "off",
      maxPauses: ui.maxPauses ?? 2,
      longBreakEnabled: Boolean(ui.longBreakEnabled),
      longBreakEvery: ui.longBreakEvery ?? 4,
      longBreakMinutes: ui.longBreakMinutes ?? 20,
      autoStartNextFocus: Boolean(ui.autoStartNextFocus),
    };
  }

  function paint() {
    const el = document.querySelector("odd-timer");
    if (!el) return;
    const timer = draft?.timer;
    if (!timer && !problem) { el.replaceChildren(); return; }
    const action = el.querySelector("button") || document.createElement("button");
    action.disabled = false;
    action.type = "button";
    action.className = "btn quiet";
    if (problem) {
      action.textContent = t("Sinkronkan ulang timer", "Retry timer sync");
      action.onclick = desktop.tick;
    } else {
      const reading = timerReading(timer, Date.now(), timerOpts());
      const label = timer.rest ? t("Jeda", "Break") : timer.active?.started == null ? t("Lanjut", "Resume") : t("Jeda", "Pause");
      action.textContent = label + " · " + Math.floor(reading.seconds / 60) + ":" + String(reading.seconds % 60).padStart(2, "0");
      action.disabled = Boolean(timer.rest) || Boolean(draft.idleGap);
      action.onclick = desktop.toggle;
    }
    if (action.isConnected) return;
    const link = document.createElement("a");
    link.href = "/focus/#timer";
    link.textContent = "Focus";
    el.append(action, link);
  }

  async function sync(toggle = false) {
    if (busy) return;
    busy = true;
    saving = toggle;
    try {
      const now = Date.now();
      const opts = timerOpts();
      const result = await api.loadProgress({view: "timer", day: studyDay(now)}, snapshot);
      snapshot = result.snapshot;
      draft = result.remoteDraft;
      const timer = draft?.timer;
      const pending = client.getClientState().timer_pending;
      if (timer && !draft.idleGap && !pending.length) {
        if (timerReading(timer, now, opts).done) {
          const end = timer.rest ? transitionEndRest : transitionFinishStudy;
          const {command, timer: ended} = end(timer, [], {now, autoFinished: true, ...opts});
          if (command) {
            saving = true;
            await api.applyCommand(command, snapshot);
            desktop.syncTimer({}, null, command.id, timer.rest ? "break" : "study");
            draft = null;
            if (timer.active && ended.nextRest && client.getClientState().study_options.autoBreak) {
              ended.rest = {id: crypto.randomUUID(), kind: "rest", started: now, until: now + ended.nextRest};
              ended.nextRest = 0;
              const rest = serializeRemoteDraft({timer: ended, updatedAt: Date.now() + 1});
              if (!await api.syncActiveTimer(rest)) throw Error();
              draft = rest;
            }
          }
        } else if (toggle && timer.active) {
          saving = true;
          const next = transitionStartOrToggle(timer, {now, ...opts});
          if (next) {
            const updatedAt = Math.max(now, draft.updatedAt + 1);
            const changed = serializeRemoteDraft({...draft, ...next, updatedAt});
            if (!await api.syncActiveTimer(changed)) throw Error();
            draft = changed;
          }
        }
      } else if (toggle && !timer) {
        saving = false;
        await desktop.switchProject("focus",{hash:"#timer"});
      }
      desktop.syncTimer(draft?.timer || {}, draft?.idleGap);
      problem = false;
    } catch { problem = true; }
    finally { busy = false; saving = false; paint(); }
  }

  desktop.toggle = () => sync(true);
  desktop.tick = () => sync();
  desktop.restartBlock = () => busy || problem ? "saving" : draft?.timer ? "timer" : null;
  customElements.define("odd-timer", class extends HTMLElement { connectedCallback() { paint(); } });
  setInterval(paint, 1000);
  window.addEventListener("online", desktop.tick);
  await sync();
}
