import {createBackgroundAudio} from "./background-audio.mjs";
import {createNoiseEngine} from "./noise-engine.mjs";
import {createPlaybackCoordinator} from "./tab-sync.mjs";
import {createPeripheralStatus} from "./peripheral-status.mjs";
import {parseAudioCatalog, pickInitialCategoryId, recentTrackIds, recordRecentTrack} from "./player-state.mjs";
import {readAudioPreferences, saveAudioPreferences} from "../core/preferences.mjs";

const noiseLabels = {brown: "Brown noise", pink: "Pink noise", white: "White noise"};
const equalSource = (a, b) => JSON.stringify(a) === JSON.stringify(b);

function safeTracks(tracks) {
  return (Array.isArray(tracks) ? tracks : []).filter(track => {
    if (typeof track?.url !== "string" || !track.url.startsWith("/audio/") || track.url.includes("\\")) return false;
    try {
      const url = new URL(track.url, "http://127.0.0.1");
      return url.origin === "http://127.0.0.1" && url.pathname.startsWith("/audio/");
    } catch { return false; }
  }).map(track => ({
    id: typeof track.id === "string" ? track.id : track.url,
    title: typeof track.title === "string" ? track.title : typeof track.name === "string" ? track.name : "Local audio",
    author: typeof track.author === "string" ? track.author : "",
    url: track.url, durationSeconds: track.durationSeconds ?? null,
    ...(Number.isFinite(track.loudnessLufs) ? {loudnessLufs: track.loudnessLufs} : {}),
    ...(Number.isFinite(track.truePeakDb) ? {truePeakDb: track.truePeakDb} : {}),
  }));
}

function normalizeCategories(parsed) {
  const list = parsed.categories
    .map(category => ({...category, tracks: safeTracks(category.tracks)}))
    .filter(category => category.tracks.length);
  const flat = safeTracks(parsed.tracks);
  if (flat.length) list.push({id: "local", label: "Local audio", tracks: flat});
  return list;
}

function resolveValidSource(next, categories) {
  if (next?.kind === "noise" && Object.hasOwn(noiseLabels, next.noise)) {
    return {kind: "noise", noise: next.noise};
  }
  if (next?.kind === "catalog" && categories.some(category => category.id === next.categoryId)) {
    return {kind: "catalog", categoryId: next.categoryId};
  }
  return null;
}

