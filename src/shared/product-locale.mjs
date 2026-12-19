export const PRODUCT_LOCALE_KEY = "ruang.locale.v1";

export function productLanguage({
  storage = null,
  state = globalThis.focusClientState,
  browserLanguage = globalThis.navigator?.language,
} = {}) {
  let saved = "";
  if (storage) {
    try { saved = storage.getItem?.(PRODUCT_LOCALE_KEY) ?? ""; } catch { saved = ""; }
  }
  if (!saved && typeof state?.locale === "string" && state.locale) saved = state.locale;
  if (!saved && typeof globalThis.document?.documentElement?.lang === "string" && globalThis.document.documentElement.lang) {
    saved = globalThis.document.documentElement.lang;
  }
  if (saved) return String(saved).toLowerCase().startsWith("id") ? "id" : "en";
  return String(browserLanguage ?? "").toLowerCase().startsWith("id") ? "id" : "en";
}
