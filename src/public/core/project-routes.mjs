export const NOTES_HOME = "/dot-dash/";
export const ODD_HOME = "/";
export const FOCUS_HOME = "/focus/";
export const oddPaths = [ODD_HOME, "/odd-subject", "/odd-subject/", "/odd-subject/index.html"];
export const focusPaths = [FOCUS_HOME, "/focus", "/focus/index.html"];

// Older Focus bookmarks use a fragment at the root, visible only to the browser.
export function projectHome({pathname, searchParams, hash}) {
  if (["/dot-dash", NOTES_HOME, "/dot-dash/index.html"].includes(pathname)) return NOTES_HOME;
  if (focusPaths.includes(pathname)) return FOCUS_HOME;
  if (!oddPaths.includes(pathname)) return null;
  if (pathname === ODD_HOME && searchParams.has("focusHandoff")) return FOCUS_HOME;
  if (!searchParams.has("view") && /^#(timer|calendar|stats|progress)$/i.test(hash)) return FOCUS_HOME;
  return ODD_HOME;
}

export function resolveDefaultProductHref({defaultProduct = "odd-subject", explicitNext = "", lastProduct = ""} = {}) {
  if (typeof explicitNext === "string" && explicitNext.trim()) return explicitNext.trim();
  if (defaultProduct === "dot-dash" || (defaultProduct === "last-used" && lastProduct === "dot-dash")) return NOTES_HOME;
  if (defaultProduct === "focus") return FOCUS_HOME;
  if (defaultProduct === "last-used" && lastProduct === "focus") return FOCUS_HOME;
  return ODD_HOME;
}
