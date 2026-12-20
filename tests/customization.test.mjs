import {test} from "node:test";
import assert from "node:assert/strict";
import {installCustomization} from "../src/public/core/customization.mjs";
import {contrastRatio} from "../src/shared/color-contrast.mjs";
function fixture(){
  const css={},warnings=[];
  const root={dataset:{resolvedMode:"light"},style:{setProperty:(k,v)=>css[k]=v,removeProperty:k=>delete css[k]}};
  return {root,css,warnings,...installCustomization({root,getSettings:()=>({}),onWarning:w=>warnings.push(w)})};
}
test("contrast, per mode and preview use only temporary properties",()=>{
  const {css,warnings,apply,preview,clearPreview,root}=fixture();
  apply({accentHex:"#0e0eff",bgHex:"#fff",fgHex:"#f0f0f0",contrast:125});
  assert.ok(contrastRatio(css["--accent"],css["--accent-ink"])>=4.5);
  assert.ok(warnings.length && css["--line"] && css["--control-line"]);
  apply({contrast:100});
  assert.deepEqual(css,{});
  preview({bgHex:"#fff",fgHex:"#eee",autoAdjustContrast:true});
  assert.ok(contrastRatio(css["--ink"],css["--panel"])>=4.5);
  clearPreview();assert.deepEqual(css,{});
  const v={separateModeThemes:true,lightThemeId:"ocean",darkThemeId:"ember",darkOverrides:{accentHex:"#eee"}};
  apply(v);assert.equal(css["--accent"],"#3b6374");
  root.dataset.resolvedMode="dark";apply(v);assert.equal(css["--accent"],"#eeeeee");
  apply(v,{safeMode:true});assert.deepEqual(css,{});
});
import {validateSettingValue} from "../src/shared/settings-registry.mjs";
test("local font IDs and layout preferences are reversible",()=>{
  for(const key of ["timerFont","uiFont","contentFont"]) assert.equal(validateSettingValue(key,"url(https://example.org)").valid,false);
  const {root,css,apply}=fixture();
  apply({timerFont:"mono",glassOpacity:80,density:"compact",radius:"round",reduceMotion:"on",contentWidth:"wide"});
  assert.equal(root.dataset.density,"compact");
  assert.equal(root.dataset.motion,"on");
  assert.equal(root.dataset.radius,"round");
  assert.equal(css["--glass-opacity"],"0.8");
  assert.ok(css["--timer-font"].includes("monospace"));
  apply({},{safeMode:true});
  assert.equal(root.dataset.motion,undefined);
});
