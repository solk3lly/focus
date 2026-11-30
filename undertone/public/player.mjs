import {createBackgroundAudio} from './background-audio.mjs';
import {
  createVolumeState,
  isCountdownDuration,
  nextClockTickDelayMs,
  parseAudioCatalog,
  parseStaticManifest,
  pickInitialCategoryId,
  readJSONPreference,
  readPreference,
  recentTrackIds,
  recordRecentTrack,
  writePreference,
} from './player-state.mjs';
import {
  createSessionClock,
  formatSessionTime,
  formatTabTitle,
  MAX_COUNTDOWN_MINUTES,
  MIN_COUNTDOWN_MINUTES,
} from './session-clock.mjs';
import {installShortcuts} from './shortcuts.mjs';
import {installRadioGroup, setRadioSelection} from './radio-group.mjs';
import {installPreferences} from './preferences.mjs';
import {installIntention} from './intention.mjs';
import {createPlaybackCoordinator} from './tab-sync.mjs';
import {createPeripheralStatus} from './peripheral-status.mjs';
import {installTooltips} from './tooltips.mjs';

const CATEGORY_STORAGE_KEY = 'undertone.category';
const VOLUME_STORAGE_KEY = 'undertone.volume';
const RECENT_STORAGE_KEY = 'undertone.recentTracks';
const CLOCK_MODE_KEY = 'undertone.clockMode';
const CLOCK_DURATION_KEY = 'undertone.clockDuration';
const VOLUME_ANNOUNCEMENT_DELAY_MS = 250;
const MAX_CHIME_LATENESS_MS = 5000;
const DURATION_RANGE = `${MIN_COUNTDOWN_MINUTES}–${MAX_COUNTDOWN_MINUTES}`;

const find = (name) => document.querySelector(`[data-${name}]`);
const root = document.documentElement;
const playerRoot = find('player');
const clockCompanion = playerRoot.querySelector('.clock-companion');
const categoryList = find('category-list');
const modeGroup = find('mode-list');
const presetGroup = find('preset-list');
const customOption = presetGroup.querySelector('[data-preset="custom"]');
const numericOptions = [...presetGroup.querySelectorAll('[data-preset]:not([data-preset="custom"])')];
const customToggle = find('custom-toggle');
const customToggleLabel = find('custom-toggle-label');
const countdownPanel = find('countdown-panel');
const customForm = find('custom-form');
const customInput = find('custom-input');
const customRange = find('custom-range');
const customHelp = find('custom-help');
const clockDisplay = find('clock-display');
const progressTrack = find('progress-track');
const progressBar = find('progress-bar');
const clockToggle = find('clock-toggle');
const clockLabel = find('clock-label');
const clockIcons = [...clockToggle.querySelectorAll('[data-clock-icon]')];
const clockReset = find('clock-reset');
const breakAction = find('break-action');
const audioToggle = find('audio-toggle');
const audioLabel = find('audio-label');
const audioNote = find('audio-note');
const muteToggle = find('mute-toggle');
const volumeSlider = find('volume-slider');
const volumeValue = find('volume-value');
const volumeIcons = [...playerRoot.querySelectorAll('[data-volume-icon]')];
const announcer = find('live-announcer');
const preferencesDialog = find('preferences-dialog');
const preferencesAnnouncer = find('preferences-announcer');
const intentionInput = find('intention-input');
const audioIcons = [...audioToggle.querySelectorAll('[data-audio-icon]')];

let refreshTimer;
let volumeAnnouncementTimer;
let playbackAnnouncementPending = false;
let ready = false;
let categories = [];
let activeCategoryId = null;
let customMinutes = null;
const savedDuration = Number(readPreference(CLOCK_DURATION_KEY));
let configuredMinutes = isCountdownDuration(savedDuration) ? savedDuration : 25;
let recentTracks = readJSONPreference(RECENT_STORAGE_KEY, {});

const peripheralStatus = createPeripheralStatus({root, icon: document.querySelector('link[rel="icon"]')});
const volumeState = createVolumeState({
  initial: readPreference(VOLUME_STORAGE_KEY, volumeSlider.value),
});
const audio = createBackgroundAudio({
  onChange: renderAudio,
  onError: showPlaybackError,
  onPlaybackStarted: announceAudioStarted,
});
const clock = createSessionClock({onComplete: finishCountdown});
const playbackCoordinator = createPlaybackCoordinator({onRemotePlayback: pauseForOtherTab});

