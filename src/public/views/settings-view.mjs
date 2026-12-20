import {listAllThemes,duplicateTheme,encodeThemeCode,decodeThemeCode,validateThemePack} from "../../shared/theme-packs.mjs";
import {parseCustomCssTokens} from "../../shared/custom-css.mjs";
import {exportPreferencesBundle,validatePreferencesImport,SETTINGS_REGISTRY, SETTINGS_SECTIONS, searchSettings, buildRegistryPatch, validateSettingValue, RESET_SYMBOL} from "../../shared/settings-registry.mjs";
import {getEffectiveSettings} from "../core/preferences.mjs";
import {getClientState, patchClientState} from "../core/client-state.mjs";
import {html} from "./views.mjs";

export function resetEntries(resolved,{key,section}) {
  return Object.fromEntries(SETTINGS_REGISTRY.filter(d=>(key?d.key===key:d.section===section)
    &&resolved.sources[d.key]==="user").map(d=>[d.key,RESET_SYMBOL]));
}
export function renderSettingRow(d,resolved) {
  const {key,label,type}=d, value=resolved.values[key];
  const attrs=`data-setting-key="${key}" aria-label="${html(label)}" data-control="setting-edit"`;
  let control;
  if(type==="theme") control=`<select ${attrs}><option value="">Use default</option>${listAllThemes(resolved.values.customThemes).map(p=>`<option value="${p.id}" ${p.id===value?"selected":""}>${html(p.name)}</option>`).join("")}</select>` + (key==="themeId"?gallery(resolved.values):"");
  else if(d.choices) control=`<select ${attrs}>${d.choices.map(v=>`<option ${v===value?"selected":""} value="${html(v)}">${html(v)}</option>`).join("")}</select>`;
  else if(type==="boolean") control=`<input type="checkbox" ${attrs} ${value?"checked":""}>`;
  else if(type==="hex") control=`<div class="calendar-controls"><input type="color" data-control="hex-picker" aria-label="Pick ${label}" value="${value||"#1f5c3e"}"><input ${attrs} value="${value}" placeholder="#rrggbb"></div>`;
  else if(key==="contrast") control=`<input type="range" min="80" max="130" ${attrs} value="${value}"><output>${value}%</output>`;
  else if(type==="number") control=`<input type="number" min="${d.min}" max="${d.max}" step="${d.step}" ${attrs} value="${value}">`;
  else if(typeof value==="object"||key==="customCss") control=`<textarea ${attrs} rows="3" spellcheck="false">${html(typeof value==="object"?JSON.stringify(value,null,2):value)}</textarea>`;
  else control=`<input type="text" ${attrs} value="${html(value)}" ${type==="hex"?'placeholder="#rrggbb"':""}>`;
  const reset=resolved.sources[key]==="user"
    ? `<button class="button button-light button-sm" type="button" data-action="setting-reset-one" data-key="${key}" aria-label="Reset ${html(label)}">↺</button>`:"";
  if(key==="customCss") {
    const parsed=parseCustomCssTokens(value);
    const note=parsed.errors.map(e=>`Line ${e.line}: ${e.message}`).join(" · ");
    return `<div class="setting-row" data-row="${key}"><label class="settings-field"><span>${html(label)}</span>${control}</label>${reset}
      <small class="section-note">Token-only (--var: value). Stuck? Open <a href="?safe=1">?safe=1</a>.</small><output role="status">${html(note)}</output></div>`;
  }
  return `<div class="setting-row" data-row="${key}"><label class="settings-field"><span>${html(label)}</span>${control}</label>${reset}
    <small class="section-note">${html(d.description)}</small><output role="status"></output></div>`;
}

