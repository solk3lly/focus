import {validateThemePack,listAllThemes} from "./theme-packs.mjs";
import {normalizeHex} from "./color-contrast.mjs";
import {validateAutomationRule} from "./automation-rules.mjs";

export const SETTINGS_SCHEMA_VERSION = 1;
export const RESET_SYMBOL = Symbol("reset");
const title = key => key.replace(/^reading\./,"").replace(/([A-Z])/g," $1").replace(/^./,s=>s.toUpperCase());
export const SETTINGS_SECTIONS = "appearance timer goals calendar progress reader navigation keyboard notifications language privacy power"
  .split(" ").map((id,order)=>({id,order,labelKey:"settings."+id,defaultLabel:title(id)}));
export const SETTINGS_REGISTRY = [];
const forbidden = new Set(["__proto__","constructor","prototype","__unset__"]);
const object = v => !!v && typeof v==="object" && Object.getPrototypeOf(v)===Object.prototype;
const bytes = v => new TextEncoder().encode(v).length;
function clean(v,depth=0) {
  if (depth>6 || v==null) return false;
  if (typeof v==="number") return Number.isFinite(v) && Math.abs(v)<=Number.MAX_SAFE_INTEGER;
  if (typeof v==="string") return !forbidden.has(v) && !/[<>]/.test(v.replace(/^(>=|<=)$/,""));
  if (typeof v==="boolean") return true;
  return (Array.isArray(v)||object(v)) && Object.entries(v).every(([k,x])=>!forbidden.has(k)&&clean(x,depth+1));
}
function add(section,key,value,options={}) {
  const {kind="uiPreferences",path=key,...rest}=options;
  const type=options.choices?"choice":Array.isArray(value)?"array":typeof value;
  SETTINGS_REGISTRY.push({key,section,label:title(key),description:"",keywords:[],type,default:value,
    storage:{kind,path},scope:section==="reader"?"odd":"shared",safeModeBypass:section==="appearance",...rest});
}
const range=(min,max,step=1)=>({min,max,step});
const choices=(...choices)=>({choices});
const hex={type:"hex",check:v=>v===""||!!normalizeHex(v)};
const column=(path,extra)=>({kind:"column",path,...extra});
export const locales=["en-GB","en-US","id-ID","es-ES","fr-FR","ru-RU"];
export const cardKeys=["duration","sessions","days","streak","avgDay","progress"];
const subset=keys=>v=>new Set(v).size===v.length && v.every(k=>keys.includes(k));
const identifier=v=>typeof v==="string" && /^[a-zA-Z0-9_-]{1,100}$/.test(v) && !forbidden.has(v);
const namedList=(max,valid)=>v=>v.length<=max && new Set(v.map(x=>x.id)).size===v.length &&
  v.every(x=>object(x)&&identifier(x.id)&&typeof x.name==="string"&&x.name.trim()&&x.name.length<=80&&valid(x));
