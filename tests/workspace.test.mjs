import assert from "node:assert/strict";
import test from "node:test";
import {createPostgresClient} from "../src/public/core/postgres-client.mjs";

async function backend(handler) {
  const client = createPostgresClient({fetch: async (url, options) => {
    if (url.includes("/api/account/")) return Response.json({sessionId:"fake",user:{id:"owner"}});
    return handler(url.split("/api/data/")[1].split("?")[0],options);
  }});
  await client.signIn("owner@example.test","valid-test");
  return client;
}

test("short range pages advance by actual length, including unknown totals", async () => {
  for (const total of ["5","*"]) {
    const rows = Array.from({length:5},(_,i)=>({id:String(i),title:"Test"}));
    const client = await backend((table,{headers})=>{
      if (table !== "tasks") return Response.json([]);
      const offset = Number(headers.Range.split("-")[0]);
      const page = rows.slice(offset,offset+2);
      const range = page.length ? offset+"-"+(offset+page.length-1)+"/"+total : "*/5";
      return Response.json(page,{headers:{"Content-Range":range}});
    });
    assert.equal((await client.loadProgress()).snapshot.tasks.length,5);
  }
});

test("discontinuous pages are rejected instead of silently dropping data", async () => {
  const client = await backend(table=>table === "tasks"
    ? Response.json([{id:"a"}],{headers:{"Content-Range":"1-1/2"}}) : Response.json([]));
  await assert.rejects(client.loadProgress(), /incomplete/i);
});

test("one workspace request, conditional resume and changing filters invalidate the revision",async()=>{
  const requests=[];
  const client=await backend((table,opts)=>{
    if (table!=="rpc/focus_workspace") return Response.json([]);
    const request=JSON.parse(opts.body).p_request;
    requests.push(request);
    const base={revision:"8",savedSessionIds:["a"],savedBreakIds:[],active_timer:[]};
    if(request.revision) return Response.json({...base,unchanged:true});
    return Response.json({...base,tables:{subjects:[{id:"s",name:"Math"}]},viewMeta:{view:request.view,day:request.day}});
  });
  const view={view:"timer",day:"2026-12-11"};
  const first=await client.loadProgress(view);
  assert.equal(first.snapshot.subjects[0]?.name,"Math");
  const second=await client.loadProgress(view,first.snapshot);
  assert.equal(first.snapshot,second.snapshot);
  assert.deepEqual(second.savedSessionIds,["a"]);
  await client.loadProgress({...view,view:"calendar"},first.snapshot);
  assert.deepEqual(requests.map(r=>r.revision),[undefined,"8",undefined]);
});

test("workspace RPC fallback is limited to missing functions",async()=>{
  const client = await backend(table=>table==="rpc/focus_workspace"
    ? Response.json({message:"temporary outage"},{status:503}) : Response.json([]));
  await assert.rejects(client.loadProgress({view:"timer",day:"2026-12-11"}),/outage/);
});

test("compact saves use transactional endpoints and reject conflicts outside the loaded day", async () => {
  const calls=[];
  const client=await backend((table,options)=>{
    calls.push(table);
    if (table==="rpc/focus_workspace") return Response.json({revision:"0",savedSessionIds:[],savedBreakIds:[],
      tables:{subjects:[{id:"m",name:"Math",sort_order:0},{id:"s",name:"Science",sort_order:1}]},
      viewMeta:{view:"timer",day:"2026-12-11"}});
    if (table==="rpc/focus_save_interval") return Response.json({code:"23P01",message:"overlap"},{status:400});
    return new Response(null,{status:204});
  });
  const {snapshot}=await client.loadProgress({view:"timer",day:"2026-12-11"});
  await assert.rejects(client.applyCommand({action:"session-save",id:"a",subjectId:"m",kind:"timer",
    segments:[[1000000,1002000]]},snapshot),{status:409});
  assert.equal(snapshot.sessions.length,0);
  await client.applyCommand({action:"subject-move",id:"s",direction:"up"},snapshot);
  await client.applyCommand({action:"season-save",id:"term",name:"Term",startDate:"2026-01-01",active:true},snapshot);
  const consent=client.issueConfirmation("subject-delete","m",snapshot);
  await client.applyCommand({action:"subject-delete",id:"m",confirmName:"Math",agreed:true,consent:consent.token},snapshot);
  assert.deepEqual(calls,["rpc/focus_workspace","rpc/focus_save_interval","rpc/focus_order_subjects",
    "rpc/focus_save_arc","rpc/focus_delete_subject"]);
});

test("a response with a stripped Content-Range still follows a short page", async () => {
  const client=await backend((table,opts)=>{
    const offset=Number(opts.headers.Range?.split("-")[0]);
    return Response.json(table==="tasks" && offset<3 ? [{id:String(offset)}] : []);
  });
  assert.equal((await client.loadProgress()).snapshot.tasks.length,3);
});

test("task estimates and linked study context round-trip through workspace requests",async()=>{
  const view={view:"timer",day:"2026-01-01"};
  const tables={subjects:[{id:"s",name:"Math",color:"biru"}]};
  const client=await backend((table,{body})=>{
    const row=JSON.parse(body);
    if (table==="rpc/focus_workspace") return Response.json({
      revision:"1",active_timer:[],savedSessionIds:[],savedBreakIds:[],tables,viewMeta:view,
    });
    if (table==="tasks") tables.tasks=[row];
    else if (table==="rpc/focus_save_interval") tables.study_sessions=[row.p_row];
    else assert.fail("Unexpected table "+table);
    return new Response(null,{status:204});
  });
  const original=await client.loadProgress(view);
  const task=await client.applyCommand({action:"task-save",title:"Read",id:"a",date:view.day,
    subjectId:"s",estimateMinutes:25,topicId:"t"},original.snapshot);
  await client.applyCommand({action:"session-save",kind:"timer",id:"run",subjectId:"s",topicId:"t",
    intention:"Read",taskId:"a",interruptions:1,segments:[[1000,61000]]},task.snapshot);
  const {snapshot}=await client.loadProgress(view);
  assert.equal(snapshot.tasks[0].estimateMinutes,25);
  assert.equal(snapshot.tasks[0].topicId,"t");
  assert.equal(snapshot.sessions[0].topicId,"t");
  assert.deepEqual(snapshot.sessions[0].context,{intention:"Read",taskId:"a",interruptions:1});
});
