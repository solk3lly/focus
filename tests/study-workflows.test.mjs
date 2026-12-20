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

test("unified settings controller and renderer group all categories cleanly and support draft edits, undo, and reset",async()=>{
  const {createSettingsController}=await import("../src/public/core/settings-controller.mjs");
  const {renderCategoryBody}=await import("../src/public/views/settings-controls.mjs");
  const {SETTINGS_SECTIONS}=await import("../src/shared/settings-registry.mjs");
  const {getVisibleCategories}=await import("../src/shared/settings-locales.mjs");
  resetClientState({locale:"en-GB",appearance:"auto",accent:"spruce"});

  const webCtrl=createSettingsController({isDesktop:false});
  const webStatus=webCtrl.open();
  const webCats=getVisibleCategories({desktop:false}).map(c=>c.id);
  assert.equal(webCats.length,11);
  assert.ok(!webCats.includes("desktop"));
  const dataWeb=renderCategoryBody("privacy-data",{
    resolved:webStatus.resolved,
    locale:"en-GB",
    desktop:false,
    context:{userEmail:"user@example.com",canSignOut:true},
  });
  assert.match(dataWeb,/user@example\.com/);
  assert.match(dataWeb,/Export settings file/);
  assert.match(dataWeb,/Create database backup/);
  assert.doesNotMatch(dataWeb,/<focus-desktop-settings/);
  const timerWeb=renderCategoryBody("timer",{resolved:webStatus.resolved,locale:"en-GB",desktop:false});
  assert.match(timerWeb,/data-setting-key="warnOnClose"/);

  const deskCtrl=createSettingsController({isDesktop:true});
  const deskStatus=deskCtrl.open();
  assert.equal(getVisibleCategories({desktop:true}).length,SETTINGS_SECTIONS.length);
  const desktopHtml=renderCategoryBody("desktop",{resolved:deskStatus.resolved,locale:"en-GB",desktop:true});
  assert.match(desktopHtml,/<focus-desktop-settings/);

  // Draft card reorder, undo, and category reset work cleanly without mutating saved client state.
  const beforeOrder=[...webStatus.resolved.values.cardOrder];
  const swapped=[beforeOrder[1],beforeOrder[0],...beforeOrder.slice(2)];
  webCtrl.setValue("cardOrder",swapped);
  assert.equal(webCtrl.getStatus().dirty,true);
  assert.equal(webCtrl.getStatus().resolved.values.cardOrder[0],beforeOrder[1]);
  webCtrl.undo();
  assert.deepEqual(webCtrl.getStatus().resolved.values.cardOrder,beforeOrder);
  webCtrl.setValue("cardOrder",swapped);
  webCtrl.resetCategory("statistics");
  assert.deepEqual(webCtrl.getStatus().resolved.values.cardOrder,beforeOrder);
  resetClientState();
});

test("installShortcuts reacts to client state changes and updates shortcut root and list state",async()=>{
  const {installShortcuts}=await import("../src/public/core/shortcuts.mjs");
  const {resetClientState}=await import("../src/public/core/client-state.mjs");
  const list={dataset:{}};
  const doc={
    documentElement:{dataset:{}},
    querySelector:()=>null,
    querySelectorAll:()=>[],
    addEventListener(){},removeEventListener(){},
  };
  const box={checked:true,addEventListener(){},removeEventListener(){}};
  const handle=installShortcuts({document:doc,storage:null,checkbox:box,list});
  try {
    resetClientState({shortcuts_enabled:false});
    assert.equal(handle.enabled(),false);
    assert.equal(box.checked,false);
    assert.equal(list.dataset.disabled,"true");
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
