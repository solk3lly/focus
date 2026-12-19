import {desktopFetch} from "./transport.mjs";
import * as timer from "./core/timer.mjs";
import {desktopClock} from "./clock.mjs";
import {projectHome, FOCUS_HOME} from "./core/project-routes.mjs";
import {registerSettings, whatsNew} from "./settings.mjs";

const {invoke} = window.__TAURI__.core;
let writes = 0;
window.fetch = desktopFetch(async (command, args) => {
  if (args.request.method === "GET") return invoke(command, args);
  writes++;
  try { return await invoke(command, args); }
  finally { writes--; }
}, window.fetch.bind(window), location, () => window.focusSessionId);

async function boot() {
  const url = new URL(location.href);
  const auth = ["/auth","/auth.html"].includes(url.pathname);
  const session = await fetch("/auth/session");
  if (!session.ok && session.status !== 401) throw Error("Session unavailable");
  if (!auth && !session.ok) {
    location.replace("/auth?next=" + encodeURIComponent(url.pathname + url.search + url.hash));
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
  Object.assign(window, {
    focusMemberId:info.user, focusSessionId:info.sessionId, focusUserEmail:info.email,
    focusClientState:info.state,
    focusDesktop:{origin:url.protocol + "//" + url.host, syncTimer:desktopClock(invoke, info.sessionId, timer, () => root.lang)}
  });
  await import("/session.js");
  document.addEventListener("click", event => {
    const link = event.target.closest?.("a[href]");
    if (!event.isTrusted || !link || !["https:","http:"].includes(link.protocol)) return;
    event.preventDefault();
    invoke("open_resource", {url:link.href}).catch(() => window.alert("Unable to open resource."));
  });
  const {clientStateSaved} = await import("/core/client-state.mjs");
  registerSettings(invoke, async () => {
    if (!await clientStateSaved() || writes) return "saving";
    return window.focusDesktop.restartBlock?.();
  });
  await import("/views/project-switcher.mjs");
  const home = projectHome(url);
  if (home && home !== url.pathname) {
    location.replace(home + url.search + url.hash);
    return;
  }
  await import(home === FOCUS_HOME ? "/app.mjs" : "/study/app.mjs");
  if (!info.seen) await whatsNew(invoke, true);
}

boot().catch(error => {
  console.error("Desktop startup failed", error.name);
  const retry = document.createElement("button");
  retry.textContent = "Try again";
  retry.onclick = () => location.reload();
  document.body.replaceChildren("Focus could not open this workspace. ", retry);
});