add("appearance","appearance","auto",column("appearance",choices("auto","light","dark")));
add("appearance","accent","spruce",column("accent",choices("spruce","cobalt","ochre")));
add("language","locale","id-ID",column("locale",choices(...locales)));
add("language","focusLocale","follow",choices("follow",...locales));
add("language","formatLocale","follow",{check:v=>v==="follow"||/^[a-z]{2}(-[A-Z]{2})?$/.test(v)});
add("notifications","notifyGoalReached",true);
add("notifications","notifyStreakAtRisk",true);
const validClockTime=v=>typeof v==="string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(v);
const BUILT_IN_PRESET_IDS=new Set(["stopwatch","spark5","focus25","focus50","custom"]);
add("notifications","dailyReminder",{enabled:false,time:"19:00",minMinutes:15},{check:v=>typeof v.enabled==="boolean"&&validClockTime(v.time)&&Number.isInteger(v.minMinutes)&&v.minMinutes>=0&&v.minMinutes<=1440});
add("notifications","quietHours",{enabled:false,start:"22:00",end:"07:00"},{check:v=>typeof v.enabled==="boolean"&&validClockTime(v.start)&&validClockTime(v.end)});
add("notifications","notificationTemplates",{},{check:v=>Object.values(v).every(x=>typeof x==="string"&&x.length<=180)});
add("notifications","browserNotifications",false);
add("privacy","privacyMode",false,{keywords:["streamer","blur","mask"]});
add("privacy","autoBackupEnabled",false);
add("privacy","autoBackupIntervalDays",7,range(1,30));
add("privacy","backupRetentionCount",10,range(3,50));
add("keyboard","shortcutsEnabled",true,column("shortcuts_enabled",{safeModeBypass:true}));
add("progress","paceEcho",true,column("pace_echo"));
add("timer","warnOnClose",false,column("warn_on_close"));
add("timer","customWork",45,column("custom_work",range(1,240)));
add("timer","customRest",10,column("custom_rest",range(0,180)));
add("timer","timerPreset","stopwatch",column("timer_preset",{...choices("stopwatch","spark5","focus25","focus50","custom"),keywords:["pomodoro"]}));
add("progress","cardOrder",cardKeys,column("card_order",{check:v=>v.length===6&&subset(cardKeys)(v)}));
add("timer","autoBreak",false,{kind:"studyOptions"});
for(const [key,value,options] of [
  ["fontSize",18,range(12,32)],["lineHeight",1.7,range(1.2,2.5,.01)],["letterSpacing",0,range(-.02,.2,.01)],
  ["wordSpacing",0,range(0,.6,.01)],["fontWeight",400,choices(400,500,600,700)],["width","medium",choices("narrow","medium","wide")],
  ["align","left",choices("left","justify")],["contentLanguage","id",choices("id","en")],
  ["fontFamily","sans",choices("sans","serif","mono","dyslexic","book","vintage")],
]) add("reader","reading."+key,value,{kind:"readingPreferences",path:key,safeModeBypass:true,...options});
add("reader","reading.readerTheme","match",{kind:"readingPreferences",path:"readerTheme",safeModeBypass:true,...choices("match","paper","sepia","night","high-contrast")});
add("reader","reading.highlightColor","#fde68a",{kind:"readingPreferences",path:"highlightColor",safeModeBypass:true,...hex});
add("reader","reading.highlightStyle","background",{kind:"readingPreferences",path:"highlightStyle",safeModeBypass:true,...choices("background","underline","border")});
add("reader","reading.readingRuler","off",{kind:"readingPreferences",path:"readingRuler",safeModeBypass:true,...choices("off","line","band")});
add("reader","reading.autoScrollWpm",0,{kind:"readingPreferences",path:"autoScrollWpm",safeModeBypass:true,...range(0,600)});
add("reader","reading.renderMath",true,{kind:"readingPreferences",path:"renderMath",safeModeBypass:true});
add("reader","reading.ttsRate",1,{kind:"readingPreferences",path:"ttsRate",safeModeBypass:true,...range(0.5,2,0.1)});
add("reader","masteryLabels",{}, {check:v=>Object.entries(v).every(([k,x])=>["unlearned","learning","practicing","reviewing","mastered"].includes(k)&&typeof x==="string"&&x.length<=40)});
add("reader","reviewMultipliers",{again:1,hard:1.25,good:2,easy:3},{check:v=>Object.entries(v).every(([k,x])=>["again","hard","good","easy"].includes(k)&&Number.isFinite(x)&&x>=1&&x<=10)});
add("reader","maxReviewIntervalDays",365,range(30,365));
add("reader","roadmapViewMode","outline",choices("outline","graph"));
add("reader","defaultOddTab","auto",choices("auto","explore","library","roadmaps","mastery"));
add("goals","dailyGoalMinutes",240,{kind:"userSettings",path:"daily_goal_minutes",...range(15,1440)});
add("goals","streakMinMinutes",60,{kind:"userSettings",path:"streak_min_minutes",...range(5,720)});
add("goals","timeZone","Asia/Singapore",{kind:"userSettings",path:"time_zone",check:v=>!!Intl.DateTimeFormat("en",{timeZone:v})});
add("goals","dayStartHour",5,{kind:"userSettings",path:"day_start_hour",...range(0,12)});
add("goals","dailyGoalsByWeekday",{}, {check:v=>Object.entries(v).every(([k,x])=>["sun","mon","tue","wed","thu","fri","sat"].includes(k)&&Number.isInteger(x)&&x>=15&&x<=1440)});
add("goals","weeklyGoalMinutes",0,range(0,10080));
add("goals","subjectGoals",{}, {check:v=>Object.values(v).every(x=>object(x)&&(x.daily===undefined||Number.isFinite(x.daily)&&x.daily>=0)&&(x.weekly===undefined||Number.isFinite(x.weekly)&&x.weekly>=0))});
add("goals","streakRestDays",[],{check:v=>v.length<=6&&v.every(d=>Number.isInteger(d)&&d>=0&&d<=6)});
add("goals","streakFreezePerMonth",1,range(0,4));
add("goals","weekStart",1,choices(0,1,6));
add("progress","hiddenCards",[],{check:v=>v.length<cardKeys.length&&subset(cardKeys)(v)});
add("progress","durationFormat","compact",choices("compact","decimal","minutes"));
add("progress","timeFormat","24h",choices("24h","12h","system"));
add("progress","paceEchoDays",7,choices(7,14,30));
add("progress","heatmapPalette","accent",choices("accent","warm","cool","mono","contrast"));
add("progress","defaultStatsPeriod","minggu",choices("hari","minggu","bulan"));
add("calendar","defaultCalendarView","day",choices("day","week"));
add("calendar","calendarStartHour",5,range(0,23));
add("calendar","calendarHideWeekends",false);
add("calendar","subjectVisuals",{}, {check:v=>Object.values(v).every(x=>object(x)&&(x.colorHex===undefined||x.colorHex===""||!!normalizeHex(x.colorHex))&&(x.icon===undefined||typeof x.icon==="string"))});
add("calendar","defaultTaskEstimateMinutes",30,range(5,240));
add("calendar","recurringTasks",[],{check:v=>v.length<=32&&new Set(v.map(t=>t?.id)).size===v.length&&v.every(t=>object(t)&&identifier(t.id)&&typeof t.title==="string"&&t.title.trim().length>0)});
add("calendar","unfinishedTaskPolicy","keep",choices("keep","ask","carry-tomorrow"));
add("progress","resultTemplates",[],{keywords:["utbk","tryout"],check:namedList(16,t=>Array.isArray(t.subtests)&&t.subtests.length<=16&&t.subtests.every(s=>object(s)&&typeof s.code==="string"&&s.code.trim().length>0&&Number.isFinite(s.scoreMax)&&s.scoreMax>0))});
add("progress","practiceColumns",["score","correct","wrong","blank","total"],{check:v=>v.length>=1&&v.length<=8});
add("progress","subjectScoreTargets",{}, {check:v=>Object.values(v).every(x=>object(x)&&Number.isFinite(x.target)&&x.target>=0&&Number.isFinite(x.max)&&x.max>0)});
add("progress","stageLabels",{}, {check:v=>Object.entries(v).every(([k,x])=>["untouched","learning","practiced","mastered"].includes(k)&&typeof x==="string"&&x.length<=40)});
add("progress","arcLabel","Focus arc",{check:v=>v.trim().length>0&&v.length<=40});
add("appearance","contrast",100,{...range(80,130),keywords:["kontras"]});
add("appearance","accentHex","",hex);
add("appearance","customCss","",{check:v=>bytes(v)<=8192});
add("keyboard","shortcutBindings",{},{safeModeBypass:true,check:v=>Object.values(v).every(x=>typeof x==="string")});
add("navigation","defaultFocusView","timer",choices("timer","calendar","stats","progress"));
add("navigation","navOrder",["timer","calendar","stats","progress"],{check:v=>v.length===4&&subset(["timer","calendar","stats","progress"])(v)});
add("navigation","hiddenNavTabs",[],{check:v=>v.length<4&&subset(["timer","calendar","stats","progress"])(v)});
add("navigation","todayWidgets",["study-summary","tasks","reviews","dday","subjects","streak-mini","quick-timer"],{check:v=>v.length>=1&&v.length<=7});
add("navigation","defaultProduct","odd-subject",choices("odd-subject","focus","last-used"));
add("power","activeProfileId","",{safeModeBypass:true,check:v=>!v||identifier(v)});
add("power","profiles",[],{safeModeBypass:true,check:namedList(12,x=>object(x.overrides)&&
  Object.entries(x.overrides).every(([k,v])=>!["profiles","activeProfileId"].includes(k)&&validateSettingValue(k,v).valid))});
