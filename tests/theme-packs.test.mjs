import {test} from "node:test";
import assert from "node:assert/strict";
import * as t from "../src/shared/theme-packs.mjs";
import {contrastRatio,isBannedViolet,relativeLuminance} from "../src/shared/color-contrast.mjs";
test("paired native themes meet contrast and hue requirements",()=>{
  assert.ok(t.FOCUS_THEME_PRESETS.length>=8);
  assert.ok(t.listAllThemes().length>=71);
  for(const p of t.FOCUS_THEME_PRESETS) for(const mode of ["light","dark"]){
    const c=t.resolveThemeTokens(p.id,mode);
    assert.ok(!Object.values(c).some(isBannedViolet),p.id);
    for(const [fg,bg,min=4.5] of [["ink","panel",7],["ink","canvas",7],["stageInk","stage",7],["stageMuted","stage"],
      ["stageKey","stage"],["muted","panel"],["muted","chrome"],["accent","panel"],["accentInk","accent"],["accent","accentTint"],
      ["danger","panel"],["controlLine","panel",3],["controlLine","canvas",3]]) assert.ok(contrastRatio(c[fg],c[bg])>=min,p.id+fg);
  }
});
test("all catalogue themes including Lunar Graphite meet Focus contrast invariants",()=>{
  for(const p of t.listAllThemes()){
    const check=t.validateThemePack(p);
    assert.equal(check.ok,true,p.id);
    assert.deepEqual(check.warnings,[],`${p.id} warnings: ${check.warnings.join(", ")}`);
    for(const mode of ["light","dark"]){
      const c=p[mode];
      for(const [fg,bg,min=4.5] of [["ink","panel",7],["ink","canvas",7],["ink","chrome",7],["muted","panel"],
        ["muted","chrome"],["accent","panel"],["accentInk","accent"],["accent","accentTint"],["danger","panel"],
        ["controlLine","panel",3],["controlLine","canvas",3]]) {
        assert.ok(contrastRatio(c[fg],c[bg])>=min,`${p.id} [${mode}] ${fg}/${bg}=${contrastRatio(c[fg],c[bg]).toFixed(2)}`);
      }
      if(mode==="light"){
        assert.ok(relativeLuminance(c.raised)>=relativeLuminance(c.panel),`${p.id} [light] raised darker than panel`);
      }
    }
  }
});
test("safe share codes and unique bounded duplicates",()=>{
  const p=t.FOCUS_THEME_PRESETS[0];
  assert.deepEqual(t.decodeThemeCode(t.encodeThemeCode(p)).pack,p);
  for(const bad of ["!", "a".repeat(8193)]) assert.equal(t.decodeThemeCode(bad).ok,false);
  assert.ok(!t.validateThemePack({...p,light:{...p.light,ink:"url(http://bad)"}}).ok);
  const list=[];
  for(let i=0;i<24;i++)list.push(t.duplicateTheme(p,list));
  assert.equal(new Set(list.map(p=>p.id)).size,24);
  assert.throws(()=>t.duplicateTheme(p,list));
});