function applySurfaceGrain() {
  if (typeof document === 'undefined') return;
  try {
    const size = 160;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const image = ctx.createImageData(size, size);
    const data = image.data;
    let seed = 0x517cc1b7;
    for (let i = 0; i < data.length; i += 4) {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      const value = (seed >>> 24) & 0xff;
      data[i] = value;
      data[i + 1] = value;
      data[i + 2] = value;
      data[i + 3] = 28;
    }
    ctx.putImageData(image, 0, 0);
    document.body.style.setProperty('--grain', `url("${canvas.toDataURL('image/png')}")`);
    document.body.classList.add('has-grain');
  } catch {
    // Grain is purely atmospheric; fail silently if canvas is unavailable.
  }
}

function getActiveCategory() {
  return categories.find((category) => category.id === activeCategoryId) ?? null;
}

function syncMediaSession() {
  const playing = audio.status() !== 'paused';
  const artwork = peripheralStatus.update(playing);
  const session = navigator.mediaSession;
  if (!session) return;
  const active = getActiveCategory();
  if (typeof MediaMetadata === 'function') {
    session.metadata = new MediaMetadata({
      title: active ? active.label : 'Undertone',
      artist: 'Undertone',
      artwork,
    });
  }
  session.playbackState = playing ? 'playing' : 'paused';
}

function registerMediaSessionHandlers() {
  const session = navigator.mediaSession;
  if (!session || typeof session.setActionHandler !== 'function') return;
  const safeBind = (action, handler) => {
    try {
      session.setActionHandler(action, handler);
    } catch {
      // Action unsupported in this browser.
    }
  };
  safeBind('play', playAudio);
  safeBind('pause', pauseAudio);
  safeBind('stop', pauseAudio);
  safeBind('nexttrack', null);
  safeBind('previoustrack', null);
}

function announce(message) {
  clearTimeout(volumeAnnouncementTimer);
  const status = preferencesDialog.open ? preferencesAnnouncer : announcer;
  status.textContent = message;
}

function playAudio() {
  if (!ready || audio.status() === 'playing') return;
  clearAudioError();
  playbackAnnouncementPending = true;
  void audio.play();
}

function announceAudioStarted(track, categoryId) {
  const category = categories.find(({id}) => id === categoryId);
  if (category && track?.id) {
    recentTracks = recordRecentTrack(readJSONPreference(RECENT_STORAGE_KEY, recentTracks),
      categoryId, track.id, category.tracks.length);
    writePreference(RECENT_STORAGE_KEY, JSON.stringify(recentTracks));
  }
  if (!playbackAnnouncementPending) return;
  playbackAnnouncementPending = false;
  playbackCoordinator.claim();
  announce('Audio playing.');
}

function pauseAudio() {
  if (audio.status() === 'paused') return;
  playbackAnnouncementPending = false;
  audio.pause();
  announce('Audio paused.');
}

function pauseForOtherTab() {
  if (audio.status() === 'paused' || playbackAnnouncementPending) return;
  audio.pause();
  announce('Paused because another Undertone tab started playing.');
}

function finishCountdown({lateByMs}) {
  const {countdownEndAction, countdownChime} = preferences.read();
  if (countdownEndAction !== 'keep-playing') {
    playbackAnnouncementPending = false;
    audio.fadeOut({seconds: countdownEndAction === 'sleep-fade' ? 45 : 2});
  }
  if (countdownChime && lateByMs <= MAX_CHIME_LATENESS_MS) void audio.playSoftChime();
  announce('Countdown complete.');
}

function stopClockTicker() {
  clearTimeout(refreshTimer);
  refreshTimer = undefined;
}

function scheduleClockTick(reading) {
  stopClockTicker();
  if (reading.status !== 'running') return;
  refreshTimer = setTimeout(renderClock, nextClockTickDelayMs(reading));
}

