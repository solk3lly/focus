import {fonts} from "../../shared/settings-registry.mjs";
import {normalizeHex,ensureReadableColor,deriveAccentTokens,mixHex} from "../../shared/color-contrast.mjs";
import {basePalette,resolveThemeTokens} from "../../shared/theme-packs.mjs";
import {parseCustomCssTokens} from "../../shared/custom-css.mjs";
import {getEffectiveSettings,safeModeEnabled} from "./preferences.mjs";

const cssName=key=>"--"+key.replace(/[A-Z]/g,c=>"-"+c.toLowerCase());
export function installCustomization({root=document.documentElement,getSettings=()=>getEffectiveSettings().values,onWarning=()=>{}}={}) {
  const applied=new Map();
  let draft;
  function syncCustomCss(cssText) {
    const doc=root?.ownerDocument??globalThis.document;
    if(!doc?.head?.appendChild) return;
    let style=doc.getElementById("focus-custom-tokens");
    if(!cssText) {
      if(style) style.textContent="";
      return;
    }
    if(!style) {
      style=doc.createElement("style");
      style.id="focus-custom-tokens";
      doc.head.appendChild(style);
    }
    style.textContent=cssText;
  }
  function clear() {
    for(const [name,original] of applied) {
      if(original) root.style.setProperty(name,original);
      else root.style.removeProperty(name);
    }
    applied.clear();
    syncCustomCss("");
    if(root?.dataset) for(const key of ["density","radius","motion","width","glass","privacy","heatmap"]) delete root.dataset[key];
  }
  function set(key,value) {
    const name=cssName(key);
    if(!applied.has(name)) applied.set(name,root.style.getPropertyValue?.(name));
    root.style.setProperty(name,String(value));
  }
  function apply(settings=getSettings(),{safeMode=safeModeEnabled()}={}) {
    clear();
    if(safeMode||!root?.style?.setProperty) return;
    const mode=root.dataset.resolvedMode==="dark"?"dark":"light";
    const v=settings.separateModeThemes?{...settings,...settings[mode+"Overrides"]}:settings;
    const id=(v.separateModeThemes&&v[mode+"ThemeId"])||v.themeId;
    const palette=id?resolveThemeTokens(id,mode,v.customThemes):basePalette[mode];
    const colors=id?{...palette}:{};
    const bg=normalizeHex(v.bgHex);
    if(bg) Object.assign(colors,{canvas:bg,panel:bg,raised:bg,chrome:bg});
    const panel=bg||palette.panel;
    const accent=normalizeHex(v.accentHex);
    if(accent) Object.assign(colors,deriveAccentTokens(accent,mode,panel));
    const warnings=[];
    for(const [key,hex] of [["ink",v.fgHex],["muted",v.mutedHex],["accent",v.accentHex]]) {
      const color=normalizeHex(hex)||colors[key]||palette[key]||resolveThemeTokens(root.dataset.accent,mode).accent;
      const result=ensureReadableColor(color,panel);
      if(result.adjusted) warnings.push("Low contrast for "+key);
      if(result.adjusted&&v.autoAdjustContrast) {
        if(key==="accent") Object.assign(colors,deriveAccentTokens(result.hex,mode,panel));
        else colors[key]=result.hex;
      } else if(normalizeHex(hex)) colors[key]=color;
    }
    if(v.contrast && v.contrast!==100) {
      for(const key of ["line","controlLine","muted"]) {
        colors[key]=mixHex(colors[key]||palette[key],v.contrast>100?(colors.ink||palette.ink):panel,Math.min(.3,Math.abs(v.contrast-100)/100));
      }
    }
    for(const [key,value] of Object.entries(colors)) if(normalizeHex(value)) set(key,value);
    for(const [key,value] of Object.entries({density:v.density,radius:v.radius,motion:v.reduceMotion,width:v.contentWidth})) {
      if(value) root.dataset[key]=value;
    }
    for(const [key,name] of [["ui","fontBody"],["content","contentFont"],["timer","timerFont"]]) {
      const font=v[key+"Font"],scale=v[key+"FontScale"];
      if(Object.hasOwn(fonts,font)&&fonts[font]) set(name,fonts[font]);
      if(scale&&scale!==100) set(key+"Scale",scale/100);
    }
    if(v.glassOpacity<100) {
      root.dataset.glass="on";
      set("glassOpacity",v.glassOpacity/100);
    }
    if(v.privacyMode) root.dataset.privacy="on";
    if(v.heatmapPalette&&v.heatmapPalette!=="accent") root.dataset.heatmap=v.heatmapPalette;
    if(v.customCss) {
      const parsed=parseCustomCssTokens(v.customCss);
      syncCustomCss(parsed.cssText);
      if(parsed.errors.length) warnings.push(`Custom CSS: ${parsed.errors[0].message} (line ${parsed.errors[0].line})`);
    }
    onWarning(warnings.join(" · "));
  }
  apply();
  return {apply,preview(partial){draft=partial;apply({...getSettings(),...partial});},
    refresh(){apply({...getSettings(),...draft});},clearPreview(){draft=null;apply();},dispose:clear};
}
