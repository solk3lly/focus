import {createReadStream} from 'node:fs';
import {readdir, readFile, stat} from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import {pipeline} from 'node:stream/promises';
import {fileURLToPath, pathToFileURL} from 'node:url';

const ROOT_DIR = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_PUBLIC_DIR = path.join(ROOT_DIR, 'public');
const DEFAULT_AUDIO_DIR = path.join(ROOT_DIR, 'audio');
const SAFE_TRACK_ID = /^[A-Za-z0-9_-]+$/;
const SAFE_AUDIO_MIME = /^audio\/[A-Za-z0-9.+-]+$/;
const CLIENT_ABORT_CODES = new Set([
  'ERR_STREAM_PREMATURE_CLOSE',
  'ERR_STREAM_DESTROYED',
  'ECONNRESET',
  'EPIPE',
]);

const catalogCache = new Map();

export const AUDIO_MIME_TYPES = new Map([
  ['.mp3', 'audio/mpeg'],
  ['.m4a', 'audio/mp4'],
  ['.ogg', 'audio/ogg'],
  ['.opus', 'audio/ogg'],
  ['.wav', 'audio/wav'],
  ['.flac', 'audio/flac'],
  ['.aac', 'audio/aac'],
  ['.webm', 'audio/webm'],
]);

const STATIC_MIME_TYPES = new Map([
  ['.html', 'text/html; charset=utf-8'],
  ['.css', 'text/css; charset=utf-8'],
  ['.mjs', 'text/javascript; charset=utf-8'],
  ['.js', 'text/javascript; charset=utf-8'],
  ['.json', 'application/json; charset=utf-8'],
  ['.svg', 'image/svg+xml'],
  ['.ico', 'image/x-icon'],
  ['.txt', 'text/plain; charset=utf-8'],
  ['.woff2', 'font/woff2'],
]);

export function parsePort(value, fallback = 4330) {
  if (value === undefined || value === null || value === '') return fallback;
  const text = String(value).trim();
  if (!/^\d+$/.test(text)) return fallback;
  const port = Number.parseInt(text, 10);
  if (!Number.isSafeInteger(port) || port < 0 || port > 65535) return fallback;
  return port;
}

function setSecurityHeaders(res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
}

function resolveContainedPath(baseDir, relativePath) {
  if (relativePath.includes('\0')) return null;
  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(resolvedBase, `.${path.sep}${relativePath}`);
  if (resolvedTarget !== resolvedBase && !resolvedTarget.startsWith(`${resolvedBase}${path.sep}`)) {
    return null;
  }
  return resolvedTarget;
}

export async function listAudioTracks(audioDir = DEFAULT_AUDIO_DIR) {
  let entries;
  try {
    entries = await readdir(audioDir, {withFileTypes: true});
  } catch (error) {
    if (error && error.code === 'ENOENT') return [];
    throw error;
  }

  return entries
    .filter((entry) => entry.isFile())
    .map((entry) => entry.name)
    .filter((name) => AUDIO_MIME_TYPES.has(path.extname(name).toLowerCase()))
    .sort((a, b) => a.localeCompare(b, 'en', {numeric: true, sensitivity: 'base'}))
    .map((name) => ({
      name,
      url: `/audio/${encodeURIComponent(name)}`,
    }));
}

function resolveTrackFilePath(rawPath, audioRoot) {
  if (typeof rawPath !== 'string' || !rawPath || rawPath.includes('\0')) return null;
  if (path.isAbsolute(rawPath)) return rawPath;
  if (typeof audioRoot !== 'string' || !audioRoot || !path.isAbsolute(audioRoot)) return null;
  return resolveContainedPath(audioRoot, rawPath);
}