function renderClock() {
  const reading = clock.read();
  const {mode, status, durationMs, elapsedMs} = reading;
  const time = formatSessionTime(reading);
  if (clockDisplay.value !== time) clockDisplay.value = time;
  const title = formatTabTitle(time, status);
  if (document.title !== title) document.title = title;
  clockDisplay.dataset.status = status;
  progressTrack.dataset.mode = mode;
  progressBar.style.setProperty('--progress', durationMs ? 1 - elapsedMs / durationMs : 0);
  const running = status === 'running';
  clockToggle.setAttribute('aria-label', running ? 'Pause clock' : 'Start clock');
  clockLabel.textContent = running ? 'Pause' : 'Start';
  for (const icon of clockIcons) {
    icon.toggleAttribute('hidden', icon.dataset.clockIcon !== (running ? 'pause' : 'start'));
  }
  clockReset.disabled = status === 'idle';
  breakAction.hidden = mode !== 'countdown' || status !== 'finished';
  renderActivity();
  scheduleClockTick(reading);
  return reading;
}

function clearCustomError() {
  customInput.removeAttribute('aria-invalid');
  delete customHelp.dataset.state;
  customHelp.textContent = '';
}

function showCustomForm(open) {
  customForm.hidden = !open;
  customToggle.setAttribute('aria-expanded', String(open));
  clearCustomError();
  if (open) {
    customInput.value = customMinutes ?? '';
    customInput.focus();
    customInput.select();
  }
}

function durationLabel(minutes) {
  return `${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`;
}

function chooseMode(option, speak = true) {
  if (option.getAttribute('aria-checked') === 'true') return;
  const {mode} = option.dataset;
  clock.setMode(mode);
  writePreference(CLOCK_MODE_KEY, mode);
  setRadioSelection(modeGroup, option);
  countdownPanel.hidden = mode === 'stopwatch';
  if (countdownPanel.hidden) showCustomForm(false);
  const {seconds} = renderClock();
  if (speak) announce(mode === 'stopwatch'
    ? 'Stopwatch ready at zero.'
    : `Countdown ready. ${durationLabel(seconds / 60)}.`);
}

function durationOption(minutes) {
  return numericOptions.find((option) => Number(option.dataset.preset) === minutes) ?? customOption;
}

function showCustomOption(minutes) {
  customMinutes = minutes;
  customOption.textContent = `${minutes} min custom`;
  customOption.hidden = false;
  customToggleLabel.textContent = 'Edit';
  customToggle.setAttribute('aria-label', 'Edit custom duration');
}

function renderPresetOptions(minutes) {
  numericOptions.forEach((option, index) => {
    option.dataset.preset = minutes[index];
    option.textContent = `${minutes[index]} min`;
  });
  const selected = durationOption(configuredMinutes);
  if (selected === customOption) showCustomOption(configuredMinutes);
  setRadioSelection(presetGroup, selected);
}

function choosePreset(option, minutes = option === customOption ? customMinutes : Number(option.dataset.preset), speak = true) {
  const custom = option === customOption;
  if (option.getAttribute('aria-checked') === 'true' && (!custom || minutes === customMinutes)) {
    showCustomForm(false);
    return true;
  }
  if (!clock.setDuration(minutes)) return false;
  configuredMinutes = minutes;
  writePreference(CLOCK_DURATION_KEY, minutes);
  if (custom) showCustomOption(minutes);
  setRadioSelection(presetGroup, option);
  showCustomForm(false);
  renderClock();
  if (speak) announce(`Countdown set to ${durationLabel(minutes)}.`);
  return true;
}

function setCustomDuration(event) {
  event.preventDefault();
  const value = customInput.value.trim();
  if (/^\d+$/.test(value) && choosePreset(customOption, Number(value))) {
    customOption.focus();
    return;
  }
  customInput.setAttribute('aria-invalid', 'true');
  customHelp.dataset.state = 'error';
  customHelp.textContent = `Enter a whole number from ${DURATION_RANGE} minutes.`;
  customInput.focus();
}

function clearAudioError() {
  audioNote.textContent = '';
  audioNote.hidden = true;
}

function showAudioMessage(message) {
  audioNote.textContent = message;
  audioNote.hidden = false;
}

function showPlaybackError() {
  playbackAnnouncementPending = false;
  showAudioMessage('Audio could not play. Try again or pick another category.');
}

