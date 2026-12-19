export function createDataClient(options) {
  let backend = null;
  let pendingPromise = null;

  function load() {
    if (backend) return Promise.resolve(backend);
    if (!pendingPromise) {
      pendingPromise = import("./postgres-client.mjs").then(({createPostgresClient}) => {
        backend = createPostgresClient(options);
        return backend;
      });
    }
    return pendingPromise;
  }

  return {
    mode: "postgres",
    loadProgress: (view, previous) => load().then(b => b.loadProgress(view, previous)),
    applyCommand: (command, snapshot) => load().then(b => b.applyCommand(command, snapshot)),
    issueConfirmation: (action, id, snapshot) => load().then(b => b.issueConfirmation(action, id, snapshot)),
    syncActiveTimer: (draft, opts) => (backend ? backend.syncActiveTimer(draft, opts) : load().then(b => b.syncActiveTimer(draft, opts))),
    signIn: (email, password) => load().then(b => b.signIn(email, password)),
    signUp: (email, password) => load().then(b => b.signUp(email, password)),
    signOut: () => load().then(b => b.signOut()),
    getUserEmail: () => backend?.getUserEmail() ?? "",
    hasSession: () => load().then(b => b.hasSession()),
  };
}

