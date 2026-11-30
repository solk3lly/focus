import assert from 'node:assert/strict';
import test from 'node:test';
import {nextWrappedFocus, resolveShortcut} from '../public/shortcuts.mjs';

const enabled = {enabled: true, dialogOpen: false, customOpen: false};

test('shortcut routing uses logical characters and reserves repeat for volume', () => {
  for (const [key, action] of Object.entries({
    s: 'toggleClock', S: 'toggleClock', r: 'resetClock', p: 'toggleAudio',
    m: 'toggleMute', '-': 'volumeDown', '=': 'volumeUp', '+': 'volumeUp', '?': 'toggleDialog',
  })) {
    assert.equal(resolveShortcut({key}, enabled), action);
    assert.equal(resolveShortcut({key, repeat: true}, enabled), action.startsWith('volume') ? action : null);
  }
});

test('shortcuts leave modifier combinations, composition, editing, and native keys alone', () => {
  for (const flag of ['altKey', 'ctrlKey', 'metaKey', 'isComposing', 'defaultPrevented']) {
    assert.equal(resolveShortcut({key: 's', [flag]: true}, enabled), null);
  }
  assert.equal(resolveShortcut({key: 'm', target: {isContentEditable: true}}, enabled), null);
  assert.equal(resolveShortcut({key: 'r', target: {closest: () => ({})}}, enabled), null);
  for (const key of [' ', 'Enter', 'ArrowLeft', 'Tab', '6']) {
    assert.equal(resolveShortcut({key}, enabled), null);
  }
});

test('the modal blocks transport and disabling shortcuts keeps Escape available', () => {
  const modal = {...enabled, dialogOpen: true, customOpen: true};
  assert.equal(resolveShortcut({key: 'p'}, modal), null);
  assert.equal(resolveShortcut({key: '?'}, modal), 'toggleDialog');
  assert.equal(resolveShortcut({key: 'Escape'}, modal), null);
  const disabled = {...enabled, enabled: false, customOpen: true};
  assert.equal(resolveShortcut({key: '?'}, disabled), null);
  assert.equal(resolveShortcut({key: '+'}, disabled), null);
  assert.equal(resolveShortcut({key: 'Escape'}, disabled), 'closeCustom');
});

test('nextWrappedFocus wraps cleanly across any number of focusable dialog controls', () => {
  const [a, b, c] = [{id: 'a'}, {id: 'b'}, {id: 'c'}];
  assert.equal(nextWrappedFocus([a, b, c], c, false), a);
  assert.equal(nextWrappedFocus([a, b, c], a, true), c);
  assert.equal(nextWrappedFocus([a, b, c], b, false), null);
  assert.equal(nextWrappedFocus([a, b, c], b, true), null);
  assert.equal(nextWrappedFocus([], a, false), null);
});
