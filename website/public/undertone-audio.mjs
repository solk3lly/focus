const defaultVolume = 0.75;

export function createUndertoneAudio({onChange = () => {}} = {}) {
  let status = "idle";
  let playback = "paused";
  let error = "";
  let categories = [];
  let categoryId = null;
  let volume = defaultVolume;
  let volumeState;
  let createPlayer;
  let audio;
  let loading;

  function read() {
    return {status, categories: categories.map(({id, label}) => ({id, label})), categoryId, volume, playback, error};
  }

  function notify() {
    onChange(read());
  }

  async function initialize() {
    const response = await fetch("/api/audio", {signal: AbortSignal.timeout(10000)});
    if (!response.ok) throw new Error("Undertone catalog is unavailable.");
    const [catalog, {createBackgroundAudio}, state] = await Promise.all([
      response.json(), import("./undertone/background-audio.mjs"), import("./undertone/player-state.mjs"),
    ]);
    const parsed = state.parseAudioCatalog(catalog);
    if (!parsed.categories.length) throw new Error("Undertone catalog is empty.");
    categories = parsed.categories;
    categoryId = state.pickInitialCategoryId({categories, defaultId: parsed.defaultCategory});
    volumeState = state.createVolumeState({initial: volume * 100});
    createPlayer = createBackgroundAudio;
    status = "ready";
    notify();
  }

  function load() {
    if (loading) return loading;
    if (status === "ready") return Promise.resolve();
    status = "loading";
    error = "";
    loading = initialize().catch(() => {
      status = "unavailable";
      error = "Undertone audio is unavailable. You can use built-in ambient sound.";
      notify();
    }).finally(() => { loading = undefined; });
    notify();
    return loading;
  }

  function select(id) {
    const category = categories.find(item => item.id === id);
    if (!category || id === categoryId) return;
    categoryId = id;
    error = "";
    audio?.setTracks(category.tracks, {categoryId, preservePlayback: playback === "playing"});
    notify();
  }

  function playbackError() {
    playback = "paused";
    error = "Undertone couldn't play. Try again or use built-in ambient sound.";
    notify();
  }

  function prepareAudio() {
    audio = createPlayer({
      onChange() {
        if (audio.status() === "paused" && playback !== "paused") {
          playback = "paused";
          notify();
        }
      },
      onError: playbackError,
      onPlaybackStarted() {
        if (playback !== "playing") {
          playback = "playing";
          notify();
        }
      },
    });
    audio.setLevel(volume);
    const category = categories.find(item => item.id === categoryId);
    audio.setTracks(category.tracks, {categoryId});
  }

  function pause() {
    audio?.pause();
  }

  async function toggle() {
    if (status !== "ready") return;
    if (playback !== "paused") {
      pause();
      return;
    }
    error = "";
    try {
      if (!audio) prepareAudio();
      playback = "loading";
      notify();
      await audio.play();
    } catch {
      audio?.pause();
      playbackError();
    }
  }

  function setVolume(level) {
    if (!volumeState || !Number.isFinite(level)) return;
    volume = volumeState.set(level * 100) / 100;
    audio?.setLevel(volume);
    notify();
  }

  return {load, read, select, toggle, pause, setVolume};
}
