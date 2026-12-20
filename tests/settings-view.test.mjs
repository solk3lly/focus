import {test} from "node:test";
import assert from "node:assert/strict";
import {renderSettingsSections,resetEntries} from "../src/public/views/settings-view.mjs";
import {resolveEffectiveSettings,buildRegistryPatch} from "../src/shared/settings-registry.mjs";
const clientState={ui_preferences:{contrast:120,shortcutBindings:{toggleTimer:"p"}}};
const resolved=resolveEffectiveSettings({clientState});
test("settings expose unique controls, search and sparse section resets",()=>{
  const markup=renderSettingsSections({resolved});
  const controls=[...markup.matchAll(/data-setting-key="([^"]+)" aria-label="([^"]+)"/g)];
  assert.ok(controls.length>20);
  for(const n of [1,2]) assert.equal(new Set(controls.map(c=>c[n])).size,controls.length);
  assert.equal(markup.match(/data-action="setting-reset-one"/g).length,2);
  for(const selector of [{key:"contrast"},{section:"appearance"}])
    assert.deepEqual(buildRegistryPatch(resetEntries(resolved,selector)).uiPreferencesUnset,["contrast"]);
  const filtered=renderSettingsSections({resolved,query:"kontras"});
  assert.match(filtered,/data-setting-key="contrast"/);
  assert.doesNotMatch(filtered,/data-section="keyboard"/);
});

test("export and import preview are reversible and report all broken fields",async()=>{
  const {preferencesDownload,previewImport}=await import("../src/public/views/settings-view.mjs");
  const file=preferencesDownload(clientState,{});
  assert.equal(file.name,"focus-preferences-v1.json");
  const changed=previewImport(await file.blob.text(),{...resolved.values,contrast:100});
  assert.deepEqual(changed.changes,[{key:"contrast",before:100,after:120}]);
  const invalid=previewImport('{"version":1,"preferences":{"contrast":300,"unknown":true}}',resolved.values);
  assert.equal(invalid.errors.length,2);
  assert.equal(resolved.values.contrast,120);
});
test("legacy quick controls are not duplicated and sparse resets fall through",()=>{
  assert.doesNotMatch(renderSettingsSections({resolved,quickControls:true}),/data-setting-key="appearance"/);
  const patch=buildRegistryPatch({autoBreak:undefined,"reading.fontSize":undefined});
  assert.equal(patch.studyOptionsPatch.autoBreak,null);
  assert.equal(patch.readingPatch.fontSize,null);
});
test("theme gallery shows paired previews and sharing",()=>{
  const view=renderSettingsSections({resolved});
  assert.match(view,/data-action="theme-duplicate"/);
  assert.match(view,/data-theme-id="ocean"/);
});
test("motion search shows only the reduce motion control",()=>{
  const markup=renderSettingsSections({query:"motion"});
  assert.match(markup,/data-setting-key="reduceMotion"/);
  assert.equal(markup.match(/data-setting-key=/g).length,1);
});
