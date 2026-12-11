import {cp, mkdir, rm, writeFile} from "node:fs/promises";
import {join, resolve} from "node:path";
import {fileURLToPath} from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));

function parseOutDir(argv) {
  const idx = argv.indexOf("--out");
  return idx >= 0 && argv[idx + 1] ? resolve(process.cwd(), argv[idx + 1]) : join(root, "dist");
}

export function buildSupabaseConfigScript({url = "", anonKey = ""} = {}) {
  const cleanUrl = String(url ?? "").trim().replace(/\/+$/, "");
  const cleanKey = String(anonKey ?? "").trim();
  const payload = cleanUrl && cleanKey ? {url: cleanUrl, anonKey: cleanKey} : {};
  return `window.FOCUS_SUPABASE = Object.freeze(${JSON.stringify(payload)});\n`;
}

export async function buildStatic({
  outDir = join(root, "dist"),
  supabaseUrl = process.env.SUPABASE_URL ?? "",
  supabaseAnonKey = process.env.SUPABASE_ANON_KEY ?? "",
} = {}) {
  await rm(outDir, {recursive: true, force: true});
  await mkdir(outDir, {recursive: true});
  await cp(join(root, "src/public"), outDir, {
    recursive: true,
    filter: source => !source.endsWith("supabase-config.example.js"),
  });
  await cp(join(root, "src/shared"), join(outDir, "shared"), {recursive: true});
  await writeFile(join(outDir, "supabase-config.js"), buildSupabaseConfigScript({url: supabaseUrl, anonKey: supabaseAnonKey}));
  return outDir;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const outDir = parseOutDir(process.argv.slice(2));
  await buildStatic({outDir});
  console.log(`Focus-Web static site built at ${outDir}`);
}
