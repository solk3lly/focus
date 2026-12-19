import {getClientState, onClientStateChange, patchClientState} from "./client-state.mjs";
import {readCanonical, writeCanonical} from "./storage.mjs";

const shortcutsKey = "focus:shortcuts";
const editorSelector = "input, select, textarea";
const dialogSelector = 'dialog[open], [role="dialog"][aria-modal="true"], [role="alertdialog"][aria-modal="true"]';
const focusableSelector = 'button, input, select, textarea, a[href], area[href], summary, [contenteditable], [tabindex]';
const bindings = new Map([
  ["s", "toggleTimer"],
  ["b", "toggleBreak"],
  ["1", "viewTimer"],
  ["2", "viewCalendar"],
  ["3", "viewStats"],
  ["4", "viewProgress"],
  ["?", "toggleDialog"],
]);

function isEditing(event) {
  const path = event.composedPath?.() ?? [event.target];
  return path.some(node => node?.isContentEditable || node?.closest?.(editorSelector));
}

function skipKey(event) {
  return event.defaultPrevented || event.isComposing || event.ctrlKey || event.metaKey || event.altKey;
}

export function resolveShortcut(event, {
  enabled = true, dialogOpen = false, shortcutsDialogOpen = false,
} = {}) {
  if (skipKey(event)) return null;
  if (event.key === "Escape") {
    if (event.repeat) return null;
    return shortcutsDialogOpen ? {action: "closeDialog"} : null;
  }
  if (!enabled || isEditing(event)) return null;

  const action = bindings.get(event.key?.toLowerCase());
  if (!action || event.repeat) return null;
  if ((dialogOpen || shortcutsDialogOpen) && !(shortcutsDialogOpen && action === "toggleDialog")) return null;
  return {action};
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

function readEnabled(storage) {
  if (!storage) return Boolean(getClientState().shortcuts_enabled);
  return readCanonical({
    storage,
    key: shortcutsKey,
    fallback: true,
    decode(raw) {
      const value = JSON.parse(raw);
      return {valid: typeof value === "boolean", value};
    },
  });
}

function saveEnabled(storage, enabled) {
  if (!storage) {
    void patchClientState({shortcuts_enabled: Boolean(enabled)});
    return true;
  }
  return writeCanonical({storage, key: shortcutsKey, value: Boolean(enabled)});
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
  document = globalThis.document,
  storage = null,
  trigger,
  dialog,
  checkbox,
  list,
  closeButton,
  actions = {},
  canOpenDialog = () => true,
  onEnabledChange = () => {},
} = {}) {
  let enabled = readEnabled(storage);
  const controlKeys = new Map();

  function refresh() {
    if (checkbox) checkbox.checked = enabled;
    const settingsToggle = document.querySelector?.('[data-control="shortcuts-enabled-settings"]');
    if (settingsToggle) settingsToggle.checked = enabled;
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

  function setEnabled(next, {persist = true} = {}) {
    const value = Boolean(next);
    enabled = value;
    if (persist) saveEnabled(storage, enabled);
    refresh();
    onEnabledChange(enabled);
    return enabled;
  }

  function changeEnabled() {
    setEnabled(checkbox.checked);
  }

  const disposeState = !storage
    ? onClientStateChange((next, source) => {
      if ((source !== "broadcast" && source !== "remote" && source !== "reset") || Boolean(next.shortcuts_enabled) === enabled) return;
      setEnabled(next.shortcuts_enabled, {persist: false});
    })
    : () => {};

  function closeDialog() {
    dialog.close();
  }

  function toggleDialog() {
    if (dialog.open) closeDialog();
    else if (canOpenDialog() && !dialogInUse(document)) dialog.showModal();
  }

  function onKeydown(event) {
    if (skipKey(event)) return;
    const key = event.key;
    if (key !== "Tab" && key !== "Escape" && !bindings.has(key?.toLowerCase())) return;
    const activeDialog = dialogInUse(document);
    const activeElement = document.activeElement;
    if (key === "Tab" && activeDialog) {
      wrapDialogFocus(event, activeDialog, activeElement);
      return;
    }

    const binding = resolveShortcut(event, {
      enabled,
      dialogOpen: Boolean(activeDialog),
      shortcutsDialogOpen: Boolean(dialog) && activeDialog === dialog,
    });
    if (!binding) return;
    const handler = {
      ...actions,
      toggleDialog: dialog ? toggleDialog : null,
      closeDialog: dialog ? closeDialog : null,
    }[binding.action];
    if (!handler) return;
    event.preventDefault();
    handler();
  }

  trigger?.addEventListener("click", toggleDialog);
  closeButton?.addEventListener("click", closeDialog);
  checkbox?.addEventListener("change", changeEnabled);
  document.addEventListener("keydown", onKeydown);
  refresh();
  return {
    enabled: () => enabled,
    setEnabled,
    refresh,
    dispose() {
      disposeState();
      trigger?.removeEventListener("click", toggleDialog);
      closeButton?.removeEventListener("click", closeDialog);
      checkbox?.removeEventListener("change", changeEnabled);
      document.removeEventListener("keydown", onKeydown);
      controlKeys.clear();
    },
  };
}