export function renderSettingsSections({resolved=getEffectiveSettings(),query="",quickControls=false}={}) {
  const quick=["appearance","accent","locale","paceEcho","cardOrder","autoBreak","shortcutsEnabled","warnOnClose"];
  const defs=searchSettings(query).filter(d=>!quickControls||!quick.includes(d.key));
  const sections=SETTINGS_SECTIONS.map(section=>{
    const rows=defs.filter(d=>d.section===section.id);
    if(!rows.length) return "";
    const count=rows.filter(d=>resolved.sources[d.key]==="user").length;
    return `<fieldset class="settings-section" data-section="${section.id}"><legend>${section.defaultLabel}
      <button class="button button-light button-sm" type="button" data-action="setting-reset-section" data-section="${section.id}">Reset (${count})</button></legend>
      ${rows.map(d=>renderSettingRow(d,resolved)).join("")}</fieldset>`;
  }).join("");
  return `<label class="settings-field">Find a setting<input type="search" data-control="settings-search" value="${html(query)}" placeholder="Search settings"></label>
    <div class="calendar-controls">
      <button type="button" class="button" data-action="settings-export-json">Export settings</button>
      <button type="button" class="button" data-action="settings-import-json">Import settings</button>
      <input type="file" accept="application/json,.json" data-control="preferences-file" hidden>
    </div><div data-import-summary role="status"></div>
    <output data-color-warning role="status"></output><div data-registry>${sections}</div>`;
}

function decode(el) {
  const d=SETTINGS_REGISTRY.find(d=>d.key===el.dataset.settingKey);
  try {
    if(typeof d.default==="number" && String(el.value??"").trim()==="") {
      return {valid:false,reason:"Enter a valid number"};
    }
    const raw=d.type==="boolean"?el.checked:typeof d.default==="number"?Number(el.value):
      typeof d.default==="object"?JSON.parse(el.value):el.value;
    return validateSettingValue(d.key,raw);
  } catch {return {valid:false,reason:"Enter valid JSON"};}
}