add("power","automationRules",[],{check:v=>v.length<=24&&v.every(r=>validateAutomationRule(r).ok)});
add("power","studyPlanTemplates",[],{check:v=>v.length<=24&&v.every(t=>object(t)&&identifier(t.id)&&typeof t.title==="string"&&t.title.trim().length>0)});

export const STARTER_PROFILES = Object.freeze([
  {
    id: "exam-mode",
    name: "Exam Mode",
    overrides: {
      strictMode: "locked",
      appearance: "dark",
      notifyGoalReached: false,
      notifyStreakAtRisk: false,
      reduceMotion: "on",
    },
  },
  {
    id: "relaxed",
    name: "Relaxed",
    overrides: {
      strictMode: "off",
      autoBreak: true,
      soundCue: "soft-bell",
      density: "spacious",
    },
  },
]);

export function evaluateScheduledProfile(profiles = [], nowMs = Date.now(), timeZone = "Asia/Singapore") {
  if (!Array.isArray(profiles) || !profiles.length) return null;
  let parts;
  try {
    parts = new Intl.DateTimeFormat("en-US", {
      timeZone, weekday: "short", hour: "2-digit", minute: "2-digit", hour12: false,
    }).formatToParts(new Date(nowMs));
  } catch {
    return null;
  }
  const map = Object.fromEntries(parts.map(p => [p.type, p.value]));
  const dow = {Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6}[map.weekday];
  const mins = (Number(map.hour) % 24) * 60 + Number(map.minute);
  for (const profile of profiles) {
    const sched = profile?.schedule;
    if (!sched || !Array.isArray(sched.days)) continue;
    const sm = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(sched.start ?? "");
    const em = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(sched.end ?? "");
    if (!sm || !em) continue;
    const start = Number(sm[1]) * 60 + Number(sm[2]);
    const end = Number(em[1]) * 60 + Number(em[2]);
    const prevDow = (dow + 6) % 7;
    const match = start < end
      ? (sched.days.includes(dow) && mins >= start && mins < end)
      : ((sched.days.includes(dow) && mins >= start) || (sched.days.includes(prevDow) && mins < end));
    if (match) return profile;
  }
  return null;
}

