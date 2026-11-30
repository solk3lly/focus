import assert from "node:assert/strict";
import {once} from "node:events";
import {copyFile, cp, mkdir, mkdtemp, rm, stat, writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {test} from "node:test";
import {pathToFileURL} from "node:url";
import {makeServer} from "../server.mjs";

const installedUndertone = new URL("../../undertone/", import.meta.url);
const clientPath = new URL("../public/undertone-audio.mjs", import.meta.url);

async function hasUndertone(t) {
  try {
    await stat(new URL("server.mjs", installedUndertone));
    return true;
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    t.skip("Sibling Undertone project is absent.");
    return false;
  }
}

async function temporaryDirectory(t) {
  const directory = await mkdtemp(join(tmpdir(), "focusroom-undertone-"));
  t.after(() => rm(directory, {recursive: true, force: true}));
  return directory;
}

async function runFocusRoom(t, undertoneDir) {
  const server = makeServer({undertoneDir});
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise(resolve => server.close(resolve)));
  return `http://127.0.0.1:${server.address().port}`;
}

test("FocusRoom serves Undertone's catalog and only allowlisted audio on the same origin", async t => {
  if (!await hasUndertone(t)) return;
  const directory = await temporaryDirectory(t);
  await copyFile(new URL("server.mjs", installedUndertone), join(directory, "server.mjs"));
  await cp(new URL("public/", installedUndertone), join(directory, "public"), {recursive: true});
  const audioDir = join(directory, "audio");
  await mkdir(audioDir);
  await writeFile(join(audioDir, "sample.webm"), "0123456789");
  await writeFile(join(audioDir, "uncatalogued.webm"), "private");
  await writeFile(join(audioDir, "catalog.json"), JSON.stringify({
    version: 1,
    audioRoot: ".",
    defaultCategory: "study-beats",
    categories: [{id: "study-beats", label: "Study Beats", tracks: [
      {id: "fixture", title: "A mix", filePath: join(audioDir, "sample.webm"), loudnessLufs: -22},
    ]}],
  }));
  const origin = await runFocusRoom(t, directory);

  const catalog = await fetch(`${origin}/api/audio`);
  assert.equal(catalog.status, 200);
  const {defaultCategory, categories} = await catalog.json();
  assert.equal(defaultCategory, "study-beats");
  assert.equal(categories[0].label, "Study Beats");
  const [track] = categories[0].tracks;
  assert.equal(track.url, "/audio/fixture.webm");
  assert.equal(track.loudnessLufs, -22);
  assert.equal(Object.hasOwn(track, "filePath"), false);

  const range = await fetch(origin + track.url, {headers: {Range: "bytes=2-5"}});
  assert.equal(range.status, 206);
  assert.equal(range.headers.get("content-range"), "bytes 2-5/10");
  assert.equal(await range.text(), "2345");
  const uncatalogued = await fetch(`${origin}/audio/uncatalogued.webm`);
  assert.equal(uncatalogued.status, 404);

  const dependencies = await Promise.all(["background-audio", "player-state", "session-clock"].map(name =>
    fetch(`${origin}/undertone/${name}.mjs`, {method: "HEAD"})));
  for (const response of dependencies) {
    assert.equal(response.status, 200);
    assert.match(response.headers.get("content-type"), /javascript/);
  }
  assert.equal((await fetch(`${origin}/undertone/player.mjs`, {method: "HEAD"})).status, 404);

  await rm(join(audioDir, "catalog.json"));
  const emptyCatalog = await fetch(`${origin}/api/audio`);
  assert.deepEqual(await emptyCatalog.json(), {defaultCategory: null, categories: [], tracks: []});
});

