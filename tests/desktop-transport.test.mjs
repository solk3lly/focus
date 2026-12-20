import assert from "node:assert/strict";
import {test} from "node:test";
import {desktopFetch} from "../src-tauri/ui/transport.mjs";

const location = new URL("tauri://localhost/focus/");
test("Desktop request bridge preserves filters, session guard and pagination",async () => {
  const fetch = desktopFetch(async (command,{request}) => {
    assert.equal(command,"request");
    assert.equal(request.session,"earlier");
    assert.equal(request.path,"/api/data/subjects?id=eq.math");
    assert.equal(request.range,"0-999");
    return {status:200,body:[{id:"math"}],range:"0-0/1"};
  },assert.fail,location,()=>"current");
  const reply = await fetch("/api/data/subjects?id=eq.math",{headers:{"X-Focus-Session":"earlier",Range:"0-999"}});
  assert.equal(reply.headers.get("Content-Range"),"0-0/1");
  assert.deepEqual(await reply.json(),[{id:"math"}]);
});
test("Desktop bridge forwards only app routes and respects cancelled requests",async () => {
  const fetch = desktopFetch(assert.fail,async path=>path,location,()=>"private");
  for (const path of ["https://example.invalid/api/data/subjects","/icons.svg","//remote/api/catalog"]) {
    assert.equal(await fetch(path),path);
  }
  await assert.rejects(fetch("/api/catalog",{signal:AbortSignal.abort()}),{name:"AbortError"});
});
test("Desktop release acknowledgement returns an empty 204",async () => {
  const fetch = desktopFetch(async (_, {request}) => {
    assert.equal(request.session,"current");
    return {status:204,body:null};
  },assert.fail,location,()=>"current");
  const reply = await fetch("/desktop/seen",{method:"POST"});
  assert.equal(reply.status,204);
  assert.equal(await reply.text(),"");
});

import {desktopClock} from "../src-tauri/ui/clock.mjs";
import * as timer from "../src/public/core/timer.mjs";

test("Native clock accounts for pauses, ordered IPC, idle and Spark rollover",async () => {
  const calls=[];
  const sync=desktopClock(async (command,args)=>{
    calls.push({command,...args});
  },"session",timer,()=>"id-ID");
  const active={id:"run",started:20000,segments:[[2000,12000]]};
  const study={preset:"focus25",active};
  sync(study);
  sync(study);
  sync({...study,active:{...active,started:null}});
  sync(study,true);
  sync({...study,preset:"spark5"});
  sync({active:null},false,"run");
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(calls.map(c=>c.active?.at),[1510000,null,10000+timer.MAX_STUDY_SESSION_MS,undefined]);
  assert.ok(calls.every(c=>c.command==="sync_timer" && c.session==="session" && c.indonesian));
  assert.equal(calls.at(-1).completed,"run");
});

import {registerSettings} from "../src-tauri/ui/settings.mjs";
import {clientStateSaved, patchClientState} from "../src/public/core/client-state.mjs";

function settingsNodes() {
  return {strong:{}, output:{}, section:{hidden:true}, p:{}, small:{},
    ".desktop-update":{dataset:{}}, ".download-count":{},
    progress:{setAttribute(){},removeAttribute(key){delete this[key];}}};
}

