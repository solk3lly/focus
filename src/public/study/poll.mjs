// Only the periodic background probe is leased. User edits, login and explicit
// refresh still reconcile immediately through the normal sync/CAS protocol.
const memoryStamps = new Map();

export async function pollWorkspace(
  key,
  flush,
  {
    storage = null,
    locks = globalThis.navigator?.locks,
    now = Date.now,
  } = {},
) {
  const run = async () => {
    const stampKey = 'ruang.pollAt.' + key,
      time = now();
    try {
      const previous = Number(storage ? storage.getItem(stampKey) : memoryStamps.get(stampKey));
      if (previous > 0 && previous <= time && time - previous < 55000) return;
      if (storage) storage.setItem(stampKey, String(time));
      else memoryStamps.set(stampKey, time);
    } catch {}
    return flush();
  };
  if (locks)
    return locks.request(
      'ruang.cloud.poll.' + key,
      { ifAvailable: true },
      (lock) => (lock ? run() : undefined),
    );
  return run();
}
