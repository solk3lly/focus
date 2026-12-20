// Independent behavioral audit. No external I/O, real account, or production writes.
import test from "node:test";
import assert from "node:assert/strict";
import {createFocusApp} from "../src/public/app.mjs";
import {resetClientState,getClientState,patchClientState,flushClientState,clientStateDirty} from "../src/public/core/client-state.mjs";
import {getEffectiveSettings} from "../src/public/core/preferences.mjs";
import {installCustomization} from "../src/public/core/customization.mjs";
import {settingsEditor} from "../src/public/views/settings-view.mjs";
import {studyDayRangeLabel} from "../src/public/views/views.mjs";
import {renderWeekCalendar,materializeRecurringTasks} from "../src/public/views/week-calendar.mjs";
import {emptyState,indexStudyData,studyDay,dayStart,segmentsOnDay} from "../src/shared/model.mjs";
import {setActiveDayStartHour,getActiveDayStartHour,getActiveTimeZone,setActiveTimeZone} from "../src/shared/data.mjs";
import {SETTINGS_REGISTRY,validateSettingValue,buildRegistryPatch,exportPreferencesBundle,validatePreferencesImport,RESET_SYMBOL,STARTER_PROFILES,evaluateScheduledProfile} from "../src/shared/settings-registry.mjs";
import {selectBackupsToPrune,toCsv,buildDataExport} from "../src/shared/export-format.mjs";
import {BUILT_IN_RESULT_TEMPLATES,buildTemplateCommands,applyStudyPlanTemplate} from "../src/shared/study-templates.mjs";
import {evaluateAutomationRules,validateAutomationRule} from "../src/shared/automation-rules.mjs";
import {normalizeReadingPreferences,DYSLEXIA_READING_PRESET} from "../src/public/study/reader-model.mjs";
import {initialTimer,timerReading,resolvePreset} from "../src/public/core/timer.mjs";
import {transitionFinishStudy} from "../src/public/core/timer-session.mjs";
import {FOCUS_CATALOGUES} from "../src/public/core/focus-locales.mjs";
import {listAllThemes,encodeThemeCode,decodeThemeCode} from "../src/shared/theme-packs.mjs";
import {parseCustomCssTokens} from "../src/shared/custom-css.mjs";
import {gradeReview} from "../src/public/study/reviews.mjs";
import {createReaderTts} from "../src/public/study/reader-tts.mjs";
import {createAudioEngine} from "../src/public/core/audio-engine.mjs";

