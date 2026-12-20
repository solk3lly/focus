import {readyToLeave, connectOddTimer} from "./controls.mjs";
import {desktopFetch} from "./transport.mjs";
import * as timer from "./core/timer.mjs";
import {desktopClock} from "./clock.mjs";
import {projectHome, FOCUS_HOME, ODD_HOME, resolveDefaultProductHref} from "./core/project-routes.mjs";
import {registerSettings, whatsNew} from "./settings.mjs";

const {invoke} = window.__TAURI__.core;
let writes = 0;
let quitting = false;
let stateClient;
let cachedTimeZone = "";

window.requestFocusQuit = async () => {
  if (quitting) return;
  quitting = true;
  try {
    if (!await readyToLeave(window.focusDesktop, stateClient, () => writes, {quit: true})) throw Error();
    await invoke("quit_after_save");
  } catch {
    await invoke("show_workspace").catch(() => {});
    window.alert("Focus is still open. Finish or retry pending saves before quitting.");
  } finally { quitting = false; }
};

window.fetch = desktopFetch(async (command, args) => {
  if (args.request.method === "GET") return invoke(command, args);
  writes++;
  try { return await invoke(command, args); }
  finally { writes--; }
}, window.fetch.bind(window), location, () => window.focusSessionId);

async function boot() {
  const url = new URL(location.href);
  const auth = ["/auth", "/auth.html"].includes(url.pathname);
  const session = await fetch("/auth/session");
  if (!session.ok && session.status !== 401) {
    const problem = await session.json().catch(() => ({}));
    throw Error(problem.error_code === "keyring_unavailable" ? "keyring" : "database");
  }
  if (!auth && !session.ok) {
    const isBareRoot = (url.pathname === "/" || url.pathname === "/index.html") && !url.search && !url.hash;
    location.replace(isBareRoot ? "/auth" : "/auth?next=" + encodeURIComponent(url.pathname + url.search + url.hash));
    return;
  }
  const info = session.ok ? await session.json() : null;
  const root = document.documentElement;
  root.dataset.signedIn = String(Boolean(info));
  if (info?.state) {
    root.lang = info.state.locale;
    root.dataset.appearance = info.state.appearance;
    root.dataset.accent = info.state.accent;
  }
  await import("/theme-boot.js");
  if (auth) return import("/auth.mjs");

  // Honor defaultProduct on cold desktop launch at bare root without intercepting explicit navigation.
  const isBareRootBoot = (url.pathname === "/" || url.pathname === "/index.html") && !url.search && !url.hash && !document.referrer;
  if (isBareRootBoot && info?.state) {
    const desired = resolveDefaultProductHref({
      defaultProduct: info.state.ui_preferences?.defaultProduct,
      lastProduct: info.state.study_options?.lastProduct,
    });
    if (desired !== ODD_HOME && desired !== url.pathname) {
      location.replace(desired);
      return;
    }
  }

  window.focusClientState = info.state;
  stateClient = await import("/core/client-state.mjs");

  const readClockPrefs = () => {
    const cs = stateClient.getClientState();
    const tz = window.focusDesktop?.app?.state?.snapshot?.settings?.timeZone || cachedTimeZone;
    return {
      desktop: cs.study_options?.desktop || {},
      ui: cs.ui_preferences || {},
      timeZone: tz,
    };
  };

  Object.assign(window, {
    focusMemberId: info.user,
    focusSessionId: info.sessionId,
    focusUserEmail: info.email,
    focusClientState: info.state,
    focusDesktop: {
      origin: url.protocol + "//" + url.host,
      view: mode => invoke("timer_view", {mode}),
      syncTimer: desktopClock(invoke, info.sessionId, timer, () => root.lang, readClockPrefs),
    },
  });
  await import("/session.js");

  // Fetch user_settings time_zone once in the background so Odd Subject desktop clock knows the user's Focus timeZone.
  fetch("/api/data/user_settings?select=time_zone", {
    headers: {"X-Focus-Session": info.sessionId},
  }).then(r => r.ok ? r.json() : []).then(rows => {
    const tz = Array.isArray(rows) ? rows[0]?.time_zone : "";
    if (typeof tz === "string" && tz.trim()) cachedTimeZone = tz.trim();
  }).catch(() => {});

  document.addEventListener("click", event => {
    const link = event.target.closest?.("a[href]");
    if (!event.isTrusted || !link || !["https:", "http:"].includes(link.protocol)) return;
    event.preventDefault();
    invoke("open_resource", {url: link.href}).catch(() => window.alert("Unable to open resource."));
  });

  const {clientStateSaved} = stateClient;
  stateClient.onClientStateChange((_, source) => {
    const app = window.focusDesktop.app;
    if (app && (source === "remote" || source === "local")) {
      window.focusDesktop.syncTimer(app.state.timer, app.state.idleGap);
    }
  });
  registerSettings(invoke, async () => {
    if (!await clientStateSaved() || writes || window.focusDesktop.librarySaving?.()
      || window.focusDesktop.timerBusy?.() || stateClient.getClientState().timer_pending.length) return "saving";
    return window.focusDesktop.restartBlock?.();
  });
  await import("/views/project-switcher.mjs");
  const home = projectHome(url);
  if (home && home !== url.pathname) {
    location.replace(home + url.search + url.hash);
    return;
  }
  if (home !== FOCUS_HOME) await connectOddTimer(window.focusDesktop, stateClient);
  document.addEventListener("click", async event => {
    const link = event.target.closest?.("a[href]");
    if (!link || link.origin !== location.origin || link.pathname === location.pathname || event.defaultPrevented) return;
    event.preventDefault();
    const desktop = window.focusDesktop;
    if (!await readyToLeave(desktop, stateClient, () => writes)) {
      window.alert("Wait for pending saves, then switch workspaces.");
      return;
    }
    location.assign(link.href);
  });
  await import(home === FOCUS_HOME ? "/app.mjs" : "/study/app.mjs");
  if (!info.seen) await whatsNew(invoke, true);
}

boot().catch(error => {
  console.error("Desktop startup failed", error.name);
  const retry = document.createElement("button");
  retry.textContent = "Try again";
  retry.onclick = () => location.reload();
  const reason = error.message === "keyring"
    ? "Unlock your desktop keyring and check that Secret Service is running."
    : error.message === "database"
      ? "Check the focus-web-postgres user service and your database permissions."
      : "Focus could not open this workspace.";
  document.body.replaceChildren(reason + " ", retry);
});
