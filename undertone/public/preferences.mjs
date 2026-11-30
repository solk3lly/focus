import {
  DEFAULT_PRESETS,
  normalizeDeckMode,
  normalizeEndAction,
  normalizePresets,
  normalizeRoutines,
  readJSONPreference,
  readPreference,
  ROUTINE_LIMIT,
  writePreference,
} from './player-state.mjs';
import {installRadioGroup, setRadioSelection} from './radio-group.mjs';
import {installThemes, THEMES} from './themes.mjs';

const STORAGE_PREFIX = 'undertone.';

function icon(name) {
  const namespace = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(namespace, 'svg');
  const use = document.createElementNS(namespace, 'use');
  svg.setAttribute('class', 'ui-icon ui-icon--sm');
  svg.setAttribute('aria-hidden', 'true');
  use.setAttribute('href', `#icon-${name}`);
  svg.append(use);
  return svg;
}

function button(label, className, action, iconName) {
  const element = document.createElement('button');
  element.type = 'button';
  element.className = className;
  if (iconName) element.append(icon(iconName));
  element.append(label);
  if (action) element.addEventListener('click', action);
  return element;
}

export function installPreferences({dialog, routineStrip, readSetup, applyRoutine, onChange, announce}) {
  const find = (name) => dialog.querySelector(`[data-${name}]`);
  const state = {
    deckMode: normalizeDeckMode(readPreference('undertone.deckMode')),
    quietActive: readPreference('undertone.quietActive') === 'true',
    intentionEnabled: readPreference('undertone.intentionEnabled') === 'true',
    countdownEndAction: normalizeEndAction(readPreference('undertone.countdownEndAction')),
    countdownChime: readPreference('undertone.countdownChime') === 'true',
    presets: normalizePresets(readJSONPreference('undertone.presets')),
    routines: normalizeRoutines(readJSONPreference('undertone.routines')),
  };
  let editing = null;

  const settings = [...dialog.querySelectorAll('[data-pref]')];
  const appearanceOptions = find('appearance-options');
  const themeOptions = find('theme-options');
  const presetSlots = [...dialog.querySelectorAll('[data-preset-slot]')];
  const presetsError = find('presets-error');
  const routineList = find('routine-list');
  const routineHint = find('routines-hint');
  const routineForm = find('routine-form');
  const routineName = find('routine-name');
  const routineAutoStart = find('routine-autostart');
  const routineSaveLabel = find('routine-save-label');
  const routineCancel = find('routine-cancel');
  const routineError = find('routine-error');

  function set(key, value) {
    if (state[key] === value) return false;
    state[key] = value;
    writePreference(`${STORAGE_PREFIX}${key}`, Array.isArray(value) ? JSON.stringify(value) : value);
    const control = settings.find((item) => item.dataset.pref === key);
    if (control?.type === 'checkbox') control.checked = value;
    else if (control) control.value = value;
    onChange(key, value);
    return true;
  }

  for (const control of settings) {
    const key = control.dataset.pref;
    const checkbox = control.type === 'checkbox';
    if (checkbox) control.checked = state[key];
    else control.value = state[key];
    control.addEventListener('change', () => set(key, checkbox ? control.checked : control.value));
  }

  for (const theme of THEMES) {
    const option = button('', 'preset-btn theme-swatch');
    option.setAttribute('role', 'radio');
    option.dataset.themeSwatch = theme.id;
    const dot = document.createElement('span');
    dot.className = 'theme-swatch__dot';
    dot.setAttribute('aria-hidden', 'true');
    option.append(dot, theme.label);
    dialog.querySelector(`[data-theme-group="${theme.group}"]`).append(option);
  }

  function renderTheme({theme, appearance}) {
    setRadioSelection(appearanceOptions, appearanceOptions.querySelector(`[data-appearance-value="${appearance}"]`));
    setRadioSelection(themeOptions, themeOptions.querySelector(`[data-theme-swatch="${theme}"]`));
  }

  const themes = installThemes({
    onChange() {
      onChange('theme');
    },
  });
  renderTheme(themes.read());
  installRadioGroup(appearanceOptions, (option) => {
    const choice = option.dataset.appearanceValue;
    if (themes.read().appearance === choice) return;
    themes.setAppearance(choice);
    renderTheme(themes.read());
    announce(`${option.textContent.trim()} appearance.`);
  });
  installRadioGroup(themeOptions, (option) => {
    const choice = option.dataset.themeSwatch;
    if (themes.read().theme === choice) return;
    themes.setTheme(choice);
    renderTheme(themes.read());
    announce(`${option.textContent.trim()} theme.`);
  });

  function clearPresetError() {
    presetsError.textContent = '';
    for (const slot of presetSlots) slot.removeAttribute('aria-invalid');
  }

  function renderPresets() {
    presetSlots.forEach((slot, index) => { slot.value = state.presets[index]; });
    clearPresetError();
  }
  renderPresets();
  find('presets-form').addEventListener('input', clearPresetError);
  find('presets-form').addEventListener('submit', (event) => {
    event.preventDefault();
    const minutes = normalizePresets(presetSlots.map((slot) => slot.valueAsNumber), null);
    if (!minutes) {
      presetsError.textContent = 'Enter four different whole numbers from 1 to 720.';
      for (const slot of presetSlots) slot.setAttribute('aria-invalid', 'true');
      return;
    }
    set('presets', minutes);
    renderPresets();
    announce('Quick durations saved.');
  });
  find('preset-defaults').addEventListener('click', () => {
    set('presets', [...DEFAULT_PRESETS]);
    renderPresets();
    announce('Default durations restored.');
  });

  function renderRoutineForm() {
    const routine = state.routines.find(({id}) => id === editing);
    routineForm.hidden = !routine && state.routines.length >= ROUTINE_LIMIT;
    routineName.value = routine?.name ?? '';
    routineAutoStart.checked = routine?.autoStart ?? false;
    routineSaveLabel.textContent = routine ? 'Update from current setup' : 'Save current setup';
    routineHint.textContent = routineForm.hidden
      ? 'Three routines saved. Remove one to add another.'
      : 'Save up to three setups from the current deck.';
    routineCancel.hidden = !routine;
    routineError.textContent = '';
  }

  function renderRoutines() {
    routineStrip.hidden = state.routines.length === 0;
    routineStrip.replaceChildren(...state.routines.map((routine) =>
      button(routine.name, 'preset-btn routine-chip', () => applyRoutine(routine), 'bookmark')));
    routineList.replaceChildren(...state.routines.map((routine) => {
      const row = document.createElement('li');
      const name = document.createElement('span');
      name.textContent = routine.name;
      const edit = button('Edit', 'preset-btn', () => {
        editing = routine.id;
        renderRoutineForm();
        routineName.focus();
      });
      edit.dataset.routineEdit = routine.id;
      edit.setAttribute('aria-label', `Edit ${routine.name}`);
      const remove = button('', 'dialog-close', () => {
        if (editing === routine.id) editing = null;
        set('routines', state.routines.filter(({id}) => id !== routine.id));
        renderRoutines();
        if (!editing) renderRoutineForm();
        routineName.focus();
        announce(`${routine.name} removed.`);
      }, 'trash');
      remove.setAttribute('aria-label', `Remove ${routine.name}`);
      row.append(name, edit, remove);
      return row;
    }));
  }

  function focusRoutine(id) {
    [...routineList.querySelectorAll('[data-routine-edit]')]
      .find((control) => control.dataset.routineEdit === id)?.focus();
  }

  routineName.addEventListener('input', () => { routineError.textContent = ''; });
  routineForm.addEventListener('submit', (event) => {
    event.preventDefault();
    const existing = state.routines.find(({id}) => id === editing);
    if (!existing && state.routines.length >= ROUTINE_LIMIT) return;
    const id = existing?.id ?? globalThis.crypto?.randomUUID?.() ?? String(Math.random());
    const [routine] = normalizeRoutines([{
      ...readSetup(), id, name: routineName.value, autoStart: routineAutoStart.checked,
    }]);
    if (!routine) {
      routineError.textContent = 'Enter a name of up to 20 characters.';
      return;
    }
    const routines = existing
      ? state.routines.map((item) => item.id === id ? routine : item)
      : [...state.routines, routine];
    set('routines', routines);
    editing = null;
    renderRoutineForm();
    renderRoutines();
    focusRoutine(id);
    announce(`${routine.name} ${existing ? 'updated' : 'saved'}.`);
  });
  routineCancel.addEventListener('click', () => {
    const id = editing;
    editing = null;
    renderRoutineForm();
    focusRoutine(id);
  });
  renderRoutineForm();
  renderRoutines();

  return {read: () => state, set};
}