test("Update progress reports measured bytes, handles missing lengths and clears after verification", async ctx => {
  const nodes = settingsNodes();
  const controls = Array.from({length:7}, () => ({classList:{toggle(){}}}));
  const state = {phase:"downloading", bytes:2500000, total:10000000};
  let Settings;
  globalThis.document = {documentElement:{lang:"en"}};
  globalThis.customElements = {define(_, component){Settings = component;}};
  globalThis.HTMLElement = class {
    isConnected = true;
    querySelectorAll(){return controls;}
    querySelector(name){return nodes[name];}
  };
  registerSettings(async name => name==="update_status" ? state : "");
  const settings = new Settings();
  ctx.after(() => {
    settings.disconnectedCallback();
    delete globalThis.document;
    delete globalThis.customElements;
    delete globalThis.HTMLElement;
  });
  const tick = () => new Promise(resolve=>setImmediate(resolve));
  settings.connectedCallback();
  await tick();
  assert.equal(nodes.progress.value / nodes.progress.max, .25);
  assert.match(nodes[".download-count"].textContent,/25%/);
  for(const total of [0, null, 1]) {
    state.total = total;
    settings.refreshLocale();
    await tick();
    assert.equal(nodes.progress.value, undefined);
    assert.doesNotMatch(nodes[".download-count"].textContent, /%|NaN|Infinity/);
  }
  for(const phase of ["verifying","installing","restarting","installed","changed"]) {
    Object.assign(state,{phase,next:"0.1.7",installable:false});
    settings.refreshLocale();
    await tick();
    assert.equal(nodes[".desktop-update"].dataset.phase,phase);
    assert.equal(nodes.progress.hidden,true);
    assert.equal(nodes[".download-count"].textContent,"");
    assert.ok(nodes.output.textContent);
    assert.equal(controls[3].hidden,phase!=="installed");
  }
});

test("Restart waits for client preferences to reach the database", async () => {
  const options = {sessionId:"member", delayMs:5, fetchFn:async () => new Response("{}")};
  const saving = patchClientState({appearance:"dark"}, options);
  assert.equal(await clientStateSaved(), false);
  await saving;
  assert.equal(await clientStateSaved(), true);
});

test("Shared Settings offers restart after installation and requires confirmation", async ctx => {
  const button = () => ({focus(){}, classList:{toggle(){}}});
  const controls = Array.from({length:7}, button);
  const [, ,install,restart,cancel,confirm] = controls;
  const nodes = settingsNodes();
  let Settings, blocked = null, calls = 0;
  const state = {phase:"ready",version:"0.1.3",next:"0.1.4",installable:true};
  globalThis.document = {documentElement:{lang:"id-ID"}};
  globalThis.HTMLElement = class {
    isConnected = true;
    querySelectorAll() { return controls; }
    querySelector(name) { return nodes[name]; }
  };
  globalThis.customElements = {define(name, component) {
    assert.equal(name, "focus-desktop-settings");
    Settings = component;
  }};
  ctx.after(() => {
    delete globalThis.document;
    delete globalThis.HTMLElement;
    delete globalThis.customElements;
  });
  registerSettings(async command => {
    if (command === "update_status") return state;
    if (command === "shortcut_status") return "";
    if (command === "install_update") {
      // The running executable no longer matches the install path after replacement.
      Object.assign(state, {phase:"installed", installable:false});
      return;
    }
    if (command === "restart_desktop") { calls++; return; }
    assert.fail(command);
  }, () => blocked);
  const settings = new Settings();
  ctx.after(() => settings.disconnectedCallback());
  settings.connectedCallback();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(install.hidden, false);
  assert.equal(restart.hidden, true);
  await install.onclick();
  assert.equal(install.hidden, true);
  assert.equal(restart.hidden, false);
  assert.equal(restart.textContent, "Mulai ulang sekarang");
  assert.match(nodes.output.textContent, /0\.1\.4/);
  restart.onclick();
  assert.equal(nodes.section.hidden, false);
  cancel.onclick();
  assert.equal(nodes.section.hidden, true);
  for (blocked of ["timer", "saving"]) {
    restart.onclick();
    await confirm.onclick();
    assert.match(nodes.output.textContent, /Selesaikan sesi|belum tersimpan/);
  }
  assert.equal(calls, 0);
  blocked = null;
  restart.onclick();
  await Promise.all([confirm.onclick(), confirm.onclick()]);
  assert.equal(calls, 1);
});

