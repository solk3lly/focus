import test from 'node:test';
import assert from 'node:assert/strict';
import {patchClientState,clientStateSaved,getClientState,resetClientState} from '../src/public/core/client-state.mjs';
import {transitionFinishStudy,transitionStartOrToggle,transitionCheckIdleGap} from '../src/public/core/timer-session.mjs';
import {initialTimer} from '../src/public/core/timer.mjs';
import {newLibraryState,validateLibraryState} from '../src/public/study/library-store.mjs';
import {officialRoadmaps} from '../src/catalog/official-roadmaps.mjs';

test('a combined save acknowledges every caller and retries a failed patch',async()=>{
  resetClientState();
  const sent=[];
  const opts={sessionId:'demo',delayMs:2,fetchFn:async(_,o)=>{
    sent.push(JSON.parse(o.body).p_patch);
    return sent.length===1 ? new Response(null,{status:503}) : Response.json(sent.at(-1));
  }};
  const first=patchClientState({appearance:'dark'},opts);
  const second=patchClientState({accent:'ochre'},opts);
  assert.deepEqual(await Promise.race([Promise.all([first,second]),new Promise(r=>setTimeout(()=>r('pending'),100))]),[false,false]);
  assert.equal(await clientStateSaved(),false);
  assert.equal(await patchClientState({study_options:{autoBreak:true}},{...opts,immediate:true}),true);
  assert.equal(sent[1].appearance,'dark');
  assert.equal(getClientState().study_options.autoBreak,true);
  resetClientState();
});

test('a stopped session carries its task, intention and pause count across retries',()=>{
  const begin=transitionStartOrToggle(initialTimer(),{subjectId:'s',now:1000,randomId:()=>'run'});
  Object.assign(begin.timer.active,{taskId:'t',intention:'Read',topicId:'sets'});
  const paused=transitionStartOrToggle(begin.timer,{now:2000});
  const resumed=transitionStartOrToggle(paused.timer,{now:5000});
  const {command}=transitionFinishStudy(resumed.timer,[],{now:9000});
  assert.equal(command.taskId,'t');
  assert.equal(command.intention,'Read');
  assert.equal(command.interruptions,1);
});
test('published topics and subjects are individually discoverable without duplicate IDs',async()=>{
  const {expandCatalogue}=await import('../src/catalog/expand.mjs');
  const rows=expandCatalogue(officialRoadmaps);
  assert.equal(rows.filter(r=>r.kind==='topic').length,251);
  assert.equal(rows.filter(r=>r.kind==='subject').length,23);
  assert.equal(new Set(rows.map(r=>r.id)).size,rows.length);
  const sets=rows.find(r=>r.id==='math-17');
  assert.equal(sets.titleEn,'Sets');
  assert.equal(sets.nextTopic.titleEn,'Algebra, equations, and inequalities');
  assert.equal(sets.nextTopic.kind,undefined);
  const linked=rows.find(r=>r.kind==='topic' && r.prerequisites?.length);
  assert.deepEqual(linked.requiredTopics.map(t=>t.id),linked.prerequisites);
});
test('spaced reviews survive reload and keep mastery separate',async()=>{
  const {gradeReview,reviewGroups}=await import('../src/public/study/reviews.mjs');
  const data=newLibraryState();
  data.subjects=[{id:'s',title:'Math',archived:false,createdAt:1}];
  data.topics=[{id:'t',title:'Sets',subjectId:'s',archived:false,createdAt:1}];
  gradeReview(data,'t','good','2026-12-31');
  const stored=validateLibraryState(data);
  assert.equal(stored.reviews[0].due,'2027-01-03');
  assert.equal(reviewGroups(stored,'2027-01-04').overdue.length,1);
  assert.deepEqual(stored.mastery,[]);
  gradeReview(stored,'t','again','2027-01-04');
  assert.equal(stored.reviews[0].due,'2027-01-05');
  assert.throws(()=>validateLibraryState({...stored,reviews:[...stored.reviews,...stored.reviews]}));
});
test('desktop native clock schedules a timed break without a running study timer',async()=>{
  const {desktopClock}=await import('../src-tauri/ui/clock.mjs');
  const calls=[];
  const clock=desktopClock(async(_,o)=>calls.push(o),'demo',await import('../src/public/core/timer.mjs'),()=> 'en');
  clock({rest:{started:1000,until:61000,id:'break'}});
  await new Promise(r=>setImmediate(r));
  assert.equal(calls[0].active?.at,61000);
  assert.equal(calls[0].active?.kind,'break');
});

