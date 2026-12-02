import {readMigrated, writeCanonical} from "./storage.mjs";

const studioKey = "focus:studio";
const editorSelector = "input, select, textarea";
const dialogSelector = 'dialog[open], [role="dialog"][aria-modal="true"], [role="alertdialog"][aria-modal="true"]';
const focusableSelector = 'button, input, select, textarea, a[href], area[href], summary, [contenteditable], [tabindex]';
const bindings = new Map([
  ["p", ["toggleAudio"]], ["m", ["toggleMute"]], ["s", ["toggleTimer"]],
  ["z", ["toggleZen"]], ["i", ["focusIntention"]], ["?", ["toggleDialog"]],
  ["-", ["adjustVolume", -5]], ["=", ["adjustVolume", 5]], ["+", ["adjustVolume", 5]],
  ["[", ["adjustVolume", -1]], ["]", ["adjustVolume", 1]],
  ["1", ["selectCategory", 1]], ["2", ["selectCategory", 2]], ["3", ["selectCategory", 3]],
  ["4", ["selectCategory", 4]], ["5", ["selectCategory", 5]],
]);

function isEditing(event) {
  const path = event.composedPath?.() ?? [event.target];
  return path.some(node => node?.isContentEditable || node?.closest?.(editorSelector));
}

function skipKey(event) {
  return event.defaultPrevented || event.isComposing || event.ctrlKey || event.metaKey || event.altKey;
}

export function resolveShortcut(event, {
  enabled = true, view, dialogOpen = false, shortcutsDialogOpen = false, intentionFocused = false,
} = {}) {
  if (skipKey(event)) return null;
  if (event.key === "Escape") {
    if (event.repeat) return null;
    if (shortcutsDialogOpen) return {action: "closeDialog"};
    return !dialogOpen && intentionFocused ? {action: "blurIntention"} : null;
  }
  if (!enabled || isEditing(event)) return null;

  const binding = bindings.get(event.key?.toLowerCase());
  if (!binding) return null;
  const [action, value] = binding;
  if (event.repeat && action !== "adjustVolume") return null;
  if ((dialogOpen || shortcutsDialogOpen) && !(shortcutsDialogOpen && action === "toggleDialog")) return null;
  if (view !== "studio" && (action === "toggleZen" || action === "focusIntention")) return null;
  return value === undefined ? {action} : {action, value};
}

export function nextWrappedFocus(elements, activeElement, shiftKey) {
  if (!elements.length) return null;
  const first = elements[0];
  const last = elements.at(-1);
  if (!elements.includes(activeElement)) return shiftKey ? last : first;
  if (shiftKey && activeElement === first) return last;
  if (!shiftKey && activeElement === last) return first;
  return null;
}

function browserStorage() {
  try {
    return globalThis.localStorage;
  } catch {
    return undefined;
  }
}

function readStudio(storage) {
  return readMigrated({
    storage, key: studioKey, fallback: {},
    decode(raw) {
      const value = JSON.parse(raw);
      return {valid: value !== null && typeof value === "object" && !Array.isArray(value), value};
    },
  });
}

function saveEnabled(storage, enabled) {
  return writeCanonical({storage, key: studioKey, value: {...readStudio(storage), shortcutsEnabled: enabled}});
}

function readEnabled(storage) {
  const {shortcutsEnabled} = readStudio(storage);
  if (typeof shortcutsEnabled === "boolean") return shortcutsEnabled;
  const legacy = readMigrated({
    storage, key: "undertone.shortcutsEnabled",
    decode: raw => ({valid: raw === "true" || raw === "false", value: raw === "true"}),
  });
  if (legacy !== null) saveEnabled(storage, legacy);
  return legacy ?? true;
}

function isVisible(element) {
  const view = element.ownerDocument?.defaultView;
  return !element.closest("[hidden], [inert]") && element.getClientRects().length > 0
    && (!view || view.getComputedStyle(element).visibility === "visible");
}

function dialogInUse(document) {
  const dialogs = [...document.querySelectorAll(dialogSelector)].filter(isVisible);
  return dialogs.findLast(dialog => dialog.contains(document.activeElement)) ?? dialogs.at(-1);
}

