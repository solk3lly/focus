import {createHash} from "node:crypto";
import {readFile, stat} from "node:fs/promises";
import {createServer} from "node:http";
import {join, resolve} from "node:path";
import {loadEnvFile} from "node:process";
import {fileURLToPath, pathToFileURL} from "node:url";
import {promisify} from "node:util";
import {brotliCompress, gzip, brotliCompressSync, constants as zlibConstants, gzipSync} from "node:zlib";
import {createStore} from "./src/server/store.mjs";
import {applyOwner} from "./src/server/mutations.mjs";
import {InputError} from "./src/server/validation.mjs";
import {createConsent} from "./src/server/consent.mjs";
import {
  buildContentPolicy, etagMatches, hasToken, json, negotiateEncoding, payload, requestPath, send,
} from "./src/server/http.mjs";
import {buildSupabaseConfigScript} from "./scripts/build-static.mjs";

const root = fileURLToPath(new URL("./", import.meta.url));
const javascript = "text/javascript; charset=utf-8";
const jsonType = "application/json; charset=utf-8";
const COMPRESS_MIN_BYTES = 512;
const BROTLI_OPTIONS = {params: {[zlibConstants.BROTLI_PARAM_QUALITY]: 5}};

function isCompressibleType(type) {
  return type.startsWith("text/") || type.startsWith("image/svg") || type.startsWith("application/json");
}

function compressPair(raw, compressible) {
  if (!compressible || raw.length <= COMPRESS_MIN_BYTES) return {br: null, gz: null};
  return {br: brotliCompressSync(raw, BROTLI_OPTIONS), gz: gzipSync(raw, {level: 6})};
}

const compressProgress = {gzip: promisify(gzip), br: promisify(brotliCompress)};

async function progressPayload(request, entry) {
  const encoding = negotiateEncoding(request.headers["accept-encoding"]);
  if (!encoding || entry.raw.length <= COMPRESS_MIN_BYTES) return {body: entry.raw};
  entry.encoded[encoding] ??= compressProgress[encoding](entry.raw, encoding === "br" ? BROTLI_OPTIONS : {level: 6})
    .catch(error => { delete entry.encoded[encoding]; throw error; });
  return {body: await entry.encoded[encoding], encoding};
}

function selectPayload(request, entry) {
  const encoding = negotiateEncoding(request.headers["accept-encoding"]);
  if (encoding === "br" && entry.br) return {body: entry.br, encoding: "br"};
  if (encoding === "gzip" && entry.gz) return {body: entry.gz, encoding: "gzip"};
  return {body: entry.raw, encoding: null};
}

function staticFiles(publicDir) {
  const files = new Map();
  const base = publicDir ?? join(root, "src/public");
  function add(route, relative, type) {
    files.set(route, {file: join(base, relative), type, compressible: isCompressibleType(type)});
  }
  add("/", "index.html", "text/html; charset=utf-8");
  for (const file of ["tokens.css", "focus.css"]) {
    add(`/styles/${file}`, `styles/${file}`, "text/css; charset=utf-8");
  }
  add("/app.mjs", "app.mjs", javascript);
  const groups = {
    core: [
      "preferences", "timer", "timer-session", "timer-favicon", "app-forms", "shortcuts",
      "storage", "insights", "supabase-client", "data-client",
    ],
    views: ["views", "planner-views", "insights-views", "dom-patch", "app-handlers", "radio-group", "tooltips"],
  };
  for (const [group, names] of Object.entries(groups)) {
    for (const name of names) {
      add(`/${group}/${name}.mjs`, `${group}/${name}.mjs`, javascript);
    }
  }
  for (const name of ["model", "data", "practice-result", "commands"]) {
    const target = publicDir === undefined ? join(root, "src/shared", `${name}.mjs`) : join(base, "shared", `${name}.mjs`);
    files.set(`/shared/${name}.mjs`, {file: target, type: javascript, compressible: true});
  }
  add("/theme-boot.js", "theme-boot.js", javascript);
  add("/icons.svg", "icons.svg", "image/svg+xml");
  add("/icons-LICENSE.txt", "icons-LICENSE.txt", "text/plain; charset=utf-8");
  add("/favicon.svg", "favicon.svg", "image/svg+xml");
  for (const family of ["figtree", "instrument-sans"]) {
    for (const subset of ["latin", "latin-ext"]) {
      add(`/fonts/${family}-${subset}.woff2`, `fonts/${family}-${subset}.woff2`, "font/woff2");
    }
    add(`/fonts/${family}-OFL.txt`, `fonts/${family}-OFL.txt`, "text/plain; charset=utf-8");
  }
  return files;
}