add("appearance","customThemes",[],{check:namedList(24,p=>p.id.startsWith("custom-")&&validateThemePack(p).ok)});
add("appearance","separateModeThemes",false);
add("appearance","oddThemeMode","follow",choices("follow","custom"));
for(const key of ["themeId","lightThemeId","darkThemeId","oddThemeId"])
  add("appearance",key,"",{type:"theme",check:id=>!id||/^custom-[a-z0-9-]+$/.test(id)||listAllThemes().some(p=>p.id===id)});

for(const key of ["bgHex","fgHex","mutedHex"]) add("appearance",key,"",hex);
add("appearance","autoAdjustContrast",false);
for(const mode of ["light","dark"]) add("appearance",mode+"Overrides",{},{
  description:"Optional accentHex, bgHex, fgHex and mutedHex for this mode.",
  check:v=>Object.entries(v).every(([k,x])=>["accentHex","bgHex","fgHex","mutedHex"].includes(k)&&!!normalizeHex(x))});

export const fonts={default:"",figtree:"Figtree, sans-serif",instrument:"Instrument Sans, sans-serif",
  nunito:"Nunito, sans-serif",literata:"ReaderLiterata, serif",vintage:"ReaderOldStandard, serif",
  dyslexic:"OpenDyslexic, sans-serif",system:"system-ui, sans-serif",mono:"ui-monospace, monospace"};
