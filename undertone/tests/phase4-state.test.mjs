import assert from 'node:assert/strict';
import test from 'node:test';
import * as state from '../public/player-state.mjs';
import {resolveShortcut} from '../public/shortcuts.mjs';

test('preset slots sort four unique whole minutes and reject partial replacements', () => {
  assert.deepEqual(state.normalizePresets([720, 25, 1, 50]), [1, 25, 50, 720]);
  for (const invalid of [[1, 1, 25, 50], [1, 25, 50, 721], [1, 25, 50, 2.5], [1, 25, 50], ['1', 25, 50, 100]]) {
    assert.deepEqual(state.normalizePresets(invalid), [15, 25, 45, 60]);
    assert.equal(state.normalizePresets(invalid, null), null);
  }
});

test('routine decoding validates whole entries, removes duplicates and keeps at most three', () => {
  const sample = {id: 'a', name: ' Deep Work ', categoryId: 'study-beats', clockMode: 'countdown',
    durationMinutes: 50, volume: 65, endAction: 'keep-playing', autoStart: false};
  const rows = [sample, sample, {...sample, id: 'bad', volume: -5}, ...['b', 'c', 'd'].map(id => ({...sample, id}))];
  const routines = state.normalizeRoutines(rows);
  assert.deepEqual(routines.map(({id}) => id), ['a', 'b', 'c']);
  assert.equal(routines[0].name, 'Deep Work');
  assert.deepEqual(state.normalizeRoutines([{...sample, durationMinutes: 721}, {...sample, name: ''}]), []);
});

test('recent-track memory uses an adaptive distinct most-recent window', () => {
  let recent = {};
  for (const id of ['a', 'b', 'c', 'd', 'e', 'd']) recent = state.recordRecentTrack(recent, 'ten', id, 10);
  for (const id of ['a', 'b', 'c']) recent = state.recordRecentTrack(recent, 'four', id, 4);
  assert.deepEqual(recent, {ten: ['d', 'e', 'c', 'b'], four: ['c', 'b']});
  assert.deepEqual(state.recordRecentTrack({}, '__proto__', 'x', 1), {});
});

test('stored preferences cannot prevent boot when the storage getter itself throws', () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', {configurable: true, get() { throw new Error('blocked'); }});
  try {
    assert.equal(state.readPreference('key', 'fallback'), 'fallback');
    assert.doesNotThrow(() => state.writePreference('key', 'value'));
  } finally {
    if (original) Object.defineProperty(globalThis, 'localStorage', original);
    else delete globalThis.localStorage;
  }
});

test('new shortcuts respect modal isolation, editing, and the single-key switch', () => {
  const enabled = {enabled: true, dialogOpen: false, preferencesOpen: false, customOpen: false};
  const shortcut = (key, state = enabled, event = {}) => resolveShortcut({key, ...event}, state);
  assert.equal(shortcut('5'), 'category5');
  assert.equal(shortcut(']', enabled, {repeat: true}), 'volumeUpFine');
  assert.equal(shortcut('C'), 'toggleMode');
  assert.equal(shortcut('z'), 'toggleZen');
  assert.equal(shortcut('i'), 'focusIntention');
  assert.equal(shortcut(',', {...enabled, preferencesOpen: true}), 'togglePreferences');
  assert.equal(shortcut(',', {...enabled, dialogOpen: true}), null);
  assert.equal(shortcut('?', {...enabled, preferencesOpen: true}), null);
  assert.equal(shortcut('p', {...enabled, preferencesOpen: true}), null);
  assert.equal(shortcut('z', {...enabled, enabled: false}), null);
  assert.equal(shortcut('i', enabled, {target: {isContentEditable: true}}), null);
  assert.equal(shortcut('Escape', {...enabled, enabled: false, intentionFocused: true}), 'blurIntention');
});

test('unknown stored deck and end-action values return the original behavior', () => {
  assert.equal(state.normalizeDeckMode('tiny'), 'full');
  assert.equal(state.normalizeDeckMode('zen'), 'zen');
  assert.equal(state.normalizeEndAction('sleep-fade'), 'sleep-fade');
  assert.equal(state.normalizeEndAction('stop-alarm'), 'fade');
});
