import {test} from "node:test";
import assert from "node:assert/strict";
import {normalizeHex,contrastRatio,ensureReadableColor,isBannedViolet,deriveAccentTokens} from "../src/shared/color-contrast.mjs";
test("reject malformed colors and meet WCAG even with a pale accent",()=>{
  assert.deepEqual(["#0E0EFF","#fff","javascript:x","#12345",{},null,"#fff;"].map(normalizeHex),
    ["#0e0eff","#ffffff",null,null,null,null,null]);
  assert.equal(contrastRatio("#000","#fff"),21);
  const adjusted=ensureReadableColor("#999","#fff",4.5);
  assert.ok(adjusted.adjusted && adjusted.ratio>=4.5);
  assert.ok(isBannedViolet("#7c3aed") && !isBannedViolet("#2d6a4f"));
  for(const color of ["#0e0eff","#eee","#777"]){
    const {accent,accentInk}=deriveAccentTokens(color,"light","#ffffff");
    assert.ok(contrastRatio(accentInk,accent)>=4.5);
  }
});