function renderAudio() {
  const status = audio.status();
  const label = {paused: 'Play audio', playing: 'Pause audio', fading: 'Fading…'}[status];
  audioToggle.disabled = !ready;
  audioToggle.setAttribute('aria-label', status === 'fading' ? 'Fading… Resume audio' : label);
  audioLabel.textContent = label;
  for (const icon of audioIcons) {
    icon.toggleAttribute('hidden', icon.dataset.audioIcon !== (status === 'playing' ? 'pause' : 'play'));
  }
  syncMediaSession();
  renderActivity();
}

function renderCategoryButtons() {
  categoryList.hidden = categories.length === 0;
  categoryList.replaceChildren(...categories.map((category, index) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'category-btn';
    button.dataset.category = category.id;
    if (index < 5) {
      button.dataset.categoryKey = String(index + 1);
      shortcuts.bind(button, button.dataset.categoryKey);
    }
    button.setAttribute('role', 'radio');
    button.setAttribute('aria-checked', 'false');
    button.tabIndex = -1;
    button.textContent = category.label;
    return button;
  }));
}

function selectCategory(button, {initial = false, speak = true} = {}) {
  const next = categories.find((category) => category.id === button.dataset.category);
  if (!next || next.id === activeCategoryId) return;
  activeCategoryId = next.id;
  ready = next.tracks.length > 0;
  clearAudioError();
  setRadioSelection(categoryList, button);
  writePreference(CATEGORY_STORAGE_KEY, next.id);
  recentTracks = readJSONPreference(RECENT_STORAGE_KEY, recentTracks);
  audio.setTracks(next.tracks, {
    preservePlayback: !initial,
    categoryId: next.id,
    recentIds: recentTrackIds(recentTracks, next.id),
  });
  renderAudio();
  if (!initial && speak) announce(`${next.label} selected.`);
}

function renderVolume({persist = false} = {}) {
  const {value, muted} = volumeState.read();
  volumeSlider.value = String(value);
  audio.setLevel(value / 100);
  volumeSlider.style.setProperty('--volume-pct', `${value}%`);
  volumeSlider.setAttribute('aria-valuetext', `${value} percent`);
  volumeValue.textContent = `${value}%`;
  muteToggle?.setAttribute('aria-label', muted ? 'Unmute audio' : 'Mute audio');
  const iconState = muted ? 'mute' : 'high';
  for (const icon of volumeIcons) {
    icon.toggleAttribute('hidden', icon.dataset.volumeIcon !== iconState);
  }
  if (persist) writePreference(VOLUME_STORAGE_KEY, value);
}

function setVolumeFromInput() {
  clearTimeout(volumeAnnouncementTimer);
  volumeState.set(volumeSlider.value);
  renderVolume({persist: true});
}

function toggleMute() {
  volumeState.toggleMute();
  renderVolume({persist: true});
  announce(volumeState.read().muted ? 'Audio muted.' : 'Audio unmuted.');
}

function stepVolume(delta) {
  const previous = volumeState.read().value;
  const value = volumeState.step(delta);
  if (value === previous) return;
  renderVolume({persist: true});
  clearTimeout(volumeAnnouncementTimer);
  if (document.activeElement !== volumeSlider) {
    volumeAnnouncementTimer = setTimeout(() => announce(`Volume ${value} percent.`), VOLUME_ANNOUNCEMENT_DELAY_MS);
  }
  return true;
}

