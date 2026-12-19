export function desktopClock(invoke, session, {deadline, elapsed, MAX_STUDY_SESSION_MS}, language) {
  let previous, queue = Promise.resolve();
  return (timer, idle, completed = null) => {
    const item = timer.active;
    const at = item?.started != null && !idle
      ? Math.min(deadline(timer), item.started + MAX_STUDY_SESSION_MS - elapsed(item)) : null;
    const active = item ? {id:item.id, at} : null;
    const key = JSON.stringify(active);
    if (previous === key && !completed) return;
    previous = key;
    const indonesian = language().startsWith("id");
    queue = queue.then(() => invoke("sync_timer", {session, active, completed, indonesian}))
      .catch(() => { previous = undefined; });
  };
}