export function settingsEditor({state,ui,change,appearance,preview,notify}) {
  const effective=()=>getEffectiveSettings({userSettings:state.snapshot?.settings});
  const form=()=>ui.body.querySelector('form[data-form="theme"]');
  let entries={}, pendingImport;
  async function importFile(el) {
    const file=el.files[0], owner=form();
    if(!file) return;
    el.value="";
    const result=previewImport(file.size>262144?"":await file.text(),draft().values);
    if(owner!==form()) return;
    const summary=owner.querySelector("[data-import-summary]");
    pendingImport=result.ok?result.changes:null;
    summary.textContent=result.errors.join(" · ");
    if(!result.ok) return;
    summary.innerHTML=result.changes.length?result.changes.map(({key,before,after})=>
      `<p>${html(key)} · ${html(JSON.stringify(before))} → ${html(JSON.stringify(after))}</p>`).join("")+
      '<button type="button" class="button" data-action="preferences-apply">Apply to draft</button>':"No changes";
  }
  function draft() {
    const client=getClientState(), patch=buildRegistryPatch(entries,client);
    const ui_preferences={...client.ui_preferences,...patch.uiPreferencesPatch};
    for(const key of patch.uiPreferencesUnset) delete ui_preferences[key];
    return getEffectiveSettings({clientState:{...client,...patch.columnPatch,ui_preferences,
      reading_preferences:{...client.reading_preferences,...patch.readingPatch},
      study_options:{...client.study_options,...patch.studyOptionsPatch}},
      userSettings:{...state.snapshot?.settings,...patch.userSettingsPatch}});
  }
  function showDraft(refresh=false) {
    const resolved=draft();
    if(refresh) {
      const root=form().querySelector("[data-registry]");
      for(const row of root.querySelectorAll("[data-row]")) {
        const def=SETTINGS_REGISTRY.find(d=>d.key===row.dataset.row);
        row.outerHTML=renderSettingRow(def,resolved);
      }
      filter(form().querySelector('[data-control="settings-search"]'));
    }
    const display={};
    for(const key of ["appearance","accent","cardOrder","warnOnClose","paceEcho"]) {
      if(Object.hasOwn(entries,key)) display[key==="cardOrder"?"order":key]=resolved.values[key];
    }
    Object.assign(state.themeDraft,display);
    if(display.appearance||display.accent) appearance.preview?.(state.themeDraft);
    preview?.(resolved.values);
  }
  function reset(selector) {
    Object.assign(entries,resetEntries(draft(),selector));
    showDraft(true);
  }
  function filter(el) {
    const keys=new Set(searchSettings(el.value).map(d=>d.key));
    for(const row of form().querySelectorAll("[data-row]")) row.hidden=!keys.has(row.dataset.row);
    for(const group of form().querySelectorAll("fieldset")) group.hidden=group.dataset.section
      ?!group.querySelector("[data-row]:not([hidden])"):!!el.value.trim()&&!group.textContent.toLowerCase().includes(el.value.trim().toLowerCase());
  }
  function edit(el) {
    const decoded=decode(el);
    el.setCustomValidity(decoded.reason??"");
    el.closest("[data-row]").querySelector("output").textContent=decoded.reason??"";
    if(!decoded.valid) return;
    if(el.dataset.settingKey==="customCss") {
      const parsed=parseCustomCssTokens(decoded.value);
      const msg=parsed.errors.map(e=>`Line ${e.line}: ${e.message}`).join(" · ");
      el.closest("[data-row]").querySelector("output").textContent=msg;
    }
    if(el.type==="range") el.nextElementSibling.textContent=el.value+"%";
    entries[el.dataset.settingKey]=decoded.value;
    showDraft();
  }
  async function save() {
    const client=getClientState();
    const {columnPatch,studyOptionsPatch,readingPatch,userSettingsPatch,uiPreferencesPatch,uiPreferencesUnset}=buildRegistryPatch(entries,client);
    if(Object.keys(userSettingsPatch).length) {
      const values=draft().values;
      await change({action:"goal-update",dailyGoalMinutes:values.dailyGoalMinutes,streakMinMinutes:values.streakMinMinutes,timeZone:values.timeZone,dayStartHour:values.dayStartHour});
    }
    const patch={...columnPatch};
    if(Object.keys(studyOptionsPatch).length) patch.study_options=studyOptionsPatch;
    if(Object.keys(readingPatch).length) {
      patch.reading_preferences={...client.reading_preferences,...readingPatch};
      for(const [key,value] of Object.entries(readingPatch)) if(value===null) delete patch.reading_preferences[key];
    }
    if(Object.keys(uiPreferencesPatch).length) patch.ui_preferences=uiPreferencesPatch;
    if(uiPreferencesUnset.length) patch.ui_preferences_unset=uiPreferencesUnset;
    if(!await patchClientState(patch,{immediate:true})) throw Error("Changes unsaved. Retry before closing.");
    entries={};
  }
  const packField=()=>form().querySelector("[data-pack]");
  const selected=()=>{const v=draft().values;return listAllThemes(v.customThemes).find(p=>p.id===(v.themeId||v.accent));};
  function pick(id,list) {
    entries.themeId=id;
    if(list) entries.customThemes=list;
    showDraft(true);
    form().querySelector(".theme-picker").open=true;
  }
  function copy(pack) {
    const list=draft().values.customThemes;
    const next=duplicateTheme(pack,list);
    pick(next.id,[...list,next]);
  }
  function importPack() {
    const raw=packField().value.trim();
    const result=raw.startsWith("{")?validateThemePack(raw):decodeThemeCode(raw);
    if(!result.ok) throw Error(result.errors.join(", "));
    const list=draft().values.customThemes,p=result.pack;
    if(list.some(x=>x.id===p.id)) pick(p.id,list.map(x=>x.id===p.id?p:x));
    else copy(p);
    form().querySelector("[data-pack-status]").textContent=result.warnings.join(" · ")||"Theme added to draft";
  }
  return {open(){entries={};return effective();},save,get dirty(){return !!Object.keys(entries).length;},
    actions:{
      "theme-pick":el=>pick(el.dataset.themeId),
      "theme-duplicate":()=>copy(selected()),
      "theme-create":()=>{copy(listAllThemes()[0]);packField().value=JSON.stringify(selected(),null,2);},
      "theme-edit":()=>{packField().value=JSON.stringify(selected(),null,2);packField().focus();},
      "theme-delete":()=>{
        const id=selected()?.id;
        if(!id?.startsWith("custom-")) throw Error("Only custom themes can be deleted.");
        for(const k of ["lightThemeId","darkThemeId","oddThemeId"]) if(draft().values[k]===id) entries[k]=RESET_SYMBOL;
        pick("",draft().values.customThemes.filter(p=>p.id!==id));
      },
      "theme-share":()=>{packField().value=encodeThemeCode(selected());packField().select();},
      "theme-export":()=>download({name:"theme-pack.v1.json",blob:new Blob([JSON.stringify(selected(),null,2)],{type:"application/json"})}),
      "theme-import":importPack,
      "settings-export-json":()=>download(preferencesDownload(getClientState(),state.snapshot.settings)),
      "settings-import-json":()=>form().querySelector('[data-control="preferences-file"]').click(),
      "preferences-apply":()=>{
        for(const {key,after} of pendingImport??[]) entries[key]=after;
        showDraft(true);
        form().querySelector("[data-import-summary]").textContent="Review and save settings to keep these changes.";
      },
      "setting-reset-one":el=>reset({key:el.dataset.key}),
      "setting-reset-section":el=>reset({section:el.dataset.section}),
    },
    controls:{"hex-picker":el=>{const field=el.nextElementSibling;field.value=el.value;edit(field);},"theme-file":async el=>{const file=el.files[0];if(file&&file.size<=8192) packField().value=await file.text();},"preferences-file":importFile,"settings-search":filter,"setting-edit":edit}};
}