async function resolveCatalogTrack(rawTrack, audioRoot) {
  if (!rawTrack || typeof rawTrack !== 'object') return null;
  const {id, title, author, durationSeconds, loudnessLufs, truePeakDb, filePath, mimeType} = rawTrack;
  if (typeof id !== 'string' || !SAFE_TRACK_ID.test(id)) return null;

  const resolvedPath = resolveTrackFilePath(filePath, audioRoot);
  if (!resolvedPath) return null;

  const ext = path.extname(resolvedPath).toLowerCase();
  const resolvedMime = typeof mimeType === 'string' && SAFE_AUDIO_MIME.test(mimeType)
    ? mimeType
    : AUDIO_MIME_TYPES.get(ext);
  if (!resolvedMime || !ext) return null;

  try {
    const fileStat = await stat(resolvedPath);
    if (!fileStat.isFile()) return null;
  } catch {
    return null;
  }

  const routeName = `${id}${ext}`;
  const clientTrack = {
    id,
    title: typeof title === 'string' ? title : id,
    author: typeof author === 'string' ? author : '',
    durationSeconds: Number.isFinite(durationSeconds) ? durationSeconds : null,
    url: `/audio/${encodeURIComponent(routeName)}`,
  };
  if (Number.isFinite(loudnessLufs)) clientTrack.loudnessLufs = loudnessLufs;
  if (Number.isFinite(truePeakDb)) clientTrack.truePeakDb = truePeakDb;

  return {
    routeName,
    entry: {filePath: resolvedPath, mimeType: resolvedMime},
    clientTrack,
  };
}

export async function loadAudioCatalog({
  audioDir = DEFAULT_AUDIO_DIR,
  catalogPath = path.join(audioDir, 'catalog.json'),
  audioRoot = process.env.UNDERTONE_AUDIO_ROOT || null,
  catalogOnly = false,
} = {}) {
  const resolvedCatalogPath = path.resolve(catalogPath);
  const cacheKey = `${resolvedCatalogPath}::${audioRoot ?? ''}`;

  let catalogStat;
  try {
    catalogStat = await stat(resolvedCatalogPath);
  } catch (error) {
    if (error && error.code === 'ENOENT') {
      catalogCache.delete(cacheKey);
      const tracks = catalogOnly ? [] : await listAudioTracks(audioDir);
      return {
        allowlist: new Map(),
        payload: {defaultCategory: null, categories: [], tracks},
      };
    }
    throw error;
  }

  const cached = catalogCache.get(cacheKey);
  if (cached && cached.mtimeMs === catalogStat.mtimeMs && cached.size === catalogStat.size) {
    return cached.result;
  }

  const raw = JSON.parse(await readFile(resolvedCatalogPath, 'utf8'));
  const effectiveRoot = audioRoot
    ? path.resolve(audioRoot)
    : (typeof raw?.audioRoot === 'string' && raw.audioRoot
      ? path.resolve(path.dirname(resolvedCatalogPath), raw.audioRoot)
      : null);

  const allowlist = new Map();
  const categories = [];
  const rawCategories = Array.isArray(raw?.categories) ? raw.categories : [];

  const resolvedCategories = await Promise.all(
    rawCategories.map(async (rawCategory) => {
      if (!rawCategory || typeof rawCategory.id !== 'string' || typeof rawCategory.label !== 'string') {
        return null;
      }
      const rawTracks = Array.isArray(rawCategory.tracks) ? rawCategory.tracks : [];
      const resolvedTracks = (
        await Promise.all(rawTracks.map((rawTrack) => resolveCatalogTrack(rawTrack, effectiveRoot)))
      ).filter(Boolean);
      if (resolvedTracks.length === 0) return null;
      return {
        id: rawCategory.id,
        label: rawCategory.label,
        resolvedTracks,
      };
    }),
  );

  for (const category of resolvedCategories) {
    if (!category) continue;
    const tracks = [];
    for (const resolved of category.resolvedTracks) {
      allowlist.set(resolved.routeName, resolved.entry);
      tracks.push(resolved.clientTrack);
    }
    categories.push({id: category.id, label: category.label, tracks});
  }

  const validDefault = categories.some((category) => category.id === raw?.defaultCategory)
    ? raw.defaultCategory
    : (categories[0]?.id ?? null);

  const result = {
    allowlist,
    payload: {
      defaultCategory: validDefault,
      categories,
      tracks: [],
    },
  };

  if (allowlist.size > 0) {
    catalogCache.set(cacheKey, {
      mtimeMs: catalogStat.mtimeMs,
      size: catalogStat.size,
      result,
    });
  }

  return result;
}

