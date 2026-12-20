const sharedPrefix = import.meta.url.includes("/src-tauri/ui/") ? "../../src/shared/" : "./shared/";
const {timeZoneOffsetMs} = await import(sharedPrefix + "data.mjs");
const {tSettings} = await import(sharedPrefix + "settings-locales.mjs");

function parseClockMinutes(hhmm) {
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(hhmm ?? "").trim());
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

export function desktopClock(invoke, session, timers, language, preferences = () => ({})) {
  let previous, queue = Promise.resolve();
  return (timer, idle, completed = null, completedKind = "study") => {
    const rawPrefs = preferences() || {};
    const desktopPrefs = rawPrefs.desktop && typeof rawPrefs.desktop === "object" ? rawPrefs.desktop : rawPrefs;
    const uiPrefs = rawPrefs.ui && typeof rawPrefs.ui === "object" ? rawPrefs.ui : {};
    const timerOpts = {
      overtimeMode: uiPrefs.overtimeMode ?? "stop",
      timerDirection: uiPrefs.timerDirection ?? "auto",
      sparkWarmupMinutes: uiPrefs.sparkWarmupMinutes ?? 5,
      timerPresets: Array.isArray(uiPrefs.timerPresets) ? uiPrefs.timerPresets : [],
    };
    const item = timer.active;
    let active = null;
    if (timer.rest) {
      const {id, started, until} = timer.rest;
      active = {id, kind: "break", at: until ?? started + timers.MAX_BREAK_MS, since: until == null ? started : null};
    } else if (item) {
      const spent = timers.elapsed(item);
      const running = item.started != null && !idle;
      const {work, rollover} = timers.presetDurations(timer, timerOpts);
      const allowOvertime = work !== null && !rollover && (timerOpts.overtimeMode === "continue" || timerOpts.overtimeMode === "notify");
      const since = running && (!work || rollover || (allowOvertime && spent >= work)) ? item.started - spent : null;
      const at = running ? Math.min(timers.deadline(timer, timerOpts), item.started + timers.MAX_STUDY_SESSION_MS - spent) : null;
      const overtimeAt = running && !rollover && work !== null && timerOpts.overtimeMode === "notify" && spent < work
        ? item.started + (work - spent)
        : null;
      active = {
        id: item.id,
        kind: "study",
        at,
        overtimeAt,
        since,
        warmup: rollover && running ? since + work : null,
        paused: running ? null : timers.timerReading(timer, item.started ?? 0, timerOpts).seconds,
      };
    }
    const lang = String(language?.() ?? "en-GB");
    const quiet = uiPrefs.quietHours && typeof uiPrefs.quietHours === "object" ? uiPrefs.quietHours : {};
    const timeZone = typeof rawPrefs.timeZone === "string" && rawPrefs.timeZone ? rawPrefs.timeZone : undefined;
    const tzOffsetMinutes = Math.round(timeZoneOffsetMs(Date.now(), timeZone) / 60000);
    const options = {
      studyEnabled: desktopPrefs.studyEnabled !== false,
      breakEnabled: desktopPrefs.breakEnabled !== false,
      studyText: typeof desktopPrefs.studyText === "string" ? desktopPrefs.studyText : "",
      breakText: typeof desktopPrefs.breakText === "string" ? desktopPrefs.breakText : "",
      studyDefaultText: tSettings(lang, "notificationStudyDefault"),
      breakDefaultText: tSettings(lang, "notificationBreakDefault"),
      overtimeDefaultText: tSettings(lang, "notificationOvertimeDefault"),
      trayMode: typeof uiPrefs.trayMode === "string" && uiPrefs.trayMode ? uiPrefs.trayMode : "label-time",
      quietEnabled: Boolean(quiet.enabled),
      quietStartMinutes: parseClockMinutes(quiet.start),
      quietEndMinutes: parseClockMinutes(quiet.end),
      tzOffsetMinutes,
    };
    const indonesian = lang.startsWith("id");
    const key = JSON.stringify([active, options, indonesian]);
    if (previous === key && !completed) return;
    previous = key;
    queue = queue.then(() => invoke("sync_timer", {session, active, completed, completedKind, indonesian, options}))
      .catch(() => { previous = undefined; });
    return queue;
  };
}