test("an old database draft can still be trimmed instead of losing confirmed time",()=>{
  const timer={...initialTimer(),active:{id:"a",subjectId:"m",started:1000,segments:[]}};
  const check=transitionCheckIdleGap(timer,{lastTickAt:61000,now:90000000,preserveDraft:true});
  assert.equal(check.triggered,true);
  assert.deepEqual(check.timer.active.segments,[[1000,61000]]);
  assert.equal(check.timer.active.started,null);
});

test("desktop quit checks saves again after flushing and allows navigation to resolve conflicts",async()=>{
  const {readyToLeave}=await import("../src-tauri/ui/controls.mjs");
  let pending=[],dirty=false,writes=0;
  const desktop={app:{prepareQuit:async()=>true},librarySaving:()=>dirty};
  const client={flushClientState:async()=>true,clientStateSaved:async()=>true,getClientState:()=>({timer_pending:pending})};
  const quit=()=>readyToLeave(desktop,client,()=>writes,{quit:true});
  assert.ok(await quit());
  pending=[{id:"unsaved"}];
  assert.equal(await quit(),false);
  assert.ok(await readyToLeave({},client,()=>0));
  pending=[];
  dirty=true;
  assert.equal(await quit(),false);
  dirty=false;
  client.flushClientState=async()=>{writes++;return true;};
  assert.equal(await quit(),false);
  writes=0;
  client.flushClientState=async()=>false;
  assert.equal(await quit(),false);
});

test("Today and Stats surface linked task actions, plan versus actual and subject recency",async()=>{
  const {renderTimer}=await import("../src/public/views/views.mjs");
  const {renderSummary}=await import("../src/public/views/planner-views.mjs");
  const {emptyState}=await import("../src/shared/model.mjs");
  const data=emptyState(),today="2026-12-19";
  const state={today,subjectId:"m",timer:initialTimer()};
  data.subjects=[{id:"m",name:"Math",color:"biru"}];
  data.tasks=[{id:"work",title:"Practice",estimateMinutes:40,date:today,status:"todo",subjectId:"m"}];
  data.viewMeta={taskSeconds:{work:600}};
  const timer=renderTimer(data,state);
  assert.match(timer,/10 min studied · 40 min planned/);
  assert.match(timer,/data-action="task-play" data-id="work"/);
  data.viewMeta={sessionSeconds:600,review:{planned:40,subjects:{m:"2026-11-23"},tasks:1,done:0,interruptions:2,accuracy:50}};
  const summary=renderSummary(data,state);
  assert.match(summary,/Revisit Math/);
  assert.match(summary,/40 min planned · 10 min studied · 2 pauses · 50% practice accuracy/);
});

test("the desktop bridge updates notification preferences on a live break and signals completion once",async()=>{
  const {desktopClock}=await import("../src-tauri/ui/clock.mjs");
  const timer=await import("../src/public/core/timer.mjs");
  const calls=[];
  let options={breakEnabled:false};
  const sync=desktopClock(async(_,args)=>calls.push(args),"session",timer,()=>"en",()=>options);
  const rest={rest:{started:1000,until:61000,id:"r"}};
  await sync(rest);
  options={breakEnabled:true,breakText:"Return to reading"};
  await sync(rest);
  await sync(rest);
  await sync({},null,"r","break");
  assert.equal(calls.length,3);
  assert.equal(calls[0].options.breakEnabled,false);
  assert.equal(calls[1].options.breakText,"Return to reading");
  assert.equal(calls[2].completedKind,"break");
  assert.equal(calls[2].completed,"r");
});

