import assert from 'node:assert/strict';
import {mkdir, mkdtemp, rm, writeFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {createUndertoneServer, listAudioTracks, loadAudioCatalog, parsePort} from '../server.mjs';

async function withServer(options, fn) {
  const server = createUndertoneServer(options);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const {port} = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  try {
    await fn(baseUrl);
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
}

test('listAudioTracks returns supported audio files in deterministic order', async () => {
  const tmpDir = await mkdtemp(path.join(os.tmpdir(), 'undertone-audio-'));
  try {
    await writeFile(path.join(tmpDir, 'track-10.mp3'), 'dummy');
    await writeFile(path.join(tmpDir, 'track-2.ogg'), 'dummy');
    await writeFile(path.join(tmpDir, 'notes.txt'), 'ignore');
    await writeFile(path.join(tmpDir, 'manifest.json'), '{"tracks":[]}');

    const tracks = await listAudioTracks(tmpDir);
    assert.deepEqual(tracks, [
      {name: 'track-2.ogg', url: '/audio/track-2.ogg'},
      {name: 'track-10.mp3', url: '/audio/track-10.mp3'},
    ]);
  } finally {
    await rm(tmpDir, {recursive: true, force: true});
  }
});

test('server serves index.html, /api/audio, and HTTP Range requests for direct audio files', async () => {
  const tmpDir = await mkdtemp(path.join(os.tmpdir(), 'undertone-server-'));
  try {
    const payload = Buffer.from('0123456789abcdef', 'utf8');
    await writeFile(path.join(tmpDir, 'rain mix.mp3'), payload);

    await withServer({audioDir: tmpDir}, async (baseUrl) => {
      const htmlRes = await fetch(`${baseUrl}/`);
      assert.equal(htmlRes.status, 200);
      const html = await htmlRes.text();
      assert.match(html, /data-player/);
      assert.match(html, /data-clock-display/);
      assert.match(html, /data-category-list/);

      const apiRes = await fetch(`${baseUrl}/api/audio`);
      assert.equal(apiRes.status, 200);
      const data = await apiRes.json();
      assert.deepEqual(data, {
        defaultCategory: null,
        categories: [],
        tracks: [{name: 'rain mix.mp3', url: '/audio/rain%20mix.mp3'}],
      });

      const rangeRes = await fetch(`${baseUrl}/audio/rain%20mix.mp3`, {
        headers: {Range: 'bytes=4-9'},
      });
      assert.equal(rangeRes.status, 206);
      assert.equal(rangeRes.headers.get('content-range'), 'bytes 4-9/16');
      assert.equal(rangeRes.headers.get('accept-ranges'), 'bytes');
      assert.equal(await rangeRes.text(), '456789');

      const badRangeRes = await fetch(`${baseUrl}/audio/rain%20mix.mp3`, {
        headers: {Range: 'bytes=99-120'},
      });
      assert.equal(badRangeRes.status, 416);
    });
  } finally {
    await rm(tmpDir, {recursive: true, force: true});
  }
});

test('catalog.json serves categorized audio via strict allowlist and HTTP Range', async () => {
  const tmpDir = await mkdtemp(path.join(os.tmpdir(), 'undertone-catalog-'));
  const externalDir = await mkdtemp(path.join(os.tmpdir(), 'undertone-ext-'));
  try {
    const samplePath = path.join(externalDir, '01.webm');
    await writeFile(samplePath, Buffer.from('abcdefghijklmnop', 'utf8'));

    const catalogPath = path.join(tmpDir, 'catalog.json');
    await writeFile(
      catalogPath,
      JSON.stringify({
        version: 1,
        defaultCategory: 'lofi-study',
        categories: [
          {
            id: 'lofi-study',
            label: 'Lofi Study',
            tracks: [
              {
                id: 'abc123456789',
                title: '1 A.M Study Session',
                author: 'Lofi Girl',
                durationSeconds: 3660,
                filePath: samplePath,
                mimeType: 'audio/webm',
              },
              {
                id: 'missing000001',
                title: 'Missing file',
                filePath: path.join(externalDir, 'missing.webm'),
                mimeType: 'audio/webm',
              },
            ],
          },
        ],
      }),
    );

    await withServer({audioDir: tmpDir, catalogPath}, async (baseUrl) => {
      const apiRes = await fetch(`${baseUrl}/api/audio`);
      assert.equal(apiRes.status, 200);
      const data = await apiRes.json();
      assert.equal(data.defaultCategory, 'lofi-study');
      assert.equal(data.categories.length, 1);
      assert.equal(data.categories[0].tracks.length, 1);
      assert.equal(data.categories[0].tracks[0].url, '/audio/abc123456789.webm');
      assert.equal(data.categories[0].tracks[0].durationSeconds, 3660);
      assert.deepEqual(data.tracks, []);

      const rangeRes = await fetch(`${baseUrl}/audio/abc123456789.webm`, {
        headers: {Range: 'bytes=2-5'},
      });
      assert.equal(rangeRes.status, 206);
      assert.equal(rangeRes.headers.get('content-type'), 'audio/webm');
      assert.equal(rangeRes.headers.get('content-range'), 'bytes 2-5/16');
      assert.ok(rangeRes.headers.get('etag'));
      assert.equal(await rangeRes.text(), 'cdef');

      const matchingIfRange = await fetch(`${baseUrl}/audio/abc123456789.webm`, {
        headers: {Range: 'bytes=2-5', 'If-Range': rangeRes.headers.get('etag')},
      });
      assert.equal(matchingIfRange.status, 206);
      assert.equal(await matchingIfRange.text(), 'cdef');

      const staleIfRange = await fetch(`${baseUrl}/audio/abc123456789.webm`, {
        headers: {Range: 'bytes=2-5', 'If-Range': '"stale-etag"'},
      });
      assert.equal(staleIfRange.status, 200);
      assert.equal(await staleIfRange.text(), 'abcdefghijklmnop');

      const unknownRes = await fetch(`${baseUrl}/audio/missing000001.webm`);
      assert.equal(unknownRes.status, 404);
    });
  } finally {
    await rm(tmpDir, {recursive: true, force: true});
    await rm(externalDir, {recursive: true, force: true});
  }
});

test('catalog supports audioRoot relative paths, loudness metadata, traversal rejection, and cache invalidation', async () => {
  const tmpDir = await mkdtemp(path.join(os.tmpdir(), 'undertone-relcat-'));
  const externalDir = await mkdtemp(path.join(os.tmpdir(), 'undertone-root-'));
  try {
    await mkdir(path.join(externalDir, 'track1'), {recursive: true});
    await writeFile(path.join(externalDir, 'track1', '01.webm'), Buffer.from('0123456789', 'utf8'));
    await writeFile(path.join(tmpDir, 'escape.webm'), Buffer.from('secret', 'utf8'));

    const catalogPath = path.join(tmpDir, 'catalog.json');
    const writeCatalog = (tracks) => writeFile(
      catalogPath,
      JSON.stringify({
        version: 1,
        audioRoot: externalDir,
        defaultCategory: 'calm',
        categories: [{id: 'calm', label: 'Calm', tracks}],
      }),
    );

    await writeCatalog([
      {
        id: 'rel000000001',
        title: 'Relative Track',
        author: 'Artist',
        durationSeconds: 1800,
        loudnessLufs: -12.4,
        truePeakDb: 0.3,
        filePath: 'track1/01.webm',
        mimeType: 'audio/webm',
      },
      {
        id: 'escape000001',
        title: 'Traversal Attempt',
        filePath: path.relative(externalDir, path.join(tmpDir, 'escape.webm')),
        mimeType: 'audio/webm',
      },
    ]);

    const first = await loadAudioCatalog({audioDir: tmpDir, catalogPath});
    const second = await loadAudioCatalog({audioDir: tmpDir, catalogPath});
    assert.equal(first, second, 'unchanged catalog should return cached snapshot');
    assert.equal(first.payload.categories[0].tracks.length, 1);
    assert.equal(first.payload.categories[0].tracks[0].loudnessLufs, -12.4);
    assert.equal(first.payload.categories[0].tracks[0].truePeakDb, 0.3);
    assert.equal(first.allowlist.has('escape000001.webm'), false);

    await mkdir(path.join(externalDir, 'track2'), {recursive: true});
    await writeFile(path.join(externalDir, 'track2', '01.webm'), Buffer.from('abcdefghij', 'utf8'));
    await writeCatalog([
      {
        id: 'rel000000001',
        title: 'Relative Track',
        durationSeconds: 1800,
        filePath: 'track1/01.webm',
        mimeType: 'audio/webm',
      },
      {
        id: 'rel000000002',
        title: 'Added Track',
        durationSeconds: 1200,
        filePath: 'track2/01.webm',
        mimeType: 'audio/webm',
      },
    ]);

    const refreshed = await loadAudioCatalog({audioDir: tmpDir, catalogPath});
    assert.notEqual(refreshed, first);
    assert.equal(refreshed.payload.categories[0].tracks.length, 2);

    const relocatedDir = await mkdtemp(path.join(os.tmpdir(), 'undertone-reloc-'));
    try {
      await mkdir(path.join(relocatedDir, 'track1'), {recursive: true});
      await writeFile(path.join(relocatedDir, 'track1', '01.webm'), Buffer.from('relocated!', 'utf8'));
      const overridden = await loadAudioCatalog({audioDir: tmpDir, catalogPath, audioRoot: relocatedDir});
      assert.equal(overridden.payload.categories[0].tracks.length, 1);
      assert.equal(
        overridden.allowlist.get('rel000000001.webm')?.filePath,
        path.join(relocatedDir, 'track1', '01.webm'),
      );
    } finally {
      await rm(relocatedDir, {recursive: true, force: true});
    }
  } finally {
    await rm(tmpDir, {recursive: true, force: true});
    await rm(externalDir, {recursive: true, force: true});
  }
});

test('app is 100% offline-first with self-hosted WOFF2 fonts and zero external font links', async () => {
  const tmpDir = await mkdtemp(path.join(os.tmpdir(), 'undertone-fonts-'));
  try {
    await withServer({audioDir: tmpDir}, async (baseUrl) => {
      const htmlRes = await fetch(`${baseUrl}/`);
      assert.equal(htmlRes.status, 200);
      const html = await htmlRes.text();
      assert.doesNotMatch(html, /fonts\.googleapis\.com|fonts\.gstatic\.com/);

      for (const fontPath of [
        '/fonts/figtree-latin.woff2',
        '/fonts/figtree-latin-ext.woff2',
        '/fonts/instrument-sans-latin.woff2',
        '/fonts/instrument-sans-latin-ext.woff2',
      ]) {
        const res = await fetch(`${baseUrl}${fontPath}`);
        assert.equal(res.status, 200, `Expected 200 for ${fontPath}`);
        assert.equal(res.headers.get('content-type'), 'font/woff2');
        const bytes = Buffer.from(await res.arrayBuffer());
        assert.equal(bytes.subarray(0, 4).toString('ascii'), 'wOF2');
      }
    });
  } finally {
    await rm(tmpDir, {recursive: true, force: true});
  }
});

test('static files return ETag/Last-Modified and honor If-None-Match 304', async () => {
  const tmpDir = await mkdtemp(path.join(os.tmpdir(), 'undertone-etag-'));
  try {
    await withServer({audioDir: tmpDir}, async (baseUrl) => {
      const first = await fetch(`${baseUrl}/tokens.css`);
      assert.equal(first.status, 200);
      const etag = first.headers.get('etag');
      assert.ok(etag);
      assert.ok(first.headers.get('last-modified'));
      await first.text();

      const cached = await fetch(`${baseUrl}/tokens.css`, {
        headers: {'If-None-Match': etag},
      });
      assert.equal(cached.status, 304);
      assert.equal(await cached.text(), '');

      const weakCached = await fetch(`${baseUrl}/tokens.css`, {
        headers: {'If-None-Match': `W/${etag}`},
      });
      assert.equal(weakCached.status, 304);
      assert.equal(await weakCached.text(), '');
    });
  } finally {
    await rm(tmpDir, {recursive: true, force: true});
  }
});

test('catalog resolves relative audioRoot and does not cache empty allowlist before media appears', async () => {
  const tmpDir = await mkdtemp(path.join(os.tmpdir(), 'undertone-relroot-'));
  try {
    const mediaDir = path.join(tmpDir, 'media');
    const catalogPath = path.join(tmpDir, 'catalog.json');
    await writeFile(
      catalogPath,
      JSON.stringify({
        version: 1,
        audioRoot: './media',
        defaultCategory: 'calm',
        categories: [
          {
            id: 'calm',
            label: 'Calm',
            tracks: [{id: 'late001', title: 'Late', filePath: '01.webm', mimeType: 'audio/webm'}],
          },
        ],
      }),
    );

    const beforeMount = await loadAudioCatalog({audioDir: tmpDir, catalogPath});
    assert.equal(beforeMount.allowlist.size, 0);

    await mkdir(mediaDir, {recursive: true});
    await writeFile(path.join(mediaDir, '01.webm'), Buffer.from('mounted', 'utf8'));

    const afterMount = await loadAudioCatalog({audioDir: tmpDir, catalogPath});
    assert.equal(afterMount.allowlist.size, 1);
    assert.equal(afterMount.allowlist.get('late001.webm')?.filePath, path.join(mediaDir, '01.webm'));
  } finally {
    await rm(tmpDir, {recursive: true, force: true});
  }
});

test('aborted client stream cleans up cleanly without server errors', async () => {
  const tmpDir = await mkdtemp(path.join(os.tmpdir(), 'undertone-abort-'));
  try {
    await writeFile(path.join(tmpDir, 'big.webm'), Buffer.alloc(512 * 1024, 0x41));
    await withServer({audioDir: tmpDir}, async (baseUrl) => {
      const controller = new AbortController();
      const response = await fetch(`${baseUrl}/audio/big.webm`, {signal: controller.signal});
      assert.equal(response.status, 200);
      controller.abort();
      await response.body?.cancel().catch(() => {});

      const followUp = await fetch(`${baseUrl}/api/audio`);
      assert.equal(followUp.status, 200);
    });
  } finally {
    await rm(tmpDir, {recursive: true, force: true});
  }
});

test('parsePort validates port values and preserves 0 for ephemeral binding', () => {
  assert.equal(parsePort(undefined), 4330);
  assert.equal(parsePort('4330'), 4330);
  assert.equal(parsePort('0'), 0);
  assert.equal(parsePort('abc'), 4330);
  assert.equal(parsePort('-5'), 4330);
  assert.equal(parsePort('70000'), 4330);
});

test('production catalog.json resolves all 5 categories and 40 tracks on disk when local media exists', async (t) => {
  const {payload, allowlist} = await loadAudioCatalog();
  if (allowlist.size === 0) {
    t.skip('Local media directory referenced by catalog.json is not present on this machine');
    return;
  }
  const totalCategoryTracks = payload.categories.reduce((sum, category) => sum + category.tracks.length, 0);
  const allTracks = payload.categories.flatMap((category) => category.tracks);
  assert.equal(payload.defaultCategory, 'late-night');
  assert.equal(payload.categories.length, 5);
  assert.equal(totalCategoryTracks, 40);
  assert.equal(payload.tracks.length, 0);
  assert.equal(allowlist.size, 40);
  assert.ok(allTracks.every((track) => Number.isFinite(track.loudnessLufs) && Number.isFinite(track.truePeakDb)));
});

test('server blocks path traversal and non-audio files in /audio/', async () => {
  const tmpDir = await mkdtemp(path.join(os.tmpdir(), 'undertone-sec-'));
  try {
    await writeFile(path.join(tmpDir, 'secret.txt'), 'nope');
    await withServer({audioDir: tmpDir}, async (baseUrl) => {
      const encodedAudioTraversal = await fetch(`${baseUrl}/audio/..%2fserver.mjs`);
      assert.equal(encodedAudioTraversal.status, 403);

      const encodedStaticTraversal = await fetch(`${baseUrl}/..%2fserver.mjs`);
      assert.equal(encodedStaticTraversal.status, 403);

      const txt = await fetch(`${baseUrl}/audio/secret.txt`);
      assert.equal(txt.status, 404);
    });
  } finally {
    await rm(tmpDir, {recursive: true, force: true});
  }
});