export function preferencesDownload(client,userSettings) {
  const bundle=exportPreferencesBundle(client,userSettings);
  return {name:"focus-preferences-v1.json",blob:new Blob([JSON.stringify(bundle,null,2)],{type:"application/json"})};
}
export function download({name,blob}) {
  const link=document.createElement("a");
  link.download=name;
  link.href=URL.createObjectURL(blob);
  link.click();
  setTimeout(()=>URL.revokeObjectURL(link.href),1000);
}
export function previewImport(raw,values) {
  const result=validatePreferencesImport(raw);
  if(!result.ok) return result;
  const changes=Object.entries(result.preferences).filter(([k,v])=>JSON.stringify(values[k])!==JSON.stringify(v))
    .map(([key,after])=>({key,before:values[key],after}));
  return {...result,changes};
}

function gallery(values) {
  const list=listAllThemes(values.customThemes);
  return `<details class="theme-picker"><summary>Theme gallery · ${list.length} pairs</summary>
    <div class="theme-gallery">${list.map(p=>`<button type="button" data-action="theme-pick" data-theme-id="${p.id}" aria-pressed="${p.id===values.themeId}">
    ${["light","dark"].map(m=>`<span style="background:${p[m].panel};color:${p[m].accent}">Aa</span>`).join("")} ${html(p.name)}</button>`).join("")}</div>
    <div class="calendar-controls">${Object.entries({duplicate:"Duplicate",create:"Create",edit:"Edit",delete:"Delete",share:"Share code",export:"Export JSON",import:"Import"}).map(([key,name])=>
      `<button type="button" class="button" data-action="theme-${key}">${name}</button>`).join("")}</div>
    <label>Theme JSON or code<textarea data-pack></textarea></label><input type="file" accept=".json" data-control="theme-file">
    <output data-pack-status></output></details>`;
}
