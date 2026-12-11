import {createSupabaseBackend, isSupabaseConfigured} from "./supabase-client.mjs";

export function createDataClient({
  supabaseConfig, fetch: fetchFn, storage, now, randomId, getToken = () => "",
}) {
  if (isSupabaseConfigured(supabaseConfig)) {
    return createSupabaseBackend({
      url: supabaseConfig.url,
      anonKey: supabaseConfig.anonKey,
      fetch: fetchFn,
      storage,
      now,
      randomId,
    });
  }

  async function request(path, command) {
    const options = command ? {method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify(command)} : {};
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
    loadProgress: () => request("/api/progress"),
    applyCommand: command => request("/api/changes", command),
    issueConfirmation: (action, id) => request("/api/confirmation", {action, id}),
    verifyOwner: () => request("/api/owner", {}),
    syncActiveTimer: async () => true,
  };
}
