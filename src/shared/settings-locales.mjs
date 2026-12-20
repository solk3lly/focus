import enGB from "./settings-locales/en-GB.mjs";
import enUS from "./settings-locales/en-US.mjs";
import idID from "./settings-locales/id-ID.mjs";
import esES from "./settings-locales/es-ES.mjs";
import frFR from "./settings-locales/fr-FR.mjs";
import ruRU from "./settings-locales/ru-RU.mjs";
import {SETTINGS_REGISTRY, SETTINGS_SECTIONS} from "./settings-registry.mjs";

export const SETTINGS_CATALOGUES = Object.freeze({
  "en-GB": enGB,
  "en-US": enUS,
  "id-ID": idID,
  "es-ES": esES,
  "fr-FR": frFR,
  "ru-RU": ruRU,
});

export function normalizeSettingsLocale(locale = "en-GB") {
  const value = String(locale ?? "").trim();
  if (Object.hasOwn(SETTINGS_CATALOGUES, value)) return value;
  const lower = value.toLowerCase();
  if (lower.startsWith("id")) return "id-ID";
  if (lower === "en-us") return "en-US";
  if (lower.startsWith("en")) return "en-GB";
  if (lower.startsWith("es")) return "es-ES";
  if (lower.startsWith("fr")) return "fr-FR";
  if (lower.startsWith("ru")) return "ru-RU";
  return "en-GB";
}

export function getSettingsCatalogue(locale = "en-GB") {
  return SETTINGS_CATALOGUES[normalizeSettingsLocale(locale)] ?? enGB;
}

export function interpolate(template, params = {}) {
  return String(template ?? "").replace(/\{([a-zA-Z0-9_]+)\}/g, (_, key) =>
    Object.hasOwn(params, key) && params[key] != null ? String(params[key]) : "",
  );
}

export function tSettings(locale, key, params = {}) {
  const cat = getSettingsCatalogue(locale);
  const raw = cat.ui?.[key] ?? enGB.ui?.[key] ?? key;
  return interpolate(raw, params);
}

export function getCategoryMeta(locale, sectionId) {
  const cat = getSettingsCatalogue(locale);
  const entry = cat.categories?.[sectionId] ?? enGB.categories?.[sectionId];
  return {
    name: entry?.name ?? sectionId,
    description: entry?.description ?? "",
  };
}

export function getSettingMeta(locale, key) {
  const cat = getSettingsCatalogue(locale);
  const labels = {
    folderProgress:["Folder progress","Progres membuka folder","Progreso de carpeta","Progression du dossier","Ход открытия папки"],
    notesFontSize:["Editor font size","Ukuran huruf editor","Tamaño de texto","Taille du texte","Размер шрифта"],
    dailyCalendar:["Daily Notes at midnight","Catatan harian mulai tengah malam","Notas diarias a medianoche","Notes quotidiennes à minuit","Ежедневные заметки с полуночи"],
    notesWrap:["Wrap long lines","Bungkus baris panjang","Ajuste de línea","Retour à la ligne","Перенос строк"],
  };
  if (Object.hasOwn(labels,key)) return {label:"Dot & Dash · "+labels[key][({id:1,es:2,fr:3,ru:4})[locale.slice(0,2)]||0],description:"",choices:{}};
  const entry = cat.settings?.[key] ?? enGB.settings?.[key];
  return {
    label: entry?.label ?? key,
    description: entry?.description ?? "",
    choices: entry?.choices ?? enGB.settings?.[key]?.choices ?? {},
  };
}

export function getChoiceLabel(locale, key, value) {
  const meta = getSettingMeta(locale, key);
  if(value==="dot-dash")return "Dot & Dash";
  const str = String(value);
  if (Object.hasOwn(meta.choices, str)) return meta.choices[str];
  const cat = getSettingsCatalogue(locale);
  if (key.endsWith("Font") && Object.hasOwn(cat.fonts, str)) return cat.fonts[str];
  return str;
}

export function searchLocalizedSettings(query, locale = "en-GB", {desktop = false} = {}) {
  const norm = normalizeSettingsLocale(locale);
  const words = String(query ?? "").trim().toLocaleLowerCase(norm).split(/\s+/).filter(Boolean);
  const visible = SETTINGS_REGISTRY.filter(d => (!d.desktopOnly || desktop) && (!d.webOnly || !desktop));
  if (!words.length) return visible;
  return visible.filter(d => {
    const localCat = getCategoryMeta(norm, d.section);
    const localSetting = getSettingMeta(norm, d.key);
    const enCat = getCategoryMeta("en-GB", d.section);
    const enSetting = getSettingMeta("en-GB", d.key);
    const choiceText = (d.choices ?? []).map(c => `${getChoiceLabel(norm, d.key, c)} ${getChoiceLabel("en-GB", d.key, c)}`).join(" ");
    const haystack = [
      d.section, d.key,
      localCat.name, localCat.description,
      localSetting.label, localSetting.description,
      enCat.name, enSetting.label, enSetting.description,
      choiceText,
    ].join(" ").toLocaleLowerCase(norm);
    return words.every(w => haystack.includes(w));
  });
}

export function getVisibleCategories({desktop = false} = {}) {
  return SETTINGS_SECTIONS.filter(s => !s.desktopOnly || desktop);
}
