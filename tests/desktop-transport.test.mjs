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
  const nodes = {strong:{}, output:{}, section:{hidden:true}, p:{}, small:{}};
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
