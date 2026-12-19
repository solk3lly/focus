export function desktopClock(invoke, session, timers, language, preferences = () => ({})) {
  let previous, queue = Promise.resolve();
  return (timer, idle, completed = null, completedKind = "study") => {
    const item = timer.active;
    let active = null;
    if (timer.rest) {
      const {id,started,until} = timer.rest;
      active = {id,kind:"break",at:until ?? started+timers.MAX_BREAK_MS, since:until == null ? started : null};
    } else if (item) {
      const spent = timers.elapsed(item);
      const running = item.started != null && !idle;
      const {work,rollover} = timers.presetDurations(timer);
      const since = running && (!work || rollover) ? item.started-spent : null;
      const at = running ? Math.min(timers.deadline(timer),item.started+timers.MAX_STUDY_SESSION_MS-spent) : null;
      active = {id:item.id,kind:"study",at,since,
        warmup:rollover && running ? since+work : null,
        paused:running ? null : timers.timerReading(timer,item.started ?? 0).seconds};
    }
    const prefs = preferences();
    const options = {
      studyEnabled:prefs.studyEnabled !== false,breakEnabled:prefs.breakEnabled !== false,
      studyText:typeof prefs.studyText==="string" ? prefs.studyText : "",
      breakText:typeof prefs.breakText==="string" ? prefs.breakText : "",
    };
    const indonesian = language().startsWith("id");
    const key = JSON.stringify([active,options,indonesian]);
    if (previous === key && !completed) return;
    previous = key;
    queue = queue.then(() => invoke("sync_timer", {session, active, completed, completedKind, indonesian,options}))
      .catch(() => { previous = undefined; });
    return queue;
  };
}