for(const [type,min,max] of [["ui",85,130],["content",85,140],["timer",75,140]]) {
  add("appearance",type+"Font","default",choices(...Object.keys(fonts)));
  add("appearance",type+"FontScale",100,range(min,max));
}
add("appearance","density","comfortable",choices("compact","comfortable","spacious"));
add("appearance","radius","balanced",choices("sharp","balanced","round"));
add("appearance","reduceMotion","system",choices("system","on","off"));
add("appearance","contentWidth","comfortable",choices("comfortable","wide","full"));
add("appearance","glassOpacity",100,range(50,100));
add("appearance","timerStyle","digits",choices("digits","ring","minimal","split"));
add("appearance","faviconMode","bar",choices("bar","ring","minutes","off"));
add("appearance","trayMode","label-time",choices("label-time","time","phase","hidden"));
add("timer","timerPresets",[],{keywords:["pomodoro","utbk"],check:namedList(32,p=>!BUILT_IN_PRESET_IDS.has(p.id)&&Number.isInteger(p.workMinutes)&&p.workMinutes>=1&&p.workMinutes<=240&&Number.isInteger(p.restMinutes)&&p.restMinutes>=0&&p.restMinutes<=180)});
add("timer","longBreakEnabled",false,{keywords:["pomodoro"]});
add("timer","longBreakEvery",4,range(2,12));
add("timer","longBreakMinutes",20,range(5,60));
add("timer","autoStartNextFocus",false);
add("timer","overtimeMode","stop",choices("stop","continue","notify"));
add("timer","minSessionSeconds",1,range(1,1800));
add("timer","timerDirection","auto",choices("auto","countdown","countup"));
add("timer","sparkWarmupMinutes",5,range(1,30));
add("timer","strictMode","off",choices("off","limited","locked"));
add("timer","maxPauses",2,range(0,10));
add("timer","sessionNoteMode","optional",choices("off","optional","required"));
add("timer","soundCue","off",choices("off","soft-bell","chime","beep"));
add("timer","soundCueVolume",40,range(0,100));
add("timer","ambientSound","off",choices("off","white","pink","rain"));
add("timer","ambientVolume",25,range(0,100));
add("timer","soundTick",false);
add("timer","soundMuted",false);
add("timer","compactOpacity",100,range(40,100));
add("timer","compactCorner","top-right",choices("top-left","top-right","bottom-left","bottom-right"));
add("timer","autoCompactOnStart",false);
add("timer","desktopShortcuts",{show:"CTRL+ALT+f",timer:"CTRL+ALT+s"},{check:v=>Object.entries(v).every(([k,x])=>["show","timer"].includes(k)&&typeof x==="string"&&/^[A-Za-z0-9+_-]{1,40}$/.test(x))});

const definitions = new Map(SETTINGS_REGISTRY.map(d=>[d.key,d]));
export function validateSettingValue(key,raw) {
  const d=definitions.get(key);
  try {
    if(d && clean(raw) && typeof raw===typeof d.default && Array.isArray(raw)===Array.isArray(d.default)
      && (!d.choices||d.choices.includes(raw)) && (d.min===undefined||raw>=d.min&&raw<=d.max&&(d.step!==1||Number.isInteger(raw)))
      && (!d.check||d.check(raw)) && bytes(JSON.stringify(raw))<=262144)
      return {valid:true,value:d.type==="hex"&&raw ? normalizeHex(raw) : structuredClone(raw)};
  } catch { /* reject malformed objects and unknown time zones */ }
  return {valid:false,reason:"Invalid value for "+key};
}