export function createAudioController({
  onChange = () => {}, onStorageError = () => {}, catalogEngine = createBackgroundAudio,
  noiseEngine = createNoiseEngine, coordinator = createPlaybackCoordinator,
  storage, peripheralStatus = createPeripheralStatus(),
} = {}) {
  const preferences = readAudioPreferences({storage});
  let source = preferences.source;
  let volume = preferences.volume / 100;
  let lastAudible = preferences.lastAudible / 100;
  let recent = preferences.recentTracks;
  let categories = [];
  let catalogStatus = "idle";
  let playback = "paused";
  let error = "";
  let catalog;
  let configuredCategory;
  let generation = 0;
  let loadGeneration = 0;
  let pendingPlay, pendingLoad;
  let pendingFade = null;
  let disposed = false;
  let suppressCallbacks = false;
  let rememberedTrack;
  const engineRequests = new WeakMap();
  const mediaSession = globalThis.navigator?.mediaSession;
  const installedActions = [];

  function label() {
    if (source?.kind === "noise") return noiseLabels[source.noise] ?? "Noise";
    return categories.find(item => item.id === source?.categoryId)?.label ?? "Audio";
  }

  function currentTrack() {
    if (source?.kind !== "catalog") return null;
    const track = catalog?.currentTrack?.();
    return track ? {id: track.id, title: track.title, author: track.author ?? ""} : null;
  }

  function read() {
    return {
      status: catalogStatus === "loading" ? "loading" : "ready", catalogStatus, playback, error,
      categories: categories.map(({id, label: name, tracks}) => ({id, label: name, trackCount: tracks.length})),
      categoryId: source?.kind === "catalog" ? source.categoryId : preferences.categoryId,
      source: source ? {...source} : null, sourceLabel: label(), track: currentTrack(),
      volume, muted: volume === 0, lastAudible,
    };
  }

  function syncMedia() {
    try {
      const active = playback === "playing" || playback === "fading";
      const artwork = peripheralStatus?.update?.(active) ?? [];
      if (!mediaSession) return;
      const metadata = {title: "Focus", artist: label(), album: currentTrack()?.title ?? "", artwork};
      mediaSession.metadata = typeof globalThis.MediaMetadata === "function" ? new globalThis.MediaMetadata(metadata) : metadata;
      mediaSession.playbackState = active ? "playing" : "paused";
    } catch {}
  }

  function notify() { if (!disposed) { syncMedia(); onChange(read()); } }

  function persist() {
    if (source?.kind === "catalog") preferences.categoryId = source.categoryId;
    const saved = saveAudioPreferences({
      source, categoryId: preferences.categoryId,
      volume: Math.round(volume * 100), lastAudible: Math.round(lastAudible * 100), recentTracks: recent,
    }, {storage});
    if (!saved) onStorageError("audio");
    return saved;
  }

  function recordTrack() {
    const track = currentTrack();
    if (!track || rememberedTrack === `${source.categoryId}/${track.id}`) return;
    rememberedTrack = `${source.categoryId}/${track.id}`;
    const size = categories.find(item => item.id === source.categoryId)?.tracks.length ?? 0;
    recent = recordRecentTrack(recent, source.categoryId, track.id, size);
    persist();
  }

  function engineChanged(kind) {
    if (suppressCallbacks || disposed || source?.kind !== kind || playback === "loading") return;
    const engine = kind === "catalog" ? catalog : noise;
    if (engine?.status?.() === "paused" && playback !== "paused") playback = "paused";
    notify();
  }

  function catalogStarted() {
    if (source?.kind !== "catalog" || !["playing", "fading"].includes(playback)) return;
    recordTrack();
    notify();
  }

  const noise = typeof noiseEngine === "function" ? noiseEngine({onChange: () => engineChanged("noise")}) : noiseEngine;

  function getCatalog() {
    if (!catalog) {
      catalog = typeof catalogEngine === "function" ? catalogEngine({
        onChange: () => engineChanged("catalog"), onPlaybackStarted: catalogStarted,
        onError() {
          if (source?.kind !== "catalog" || suppressCallbacks) return;
          playback = "paused";
          error = "Audio could not play. Try again or choose noise.";
          notify();
        },
      }) : catalogEngine;
      catalog.setLevel(volume);
    }
    return catalog;
  }

  function silence() {
    suppressCallbacks = true;
    try { catalog?.stopNow(); noise?.stopNow(); } finally { suppressCallbacks = false; }
  }

  const channel = typeof coordinator === "function"
    ? coordinator({onRemotePlayback: () => pause({immediate: true})})
    : coordinator;

  async function fetchCatalogPayload(payload) {
    if (payload !== undefined) return payload;
    const response = await fetch("/api/audio", {signal: AbortSignal.timeout(10000)});
    if (!response.ok) throw new Error("Catalog unavailable");
    return response.json();
  }

  function applyCatalogPayload(payload) {
    const parsed = parseAudioCatalog(payload);
    categories = normalizeCategories(parsed);
    catalogStatus = categories.length ? "ready" : "empty";
    error = "";
    const missingCatalog = source?.kind !== "noise" && !categories.some(item => item.id === source?.categoryId);
    if (missingCatalog) {
      const categoryId = pickInitialCategoryId({categories, savedId: preferences.categoryId, defaultId: parsed.defaultCategory});
      if (playback !== "paused") pause({immediate: true});
      source = categoryId ? {kind: "catalog", categoryId} : {kind: "noise", noise: "brown"};
    }
    configuredCategory = undefined;
  }

  async function load(payload) {
    if (disposed) return read();
    if (payload === undefined && pendingLoad) return pendingLoad;
    const request = ++loadGeneration;
    catalogStatus = "loading";
    notify();
    const operation = (async () => {
      try {
        const data = await fetchCatalogPayload(payload);
        if (disposed || request !== loadGeneration) return read();
        applyCatalogPayload(data);
      } catch {
        if (disposed || request !== loadGeneration) return read();
        catalogStatus = "unavailable";
        error = "Local audio is unavailable. Noise is still available.";
      }
      notify();
      return read();
    })();
    pendingLoad = operation;
    try { return await operation; }
    finally { if (pendingLoad === operation) pendingLoad = undefined; }
  }

  function selectSource(next) {
    if (disposed) return false;
    const valid = resolveValidSource(next, categories);
    if (!valid) return false;
    if (equalSource(source, valid)) return true;
    const resume = playback !== "paused";
    ++generation;
    pendingPlay = undefined;
    pendingFade = null;
    silence();
    source = valid;
    configuredCategory = undefined;
    rememberedTrack = undefined;
    playback = "paused";
    error = "";
    persist();
    notify();
    if (resume) void play();
    return true;
  }

  function prepareEngine(selected) {
    if (selected.kind !== "catalog") {
      catalog?.stopNow();
      return noise;
    }
    noise.stopNow();
    const engine = getCatalog();
    const category = categories.find(item => item.id === selected.categoryId);
    if (!category) throw new Error("Category unavailable");
    if (configuredCategory !== category.id) {
      suppressCallbacks = true;
      try { engine.setTracks(category.tracks, {categoryId: category.id, recentIds: recentTrackIds(recent, category.id)}); }
      finally { suppressCallbacks = false; }
      configuredCategory = category.id;
    }
    return engine;
  }

  function settlePlaySuccess(request, engine) {
    if (pendingFade && pendingFade.generation === request) {
      const {seconds} = pendingFade;
      pendingFade = null;
      recordTrack();
      persist();
      engine.fadeOut({seconds});
      playback = "fading";
      notify();
      return true;
    }
    playback = "playing";
    recordTrack();
    channel?.claim();
    persist();
    notify();
    return true;
  }

  function stopStaleEngine(request, engine, selected) {
    const stillOwned = engineRequests.get(engine) === request;
    if (stillOwned && (disposed || !equalSource(source, selected) || playback === "paused")) {
      engine.stopNow();
    }
  }

  function play() {
    if (disposed) return Promise.resolve(false);
    if (playback === "playing") return Promise.resolve(true);
    if (playback === "loading" && pendingPlay) return pendingPlay;
    if (!source) source = categories.length ? {kind: "catalog", categoryId: categories[0].id} : {kind: "noise", noise: "brown"};
    const selected = {...source};
    const request = ++generation;
    pendingFade = null;
    error = "";
    playback = "loading";
    notify();
    let engine;
    const operation = (async () => {
      try {
        engine = prepareEngine(selected);
        engine.setLevel(volume);
        engineRequests.set(engine, request);
        const result = await engine.play(selected.kind === "noise" ? selected.noise : undefined);
        if (request !== generation || disposed) {
          stopStaleEngine(request, engine, selected);
          return false;
        }
        if (result === false || engine.status?.() === "paused") throw new Error("Playback blocked");
        return settlePlaySuccess(request, engine);
      } catch {
        if (request !== generation || disposed) return false;
        pendingFade = null;
        silence();
        playback = "paused";
        error = "Audio could not play. Try again or choose noise.";
        notify();
        return false;
      }
    })();
    pendingPlay = operation;
    void operation.finally(() => { if (pendingPlay === operation) pendingPlay = undefined; });
    return operation;
  }

  function pause({immediate = false} = {}) {
    ++generation;
    pendingPlay = undefined;
    pendingFade = null;
    if (immediate || playback === "loading") silence();
    else if (source?.kind === "catalog") catalog?.pause();
    else noise.pause();
    playback = "paused";
    notify();
  }

  function setVolume(value) {
    if (!Number.isFinite(value) || disposed) return false;
    volume = Math.round(Math.min(1, Math.max(0, value)) * 100) / 100;
    if (volume >= 0.05) lastAudible = volume;
    catalog?.setLevel(volume);
    noise.setLevel(volume);
    persist();
    notify();
    return true;
  }

  function toggleMute() { return setVolume(volume === 0 ? lastAudible : 0); }

  function applyCountdownFade(seconds) {
    if (playback === "playing") {
      const engine = source?.kind === "catalog" ? catalog : noise;
      engine?.fadeOut({seconds});
      playback = "fading";
      notify();
      return;
    }
    if (playback === "loading") {
      pendingFade = {generation, seconds};
    }
  }

  async function complete(effect = {}) {
    if (disposed) return false;
    if (effect.action === "pause") pause();
    else if (effect.action === "fade") applyCountdownFade(effect.seconds);
    if (effect.chime === true && volume > 0) {
      try { return await getCatalog().playSoftChime(); } catch { return false; }
    }
    return true;
  }

  const handlers = {play: () => { void play(); }, pause: () => pause(), stop: () => pause({immediate: true})};
  for (const [name, handler] of Object.entries(handlers)) {
    try { if (mediaSession) { mediaSession.setActionHandler(name, handler); installedActions.push(name); } } catch {}
  }

  return {
    load, read, selectSource, play, pause, setVolume, toggleMute, complete,
    toggle: () => playback === "paused" ? play() : (pause(), Promise.resolve(false)),
    async armChime() {
      if (disposed) return false;
      try { return await getCatalog().armChime(); } catch { return false; }
    },
    refreshAppearance: notify,
    dispose() {
      if (disposed) return;
      ++generation; ++loadGeneration; disposed = true; pendingFade = null;
      silence(); catalog?.dispose?.(); noise?.dispose?.(); channel?.close?.(); peripheralStatus?.dispose?.();
      playback = "paused";
      for (const name of installedActions) { try { mediaSession.setActionHandler(name, null); } catch {} }
      try { if (mediaSession) { mediaSession.playbackState = "none"; mediaSession.metadata = null; } } catch {}
    },
  };
}
