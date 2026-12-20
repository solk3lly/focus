import {deriveAccentTokens,ensureReadableColor,hexToOklch,normalizeHex,contrastRatio,mixHex,relativeLuminance} from "./color-contrast.mjs";
// On disk the public and shared directories are siblings. Both mount at the web root.
const {THEME_OPTIONS,getThemeTokens}=await import(import.meta.url.startsWith("file:")?"../public/study/themes.mjs":"../study/themes.mjs");
export const basePalette={
  light:{canvas:"#f5f4ee",panel:"#fcfcf8",raised:"#ffffff",chrome:"#ecebe2",ink:"#19201d",muted:"#4f5954",
    line:"#dadcd3",controlLine:"#858d83",danger:"#a12634"},
  dark:{canvas:"#131715",panel:"#1c221f",raised:"#252c28",chrome:"#0f1311",ink:"#ecebe3",muted:"#a7b3ab",
    line:"#2f3833",controlLine:"#697b70",danger:"#f7a6ae"},
};
function palette(mode,color,overrides={}) {
  const base={...basePalette[mode],...overrides};
  return {...base,...deriveAccentTokens(color,mode,base.panel),stage:mixHex("#09120f",color,.16),
    stageInk:"#f3f1e4",stageMuted:"#b9c8be",stageKey:"#d2f39c"};
}
function ensureAccentContrast(color,panel,mode) {
  let accent=ensureReadableColor(color,panel,4.5).hex;
  const target=mode==="dark"?"#ffffff":"#000000";
  for(let i=0;i<100;i++){
    const tint=mixHex(panel,accent,.1);
    if(contrastRatio(accent,panel)>=4.5&&contrastRatio(accent,tint)>=4.5) return accent;
    accent=mixHex(accent,target,.04);
  }
  return accent;
}
function isAlertHue(hex) {
  const {C,h}=hexToOklch(hex);
  return C>=.08&&(h<=45||h>=335);
}
export const FOCUS_THEME_PRESETS=[
  ["spruce","Spruce","#1f5c3e","#91d1aa"],["cobalt","Cobalt","#1f5382","#96c7f2"],
  ["ochre","Ochre","#864314","#f0b67d"],["paper-ink","Paper & ink","#30312d","#f2f0da"],
  ["harbor","Harbor","#075965","#8cdce2"],["ember","Ember","#913325","#ffb9ab"],
  ["moss","Moss","#40521f","#c5dd86"],["slate","Slate","#384b59","#b6d1e4"],
].map(([id,name,light,dark])=>({id,name,version:1,light:palette("light",light),dark:palette("dark",dark)}));
function cataloguePalette(id,mode) {
  const t=getThemeTokens(id,mode);
  const panel=t.paper;
  const canvas=t.paperStrong;
  const ink=t.textMain;
  // Sela light tokens map headerSurface to ink900 (dark navbar), whereas Focus pairs chrome with ink/muted.
  const chromeOk=contrastRatio(ink,t.headerSurface)>=7&&contrastRatio(t.textSubtle,t.headerSurface)>=4.5;
  const chrome=chromeOk
    ? t.headerSurface
    : mode==="dark"
      ? mixHex(panel,"#000000",.28)
      : mixHex(canvas,ink,.04);
  const raised=mode==="light"&&relativeLuminance(t.surfaceRaised)<relativeLuminance(panel)
    ? mixHex(panel,"#ffffff",.6)
    : t.surfaceRaised;
  const muted=contrastRatio(t.textSubtle,chrome)>=4.5
    ? t.textSubtle
    : ensureReadableColor(t.textSubtle,chrome,4.5).hex;
  const dangerSource=isAlertHue(t.textDanger)?t.textDanger:basePalette[mode].danger;
  const danger=ensureReadableColor(dangerSource,panel,4.5).hex;
  const controlBase=ensureReadableColor(t.controlBorder,panel,3).hex;
  const controlLine=contrastRatio(controlBase,canvas)>=3?controlBase:ensureReadableColor(controlBase,canvas,3).hex;
  const accent=ensureAccentContrast(t.textAccent||t.accentMain,panel,mode);
  return palette(mode,accent,{canvas,panel,raised,chrome,
    ink,muted,line:t.line,controlLine,danger});
}
const catalogue=THEME_OPTIONS.map(({key:id,name})=>({id,name,version:1,
  light:cataloguePalette(id,"light"),dark:cataloguePalette(id,"dark")}));
const tokens=Object.keys(FOCUS_THEME_PRESETS[0].light);
export function validateThemePack(raw) {
  try {
    const p=typeof raw==="string"?JSON.parse(raw):raw;
    if(new TextEncoder().encode(JSON.stringify(p)).length>8192||p.version!==1||typeof p.id!=="string"||
      !/^[a-z][a-z0-9-]{0,63}$/.test(p.id)||["constructor","prototype"].includes(p.id)||
      typeof p.name!=="string"||!p.name.trim()||p.name.length>80||/[<>]/.test(p.name)||
      Object.keys(p).some(k=>!["version","id","name","light","dark"].includes(k))) throw Error("Invalid theme pack");
    const warnings=[];
    for(const mode of ["light","dark"]){
      const c=p[mode];
      if(Object.keys(c).length!==tokens.length||!tokens.every(k=>Object.hasOwn(c,k)&&normalizeHex(c[k]))) throw Error("Invalid theme colors");
      if(["accent","muted","ink"].some(k=>contrastRatio(c[k],c.panel)<4.5)||contrastRatio(c.accentInk,c.accent)<4.5)
        warnings.push("Low contrast in "+mode+" mode");
    }
    return {ok:true,pack:structuredClone(p),errors:[],warnings};
  } catch(error) {return {ok:false,errors:[error.message]};}
}
export function listAllThemes(customThemes=[]) {
  return [...FOCUS_THEME_PRESETS,...catalogue,...customThemes.filter(p=>validateThemePack(p).ok).slice(0,24)];
}
export function resolveThemeTokens(id,mode,customThemes=[]) {
  return (listAllThemes(customThemes).find(p=>p.id===id)??FOCUS_THEME_PRESETS[0])[mode==="dark"?"dark":"light"];
}
export function duplicateTheme(pack,list=[]) {
  if(list.length>=24||!validateThemePack(pack).ok) throw Error("Choose a valid theme and keep up to 24 copies.");
  return {...structuredClone(pack),id:"custom-"+crypto.randomUUID().slice(0,12),name:pack.name.slice(0,74)+" copy"};
}
export function encodeThemeCode(pack) {
  if(!validateThemePack(pack).ok) throw Error("Invalid theme");
  const code=btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(pack)))).replaceAll("+","-").replaceAll("/","_").replace(/=+$/,"");
  if(code.length>8192) throw Error("Theme code too long");
  return code;
}
export function decodeThemeCode(code) {
  try {
    if(typeof code!=="string"||code.length>8192||!/^[A-Za-z0-9_-]+$/.test(code)) throw Error();
    return validateThemePack(new TextDecoder("utf8",{fatal:true}).decode(Uint8Array.from(atob(code.replaceAll("-","+").replaceAll("_","/")),c=>c.charCodeAt(0))));
  } catch {return {ok:false,errors:["Invalid theme code"]};}
}