function stores(clientState,userSettings) {
  return {column:clientState,readingPreferences:clientState.reading_preferences,studyOptions:clientState.study_options,
    userSettings,uiPreferences:clientState.ui_preferences};
}
export function resolveEffectiveSettings({clientState={},userSettings={},activeProfileId,safeMode=false}={}) {
  const data=stores(clientState,userSettings),ui=data.uiPreferences??{};
  const profile=!safeMode && validateSettingValue("profiles",ui.profiles).value?.find(p=>p.id===(activeProfileId??ui.activeProfileId));
  const sources={},values={},overriddenKeys=[];
  for(const d of SETTINGS_REGISTRY) {
    const {key,storage:{kind,path}}=d;
    let value=structuredClone(d.default),source="default";
    const stored=data[kind]?.[path] ?? (kind==="userSettings"?userSettings?.[key]:undefined);
    if(safeMode&&d.safeModeBypass) source="safe-mode";
    else for(const [layer,raw] of [["theme",safeMode?undefined:ui.theme?.[key]],["profile",profile?.overrides?.[key]],["user",stored]]) {
      if(raw===undefined || layer==="user"&&["column","userSettings"].includes(kind)&&JSON.stringify(raw)===JSON.stringify(d.default)) continue;
      const decoded=validateSettingValue(key,raw);
      if(!decoded.valid) continue;
      value=object(decoded.value)?{...value,...decoded.value}:decoded.value;
      source=layer;
    }
    sources[key]=source;
    values[key]=value;
    if(source==="user") overriddenKeys.push(key);
  }
  return {values,sources,overriddenKeys};
}

export function buildRegistryPatch(entries,currentState={}) {
  const out={columnPatch:{},uiPreferencesPatch:{},uiPreferencesUnset:[],studyOptionsPatch:{},readingPatch:{},userSettingsPatch:{}};
  for(const [key,raw] of entries instanceof Map ? entries : Object.entries(entries)) {
    const d=definitions.get(key);
    if(!d) continue;
    const {kind,path}=d.storage;
    const reset=raw===undefined||raw===RESET_SYMBOL;
    if(reset&&kind==="uiPreferences"){out.uiPreferencesUnset.push(path);continue;}
    const decoded=validateSettingValue(key,reset?d.default:raw);
    if(!decoded.valid) continue;
    const patch=out[kind==="readingPreferences"?"readingPatch":kind+"Patch"];
    if(kind==="uiPreferences"&&object(decoded.value)) {
      const previous=currentState.ui_preferences?.[path];
      for(const name of Object.keys(previous??{})) if(!Object.hasOwn(decoded.value,name)) out.uiPreferencesUnset.push(path+"."+name);
    }
    patch[path]=reset&&["studyOptions","readingPreferences"].includes(kind)?null:decoded.value;
  }
  return out;
}
export function searchSettings(query,locale="en") {
  const words=String(query).trim().toLocaleLowerCase(locale).split(/\s+/).filter(Boolean);
  if(!words.length) return [...SETTINGS_REGISTRY];
  return SETTINGS_REGISTRY.filter(d=>{
    const text=[d.section,d.key,d.label,d.description,...d.keywords,...(d.choices??[])].join(" ").toLocaleLowerCase(locale);
    return words.every(w=>text.includes(w));
  });
}
export function exportPreferencesBundle(clientState,userSettings) {
  const data=stores(clientState,userSettings),preferences={};
  for(const {key,storage:{kind,path}} of SETTINGS_REGISTRY) {
    const v=validateSettingValue(key,data[kind]?.[path]??(kind==="userSettings"?userSettings?.[key]:undefined));
    if(v.valid) preferences[key]=v.value;
  }
  return {version:1,exportedAt:new Date().toISOString(),preferences};
}
export function validatePreferencesImport(raw) {
  try {
    if(bytes(typeof raw==="string"?raw:JSON.stringify(raw))>262144) throw Error("File too large");
    const bundle=typeof raw==="string"?JSON.parse(raw):raw;
    if(bundle?.version!==1||!object(bundle.preferences)) throw Error("Expected a version 1 preferences file");
    const errors=[];
    for(const [key,value] of Object.entries(bundle.preferences)){
      const decoded=validateSettingValue(key,value);
      if(!decoded.valid) errors.push(decoded.reason);
    }
    return errors.length?{ok:false,errors}:{ok:true,errors,preferences:bundle.preferences,patch:buildRegistryPatch(bundle.preferences)};
  } catch (error) {return {ok:false,errors:[error.message]};}
}