test("short sessions use completed seconds across Today, Stats and weekly comparisons",async()=>{
  const {renderTimer}=await import("../src/public/views/views.mjs");
  const {renderSummary}=await import("../src/public/views/planner-views.mjs");
  const {weekOverWeek}=await import("../src/public/core/insights.mjs");
  const {emptyState}=await import("../src/shared/model.mjs");
  const data=emptyState(), today="2026-12-19";
  const state={today,subjectId:"m",timer:initialTimer()};
  data.subjects=[{id:"m",name:"Math",color:"biru"}];
  data.tasks=[{id:"work",title:"Practice",date:today,status:"todo",subjectId:"m"}];
  data.viewMeta={taskSeconds:{work:10.7},sessionSeconds:10.7,review:{planned:0,tasks:1,done:0,interruptions:1}};
  assert.match(renderTimer(data,state),/10s studied/);
  assert.match(renderSummary(data,state),/10s studied · 1 pause</);
  const index={durationByDay:new Map([[today,10.7]]),dayOffSet:new Set()};
  assert.equal(weekOverWeek(data,today,0,index).deltaSeconds,10);
});

test("pending feedback offers retry only after the save attempt settles",async()=>{
  const {sessionFeedback}=await import("../src/public/views/views.mjs");
  const pending=[{id:"session"}];
  const saving=sessionFeedback({pending,syncing:true,lastSavedStudyDay:"2026-12-19"});
  assert.match(saving,/Saving/);
  assert.doesNotMatch(saving,/Retry sync|Session saved/);
  assert.match(sessionFeedback({pending,syncing:false}),/Retry sync/);
});

test("account-mode savePreferences patches only the updated keys",async()=>{
  const {savePreferences,defaultPreferences}=await import("../src/public/core/preferences.mjs");
  const {resetClientState}=await import("../src/public/core/client-state.mjs");
  const sent=[];
  globalThis.focusSession={sessionId:"sid",user:{id:"u1"}};
  globalThis.fetch=async(_,options)=>{
    const patch=JSON.parse(options.body).p_patch;
    sent.push(patch);
    return new Response(JSON.stringify({...patch,appearance:"dark"}),{status:200,headers:{"Content-Type":"application/json"}});
  };
  try {
    resetClientState({appearance:"dark",accent:"cobalt",pace_echo:true,warn_on_close:false,custom_work:45,custom_rest:10});
    assert.equal(await savePreferences({paceEcho:false},{storage:null}),true);
    await new Promise(resolve=>setTimeout(resolve,150));
    assert.deepEqual(sent,[{pace_echo:false}]);
  } finally {
    resetClientState(null);
    delete globalThis.focusSession;
    delete globalThis.fetch;
  }
});

test("settings dialog groups every setting accurately and updates display drafts in place",async()=>{
  const {themeForm}=await import("../src/public/views/views.mjs");
  const {defaultPreferences}=await import("../src/public/core/preferences.mjs");
  const {createAppHandlers}=await import("../src/public/views/app-handlers.mjs");
  const prefs=defaultPreferences();
  const webMarkup=themeForm(prefs,{accountMode:true,email:"user@example.com",locale:"en-GB",desktop:false,autoBreak:true,shortcutsEnabled:true,settings:{dailyGoalMinutes:180,streakMinMinutes:30}});
  for (const legend of ["Appearance &amp; language","Study goals &amp; timer","Stats &amp; display","Controls &amp; safeguards","Data &amp; backup","Account"]) {
    assert.match(webMarkup,new RegExp(`<legend>${legend}</legend>`));
  }
  assert.match(webMarkup,/Warn before closing tab while timer is running/);
  assert.doesNotMatch(webMarkup,/<focus-preferences|<focus-desktop-settings/);
  assert.match(webMarkup,/user@example\.com/);
  assert.match(webMarkup,/180 min goal, 30 min streak/);
  const desktopMarkup=themeForm(prefs,{accountMode:true,email:"user@example.com",desktop:true});
  assert.match(desktopMarkup,/<legend>Notifications<\/legend>[\s\S]*section="notifications"/);
  assert.match(desktopMarkup,/<legend>Desktop app &amp; updates<\/legend>[\s\S]*section="startup"[\s\S]*<focus-desktop-settings>/);
  assert.match(desktopMarkup,/Warn before reloading or leaving Focus while timer is running/);

  // Verify moveCard and theme-reset patch the existing form in place rather than recreating mounted desktop elements.
  let dialogCalls=0;
  const orderList={innerHTML:""};
  const warnBox={checked:false}, paceBox={checked:true};
  const form={
    querySelector(sel){
      if (sel==='[data-theme-order]') return orderList;
      if (sel==='[data-control="warn-on-close"]') return warnBox;
      if (sel==='[data-control="pace-echo-draft"]') return paceBox;
      return null;
    },
    querySelectorAll(){ return []; },
  };
  const state={preferences:{...prefs,warnOnClose:true,paceEcho:false},themeDraft:{...prefs,order:[...prefs.order],warnOnClose:true,paceEcho:false},snapshot:{settings:null}};
  const handlers=createAppHandlers({
    doc:{activeElement:null,createElement:()=>({})},win:{},loc:{href:"http://localhost/focus/#timer"},hist:{},
    ui:{body:{querySelector:sel=>sel==='form[data-form="theme"]'?form:null},dialog:{open:true,close(){}},content:{querySelector:()=>null}},
    state,randomId:()=>"id",page:()=>"timer",render(){},refresh(){},request(){},storage:null,
    savePref(){},notify(){},showDialog(){dialogCalls++;},revertThemePreview(){},
    appearance:{preview(){}},shortcuts:{enabled:()=>true},
  });
  handlers.actions["card-down"]({dataset:{id:"duration"}});
  assert.equal(dialogCalls,0);
  assert.equal(state.themeDraft.order[0],"sessions");
  assert.equal(state.themeDraft.order[1],"duration");
  assert.match(orderList.innerHTML,/Focus sessions[\s\S]*Study time/);
  handlers.actions["theme-reset"]();
  assert.equal(dialogCalls,0);
  assert.equal(warnBox.checked,false);
  assert.equal(paceBox.checked,true);
});

