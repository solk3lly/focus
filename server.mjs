import {readFile} from "node:fs/promises";
import {createServer} from "node:http";
import {join, resolve} from "node:path";
import {loadEnvFile} from "node:process";
import {fileURLToPath, pathToFileURL} from "node:url";
import {createStore} from "./src/server/store.mjs";
import {applyOwner} from "./src/server/mutations.mjs";
import {InputError} from "./src/server/validation.mjs";
import {createConsent} from "./src/server/consent.mjs";
import {send, json, payload, requestPath, hasToken, buildContentPolicy} from "./src/server/http.mjs";
import {buildSupabaseConfigScript} from "./scripts/build-static.mjs";

const root = fileURLToPath(new URL("./", import.meta.url));
const javascript = "text/javascript; charset=utf-8";

function staticFiles(publicDir) {
  const files = new Map();
  const base = publicDir ?? join(root, "src/public");
  function add(route, relative, type) {
    files.set(route, {file: join(base, relative), type});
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
  for (const name of ["model", "data", "practice-result"]) {
    const target = publicDir === undefined ? join(root, "src/shared", `${name}.mjs`) : join(base, "shared", `${name}.mjs`);
    files.set(`/shared/${name}.mjs`, {file: target, type: javascript});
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

async function asset(request, response, entry, policy) {
  try {
    const bytes = await readFile(entry.file);
    send(response, 200, entry.type, request.method === "HEAD" ? undefined : bytes, policy);
  } catch (error) {
    if (error.code !== "ENOENT" && error.code !== "ENOTDIR") throw error;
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
  const consent = createConsent(store);
  const cleanSbUrl = String(supabaseUrl ?? "").trim();
  const cleanSbKey = String(supabaseAnonKey ?? "").trim();
  const configScript = buildSupabaseConfigScript({url: cleanSbUrl, anonKey: cleanSbKey});
  const policy = buildContentPolicy(cleanSbUrl && cleanSbKey ? supabaseOrigin(cleanSbUrl) : "");
  const ownerRoutes = {
    "/api/owner": res => json(res, 200, {status: "authorized"}),
    "/api/confirmation": async (res, body) => json(res, 200, await consent.issue(body)),
    "/api/changes": async (res, body) => {
      const approval = consent.consume(body.consent);
      if (body.action === "subject-delete" && body.agreed !== true) {
        throw new InputError("Confirm the deletion checkbox before deleting this subject.", 409);
      }
      const updated = await store.update(data => applyOwner(data, body, approval), "Update study tracker");
      return json(res, 200, {...publicProgress(store, updated.snapshot), result: updated.result});
    },
  };

  async function handle(req, res) {
    const path = requestPath(req);
    if (req.method === "GET" || req.method === "HEAD") {
      if (path === "/supabase-config.js") {
        return send(res, 200, javascript, req.method === "HEAD" ? undefined : configScript, policy);
      }
      if (files.has(path)) return asset(req, res, files.get(path), policy);
      if (path === "/favicon.ico") return send(res, 204, "image/x-icon", undefined, policy);
      if (path === "/api/progress") {
        const {snapshot} = await store.read();
        return json(res, 200, publicProgress(store, snapshot));
      }
      return json(res, 404, {error: "Page not found."});
    }
    if (req.method === "POST" && path === "/api/import") {
      return json(res, 410, {error: "Image import has been retired. Use Add result in Focus-Web."});
    }
    if (req.method === "POST" && Object.hasOwn(ownerRoutes, path)) {
      requireOwner(req, store, ownerToken, importToken);
      return ownerRoutes[path](res, await payload(req));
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
  const store = createStore({repository, token, localPath});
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
