import {createReadStream} from "node:fs";
import {lstat, readdir, readFile, realpath, stat} from "node:fs/promises";
import path from "node:path";
import {pipeline} from "node:stream/promises";
import {fileURLToPath} from "node:url";

// src/server/audio-catalog.mjs -> repository root
const REPOSITORY_ROOT = fileURLToPath(new URL("../../", import.meta.url));
const DEFAULT_AUDIO_DIR = path.join(REPOSITORY_ROOT, "audio");
const SAFE_TRACK_ID = /^[A-Za-z0-9_-]+$/;
const SAFE_AUDIO_MIME = /^audio\/[A-Za-z0-9.+-]+$/;
const CLIENT_ABORT_CODES = new Set([
  "ERR_STREAM_PREMATURE_CLOSE",
  "ERR_STREAM_DESTROYED",
  "ECONNRESET",
  "EPIPE",
]);

const catalogCache = new Map();

export const AUDIO_MIME_TYPES = new Map([
  [".mp3", "audio/mpeg"],
  [".m4a", "audio/mp4"],
  [".ogg", "audio/ogg"],
  [".opus", "audio/ogg"],
  [".wav", "audio/wav"],
  [".flac", "audio/flac"],
  [".aac", "audio/aac"],
  [".webm", "audio/webm"],
]);

function emptyStrictCatalog() {
  return {
    allowlist: new Map(),
    catalogPresent: true,
    payload: {defaultCategory: null, categories: [], tracks: []},
  };
}

function emptyCatalog() {
  return {
    allowlist: new Map(),
    catalogPresent: false,
    payload: {defaultCategory: null, categories: [], tracks: []},
  };
}

/**
 * Explicit `audioRoot` values win. `undefined` falls back to `FOCUS_AUDIO_ROOT`,
 * then `UNDERTONE_AUDIO_ROOT`. An explicit `null` or empty string disables the
 * environment chain so callers (and tests) can force catalog-relative roots.
 */
function resolveRootOption(audioRoot) {
  if (audioRoot !== undefined) {
    return typeof audioRoot === "string" && audioRoot ? audioRoot : null;
  }
  return process.env.FOCUS_AUDIO_ROOT || process.env.UNDERTONE_AUDIO_ROOT || null;
}

function resolveContainedPath(baseDir, relativePath) {
  if (typeof relativePath !== "string" || !relativePath || relativePath.includes("\0")) return null;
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
    if (error && (error.code === "ENOENT" || error.code === "ENOTDIR")) return [];
    throw error;
  }

  return entries
    .filter(entry => entry.isFile())
    .map(entry => entry.name)
    .filter(name => AUDIO_MIME_TYPES.has(path.extname(name).toLowerCase()))
    .sort((a, b) => a.localeCompare(b, "en", {numeric: true, sensitivity: "base"}))
    .map(name => ({name, url: `/audio/${encodeURIComponent(name)}`}));
}

function resolveTrackFilePath(rawPath, audioRoot) {
  if (typeof rawPath !== "string" || !rawPath || rawPath.includes("\0")) return null;
  if (path.isAbsolute(rawPath)) return rawPath;
  if (typeof audioRoot !== "string" || !audioRoot || !path.isAbsolute(audioRoot)) return null;
  return resolveContainedPath(audioRoot, rawPath);
}

