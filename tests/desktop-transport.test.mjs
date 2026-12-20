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

test("Desktop settings keeps failed update message visible and splits notifications from startup", async ctx => {
  const {registerPreferences} = await import("../src-tauri/ui/controls.mjs");
  const controls = Array.from({length:7}, () => ({focus(){}, classList:{toggle(){}}}));
  const [,,install] = controls;
  const nodes = settingsNodes();
  const state = {phase:"ready",version:"0.1.4",next:"0.1.5",installable:true};
  let Settings, Preferences;
  const makeEl = () => ({children:[], listeners:{}, setAttribute(){}, append(...items){this.children.push(...items);}, replaceChildren(...items){this.children=items;}});
  globalThis.document = {
    documentElement:{lang:"en-GB"},
    createElement: () => makeEl(),
  };
  globalThis.HTMLElement = class {
    isConnected = true;
    attrs = {};
    children = [];
    getAttribute(name) { return this.attrs[name] ?? null; }
    append(...items) { this.children.push(...items); }
    replaceChildren(...items) { this.children = items; }
    querySelectorAll() { return controls; }
    querySelector(name) { return nodes[name]; }
  };
  globalThis.customElements = {define(name, component) {
    if (name === "focus-desktop-settings") Settings = component;
    if (name === "focus-preferences") Preferences = component;
  }};
  ctx.after(() => {
    delete globalThis.document;
    delete globalThis.HTMLElement;
    delete globalThis.customElements;
  });
  registerSettings(async command => {
    if (command === "update_status") return state;
    if (command === "shortcut_status") return "";
    if (command === "install_update") { state.phase = "failed"; throw Error("failed"); }
    assert.fail(command);
  });
  const settings = new Settings();
  ctx.after(() => settings.disconnectedCallback());
  settings.connectedCallback();
  await new Promise(resolve => setImmediate(resolve));
  await install.onclick();
  assert.match(nodes.output.textContent, /Installation failed/);

  let autostartChecks = 0;
  registerPreferences(async command => {
    if (command === "launch_at_login") { autostartChecks++; return false; }
    assert.fail(command);
  }, {getClientState: () => ({study_options:{desktop:{}}}), patchClientState: async () => false});
  const notif = new Preferences();
  notif.attrs.section = "notifications";
  await notif.connectedCallback();
  assert.equal(autostartChecks, 0);
  // Four inputs (study toggle+text, break toggle+text) plus status output.
  assert.equal(notif.children.length, 5);
  const startup = new Preferences();
  startup.attrs.section = "startup";
  await startup.connectedCallback();
  assert.equal(autostartChecks, 1);
  // One login checkbox plus status output.
  assert.equal(startup.children.length, 2);
});