async function loadAsset(cache, entry) {
  const info = await stat(entry.file);
  const cached = cache.get(entry.file);
  if (cached && cached.mtimeMs === info.mtimeMs && cached.size === info.size) return cached;
  const raw = await readFile(entry.file);
  const etag = `"${createHash("sha256").update(raw).digest("base64url").slice(0, 16)}"`;
  const {br, gz} = compressPair(raw, entry.compressible);
  const next = {mtimeMs: info.mtimeMs, size: info.size, etag, raw, br, gz};
  cache.set(entry.file, next);
  return next;
}

async function asset(request, response, entry, policy, cache) {
  try {
    const item = await loadAsset(cache, entry);
    const varyHeader = entry.compressible ? {Vary: "Accept-Encoding"} : {};
    if (etagMatches(request.headers["if-none-match"], item.etag)) {
      return send(response, 304, null, undefined, policy, {
        "Cache-Control": "no-cache", ETag: item.etag, ...varyHeader,
      });
    }
    const {body, encoding} = selectPayload(request, item);
    send(response, 200, entry.type, request.method === "HEAD" ? undefined : body, policy, {
      "Cache-Control": "no-cache",
      ETag: item.etag,
      "Content-Length": String(body.length),
      ...(encoding ? {"Content-Encoding": encoding} : {}),
      ...varyHeader,
    });
  } catch (error) {
    if (error.code !== "ENOENT" && error.code !== "ENOTDIR") throw error;
    cache.delete(entry.file);
    json(response, 404, {error: "Page not found."});
  }
}

function publicProgress(store, snapshot) {
  const {evidence, ...publicData} = snapshot;
  return {source: store.source, scope: store.scope, snapshot: publicData};
}

function requireOwner(request, store, ownerToken, importToken) {
  if (request.headers.origin !== `http://${request.headers.host}`) {
    throw new InputError("Open management tools from the local website.", 403);
  }
  if (hasToken(request, importToken)) {
    throw new InputError("Import authorization cannot manage subjects.", 403);
  }
  if (store.source === "github" && !hasToken(request, ownerToken)) {
    throw new InputError("Enter your owner token to manage data.", 401);
  }
}

function supabaseOrigin(url) {
  try {
    const parsed = new URL(String(url ?? "").trim());
    return ["http:", "https:"].includes(parsed.protocol) ? parsed.origin : "";
  } catch {
    return "";
  }
}