test("installShortcuts reacts to client state changes and syncs settings toggle",async()=>{
  const {installShortcuts}=await import("../src/public/core/shortcuts.mjs");
  const {resetClientState}=await import("../src/public/core/client-state.mjs");
  const settingsToggle={checked:true};
  const doc={
    documentElement:{dataset:{}},
    querySelector:sel=>sel==='[data-control="shortcuts-enabled-settings"]'?settingsToggle:null,
    querySelectorAll:()=>[],
    addEventListener(){},removeEventListener(){},
  };
  const box={checked:true,addEventListener(){},removeEventListener(){}};
  const handle=installShortcuts({document:doc,storage:null,checkbox:box});
  try {
    resetClientState({shortcuts_enabled:false});
    assert.equal(handle.enabled(),false);
    assert.equal(box.checked,false);
    assert.equal(settingsToggle.checked,false);
    assert.equal(doc.documentElement.dataset.shortcuts,"disabled");
  } finally {
    handle.dispose();
    resetClientState(null);
  }
});

test("nested preferences and removals survive offline batching and retry",async()=>{
  const {patchUiPreferences,flushClientState}=await import("../src/public/core/client-state.mjs");
  resetClientState({ui_preferences:{theme:{contrast:125}}});
  const sent=[];
  const opts={sessionId:"demo",fetchFn:async(_,o)=>{
    sent.push(JSON.parse(o.body).p_patch);
    return sent.length===1?new Response(null,{status:503}):Response.json(sent.at(-1));
  }};
  const a=patchUiPreferences({"theme.density":"compact"},{...opts,unset:["theme.contrast"]});
  const b=patchUiPreferences({"timer.direction":"countup"},opts);
  assert.deepEqual(await Promise.all([a,b]),[false,false]);
  assert.deepEqual(getClientState().ui_preferences,{theme:{density:"compact"},timer:{direction:"countup"}});
  assert.equal(await flushClientState(),true);
  assert.deepEqual(sent[1],sent[0]);
  assert.deepEqual(sent[1].ui_preferences_unset,["theme.contrast"]);
  resetClientState();
});
test("editing after a parent reset also removes stale siblings on the server",async()=>{
  const {patchUiPreferences}=await import("../src/public/core/client-state.mjs");
  resetClientState({ui_preferences:{shortcutBindings:{toggleBreak:"z",toggleTimer:"p"}}});
  let sent;
  const opts={sessionId:"test",fetchFn:async(_,o)=>{
    sent=JSON.parse(o.body).p_patch;
    return Response.json(sent);
  }};
  const a=patchUiPreferences({},{...opts,unset:["shortcutBindings"]});
  await patchUiPreferences({"shortcutBindings.toggleTimer":"k"},{...opts,immediate:true});
  await a;
  assert.deepEqual(sent.ui_preferences_unset,["shortcutBindings.toggleBreak"]);
  resetClientState();
});