function adjustVolumeWithWheel(event) {
  if (!event.cancelable || event.ctrlKey || event.metaKey || event.altKey) return;
  if (Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return;
  const step = (event.shiftKey ? 1 : 2) * -Math.sign(event.deltaY);
  if (stepVolume(step)) event.preventDefault();
}

function resetVolume() {
  volumeState.set(75);
  renderVolume({persist: true});
  announce('Volume reset to 75 percent.');
}

function startClock(speak = true) {
  if (preferences.read().countdownChime && clock.read().mode === 'countdown') audio.armChime();
  clock.start();
  if (speak) announce('Clock started.');
  renderClock();
}

function pauseClock() {
  clock.pause();
  const reading = renderClock();
  if (reading.status === 'paused') announce('Clock paused.');
}

function resetClock() {
  clock.reset();
  renderClock();
  announce('Clock reset.');
}

function renderActivity() {
  const active = audio.status() !== 'paused' || clockDisplay.dataset.status === 'running';
  root.dataset.sessionActive = String(active);
}

function applyDeckMode(mode) {
  const moveFocus = mode === 'zen' && clockCompanion.contains(document.activeElement);
  root.dataset.deckMode = mode;
  if (moveFocus) (audioToggle.disabled ? find('preferences-trigger') : audioToggle).focus();
}

function preferenceChanged(key, value) {
  switch (key) {
    case 'deckMode':
      applyDeckMode(value);
      announce(value === 'zen' ? 'Audio-only mode.' : 'Full deck mode.');
      break;
    case 'quietActive':
      root.dataset.quietActive = String(value);
      break;
    case 'intentionEnabled':
      intention.setVisible(value);
      announce(value ? 'Session intention shown.' : 'Session intention hidden.');
      break;
    case 'presets':
      renderPresetOptions(value);
      break;
    case 'countdownChime':
      if (value && clock.read().status === 'running') audio.armChime();
      break;
    case 'theme':
      syncMediaSession();
      break;
  }
}

function focusIntention() {
  preferences.set('deckMode', 'full');
  preferences.set('intentionEnabled', true);
  intention.focus();
}

function toggleIdleClockMode() {
  const {status, mode} = clock.read();
  if (status !== 'idle') return;
  chooseMode(modeGroup.querySelector(`[data-mode="${mode === 'countdown' ? 'stopwatch' : 'countdown'}"]`));
}

function selectCategoryByIndex(index) {
  const option = categoryList.children[index];
  if (option) selectCategory(option);
}

function readRoutineSetup() {
  return {
    categoryId: activeCategoryId,
    clockMode: clock.read().mode,
    durationMinutes: configuredMinutes,
    volume: volumeState.read().value,
    endAction: preferences.read().countdownEndAction,
  };
}

function applyRoutine(routine) {
  const {mode, status} = clock.read();
  const differentClock = mode !== routine.clockMode
    || (routine.clockMode === 'countdown' && configuredMinutes !== routine.durationMinutes);
  if (differentClock && (status === 'running' || status === 'paused')
      && !window.confirm(`Replace the current session with ${routine.name}?`)) return;

  const category = [...categoryList.children].find((option) => option.dataset.category === routine.categoryId);
  const categoryMissing = routine.categoryId !== null && !category;
  if (category) selectCategory(category, {speak: false});
  volumeState.set(routine.volume);
  renderVolume({persist: true});
  preferences.set('countdownEndAction', routine.endAction);

  if (configuredMinutes !== routine.durationMinutes && (differentClock || status === 'idle' || status === 'finished')) {
    choosePreset(durationOption(routine.durationMinutes), routine.durationMinutes, false);
  }
  if (mode !== routine.clockMode) {
    chooseMode(modeGroup.querySelector(`[data-mode="${routine.clockMode}"]`), false);
  }
  if (routine.autoStart) {
    if (!categoryMissing) playAudio();
    if (['idle', 'finished'].includes(clock.read().status)) startClock(false);
  }
  announce(`${routine.name} routine applied.${categoryMissing ? ' Saved audio category is unavailable.' : ''}`);
}

async function fetchJson(path) {
  const response = await fetch(path);
  if (!response.ok) throw new Error('Audio catalog unavailable');
  return response.json();
}

async function loadInitialAudio() {
  try {
    const parsed = parseAudioCatalog(await fetchJson('/api/audio'));
    if (parsed.categories.length > 0) {
      categories = parsed.categories;
      const initialId = pickInitialCategoryId({
        categories,
        savedId: readPreference(CATEGORY_STORAGE_KEY),
        defaultId: parsed.defaultCategory,
      });
      if (initialId) {
        renderCategoryButtons();
        const initialButton = [...categoryList.children].find((button) => button.dataset.category === initialId);
        selectCategory(initialButton, {initial: true});
        return;
      }
    }

    if (parsed.tracks.length > 0) {
      categories = [];
      renderCategoryButtons();
      ready = true;
      clearAudioError();
      audio.setTracks(parsed.tracks, {preservePlayback: false});
      renderAudio();
      return;
    }
  } catch {
    // Fall back to static manifest.json below.
  }

  try {
    const urls = parseStaticManifest(await fetchJson('/audio/manifest.json'));
    categories = [];
    renderCategoryButtons();
    ready = urls.length > 0;
    audio.setTracks(urls, {preservePlayback: false});
    renderAudio();
    if (!ready) {
      showAudioMessage('Audio tracks could not be loaded. Check your audio catalog and refresh.');
    }
  } catch {
    categories = [];
    renderCategoryButtons();
    ready = false;
    renderAudio();
    showAudioMessage('Audio tracks could not be loaded. Check your audio catalog and refresh.');
  }
}

const intention = installIntention({bar: find('intention-bar'), input: intentionInput, clear: find('intention-clear'), announce});
const preferences = installPreferences({
  dialog: preferencesDialog,
  routineStrip: find('routine-strip'),
  readSetup: readRoutineSetup,
  applyRoutine,
  onChange: preferenceChanged,
  announce,
});

installRadioGroup(categoryList, selectCategory);
installRadioGroup(modeGroup, chooseMode);
installRadioGroup(presetGroup, choosePreset);
customToggle.addEventListener('click', () => showCustomForm(customForm.hidden));
customInput.addEventListener('input', clearCustomError);
customForm.addEventListener('submit', setCustomDuration);
clockToggle.addEventListener('click', () => {
  // Use the action the user saw, even if the deadline passed between renders.
  if (clockDisplay.dataset.status === 'running') pauseClock();
  else startClock();
});
clockReset.addEventListener('click', resetClock);
breakAction.addEventListener('click', () => {
  choosePreset(durationOption(5), 5, false);
  startClock(false);
  clockToggle.focus();
  announce('Five-minute break started.');
});
document.addEventListener('visibilitychange', renderClock);
window.addEventListener('pagehide', (event) => {
  if (!event.persisted) playbackCoordinator.close();
});

audioToggle.addEventListener('click', () => {
  if (audio.status() === 'playing') pauseAudio();
  else playAudio();
});
muteToggle?.addEventListener('click', toggleMute);
volumeSlider.addEventListener('input', setVolumeFromInput);
volumeSlider.closest('.fader-wrap').addEventListener('wheel', adjustVolumeWithWheel, {passive: false});
volumeSlider.addEventListener('dblclick', resetVolume);
volumeValue.addEventListener('dblclick', resetVolume);

const hideTooltip = installTooltips({tooltip: find('tooltip'), shortcutsEnabled: () => shortcuts.enabled()});
const shortcuts = installShortcuts({
  customForm,
  intentionInput,
  preferencesDialog,
  onDialogOpen: hideTooltip,
  actions: {
    toggleClock: () => clockToggle.click(),
    resetClock: () => clockReset.click(),
    toggleAudio: () => audioToggle.click(),
    toggleMute,
    volumeDown: () => stepVolume(-5),
    volumeUp: () => stepVolume(5),
    volumeDownFine: () => stepVolume(-1),
    volumeUpFine: () => stepVolume(1),
    category1: () => selectCategoryByIndex(0),
    category2: () => selectCategoryByIndex(1),
    category3: () => selectCategoryByIndex(2),
    category4: () => selectCategoryByIndex(3),
    category5: () => selectCategoryByIndex(4),
    toggleMode: toggleIdleClockMode,
    toggleZen: () => preferences.set('deckMode', root.dataset.deckMode === 'zen' ? 'full' : 'zen'),
    focusIntention,
    closeCustom: () => {
      showCustomForm(false);
      customToggle.focus();
    },
  },
});

const {deckMode, quietActive, intentionEnabled, presets} = preferences.read();
applyDeckMode(deckMode);
root.dataset.quietActive = String(quietActive);
intention.setVisible(intentionEnabled);
clock.setDuration(configuredMinutes);
renderPresetOptions(presets);
if (readPreference(CLOCK_MODE_KEY) === 'stopwatch') {
  chooseMode(modeGroup.querySelector('[data-mode="stopwatch"]'), false);
}
applySurfaceGrain();
customRange.textContent = `Whole minutes, ${DURATION_RANGE}.`;
registerMediaSessionHandlers();
renderClock();
renderVolume();
syncMediaSession();
void loadInitialAudio();
