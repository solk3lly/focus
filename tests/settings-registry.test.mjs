import {test} from "node:test";
import assert from "node:assert/strict";
import * as r from "../src/shared/settings-registry.mjs";
test("every registered default validates and malformed data cannot crash boot",()=>{
  const keys=new Set();
  for(const d of r.SETTINGS_REGISTRY){
    assert.ok(!keys.has(d.key) && r.SETTINGS_SECTIONS.some(s=>s.id===d.section));
    keys.add(d.key);
    assert.ok(r.validateSettingValue(d.key,d.default).valid,d.key);
    for(const bad of [null,NaN,Infinity,JSON.parse('{"__proto__":1}'),{constructor:1},"<script>",1e99])
      assert.equal(r.validateSettingValue(d.key,bad).valid,false,d.key);
  }
  for(const q of ["kontras","contrast","pomodoro"]) assert.ok(r.searchSettings(q).length);
});
test("sparse profile reset and safe mode leave the account intact",()=>{
  const ui={theme:{contrast:110},profiles:[{id:"exam",name:"Exam",overrides:{contrast:120}}],activeProfileId:"exam",
    contrast:90,accentHex:"#abc",customCss:"--ink: #fff;",shortcutBindings:{toggleTimer:"p"}};
  const clientState={ui_preferences:ui};
  const resolve=safeMode=>r.resolveEffectiveSettings({clientState,safeMode});
  assert.equal(resolve().values.contrast,90);
  assert.deepEqual(r.buildRegistryPatch({contrast:undefined},clientState).uiPreferencesUnset,["contrast"]);
  delete ui.contrast;
  assert.equal(resolve().values.contrast,120);
  assert.equal(resolve(true).values.contrast,100);
  assert.equal(resolve(true).values.customCss,"");
  assert.equal(resolve(true).values.accentHex,"");
  assert.deepEqual(resolve(true).values.shortcutBindings,{});
  assert.equal(ui.activeProfileId,"exam");
  assert.ok(r.validatePreferencesImport(r.exportPreferencesBundle(clientState,{})).ok);
  delete ui.activeProfileId;
  assert.equal(resolve().sources.contrast,"theme");
  assert.equal(r.validatePreferencesImport(JSON.parse('{"version":1,"preferences":{"__proto__":1}}')).ok,false);
});
test("explicit false in sparse study options beats a profile",()=>{
  const clientState={study_options:{autoBreak:false},ui_preferences:{activeProfileId:"relax",
    profiles:[{id:"relax",name:"Relax",overrides:{autoBreak:true}}]}};
  assert.equal(r.resolveEffectiveSettings({clientState}).values.autoBreak,false);
});