const day="2026-12-20", noon=Date.parse(day+"T12:00:00+08:00");
const oldZone=getActiveTimeZone(), oldHour=getActiveDayStartHour(), oldClient=structuredClone(getClientState());
test.afterEach(()=>{resetClientState(oldClient);setActiveDayStartHour(oldHour);setActiveTimeZone(oldZone);});
function element() {
  const attrs=new Map(), props=new Map();
  return Object.assign(new EventTarget(),{
    dataset:{},innerHTML:"",textContent:"",hidden:false,open:false,
    style:{setProperty:(k,v)=>props.set(k,v),getPropertyValue:k=>props.get(k),removeProperty:k=>props.delete(k)},
    classList:{add(){},remove(){}},focus(){},showModal(){this.open=true;},close(){this.open=false;},
    setAttribute:(k,v)=>attrs.set(k,v),removeAttribute:k=>attrs.delete(k),getAttribute:k=>attrs.get(k)??null,
    querySelector:()=>null,querySelectorAll:()=>[],contains:()=>false,
  });
}
// Render the actual app with an injected data client, clock and minimal document.
// Only the outer document is simulated. No handlers or renderers are replaced.
let sequence=0;
async function open(t,hash,settings={},hour=5,now=noon) {
  resetClientState({locale:"en-GB",ui_preferences:settings,last_subject_id:"m"});
  const effective=getEffectiveSettings().values;
  for(const [k,v] of Object.entries(settings)) assert.deepEqual(effective[k],v,`Fixture setting ${k} did not resolve`);
  const nodes=Object.fromEntries(["#content","#detail","#detail-title","#detail-body","#shortcuts-dialog",
    "#data-source","#notice","#announcement","#topbar-section",'link[rel="icon"]'].map(k=>[k,element()]));
  nodes['link[rel="icon"]'].href="/favicon.svg";
  const links=["timer","calendar","stats","progress"].map(view=>Object.assign(element(),{dataset:{view}}));
  const document=Object.assign(element(),{documentElement:element(),createElement:element,
    querySelector:q=>nodes[q]??null,querySelectorAll:q=>q==="[data-view]"?links:[]});
  const location={hash,search:"",href:"http://example.invalid/focus/"+hash};
  const window=Object.assign(element(),{location,matchMedia:()=>element(),getComputedStyle:()=>({getPropertyValue:()=>""}),
    history:{pushState(_,__,url){location.hash=new URL(url).hash;}},scrollTo(){}});
  const data=emptyState();
  data.settings.dayStartHour=hour;
  data.subjects=[{id:"m",name:"Algebra",color:"biru",archived:false,sortOrder:0}];
  data.sessions=[{id:"q",subjectId:"m",subjectName:"Algebra",kind:"manual",segments:[[noon-7200000,noon-1800000]]}];
  data.tasks=[{id:"a",subjectId:"m",date:day,title:"Fractions",status:"todo"}];
  const scope="audit-"+(++sequence);
  const app=createFocusApp({document,window,autoLoad:false,autoTick:false,installTooltips:false,detectTimeZone:false,
    now:()=>now,randomId:()=>scope,createClient:()=>({mode:"fixture",
      loadProgress:async()=>({source:"postgres",scope,snapshot:data,userEmail:"qa@example.invalid"}),
      applyCommand:async()=>{throw Error("No server writes in this fixture");}})});
  t.after(()=>{app.dispose();resetClientState(oldClient);});
  await app.refresh();
  assert.equal(app.state.loadError,"");
  assert.equal(app.state.source,"postgres");
  assert.ok(nodes["#content"].innerHTML.length>500);
  return {app,links,document,nodes,advance:ms=>{now+=ms;},markup:()=>nodes["#content"].innerHTML};
}
test("Control: user preferences reach the root and the real Settings form",async t=>{
  const {document,app,nodes}=await open(t,"#stats",{density:"compact",privacyMode:true,timerStyle:"ring"});
  assert.equal(document.documentElement.dataset.density,"compact");
  assert.equal(document.documentElement.dataset.privacy,"on");
  app.actions.theme();
  const form=nodes["#detail-body"].innerHTML;
  assert.match(form.match(/data-setting-key="timerStyle"[^]*?<\/select>/)?.[0]??"",/selected value="ring"/);
  assert.ok(form.includes("data-setting-key=\"dayStartHour\""));
});
test("Stats: hiding sessions and average leaves four cards",async t=>{
  const {markup}=await open(t,"#stats",{hiddenCards:["sessions","avgDay"]});
  assert.deepEqual([...markup().matchAll(/class="metric"><span>([^<]+)/g)].map(m=>m[1]),["Study time","Active days","Streak","Practice results"]);
});
test("Stats: 90 minutes renders as 1.5h in decimal mode",async t=>{
  const {markup}=await open(t,"#stats",{durationFormat:"decimal"});
  assert.equal(markup().match(/Study time<\/span><strong[^>]*>([^<]+)/)?.[1],"1.5h");
});
test("Stats: 30-day comparison renders 30 bars and labels its window",async t=>{
  const {markup}=await open(t,"#stats",{paceEchoDays:30});
  assert.deepEqual([markup().match(/--chart-days:(\d+)/)?.[1],markup().match(/previous (\d+) days/)?.[1]],["30","30"]);
});
test("Stats: selected initial period is Month",async t=>{
  const {app}=await open(t,"#stats",{defaultStatsPeriod:"bulan"});
  assert.equal(app.state.period,"bulan");
});
test("Stats: privacy mode marks the duration for the masking stylesheet",async t=>{
  const {markup,document}=await open(t,"#stats",{privacyMode:true});
  assert.equal(document.documentElement.dataset.privacy,"on");
  const block=markup().match(/<section class="metrics"[^]*?<\/section>/)?.[0]??"";
  assert.ok(block.includes("1h 30m"));
  assert.ok(block.includes('data-private="mask"'),"Study time 1h 30m has no mask");
});
test("Calendar: Sunday-start December opens on Nov 29",async t=>{
  const {markup}=await open(t,"#calendar",{weekStart:0});
  assert.equal(markup().match(/data-day="([^"]+)"/)?.[1],"2026-11-29");
});
test("Calendar: weekday-only weekly default produces five columns",async t=>{
  const {markup}=await open(t,"#calendar",{defaultCalendarView:"week",calendarHideWeekends:true});
  assert.equal((markup().match(/data-week-day=/g)??[]).length,5);
});
test("Calendar: Sunday goal of 60 min determines heat for a 90 min day",async t=>{
  const {markup}=await open(t,"#calendar",{dailyGoalsByWeekday:{sun:60}});
  assert.equal(markup().match(/data-day="2026-12-20"\s+data-heat="(\d)"/)?.[1],"4");
});
test("Calendar: 12-hour clock and subject visual reach the timed session",async t=>{
  const {markup}=await open(t,"#calendar",{timeFormat:"12h",subjectVisuals:{m:{colorHex:"#ff00aa",icon:"bookmark"}}});
  assert.ok(markup().includes("Algebra"));
  assert.deepEqual([/10:00\s*AM/i.test(markup()),markup().includes("#ff00aa"),markup().includes("#bookmark")],[true,true,true]);
});
test("Calendar: recurring task created on the matching weekday",async t=>{
  const {markup}=await open(t,"#calendar",{recurringTasks:[{id:"rec",title:"Check fractions",weekdays:[0],subjectId:"m"}]});
  assert.ok(markup().includes("Fractions"));
  assert.ok(markup().includes("Check fractions"));
});
test("Calendar helper: midnight remains 00:00",()=>{
  assert.equal(renderWeekCalendar({},day,{calendarStartHour:0}).match(/data-start-hour="(\d+)"/)?.[1],"0");
});
test("Calendar helper: accepted recurring templates create unique ids",()=>{
  const list=[{id:"essay",title:"Essay"},{id:"essay",title:"Essay again"}];
  if(!validateSettingValue("recurringTasks",list).valid)return;
  const ids=materializeRecurringTasks([],list,day).map(t=>t.id);
  assert.deepEqual(ids,[...new Set(ids)]);
});
test("Settings: a day-start edit reaches goal-update",async()=>{
  const commands=[];
  const editor=settingsEditor({state:{snapshot:emptyState(),themeDraft:{}},change:c=>commands.push(c)});
  editor.open();
  editor.controls["setting-edit"]({dataset:{settingKey:"dayStartHour"},value:"3",
    setCustomValidity:s=>assert.equal(s,""),closest:()=>({querySelector:()=>({})})});
  await editor.save();
  assert.equal(commands[0]?.action,"goal-update");
  assert.equal(commands[0].dayStartHour,3);
});
test("Startup: 03:30 belongs to today after loading hour 3",async t=>{
  const {app}=await open(t,"#timer",{},3,Date.parse(day+"T03:30:00+08:00"));
  assert.equal(app.state.snapshot.settings.dayStartHour,3);
  assert.deepEqual([getActiveDayStartHour(),app.state.today],[3,day]);
});
test("Manual session label uses the active boundary",()=>{
  setActiveDayStartHour(3);
  assert.match(studyDayRangeLabel(day),/03:00.*02:59/);
});
test("Reindexing after hour change agrees with a fresh index",()=>{
  const d=emptyState(),start=Date.parse(day+"T03:30:00+08:00");
  d.sessions=[{kind:"manual",id:"a",subjectId:"m",segments:[[start,start+3600000]]}];
  setActiveDayStartHour(5);
  const prev=indexStudyData(d);
  setActiveDayStartHour(3);
  const fresh=indexStudyData(d);
  assert.equal(fresh.durationByDay.get(day),3600);
  assert.deepEqual(indexStudyData(d,prev).durationByDay,fresh.durationByDay);
});
test("Control: 832 seeded study boundaries across 8 zones and 13 hours",()=>{
  let seed=20261220;
  const zones=["Asia/Singapore","Asia/Kolkata","Europe/London","America/New_York","Australia/Sydney","Pacific/Auckland","Asia/Tokyo","UTC"];
  for(const zone of zones)for(let h=0;h<=12;h++)for(let n=0;n<8;n++){
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    const date=`2026-${String(seed%12+1).padStart(2,"0")}-${String(10+(seed>>>8)%10).padStart(2,"0")}`;
    setActiveDayStartHour(h);
    const stamp=dayStart(date,zone);
    const local=new Intl.DateTimeFormat("sv-SE",{timeZone:zone,year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",hourCycle:"h23"}).format(stamp);
    assert.equal(local,`${date} ${String(h).padStart(2,"0")}`,zone);
    assert.equal(studyDay(stamp,zone),date);
    assert.notEqual(studyDay(stamp-1,zone),date);
  }
});
test("Timer: selected ring, named preset and 12-minute warm-up appear",async t=>{
  const {markup}=await open(t,"#timer",{timerStyle:"ring",sparkWarmupMinutes:12,timerPresets:[{id:"rep",name:"Rehearsal",workMinutes:17,restMinutes:2}]});
  assert.deepEqual([markup().match(/data-timer-style="([^"]+)"/)?.[1],markup().includes("Rehearsal"),markup().match(/Warm-up: (\d+) minutes/)?.[1]],["ring",true,"12"]);
});
test("Timer: locked mode prevents manual pause in app",async t=>{
  const {app,advance}=await open(t,"#timer",{strictMode:"locked"});
  app.startOrToggleSubject("m");
  assert.equal(app.state.timer.active.started,noon);
  advance(3000);
  try{app.startOrToggleSubject("m");}catch(err){assert.match(err.message,/strict/i);}
  assert.equal(app.state.timer.active?.started,noon);
});
test("Timer: continue keeps Sprint running after 26 minutes",async t=>{
  const {app,advance}=await open(t,"#timer",{overtimeMode:"continue"});
  app.startOrToggleSubject("m",{preset:"focus25"});
  assert.equal(app.state.timer.preset,"focus25");
  advance(26*60000);
  app.tick();
  assert.equal(app.state.timer.active?.started,noon);
});
test("Timer: required note blocks an empty finish",async t=>{
  const {app,advance}=await open(t,"#timer",{sessionNoteMode:"required"});
  app.startOrToggleSubject("m");advance(10000);app.finishTimer();
  assert.ok(app.state.timer.active,"Empty note closed session");
});
test("Timer: 10 seconds cannot be queued with a 60 second minimum",async t=>{
  const {app,advance}=await open(t,"#timer",{minSessionSeconds:60});
  app.startOrToggleSubject("m");advance(10000);app.finishTimer();
  assert.equal(app.state.pending.length,0);
});
test("Timer helper: custom preset does not silently collide with Sprint",()=>{
  const timerPresets=[{id:"focus25",name:"Short",workMinutes:8,restMinutes:1}];
  if(validateSettingValue("timerPresets",timerPresets).valid)assert.equal(resolvePreset("focus25",{timerPresets}).work,480000);
});
test("Control: helper accounts for 26 minutes in both overtime modes, keeps note",()=>{
  for(const overtimeMode of ["continue","notify"]){
    const timer={...initialTimer(),preset:"focus25",active:{id:"s",subjectId:"m",started:0,segments:[],note:"evidence"}};
    assert.equal(timerReading(timer,1560000,{overtimeMode}).overtimeSeconds,60);
    const result=transitionFinishStudy(timer,[],{now:1560000,overtimeMode});
    assert.equal(result.command.note,"evidence");
    assert.deepEqual(result.command.segments,[[0,1560000]]);
  }
});
test("Navigation: no hash honors default Stats; hidden Progress stays hidden",async t=>{
  const {app,links}=await open(t,"",{defaultFocusView:"stats",hiddenNavTabs:["progress"]});
  assert.deepEqual([app.page(),links.at(-1).hidden],["stats",true]);
});
test("Shortcut listener: X replaces 3 for Stats",async t=>{
  const {document,app}=await open(t,"#timer",{shortcutBindings:{viewStats:"x"}});
  const press=key=>document.dispatchEvent(Object.assign(new Event("keydown",{cancelable:true}),{key}));
  press("x");const x=app.page();
  app.actions.theme(); // Check the saved binding still appears in the Settings form.
  assert.ok(document.querySelector("#detail-body").innerHTML.includes("viewStats"));
  document.querySelector("#detail").close();
  press("3");
  assert.deepEqual([x,app.page()],["stats","stats"]);
});
test("Control: default Stats shortcut works on the same document fixture",async t=>{
  const {document,app}=await open(t,"#timer");
  document.dispatchEvent(Object.assign(new Event("keydown",{cancelable:true}),{key:"3"}));
  assert.equal(app.page(),"stats");
});
test("Language: Spanish Stats title comes from the locale catalogue",async t=>{
  const {markup}=await open(t,"#stats",{focusLocale:"es-ES"});
  assert.equal(markup().match(/<h1[^>]*>([^<]+)/)?.[1],FOCUS_CATALOGUES["es-ES"]["nav.stats"]);
});
test("Preview: cancel restores the initial heatmap attribute",()=>{
  const root=element(),c=installCustomization({root,getSettings:()=>({heatmapPalette:"accent"})});
  c.preview({heatmapPalette:"warm"});
  assert.equal(root.dataset.heatmap,"warm");
  c.clearPreview();
  assert.equal(root.dataset.heatmap,undefined);
});
test("Control: 256 seeded edits and reverse resets restore exact UI preferences",async()=>{
  resetClientState();
  const original=structuredClone(getClientState()),history=[];
  let seed=0x5eed;
  const next=()=>seed=(Math.imul(seed,1664525)+1013904223)>>>0;
  const defs=SETTINGS_REGISTRY.filter(d=>d.storage.kind==="uiPreferences"&&(d.choices||d.type==="boolean"||d.step===1));
  async function edit(key,value){
    const patch=buildRegistryPatch({[key]:value},getClientState());
    await patchClientState({ui_preferences:patch.uiPreferencesPatch,ui_preferences_unset:patch.uiPreferencesUnset},{persist:false});
  }
  for(let i=0;i<256;i++){
    const d=defs[next()%defs.length],key=d.key,raw=getClientState().ui_preferences;
    history.push([key,raw[key]??RESET_SYMBOL]);
    const v=d.choices?d.choices[next()%d.choices.length]:d.type==="boolean"?Boolean(next()%2):d.min+next()%(1+d.max-d.min);
    await edit(key,v);
    assert.equal(getEffectiveSettings().values[key],v);
    const bundle=exportPreferencesBundle(getClientState(),{});
    assert.equal(validatePreferencesImport(JSON.stringify(bundle)).ok,true);
  }
  for(const [k,v] of history.reverse())await edit(k,v);
  assert.deepEqual(getClientState(),original);
});
test("Control: failed write is retried together with a later edit",async()=>{
  resetClientState();
  const options={immediate:true,sessionId:"fixture",fetchFn:async()=>({ok:false})};
  assert.equal(await patchClientState({ui_preferences:{radius:"round"}},options),false);
  assert.equal(clientStateDirty(),true);
  const seen=[];
  const fetchFn=async(_,opts)=>{const {p_patch}=JSON.parse(opts.body);seen.push(p_patch);return Response.json(p_patch);};
  assert.equal(await patchClientState({ui_preferences:{density:"compact"}},{...options,fetchFn}),true);
  await flushClientState();
  assert.deepEqual(seen[0].ui_preferences,{density:"compact",radius:"round"});
  assert.equal(clientStateDirty(),false);
});
test("Control: safe mode suppresses theme, remapping, profile and reader overrides",()=>{
  resetClientState({ui_preferences:{profiles:STARTER_PROFILES,activeProfileId:"exam-mode",themeId:"cobalt",shortcutBindings:{viewStats:"x"}},reading_preferences:{readerTheme:"night"}});
  const normal=getEffectiveSettings().values,safe=getEffectiveSettings({safeMode:true}).values;
  assert.equal(normal.strictMode,"locked");
  assert.deepEqual([safe.strictMode,safe.themeId,safe.shortcutBindings,safe["reading.readerTheme"]],["off","",{},"match"]);
  assert.deepEqual(getEffectiveSettings().values,normal);
  assert.equal(normalizeReadingPreferences(DYSLEXIA_READING_PRESET).fontFamily,"dyslexic");
});
test("Reader: all registered font choices survive normalization",()=>{
  const values=SETTINGS_REGISTRY.find(d=>d.key==="reading.fontFamily").choices;
  assert.deepEqual(values.map(fontFamily=>normalizeReadingPreferences({fontFamily}).fontFamily),values);
});
test("Notifications: invalid wall clock times are rejected during import",()=>{
  const preferences={quietHours:{enabled:true,start:"25:70",end:"99:99"},dailyReminder:{enabled:true,time:"29:60",minMinutes:15}};
  assert.deepEqual(Object.keys(preferences).filter(k=>validatePreferencesImport({version:1,preferences:{[k]:preferences[k]}}).ok),[]);
});
test("Profiles: Monday 22:00–02:00 extends to Tuesday, not Monday morning",()=>{
  const p={id:"night",name:"Night",overrides:{},schedule:{days:[1],start:"22:00",end:"02:00"}};
  assert.ok(validateSettingValue("profiles",[p]).valid);
  assert.deepEqual(["21T01","21T23","22T01","22T02"].map(s=>!!evaluateScheduledProfile([p],Date.parse("2026-12-"+s+":00:00Z"),"UTC")),[false,true,true,false]);
});
test("Automation: importer rejects actions that the rules engine cannot run",()=>{
  const rule={id:"a",enabled:true,name:"a",trigger:"session-saved",when:[],action:{type:"unknown"}};
  assert.equal(validateAutomationRule(rule).ok,false);
  assert.equal(validatePreferencesImport({version:1,preferences:{automationRules:[rule]}}).ok,false);
});
test("Control: valid automation is selective and plan reapplication creates no duplicates",()=>{
  const rule={id:"x",enabled:true,name:"break",trigger:"session-saved",when:[{field:"durationMin",op:">=",value:50}],action:{type:"suggest-break",minutes:15}};
  assert.deepEqual([49,50,51].map(durationMin=>evaluateAutomationRules([rule],"session-saved",{durationMin}).length),[0,1,1]);
  const tpl={id:"trial",title:"Exam",topicIds:["m","m"],tasks:[{title:"Test",dayOffset:1}]};
  const first=applyStudyPlanTemplate(tpl,{startDate:day});
  assert.deepEqual(applyStudyPlanTemplate(tpl,{startDate:day,existingTasks:first.tasks,existingRoadmaps:[first.roadmap]}),{tasks:[],roadmap:null});
});
test("UTBK: independent draft UUIDs do not share save IDs",()=>{
  const tpl=BUILT_IN_RESULT_TEMPLATES[0], scores=Object.fromEntries(tpl.subtests.map(s=>[s.code,500]));
  const ids=draftId=>buildTemplateCommands(tpl,{draftId,date:day,scores}).map(c=>c.id);
  const a="00112233-4455-4677-8899-000000000001", b="00112233-4455-4677-8899-000000000002";
  assert.deepEqual(ids(a),ids(a));
  assert.equal(new Set([...ids(a),...ids(b)]).size,14);
});
test("Practice: accepted result templates have usable subtest codes and score limits",()=>{
  const t={id:"test",name:"Test",subtests:["PU"]};
  if(!validateSettingValue("resultTemplates",[t]).valid)return;
  assert.ok(t.subtests.every(s=>typeof s.code==="string"&&Number.isFinite(s.scoreMax)),"Accepted a string in place of a subtest object");
});
test("Export: RFC 4180 uses CRLF between records",()=>{
  assert.equal(toCsv([{name:'A, "B"'},{name:"=1+2"}]),"name\r\n\"A, \"\"B\"\"\"\r\n'=1+2");
});
test("Export: unknown area must not disclose the full workspace",()=>{
  const d={sessions:[{note:"synthetic private note"}],tasks:[]};
  let out;
  try{out=buildDataExport(d,"task");}catch{return;}
  assert.equal(out.content.includes("synthetic private note"),false);
});
test("Retention: a manual snapshot with an automatic-looking title is preserved",()=>{
  const rows=[{id:"mine",kind:"manual",label:"Auto backup before finals",created_at:"2026-10-01"},
    {id:"new",kind:"full",label:"Auto backup 2026-11-01",created_at:"2026-11-01"}];
  assert.deepEqual(selectBackupsToPrune(rows,1).map(r=>r.id),[]);
});
test("Timer: favicon off keeps the original while running",async t=>{
  const {app,nodes}=await open(t,"#timer",{faviconMode:"off"});
  app.startOrToggleSubject("m");
  assert.equal(nodes['link[rel="icon"]'].href.startsWith("data:"),false);
});
test("Timer: count up shows one minute, not 24 minutes remaining",async t=>{
  const {app,advance,markup}=await open(t,"#timer",{timerDirection:"countup"});
  app.startOrToggleSubject("m",{preset:"focus25"});
  advance(60000);app.render();
  assert.match(markup().match(/data-timer-clock>([^<]+)/)?.[1]??"",/01:00$/);
});
test("Timer: Today applies a Sunday target to the daily progress label",async t=>{
  const {markup}=await open(t,"#timer",{dailyGoalsByWeekday:{sun:60}});
  assert.equal(markup().match(/Daily goal progress" aria-valuenow="(\d+)"/)?.[1],"100");
});
test("Control: round trip every theme code; multiline token errors preserve valid lines",()=>{
  const themes=listAllThemes();
  assert.equal(new Set(themes.map(t=>t.id)).size,themes.length);
  for(const theme of themes)assert.deepEqual(decodeThemeCode(encodeThemeCode(theme)).pack,theme);
  const parsed=parseCustomCssTokens("--ink: #123456;\nbody { display:none; }\n--panel: #ffffff;");
  assert.deepEqual(parsed.errors.map(e=>e.line),[2]);
  assert.ok(parsed.cssText.includes("#123456")&&parsed.cssText.includes("#ffffff")&&!parsed.cssText.includes("display"));
});
test("Control: unsupported audio is silent; speech replay cancels and clamps rate",()=>{
  assert.equal(createAudioEngine({AudioContextCtor:null}).playCue("start"),false);
  const events=[];
  const tts=createReaderTts({speechSynthesis:{cancel:()=>events.push("stop"),speak:u=>events.push(u.rate)},
    UtteranceCtor:class{}});
  tts.speak("One",{rate:10});tts.speak("Two",{rate:0.2});tts.stop();
  assert.deepEqual(events,["stop",2,"stop",0.5,"stop"]);
});
test("Reviews: accepted Hard x10 multiplier scales an existing 3-day interval",()=>{
  const reviewMultipliers={hard:10};
  if(!validateSettingValue("reviewMultipliers",reviewMultipliers).valid)return;
  const data={topics:[{id:"t"}],reviews:[{topicId:"t",interval:3}]};
  gradeReview(data,"t","hard",day,{reviewMultipliers});
  assert.equal(data.reviews[0].interval,30);
});
test("Settings: clearing a numeric field does not create a midnight override",()=>{
  let error="",preview;
  const editor=settingsEditor({state:{snapshot:emptyState(),themeDraft:{}},preview:v=>preview=v});
  editor.open();
  editor.controls["setting-edit"]({dataset:{settingKey:"dayStartHour"},value:"",
    setCustomValidity:s=>error=s,closest:()=>({querySelector:()=>({})})});
  assert.ok(error||preview?.dayStartHour!==0,"Blank Day Start Hour was decoded as 0");
});
test("Settings: resetting a subject map supersedes an unsent edit to that map",async()=>{
  resetClientState({ui_preferences:{subjectGoals:{m:{weekly:60}}}});
  let sent;
  const options={sessionId:"test",fetchFn:async(_,opts)=>{
    sent=JSON.parse(opts.body).p_patch;
    return Response.json({ui_preferences:{}});
  }};
  const first=patchClientState({ui_preferences:{subjectGoals:{m:{weekly:80}}}},options);
  const second=patchClientState({ui_preferences_unset:["subjectGoals"]},{...options,immediate:true});
  assert.deepEqual(await Promise.all([first,second]),[true,true]);
  assert.ok(sent.ui_preferences_unset.includes("subjectGoals"));
  assert.equal(sent.ui_preferences.subjectGoals,undefined);
});
test("Control: New York first 01:10–01:40 counts as 1800 seconds in JS",()=>{
  setActiveTimeZone("America/New_York");setActiveDayStartHour(1);
  const start=Date.parse("2026-11-01T05:10:00Z");
  assert.equal(segmentsOnDay([[start,start+1800000]],"2026-11-01"),1800);
});
test("Stats: a custom arc label replaces the default in the management action",async t=>{
  const {markup}=await open(t,"#stats",{arcLabel:"Term"});
  assert.match(markup().match(/data-action="arcs-manage"[^>]*>([^<]+)/)?.[1]??"",/Term/i);
});
test("Timer: configured two-cycle long break follows a second Sprint",async t=>{
  const {app,advance}=await open(t,"#timer",{longBreakEnabled:true,longBreakEvery:2,longBreakMinutes:19});
  app.startOrToggleSubject("m",{preset:"focus25"});
  app.state.timer.cycleCount=1;
  advance(25*60000);app.tick();
  assert.equal(app.state.timer.nextRest/60000,19);
});
test("Settings: section search includes recurring tasks when searching Calendar",async t=>{
  const {app,nodes}=await open(t,"#timer");
  app.actions.theme();
  const form=nodes["#detail-body"].innerHTML;
  assert.ok(form.includes('data-setting-key="recurringTasks"'));
  const row={dataset:{row:"recurringTasks"}};
  nodes["#detail-body"].querySelector=()=>({querySelectorAll:q=>q==="[data-row]"?[row]:[]});
  app.controlHandlers["settings-search"]({value:"Calendar"});
  assert.equal(row.hidden,false);
});
