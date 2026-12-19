// The server prepends the verified account ID, session UUID, email, and database client state.
// Uses only memory + HttpOnly cookie verification + BroadcastChannel (zero browser storage).
(() => {
  const user = Object.freeze({
    id: window.focusMemberId,
    email: window.focusUserEmail || "",
  });
  const sessionId = window.focusSessionId || "";
  const root = document.documentElement;
  const lifetime = new AbortController();
  const channel = typeof BroadcastChannel === "function" ? new BroadcastChannel("focus:session") : null;
  let leaving = false;
  function leave(logout = false) {
    if (leaving) return;
    leaving = true;
    root.hidden = true;
    lifetime.abort();
    channel?.close?.();
    const next = encodeURIComponent(location.pathname + location.search + location.hash);
    location.replace("/auth?next=" + next + (logout ? "&signedout=1" : ""));
  }
  async function check() {
    try {
      const response = await fetch("/auth/session", {cache: "no-store"});
      if (response.status === 401 || response.status === 403) return leave();
      if (!response.ok) return;
      const body = await response.json();
      if (body.user !== user.id) return leave();
      if (!leaving) root.hidden = false;
    } catch {
      // Do not eject a signed-in user during a transient offline blip.
    }
  }
  window.focusSession = Object.freeze({
    user,
    sessionId,
    signal: lifetime.signal,
    broadcast(type = "changed") {
      try { channel?.postMessage({type, userId: user.id}); } catch { /* ignore */ }
    },
    accept(session, previous) {
      if (leaving || (previous && previous.user?.id !== user.id)) { leave(); return false; }
      if (!session) {
        try { channel?.postMessage({type: "signedout", userId: user.id}); } catch { /* ignore */ }
        leave(true);
        return true;
      }
      if (session.user.id !== user.id) { leave(); return false; }
      if (previous?.sessionId && previous.sessionId !== session.sessionId) void check();
      return true;
    },
  });
  if (!user.id) return leave();
  channel?.addEventListener("message", event => {
    if (event.data?.type === "signedout" || (event.data?.userId && event.data.userId !== user.id)) {
      leave(event.data?.type === "signedout");
    } else {
      void check();
    }
  });
  addEventListener("pagehide", () => { root.hidden = true; });
  addEventListener("pageshow", event => { if (event.persisted) location.reload(); });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) root.hidden = true;
    else { root.hidden = false; void check(); }
  });
  setInterval(() => { if (!document.hidden) void check(); }, 60000);
})();
