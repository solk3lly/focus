import {readFile} from "node:fs/promises";
import {createServer} from "node:http";
import {join} from "node:path";
import {fileURLToPath, pathToFileURL} from "node:url";
import {createStore} from "./store.mjs";
import {applyOwner} from "./mutations.mjs";
import {InputError} from "./validation.mjs";
import {recognize} from "./proof.mjs";
import {createImporter} from "./importer.mjs";
import {send, json, payload, requestPath, hasToken} from "./http.mjs";
import {createConsent} from "./consent.mjs";

const publicPath = new URL("./public/", import.meta.url);
const defaultUndertoneDir = fileURLToPath(new URL("../undertone/", import.meta.url));
const undertoneModules = new Map(["background-audio", "player-state", "session-clock"].map(name =>
  [`/undertone/${name}.mjs`, `${name}.mjs`]));
const scripts = ["app", "audio", "data", "insights", "model", "planner-views", "preferences", "studio-views", "timer", "undertone-audio", "views"];
const staticFiles = new Map([
  ["/", ["index.html", "text/html; charset=utf-8"]],
  ["/style.css", ["style.css", "text/css; charset=utf-8"]],
  ["/calendar.css", ["calendar.css", "text/css; charset=utf-8"]],
  ["/icons.svg", ["icons.svg", "image/svg+xml"]],
  ...scripts.map(name => [`/${name}.mjs`, [`${name}.mjs`, "text/javascript; charset=utf-8"]]),
  ["/fonts/bricolage-grotesque.ttf", ["fonts/bricolage-grotesque.ttf", "font/ttf"]],
  ["/fonts/dm-sans.ttf", ["fonts/dm-sans.ttf", "font/ttf"]],
]);

function publicProgress(store, snapshot) {
  const {evidence, ...publicData} = snapshot;
  return {source: store.source, scope: store.scope, snapshot: publicData};
}

function requireOwner(request, store, token) {
  if (request.headers.origin !== `http://${request.headers.host}`) {
    throw new InputError("Open management tools from the local website.", 403);
  }
  if (store.source === "github" && !hasToken(request, token)) {
    throw new InputError("Enter your owner token to manage data.", 401);
  }
}

async function asset(response, path) {
  if (path === "/favicon.ico") return send(response, 204, "image/x-icon");
  const entry = staticFiles.get(path);
  if (!entry) return json(response, 404, {error: "Page not found."});
  const [file, type] = entry;
  return send(response, 200, type, await readFile(new URL(file, publicPath)));
}

function undertoneRoutes(directory) {
  let handler;
  return async (request, response, path) => {
    handler ??= import(pathToFileURL(join(directory, "server.mjs")).href)
      .then(({createUndertoneRequestHandler}) => createUndertoneRequestHandler({
        audioDir: join(directory, "audio"), catalogOnly: true,
      }))
      .catch(() => null);
    const serve = await handler;
    if (!serve) {
      if (path === "/api/audio") return json(response, 503, {error: "Undertone audio is unavailable."});
      return json(response, 404, {error: "Page not found."});
    }
    const file = undertoneModules.get(path);
    if (!file) return serve(request, response);
    try {
      const source = await readFile(join(directory, "public", file));
      return send(response, 200, "text/javascript; charset=utf-8", source);
    } catch (error) {
      if (error.code !== "ENOENT" && error.code !== "ENOTDIR") throw error;
      return json(response, 404, {error: "Page not found."});
    }
  };
}

function createHandler(store, ownerToken, importer, undertone) {
  const consent = createConsent(store);
  const read = async res => {
    const {snapshot} = await store.read();
    return json(res, 200, publicProgress(store, snapshot));
  };
  const ownerRoutes = {
    "/api/owner": res => json(res, 200, {status: "authorized"}),
    "/api/confirmation": async (res, body) => json(res, 200, await consent.issue(body)),
    "/api/changes": async (res, body) => {
      const approval = consent.consume(body.consent);
      const updated = await store.update(data => applyOwner(data, body, approval), "Update study tracker");
      return json(res, 200, {...publicProgress(store, updated.snapshot), result: updated.result});
    },
  };
  return async (req, res) => {
    const path = requestPath(req);
    if (req.method === "GET" || req.method === "HEAD") {
      if (path === "/api/audio" || path.startsWith("/audio/") || undertoneModules.has(path)) {
        return undertone(req, res, path);
      }
      return path === "/api/progress" ? read(res) : asset(res, path);
    }
    if (req.method === "POST" && path === "/api/import") return importer(req, res);
    if (req.method === "POST" && Object.hasOwn(ownerRoutes, path)) {
      requireOwner(req, store, ownerToken);
      return ownerRoutes[path](res, await payload(req));
    }
    res.setHeader("Allow", "GET, HEAD");
    return json(res, 405, {error: "Method not allowed."});
  };
}

export function makeServer({
  store = createStore(), ownerToken, importToken, ocr = recognize,
  undertoneDir = process.env.UNDERTONE_DIR || defaultUndertoneDir,
} = {}) {
  if (ownerToken && ownerToken === importToken) throw new Error("Owner token and import token must be different.");
  const handle = createHandler(store, ownerToken, createImporter(store, importToken, ocr), undertoneRoutes(undertoneDir));
  return createServer((request, response) => {
    handle(request, response).catch(error => {
      const message = error instanceof InputError ? error.message : "Could not load or save data. Please try again.";
      if (!response.headersSent) json(response, error.status ?? 502, {error: message});
    });
  });
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const repository = process.env.STUDY_GITHUB_REPO || process.env.UTBK_GITHUB_REPO;
  const token = process.env.STUDY_GITHUB_TOKEN || process.env.UTBK_GITHUB_TOKEN;
  const store = createStore({repository, token});
  const server = makeServer({store, ownerToken: process.env.STUDY_OWNER_TOKEN, importToken: process.env.STUDY_IMPORT_TOKEN});
  const port = Number(process.env.PORT || 4327);
  server.listen(port, "127.0.0.1", () => console.log(`FocusRoom is running at http://127.0.0.1:${server.address().port}`));
}