async function resolveCatalogTrack(rawTrack, audioRoot) {
  if (!rawTrack || typeof rawTrack !== "object") return null;
  const {id, title, author, durationSeconds, loudnessLufs, truePeakDb, filePath, mimeType} = rawTrack;
  if (typeof id !== "string" || !SAFE_TRACK_ID.test(id)) return null;

  const resolvedPath = resolveTrackFilePath(filePath, audioRoot);
  if (!resolvedPath) return null;

  const ext = path.extname(resolvedPath).toLowerCase();
  const resolvedMime = typeof mimeType === "string" && SAFE_AUDIO_MIME.test(mimeType)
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
    title: typeof title === "string" ? title : id,
    author: typeof author === "string" ? author : "",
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

async function readCatalog(catalogPath, rootOption) {
  let raw;
  try {
    raw = JSON.parse(await readFile(catalogPath, "utf8"));
  } catch {
    // An unreadable or malformed catalog still counts as present. It never
    // enables drop-in serving, because only an absent catalog may do that.
    return emptyStrictCatalog();
  }

  const effectiveRoot = rootOption
    ? path.resolve(rootOption)
    : (typeof raw?.audioRoot === "string" && raw.audioRoot
      ? path.resolve(path.dirname(catalogPath), raw.audioRoot)
      : null);

  const allowlist = new Map();
  const categories = [];
  const rawCategories = Array.isArray(raw?.categories) ? raw.categories : [];

  const resolvedCategories = await Promise.all(rawCategories.map(async rawCategory => {
    if (!rawCategory || typeof rawCategory.id !== "string" || typeof rawCategory.label !== "string") {
      return null;
    }
    const rawTracks = Array.isArray(rawCategory.tracks) ? rawCategory.tracks : [];
    const tracks = (
      await Promise.all(rawTracks.map(rawTrack => resolveCatalogTrack(rawTrack, effectiveRoot)))
    ).filter(Boolean);
    if (tracks.length === 0) return null;
    return {id: rawCategory.id, label: rawCategory.label, tracks};
  }));

  for (const category of resolvedCategories) {
    if (!category) continue;
    const tracks = [];
    for (const resolved of category.tracks) {
      allowlist.set(resolved.routeName, resolved.entry);
      tracks.push(resolved.clientTrack);
    }
    categories.push({id: category.id, label: category.label, tracks});
  }

  const defaultCategory = categories.some(category => category.id === raw?.defaultCategory)
    ? raw.defaultCategory
    : (categories[0]?.id ?? null);

  return {
    allowlist,
    catalogPresent: true,
    payload: {defaultCategory, categories, tracks: []},
  };
}

export async function loadAudioCatalog({
  audioDir = DEFAULT_AUDIO_DIR,
  catalogPath,
  audioRoot,
  catalogOnly = false,
} = {}) {
  const resolvedAudioDir = path.resolve(audioDir);
  const resolvedCatalogPath = path.resolve(catalogPath ?? path.join(resolvedAudioDir, "catalog.json"));
  const rootOption = resolveRootOption(audioRoot);
  const cacheKey = `${resolvedCatalogPath}\u0000${rootOption ?? ""}`;

  let catalogStat;
  try {
    catalogStat = await lstat(resolvedCatalogPath);
  } catch (error) {
    if (error?.code === "ENOENT") {
      catalogCache.delete(cacheKey);
      const result = emptyCatalog();
      if (!catalogOnly) result.payload.tracks = await listAudioTracks(resolvedAudioDir);
      return result;
    }
    // Unreadable catalog metadata stays strict. Never fall through to drop-in.
    catalogCache.delete(cacheKey);
    return emptyStrictCatalog();
  }

  if (catalogStat.isSymbolicLink()) {
    try {
      catalogStat = await stat(resolvedCatalogPath);
    } catch {
      catalogCache.delete(cacheKey);
      return emptyStrictCatalog();
    }
  }
  if (!catalogStat.isFile()) return emptyStrictCatalog();

  const cached = catalogCache.get(cacheKey);
  if (cached && cached.mtimeMs === catalogStat.mtimeMs && cached.size === catalogStat.size) {
    return cached.result;
  }

  const result = await readCatalog(resolvedCatalogPath, rootOption);
  if (result.allowlist.size > 0) {
    catalogCache.set(cacheKey, {mtimeMs: catalogStat.mtimeMs, size: catalogStat.size, result});
  } else {
    // A disconnected audio folder can return without changing the catalog.
    catalogCache.delete(cacheKey);
  }
  return result;
}

function parseByteRange(rangeHeader, fileSize) {
  if (!rangeHeader || !rangeHeader.startsWith("bytes=")) return null;
  const spec = rangeHeader.slice("bytes=".length).split(",")[0].trim();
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

  return {start, end: Math.min(end, fileSize - 1)};
}

function matchesIfNoneMatch(headerValue, etag) {
  if (!headerValue) return false;
  const normalized = etag.replace(/^W\//, "");
  return headerValue.split(",").some(candidate => {
    const trimmed = candidate.trim();
    return trimmed === "*" || trimmed.replace(/^W\//, "") === normalized;
  });
}

function matchesIfRange(headerValue, etag, lastModified) {
  if (!headerValue) return true;
  const trimmed = headerValue.trim();
  return trimmed === etag || trimmed === lastModified;
}

async function streamToResponse(stream, response) {
  try {
    await pipeline(stream, response);
  } catch (error) {
    if (error && CLIENT_ABORT_CODES.has(error.code)) return;
    throw error;
  }
}

async function sendFile(request, response, filePath, contentType, {allowRange = false} = {}) {
  let fileStat;
  try {
    fileStat = await stat(filePath);
  } catch (error) {
    if (error && (error.code === "ENOENT" || error.code === "ENOTDIR")) {
      writeText(response, 404, "Not found");
      return;
    }
    throw error;
  }

  if (!fileStat.isFile()) {
    writeText(response, 404, "Not found");
    return;
  }

  const size = fileStat.size;
  const etag = `"${size.toString(16)}-${Math.trunc(fileStat.mtimeMs).toString(16)}"`;
  const lastModified = fileStat.mtime.toUTCString();
  const headers = {
    "Content-Type": contentType,
    "Cache-Control": "no-cache",
    ETag: etag,
    "Last-Modified": lastModified,
  };

  if (!request.headers.range && matchesIfNoneMatch(request.headers["if-none-match"], etag)) {
    response.writeHead(304, {
      "Cache-Control": "no-cache",
      ETag: etag,
      "Last-Modified": lastModified,
    });
    response.end();
    return;
  }

  if (allowRange) {
    headers["Accept-Ranges"] = "bytes";
    const useRange = matchesIfRange(request.headers["if-range"], etag, lastModified);
    const range = useRange ? parseByteRange(request.headers.range, size) : null;
    if (range?.invalid) {
      response.writeHead(416, {...headers, "Content-Range": `bytes */${size}`});
      response.end();
      return;
    }

    if (range) {
      const chunkLength = range.end - range.start + 1;
      response.writeHead(206, {
        ...headers,
        "Content-Range": `bytes ${range.start}-${range.end}/${size}`,
        "Content-Length": String(chunkLength),
      });
      if (request.method === "HEAD") {
        response.end();
        return;
      }
      await streamToResponse(createReadStream(filePath, {start: range.start, end: range.end}), response);
      return;
    }
  }

  response.writeHead(200, {...headers, "Content-Length": String(size)});
  if (request.method === "HEAD") {
    response.end();
    return;
  }
  await streamToResponse(createReadStream(filePath), response);
}

function setSecurityHeaders(response) {
  response.setHeader("X-Content-Type-Options", "nosniff");
  response.setHeader("Referrer-Policy", "no-referrer");
}

function writeText(response, status, body) {
  response.writeHead(status, {"Content-Type": "text/plain; charset=utf-8"});
  response.end(body);
}

function invalidAudioSegment(segment) {
  return (
    !segment ||
    segment === "." ||
    segment === ".." ||
    segment.includes("/") ||
    segment.includes("\\") ||
    segment.includes("\0")
  );
}

async function resolveDropInTarget(audioDir, targetPath) {
  let rootReal;
  try {
    rootReal = await realpath(audioDir);
  } catch {
    return {status: 404};
  }

  let targetReal;
  try {
    targetReal = await realpath(targetPath);
  } catch (error) {
    return {status: error && error.code === "EACCES" ? 403 : 404};
  }

  if (targetReal !== rootReal && !targetReal.startsWith(`${rootReal}${path.sep}`)) {
    return {status: 403};
  }
  return {path: targetReal};
}

/**
 * Returns an async handler shaped for the unified Focus server:
 * `(request, response) => Promise<boolean>`. It writes only for `/api/audio`
 * and `/audio/*`; every other route returns `false` without touching the
 * response.
 */
export function createAudioRequestHandler({
  audioDir = DEFAULT_AUDIO_DIR,
  catalogPath,
  audioRoot,
  catalogOnly = false,
} = {}) {
  const resolvedAudioDir = path.resolve(audioDir);
  const resolvedCatalogPath = path.resolve(catalogPath ?? path.join(resolvedAudioDir, "catalog.json"));
  const getCatalog = () => loadAudioCatalog({
    audioDir: resolvedAudioDir,
    catalogPath: resolvedCatalogPath,
    audioRoot,
    catalogOnly,
  });

  return async function audioRequestHandler(request, response) {
    let url;
    try {
      url = new URL(request.url ?? "/", "http://127.0.0.1");
    } catch {
      return false;
    }

    const rawPath = url.pathname;
    const isCatalogRoute = rawPath === "/api/audio";
    const isTrackRoute = rawPath.startsWith("/audio/");
    if (!isCatalogRoute && !isTrackRoute) return false;

    setSecurityHeaders(response);

    if (request.method !== "GET" && request.method !== "HEAD") {
      response.writeHead(405, {"Content-Type": "text/plain; charset=utf-8", Allow: "GET, HEAD"});
      response.end("Method not allowed");
      return true;
    }

    try {
      if (isCatalogRoute) {
        const {payload} = await getCatalog();
        const body = JSON.stringify(payload);
        response.writeHead(200, {
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": "no-store",
          "Content-Length": String(Buffer.byteLength(body)),
        });
        response.end(request.method === "HEAD" ? undefined : body);
        return true;
      }

      const rawSegment = rawPath.slice("/audio/".length);
      let segment;
      try {
        segment = decodeURIComponent(rawSegment);
      } catch {
        writeText(response, 400, "Bad request");
        return true;
      }

      if (invalidAudioSegment(segment)) {
        writeText(response, 403, "Forbidden");
        return true;
      }

      const {allowlist, catalogPresent} = await getCatalog();
      const catalogEntry = allowlist.get(segment);
      if (catalogEntry) {
        await sendFile(request, response, catalogEntry.filePath, catalogEntry.mimeType, {allowRange: true});
        return true;
      }

      // A catalog exists, so S1-Strict forbids every uncatalogued file,
      // including direct requests that never fetched /api/audio first.
      if (catalogPresent || catalogOnly) {
        writeText(response, 404, "Not found");
        return true;
      }

      const target = resolveContainedPath(resolvedAudioDir, segment);
      const mime = AUDIO_MIME_TYPES.get(path.extname(segment).toLowerCase());
      if (!target) {
        writeText(response, 403, "Forbidden");
        return true;
      }
      if (!mime) {
        writeText(response, 404, "Not found");
        return true;
      }

      const dropIn = await resolveDropInTarget(resolvedAudioDir, target);
      if (!dropIn.path) {
        writeText(response, dropIn.status, dropIn.status === 403 ? "Forbidden" : "Not found");
        return true;
      }

      await sendFile(request, response, dropIn.path, mime, {allowRange: true});
      return true;
    } catch (error) {
      console.error("Focus audio request failed:", error?.code ?? "unknown error");
      if (!response.headersSent) {
        writeText(response, 500, "Internal server error");
      } else if (!response.destroyed) {
        response.destroy();
      }
      return true;
    }
  };
}