export function makeServer({
  store = createStore(), ownerToken, importToken, publicDir,
  supabaseUrl = "", supabaseAnonKey = "",
} = {}) {
  if (ownerToken && ownerToken === importToken) throw new Error("Owner token and import token must be different.");
  const files = staticFiles(publicDir);
  const assetCache = new Map();
  let progressCache = null;
  const consent = createConsent(store);
  const cleanSbUrl = String(supabaseUrl ?? "").trim();
  const cleanSbKey = String(supabaseAnonKey ?? "").trim();
  const configScript = buildSupabaseConfigScript({url: cleanSbUrl, anonKey: cleanSbKey});
  const policy = buildContentPolicy(cleanSbUrl && cleanSbKey ? supabaseOrigin(cleanSbUrl) : "");
  const ownerRoutes = {
    "/api/owner": res => json(res, 200, {status: "authorized"}),
    "/api/confirmation": async (res, body) => json(res, 200, await consent.issue(body)),
    "/api/changes": async (res, body, req) => {
      const approval = consent.consume(body.consent);
      if (body.action === "subject-delete" && body.agreed !== true) {
        throw new InputError("Confirm the deletion checkbox before deleting this subject.", 409);
      }
      const updated = store.apply ? await store.apply(body, approval) : await store.update(data => applyOwner(data, body, approval), "Update study tracker");
      progressCache = null;
      return json(res, 200, {...publicProgress(store, store.project?.(updated.snapshot, req.headers) ?? updated.snapshot), result: updated.result});
    },
  };

  async function sendProgress(req, res) {
    const loaded = await (store.readSnapshot ? store.readSnapshot() : store.read());
    const {version} = loaded;
    const snapshot = store.project?.(loaded.snapshot, req.headers) ?? loaded.snapshot;
    let entry = version !== undefined && progressCache?.version === version && progressCache?.snapshot === snapshot
      ? progressCache
      : null;
    if (!entry) {
      const raw = Buffer.from(JSON.stringify(publicProgress(store, snapshot)));
      entry = {version, snapshot, raw, encoded: {}};
      if (version !== undefined) progressCache = entry;
    }
    const {body, encoding} = await progressPayload(req, entry);
    return send(res, 200, jsonType, req.method === "HEAD" ? undefined : body, policy, {
      "Content-Length": String(body.length),
      Vary: store.project ? "Accept-Encoding, X-Focus-View, X-Focus-Day" : "Accept-Encoding",
      ...(encoding ? {"Content-Encoding": encoding} : {}),
    });
  }

  async function handle(req, res) {
    const path = requestPath(req);
    if (req.method === "GET" || req.method === "HEAD") {
      if (path === "/supabase-config.js") {
        return send(res, 200, javascript, req.method === "HEAD" ? undefined : configScript, policy);
      }
      if (files.has(path)) return asset(req, res, files.get(path), policy, assetCache);
      if (path === "/favicon.ico") return send(res, 204, "image/x-icon", undefined, policy);
      if (path === "/api/progress") return sendProgress(req, res);
      return json(res, 404, {error: "Page not found."});
    }
    if (req.method === "POST" && path === "/api/import") {
      return json(res, 410, {error: "Image import has been retired. Use Add result in Focus-Web."});
    }
    if (req.method === "POST" && Object.hasOwn(ownerRoutes, path)) {
      requireOwner(req, store, ownerToken, importToken);
      return ownerRoutes[path](res, await payload(req), req);
    }
    res.setHeader("Allow", "GET, HEAD");
    return json(res, 405, {error: "Method not allowed."});
  }

  return createServer((request, response) => {
    handle(request, response).catch(error => {
      const message = error instanceof InputError ? error.message : "Could not load or save data. Please try again.";
      if (!response.headersSent) json(response, error.status ?? 502, {error: message});
      else response.destroy();
    });
  });
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  try { loadEnvFile(process.env.STUDY_ENV_FILE || join(root, ".env")); }
  catch (error) { if (error.code !== "ENOENT") throw error; }
  const repository = process.env.STUDY_GITHUB_REPO;
  const token = process.env.STUDY_GITHUB_TOKEN;
  const localPath = process.env.STUDY_LOCAL_PATH ? resolve(root, process.env.STUDY_LOCAL_PATH) : undefined;
  const store = createStore({repository, token, localPath, sqlitePath: process.env.STUDY_SQLITE_PATH});
  const server = makeServer({
    store,
    ownerToken: process.env.STUDY_OWNER_TOKEN,
    importToken: process.env.STUDY_IMPORT_TOKEN,
    supabaseUrl: process.env.SUPABASE_URL ?? "",
    supabaseAnonKey: process.env.SUPABASE_ANON_KEY ?? "",
  });
  const portValue = process.env.PORT || "4327";
  const port = Number(portValue);
  if (!/^\d+$/.test(portValue) || !Number.isInteger(port) || port > 65535) {
    throw new Error("PORT must be a whole number between 0 and 65535.");
  }
  server.listen(port, "127.0.0.1", () => console.log(`Focus is running at http://127.0.0.1:${server.address().port}`));
}
