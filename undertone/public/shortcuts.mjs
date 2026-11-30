import {readPreference, writePreference} from './player-state.mjs';

const STORAGE_KEY = 'undertone.shortcutsEnabled';
const EDITABLE_CONTROL = 'textarea, select, input:not([type="range"]):not([type="checkbox"])';
const FOCUSABLE_SELECTOR = [
  'button:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  'a[href]',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

const shortcuts = new Map([
  ['s', 'toggleClock'], ['r', 'resetClock'], ['p', 'toggleAudio'], ['m', 'toggleMute'],
  ['-', 'volumeDown'], ['=', 'volumeUp'], ['+', 'volumeUp'], ['?', 'toggleDialog'],
  ['[', 'volumeDownFine'], [']', 'volumeUpFine'],
  ['1', 'category1'], ['2', 'category2'], ['3', 'category3'], ['4', 'category4'], ['5', 'category5'],
  ['c', 'toggleMode'], ['z', 'toggleZen'], ['i', 'focusIntention'], [',', 'togglePreferences'],
]);
const repeatable = new Set(['volumeDown', 'volumeUp', 'volumeDownFine', 'volumeUpFine']);

function isEditing(target) {
  if (!target) return false;
  return target.isContentEditable || Boolean(target.closest?.(EDITABLE_CONTROL));
}

function resolveCharacter(event) {
  const browserModifier = event.ctrlKey || event.metaKey || event.altKey;
  if (browserModifier || isEditing(event.target)) return null;

  const action = shortcuts.get(event.key.toLowerCase());
  if (event.repeat && !repeatable.has(action)) return null;
  return action ?? null;
}

export function resolveShortcut(event, {enabled, dialogOpen, preferencesOpen, customOpen, intentionFocused}) {
  if (event.defaultPrevented || event.isComposing) return null;
  if (event.key === 'Escape') {
    if (dialogOpen || preferencesOpen) return null;
    if (intentionFocused) return 'blurIntention';
    return customOpen ? 'closeCustom' : null;
  }
  if (!enabled) return null;

  const action = resolveCharacter(event);
  if (dialogOpen && action !== 'toggleDialog') return null;
  if (preferencesOpen && action !== 'togglePreferences') return null;
  return action;
}

export function nextWrappedFocus(elements, activeElement, shiftKey) {
  if (!Array.isArray(elements) || elements.length === 0) return null;
  const first = elements[0];
  const last = elements[elements.length - 1];
  if (shiftKey && activeElement === first) return last;
  if (!shiftKey && activeElement === last) return first;
  return null;
}

function installDialog(trigger, dialog, onOpen) {
  function toggleDialog() {
    if (dialog.open) dialog.close();
    else if (!document.querySelector('dialog[open]')) {
      onOpen();
      dialog.showModal();
    }
  }

  function onBackdropClick(event) {
    if (event.target !== dialog) return;
    const {left, right, top, bottom} = dialog.getBoundingClientRect();
    const {clientX, clientY} = event;
    const outsideWidth = clientX < left || clientX > right;
    const outsideHeight = clientY < top || clientY > bottom;
    if (outsideWidth || outsideHeight) dialog.close();
  }

  function wrapDialogFocus(event) {
    if (event.key !== 'Tab') return;
    const focusables = [...dialog.querySelectorAll(FOCUSABLE_SELECTOR)]
      .filter((el) => el.tabIndex >= 0 && !el.disabled && !el.closest('[hidden]'));
    const target = nextWrappedFocus(focusables, event.target, event.shiftKey);
    if (!target) return;
    event.preventDefault();
    target.focus();
  }

  trigger.addEventListener('click', toggleDialog);
  dialog.querySelector('[data-dialog-close]').addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', onBackdropClick);
  dialog.addEventListener('keydown', wrapDialogFocus);
  dialog.addEventListener('close', () => {
    if (!dialog.open && !document.querySelector('dialog[open]')) trigger.focus();
  });
  return toggleDialog;
}

export function installShortcuts({actions, customForm, intentionInput, preferencesDialog, onDialogOpen}) {
  const trigger = document.querySelector('[data-shortcuts-trigger]');
  const dialog = document.querySelector('[data-shortcuts-dialog]');
  const checkbox = dialog.querySelector('[data-shortcuts-enabled]');
  const list = dialog.querySelector('[data-shortcut-list]');
  const preferencesTrigger = document.querySelector('[data-preferences-trigger]');
  const toggleDialog = installDialog(trigger, dialog, onDialogOpen);
  const togglePreferences = installDialog(preferencesTrigger, preferencesDialog, onDialogOpen);
  const bindings = new Map([...document.querySelectorAll('[aria-keyshortcuts]')].map((control) => [
    control, control.getAttribute('aria-keyshortcuts'),
  ]));

  function renderBinding(control, keys) {
    if (checkbox.checked) control.setAttribute('aria-keyshortcuts', keys);
    else control.removeAttribute('aria-keyshortcuts');
  }

  function renderPreference() {
    document.documentElement.dataset.shortcuts = checkbox.checked ? 'enabled' : 'disabled';
    list.dataset.disabled = String(!checkbox.checked);
    for (const [control, keys] of bindings) {
      if (control.isConnected) renderBinding(control, keys);
      else bindings.delete(control);
    }
  }

  checkbox.addEventListener('change', () => {
    renderPreference();
    writePreference(STORAGE_KEY, checkbox.checked);
  });

  const handlers = {...actions, toggleDialog, togglePreferences, blurIntention: () => intentionInput.blur()};
  document.addEventListener('keydown', (event) => {
    const action = resolveShortcut(event, {
      enabled: checkbox.checked, dialogOpen: dialog.open, customOpen: !customForm.hidden,
      preferencesOpen: preferencesDialog.open, intentionFocused: document.activeElement === intentionInput,
    });
    if (!action) return;
    event.preventDefault();
    handlers[action]();
  });

  checkbox.checked = readPreference(STORAGE_KEY, 'true') !== 'false';
  renderPreference();
  return {
    bind(control, keys) {
      bindings.set(control, keys);
      renderBinding(control, keys);
    },
    enabled: () => checkbox.checked,
  };
}
