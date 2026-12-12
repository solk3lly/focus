export function isSupabaseConfigured(config) {
  if (!config || typeof config.url !== "string" || typeof config.anonKey !== "string") return false;
  const rawUrl = config.url.trim();
  const rawKey = config.anonKey.trim();
  if (!rawUrl || !rawKey) return false;
  try {
    const parsed = new URL(rawUrl);
    return (parsed.protocol === "https:" || parsed.protocol === "http:")
      && Boolean(parsed.host) && !parsed.username && !parsed.password;
  } catch {
    return false;
  }
}

export function parseAuthHash(hash = "") {
  const raw = String(hash ?? "").replace(/^#/, "");
  if (!raw || (!raw.includes("access_token=") && !raw.includes("error="))) return null;
  const params = new URLSearchParams(raw);
  const errorDesc = params.get("error_description")?.trim() || params.get("error")?.trim();
  if (errorDesc) return {kind: "error", error: errorDesc};
  const accessToken = params.get("access_token")?.trim();
  if (!accessToken) return null;
  const type = (params.get("type") ?? "").trim().toLowerCase();
  const refreshToken = params.get("refresh_token")?.trim() ?? "";
  const expiresIn = Number(params.get("expires_in")) || 3600;
  if (type === "recovery") return {kind: "recovery", accessToken, refreshToken, expiresIn};
  if (["signup", "magiclink", "email", "invite"].includes(type)) {
    return {kind: "signup", accessToken, refreshToken, expiresIn};
  }
  return null;
}

function createLazySupabaseClient(options) {
  let backend = null;
  let pendingPromise = null;
  let queuedRecovery = null;

  function load() {
    if (backend) return Promise.resolve(backend);
    if (!pendingPromise) {
      pendingPromise = import("./supabase-client.mjs").then(({createSupabaseBackend}) => {
        backend = createSupabaseBackend(options);
        if (queuedRecovery) {
          backend.beginRecovery(queuedRecovery);
          queuedRecovery = null;
        }
        return backend;
      });
    }
    return pendingPromise;
  }

  return {
    mode: "supabase",
    loadProgress: (view, previous) => load().then(b => b.loadProgress(view, previous)),
    applyCommand: (command, snapshot) => load().then(b => b.applyCommand(command, snapshot)),
    issueConfirmation: (action, id, snapshot) => load().then(b => b.issueConfirmation(action, id, snapshot)),
    syncActiveTimer: (draft, opts) => (backend ? backend.syncActiveTimer(draft, opts) : load().then(b => b.syncActiveTimer(draft, opts))),
    signIn: (email, password) => load().then(b => b.signIn(email, password)),
    signUp: (email, password) => load().then(b => b.signUp(email, password)),
    requestPasswordReset: (email, redirectTo) => load().then(b => b.requestPasswordReset(email, redirectTo)),
    beginRecovery(tokens) {
      if (backend) return backend.beginRecovery(tokens);
      queuedRecovery = tokens;
      return Boolean(tokens?.accessToken);
    },
    clearRecovery() {
      queuedRecovery = null;
      backend?.clearRecovery();
    },
    updatePassword: newPassword => load().then(b => b.updatePassword(newPassword)),
    signOut: () => load().then(b => b.signOut()),
    getUserEmail: () => backend?.getUserEmail() ?? "",
    hasSession: () => load().then(b => b.hasSession()),
  };
}

export function createDataClient({
  supabaseConfig, fetch: fetchFn, storage, now, randomId, getToken = () => "",
}) {
  if (isSupabaseConfigured(supabaseConfig)) {
    return createLazySupabaseClient({
      url: supabaseConfig.url,
      anonKey: supabaseConfig.anonKey,
      fetch: fetchFn,
      storage,
      now,
      randomId,
    });
  }

  async function request(path, command, view) {
    const options = command ? {method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify(command)} : {};
    if (["timer", "calendar"].includes(view?.view)) {
      options.headers ??= {};
      options.headers["X-Focus-View"] = view.view;
      options.headers["X-Focus-Day"] = view.day;
    }
    const token = getToken();
    if (command && token) options.headers.Authorization = `Bearer ${token}`;
    const signal = typeof AbortSignal !== "undefined" && AbortSignal.timeout ? AbortSignal.timeout(30000) : undefined;
    const response = await fetchFn(path, signal ? {...options, signal} : options);
    const result = await response.json();
    if (!response.ok) {
      const error = new Error(result.error ?? "Request failed.");
      error.status = response.status;
      throw error;
    }
    return result;
  }

  return {
    mode: "http",
    request,
    loadProgress: view => request("/api/progress", null, view),
    applyCommand: (command, snapshot, view) => request("/api/changes", command, view),
    issueConfirmation: (action, id) => request("/api/confirmation", {action, id}),
    verifyOwner: () => request("/api/owner", {}),
    syncActiveTimer: async () => true,
  };
}