function isNamedRadio(element) {
  return element.localName === "input" && element.type === "radio" && Boolean(element.name);
}

function wrapDialogFocus(event, dialog, activeElement) {
  const elements = [...dialog.querySelectorAll(focusableSelector)]
    .filter(element => element.tabIndex >= 0 && !element.matches(":disabled") && isVisible(element));
  elements.sort((a, b) => (a.tabIndex || Infinity) - (b.tabIndex || Infinity));
  const tabStops = elements.filter(element => {
    if (!isNamedRadio(element)) return true;
    const group = elements.filter(radio => isNamedRadio(radio) && radio.name === element.name && radio.form === element.form);
    const selected = group.find(radio => radio.checked);
    const focused = group.find(radio => radio === activeElement);
    const edge = event.shiftKey ? group.at(-1) : group[0];
    return element === (selected ?? focused ?? edge);
  });
  const target = nextWrappedFocus(tabStops, activeElement, event.shiftKey);
  if (target || tabStops.length === 0) event.preventDefault();
  target?.focus();
}

export function installShortcuts({
  document = globalThis.document, localStorage = browserStorage(),
  trigger, dialog, checkbox, list, closeButton,
  actions = {}, getView = () => null, getIntentionInput = () => null, onEnabledChange = () => {},
} = {}) {
  let enabled = readEnabled(localStorage);
  const controlKeys = new Map();

  function refresh() {
    if (checkbox) checkbox.checked = enabled;
    if (list) list.dataset.disabled = String(!enabled);
    document.documentElement.dataset.shortcuts = enabled ? "enabled" : "disabled";
    for (const control of document.querySelectorAll("[aria-keyshortcuts]")) {
      controlKeys.set(control, control.getAttribute("aria-keyshortcuts"));
    }
    for (const [control, keys] of controlKeys) {
      if (!control.isConnected) controlKeys.delete(control);
      else if (enabled) control.setAttribute("aria-keyshortcuts", keys);
      else control.removeAttribute("aria-keyshortcuts");
    }
  }

  function changeEnabled() {
    enabled = checkbox.checked;
    saveEnabled(localStorage, enabled);
    refresh();
    onEnabledChange(enabled);
  }

  function closeDialog() {
    dialog.close();
  }

  function toggleDialog() {
    if (dialog.open) closeDialog();
    else if (!dialogInUse(document)) dialog.showModal();
  }

  function onKeydown(event) {
    const activeDialog = dialogInUse(document);
    const activeElement = document.activeElement;
    if (event.key === "Tab" && activeDialog && !skipKey(event)) {
      wrapDialogFocus(event, activeDialog, activeElement);
      return;
    }

    const input = getIntentionInput();
    const binding = resolveShortcut(event, {
      enabled, view: getView(), dialogOpen: Boolean(activeDialog),
      shortcutsDialogOpen: Boolean(dialog) && activeDialog === dialog,
      intentionFocused: Boolean(input) && activeElement === input,
    });
    if (!binding) return;
    const {action, value} = binding;
    const handler = {
      ...actions,
      toggleDialog: dialog ? toggleDialog : null,
      closeDialog: dialog ? closeDialog : null,
      focusIntention: input && isVisible(input) && !input.disabled ? () => input.focus() : null,
      blurIntention: input ? () => input.blur() : null,
    }[action];
    if (!handler) return;
    event.preventDefault();
    handler(value);
  }

  trigger?.addEventListener("click", toggleDialog);
  closeButton?.addEventListener("click", closeDialog);
  checkbox?.addEventListener("change", changeEnabled);
  document.addEventListener("keydown", onKeydown);
  refresh();
  return {
    enabled: () => enabled,
    refresh,
    dispose() {
      trigger?.removeEventListener("click", toggleDialog);
      closeButton?.removeEventListener("click", closeDialog);
      checkbox?.removeEventListener("change", changeEnabled);
      document.removeEventListener("keydown", onKeydown);
      controlKeys.clear();
    },
  };
}