test("Desktop settings keeps failed update message visible and manages launch at login cleanly in 6 languages", async ctx => {
  const controls = Array.from({length:7}, () => ({focus(){}, classList:{toggle(){}}}));
  const [,,install] = controls;
  const loginInput = {checked:false, disabled:true, onchange:null};
  const loginStatus = {textContent:""};
  const nodes = {
    ...settingsNodes(),
    '[data-control="launch-at-login"]': loginInput,
    "[data-autostart-status]": loginStatus,
    '[data-label="autostart"]': {},
    '[data-desc="autostart"]': {},
    '[data-heading="updates"]': {},
    '[data-heading="shortcuts"]': {},
  };
  const state = {phase:"ready",version:"0.1.4",next:"0.1.5",installable:true};
  let Settings;
  let autostartChecks = 0, autostartWrites = [];
  let shortcuts = "";
  globalThis.document = {documentElement:{lang:"en-GB"}};
  globalThis.HTMLElement = class {
    isConnected = true;
    attrs = {"data-locale":"en-GB"};
    getAttribute(name) { return this.attrs[name] ?? null; }
    querySelectorAll() { return controls; }
    querySelector(name) { return nodes[name]; }
  };
  globalThis.customElements = {define(name, component) {
    if (name === "focus-desktop-settings") Settings = component;
  }};
  ctx.after(() => {
    delete globalThis.document;
    delete globalThis.HTMLElement;
    delete globalThis.customElements;
  });
  registerSettings(async (command, args) => {
    if (command === "update_status") return state;
    if (command === "shortcut_status") return shortcuts;
    if (command === "launch_at_login") {
      if (args?.enabled === null) { autostartChecks++; return true; }
      autostartWrites.push(args.enabled);
      return args.enabled;
    }
    if (command === "install_update") { state.phase = "failed"; throw Error("failed"); }
    assert.fail(command);
  });
  const settings = new Settings();
  ctx.after(() => settings.disconnectedCallback());
  settings.connectedCallback();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(autostartChecks, 1);
  assert.equal(loginInput.checked, true);
  assert.equal(loginInput.disabled, false);
  assert.equal(nodes['[data-label="autostart"]'].textContent, "Launch automatically at system login");
  await install.onclick();
  assert.match(nodes.output.textContent, /Installation failed/);

  loginInput.checked = false;
  await loginInput.onchange();
  assert.deepEqual(autostartWrites, [false]);
  assert.equal(loginStatus.textContent, "Saved");

  settings.attrs["data-locale"] = "es-ES";
  shortcuts = "unavailable";
  settings.refreshLocale();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(nodes['[data-label="autostart"]'].textContent, "Abrir automáticamente al iniciar sesión en el sistema");
  assert.match(nodes.small.textContent, /Quick Capture/);
});

test("Native clock forwards trayMode, quiet hours, overtime deadline, and localized defaults", async () => {
  const calls = [];
  const sync = desktopClock(
    async (command, args) => { calls.push({command, ...args}); },
    "session-2",
    timer,
    () => "fr-FR",
    () => ({
      desktop: {studyEnabled: true, breakEnabled: false, studyText: "", breakText: "Custom break"},
      ui: {
        trayMode: "time-only",
        overtimeMode: "notify",
        quietHours: {enabled: true, start: "22:30", end: "06:15"},
      },
      timeZone: "UTC",
    }),
  );
  await sync({preset: "focus25", active: {id: "run-ot", started: 10000, segments: []}});
  assert.equal(calls.length, 1);
  const sent = calls[0];
  assert.equal(sent.active.overtimeAt, 10000 + 25 * 60000);
  assert.equal(sent.options.trayMode, "time-only");
  assert.equal(sent.options.quietEnabled, true);
  assert.equal(sent.options.quietStartMinutes, 22 * 60 + 30);
  assert.equal(sent.options.quietEndMinutes, 6 * 60 + 15);
  assert.equal(sent.options.tzOffsetMinutes, 0);
  assert.match(sent.options.studyDefaultText, /session/i);
  assert.ok(sent.options.overtimeDefaultText.length > 0);
});
