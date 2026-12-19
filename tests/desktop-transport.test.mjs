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