function parseByteRange(rangeHeader, fileSize) {
  if (!rangeHeader || !rangeHeader.startsWith('bytes=')) return null;
  const spec = rangeHeader.slice('bytes='.length).split(',')[0].trim();
  const match = /^(\d*)-(\d*)$/.exec(spec);
  if (!match) return {invalid: true};

  const [, startText, endText] = match;
  if (!startText && !endText) return {invalid: true};

  let start;
  let end;
  if (!startText) {
    const suffixLength = Number.parseInt(endText, 10);
    if (!Number.isFinite(suffixLength) || suffixLength <= 0) return {invalid: true};
    start = Math.max(0, fileSize - suffixLength);
    end = fileSize - 1;
  } else {
    start = Number.parseInt(startText, 10);
    end = endText ? Number.parseInt(endText, 10) : fileSize - 1;
  }

  if (
    !Number.isFinite(start) ||
    !Number.isFinite(end) ||
    start < 0 ||
    start >= fileSize ||
    end < start
  ) {
    return {invalid: true};
  }

  return {
    start,
    end: Math.min(end, fileSize - 1),
  };
}

function matchesIfNoneMatch(headerValue, etag) {
  if (!headerValue) return false;
  const normalized = etag.replace(/^W\//, '');
  return headerValue.split(',').some((candidate) => {
    const trimmed = candidate.trim();
    return trimmed === '*' || trimmed.replace(/^W\//, '') === normalized;
  });
}

function matchesIfRange(headerValue, etag, lastModified) {
  if (!headerValue) return true;
  const trimmed = headerValue.trim();
  return trimmed === etag || trimmed === lastModified;
}

async function streamToResponse(stream, res) {
  try {
    await pipeline(stream, res);
  } catch (error) {
    if (error && CLIENT_ABORT_CODES.has(error.code)) return;
    throw error;
  }
}

async function sendFile(req, res, filePath, contentType, {allowRange = false, cacheControl = 'no-cache'} = {}) {
  let fileStat;
  try {
    fileStat = await stat(filePath);
  } catch (error) {
    if (error && (error.code === 'ENOENT' || error.code === 'ENOTDIR')) {
      res.writeHead(404, {'Content-Type': 'text/plain; charset=utf-8'});
      res.end('Not found');
      return;
    }
    throw error;
  }

  if (!fileStat.isFile()) {
    res.writeHead(404, {'Content-Type': 'text/plain; charset=utf-8'});
    res.end('Not found');
    return;
  }

  const size = fileStat.size;
  const etag = `"${size.toString(16)}-${Math.trunc(fileStat.mtimeMs).toString(16)}"`;
  const lastModified = fileStat.mtime.toUTCString();
  const headers = {
    'Content-Type': contentType,
    'Cache-Control': cacheControl,
    ETag: etag,
    'Last-Modified': lastModified,
  };

  if (!req.headers.range && matchesIfNoneMatch(req.headers['if-none-match'], etag)) {
    res.writeHead(304, {
      'Cache-Control': cacheControl,
      ETag: etag,
      'Last-Modified': lastModified,
    });
    res.end();
    return;
  }

  if (allowRange) {
    headers['Accept-Ranges'] = 'bytes';
    const useRange = matchesIfRange(req.headers['if-range'], etag, lastModified);
    const range = useRange ? parseByteRange(req.headers.range, size) : null;
    if (range?.invalid) {
      res.writeHead(416, {
        ...headers,
        'Content-Range': `bytes */${size}`,
      });
      res.end();
      return;
    }

    if (range) {
      const chunkLength = range.end - range.start + 1;
      res.writeHead(206, {
        ...headers,
        'Content-Range': `bytes ${range.start}-${range.end}/${size}`,
        'Content-Length': String(chunkLength),
      });
      if (req.method === 'HEAD') {
        res.end();
        return;
      }
      await streamToResponse(createReadStream(filePath, {start: range.start, end: range.end}), res);
      return;
    }
  }

  res.writeHead(200, {
    ...headers,
    'Content-Length': String(size),
  });
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  await streamToResponse(createReadStream(filePath), res);
}

export function createUndertoneRequestHandler({
  publicDir = DEFAULT_PUBLIC_DIR,
  audioDir = DEFAULT_AUDIO_DIR,
  catalogPath = path.join(audioDir, 'catalog.json'),
  audioRoot = process.env.UNDERTONE_AUDIO_ROOT || null,
  catalogOnly = false,
} = {}) {
  const getCatalog = () => loadAudioCatalog({audioDir, catalogPath, audioRoot, catalogOnly});
  return async (req, res) => {
    setSecurityHeaders(res);

    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, {'Content-Type': 'text/plain; charset=utf-8', Allow: 'GET, HEAD'});
      res.end('Method not allowed');
      return;
    }

    let pathname;
    try {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1');
      pathname = decodeURIComponent(url.pathname);
    } catch {
      res.writeHead(400, {'Content-Type': 'text/plain; charset=utf-8'});
      res.end('Bad request');
      return;
    }

    try {
      if (pathname === '/api/audio') {
        const {payload} = await getCatalog();
        const body = JSON.stringify(payload);
        res.writeHead(200, {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store',
          'Content-Length': String(Buffer.byteLength(body)),
        });
        res.end(req.method === 'HEAD' ? undefined : body);
        return;
      }

      if (pathname.startsWith('/audio/')) {
        const rawSegment = pathname.slice('/audio/'.length);
        if (
          !rawSegment ||
          rawSegment.includes('/') ||
          rawSegment.includes('\\') ||
          rawSegment === '.' ||
          rawSegment === '..'
        ) {
          res.writeHead(403, {'Content-Type': 'text/plain; charset=utf-8'});
          res.end('Forbidden');
          return;
        }

        const {allowlist} = await getCatalog();
        const catalogEntry = allowlist.get(rawSegment);
        if (catalogEntry) {
          await sendFile(req, res, catalogEntry.filePath, catalogEntry.mimeType, {
            allowRange: true,
          });
          return;
        }

        if (catalogOnly) {
          res.writeHead(404, {'Content-Type': 'text/plain; charset=utf-8'});
          res.end('Not found');
          return;
        }

        const audioPath = resolveContainedPath(audioDir, rawSegment);
        if (!audioPath) {
          res.writeHead(403, {'Content-Type': 'text/plain; charset=utf-8'});
          res.end('Forbidden');
          return;
        }

        if (rawSegment === 'manifest.json') {
          await sendFile(req, res, audioPath, 'application/json; charset=utf-8', {
            cacheControl: 'no-store',
          });
          return;
        }

        const mime = AUDIO_MIME_TYPES.get(path.extname(rawSegment).toLowerCase());
        if (!mime) {
          res.writeHead(404, {'Content-Type': 'text/plain; charset=utf-8'});
          res.end('Not found');
          return;
        }

        await sendFile(req, res, audioPath, mime, {allowRange: true});
        return;
      }

      const targetRel = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
      const staticPath = resolveContainedPath(publicDir, targetRel);
      if (!staticPath) {
        res.writeHead(403, {'Content-Type': 'text/plain; charset=utf-8'});
        res.end('Forbidden');
        return;
      }

      const ext = path.extname(staticPath).toLowerCase();
      const contentType = STATIC_MIME_TYPES.get(ext) ?? 'application/octet-stream';
      const cacheControl = ext === '.woff2' ? 'public, max-age=31536000, immutable' : 'no-cache';
      await sendFile(req, res, staticPath, contentType, {cacheControl});
    } catch (error) {
      console.error('Undertone server error:', error);
      if (!res.headersSent) {
        res.writeHead(500, {'Content-Type': 'text/plain; charset=utf-8'});
        res.end('Internal server error');
      } else if (!res.destroyed) {
        res.destroy();
      }
    }
  };
}

export function createUndertoneServer(options) {
  return http.createServer(createUndertoneRequestHandler(options));
}

const isEntrypoint =
  process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isEntrypoint) {
  const host = process.env.HOST || '127.0.0.1';
  const port = parsePort(process.env.PORT, 4330);
  const server = createUndertoneServer();
  server.listen(port, host, () => {
    const address = server.address();
    const boundPort = typeof address === 'object' && address ? address.port : port;
    console.log(`Undertone running at http://${host}:${boundPort}/`);
  });
}