test("FocusRoom progress and its homepage still work without a sibling Undertone project", async t => {
  const origin = await runFocusRoom(t, join(await temporaryDirectory(t), "missing"));
  assert.equal((await fetch(`${origin}/api/audio`)).status, 503);
  assert.equal((await fetch(`${origin}/audio/fixture.webm`, {method: "HEAD"})).status, 404);
  assert.equal((await fetch(`${origin}/undertone/background-audio.mjs`, {method: "HEAD"})).status, 404);
  const progress = await fetch(`${origin}/api/progress`);
  assert.equal(progress.status, 200);
  assert.deepEqual((await progress.json()).snapshot.subjects, []);
  const homepage = await fetch(origin);
  assert.equal(homepage.status, 200);
  assert.match(await homepage.text(), /FocusRoom/);

  const request = globalThis.fetch;
  t.mock.method(globalThis, "fetch", path => request(new URL(path, origin)));
  const {createUndertoneAudio} = await import(clientPath.href);
  const audio = createUndertoneAudio();
  await audio.load();
  assert.equal(audio.read().status, "unavailable");
  assert.ok(audio.read().error);
});

test("Undertone waits for an explicit play request and reports when playback is blocked", async t => {
  if (!await hasUndertone(t)) return;
  const directory = await temporaryDirectory(t);
  const client = join(directory, "undertone-audio.mjs");
  await copyFile(clientPath, client);
  await cp(new URL("public/", installedUndertone), join(directory, "undertone"), {recursive: true});

  const [blocked, allowed] = [Promise.withResolvers(), Promise.withResolvers()];
  const mediaRequests = [blocked, allowed];
  const tracksStarted = [];
  const gain = {setValueAtTime() {}, cancelScheduledValues() {}, linearRampToValueAtTime() {}, setTargetAtTime() {}};
  const connect = node => node;
  const fakeAudioContext = class {
    currentTime = 0;
    destination = {};
    createGain() { return {connect, gain}; }
    createMediaElementSource() { return {connect}; }
    async resume() { this.state = "running"; }
    async suspend() { this.state = "suspended"; }
  };
  const fakeAudio = class extends EventTarget {
    paused = true;
    readyState = 1;
    load() {}
    pause() { this.paused = true; }
    async play() {
      tracksStarted.push(this.src);
      await mediaRequests.shift().promise;
      this.paused = false;
    }
  };
  const browserGlobals = {Audio: fakeAudio, AudioContext: fakeAudioContext};
  const descriptors = Object.fromEntries(Object.keys(browserGlobals).map(key =>
    [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  for (const [key, value] of Object.entries(browserGlobals)) {
    Object.defineProperty(globalThis, key, {value, configurable: true});
  }
  t.after(() => {
    for (const [key, descriptor] of Object.entries(descriptors)) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
  });

  t.mock.method(globalThis, "fetch", async path => {
    assert.equal(path, "/api/audio");
    return Response.json({
      defaultCategory: "study-beats",
      categories: [
        {id: "study-beats", label: "Study Beats", tracks: [{id: "a", title: "Study", url: "/audio/a.webm"}]},
        {id: "deep-calm", label: "Deep Calm", tracks: [{id: "b", title: "Calm", url: "/audio/b.webm"}]},
      ],
      tracks: [],
    });
  });
  const {createUndertoneAudio} = await import(pathToFileURL(client).href);
  const audio = createUndertoneAudio({onChange() {}});
  assert.equal(audio.read().status, "idle");
  await audio.load();
  assert.equal(audio.read().status, "ready");
  assert.equal(audio.read().categoryId, "study-beats");
  audio.select("deep-calm");
  audio.setVolume(0.3);
  assert.equal(audio.read().volume, 0.3);
  assert.equal(audio.read().playback, "paused");
  assert.deepEqual(tracksStarted, []);

  const firstPlay = audio.toggle();
  assert.equal(audio.read().playback, "loading");
  blocked.reject(new DOMException("Blocked", "NotAllowedError"));
  await firstPlay;
  assert.equal(audio.read().playback, "paused");
  assert.ok(audio.read().error);

  const secondPlay = audio.toggle();
  allowed.resolve();
  await secondPlay;
  assert.equal(audio.read().playback, "playing");
  assert.equal(Boolean(audio.read().error), false);
  assert.deepEqual(tracksStarted, ["/audio/b.webm", "/audio/b.webm"]);

  await audio.load();
  assert.equal(audio.read().playback, "playing");
  audio.pause();
  assert.equal(audio.read().playback, "paused");
});
