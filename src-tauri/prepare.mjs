// Build-time inputs only. Never copy the database, source library or server to the webview.
import {createHash} from "node:crypto";
import {cpSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync} from "node:fs";
import {join,basename} from "node:path";
import {officialRoadmaps} from "../src/catalog/official-roadmaps.mjs";
import approved from "../src/catalog/published.json" with {type:"json"};
import {releaseNotes} from "./ui/settings.mjs";
if (!Object.hasOwn(releaseNotes, process.env.CARGO_PKG_VERSION)) {
  throw Error("Add release notes for version " + process.env.CARGO_PKG_VERSION);
}
const read = file => readFileSync(file,"utf8");
const output = (name,data) => writeFileSync(join(process.env.OUT_DIR,name),JSON.stringify(data));
const folder = "../database/migrations";
const files = readdirSync(folder).filter(file => file.endsWith(".sql")).sort().map(file => join(folder,file));
output("migrations.json",["../ops/local/auth.sql",...files].map(file => {
  const sql = read(file);
  const body = sql.replace(/^((?:--[^\n]*\n|\s)*)begin;\s*([\s\S]*?)\s*commit;\s*$/i, "$1$2");
  if (/^(?:begin|commit|rollback);/im.test(body)) throw Error("Unexpected transaction in " + file);
  return {name:basename(file),checksum:createHash("sha256").update(sql).digest("hex"),body};
}));

const books = Object.create(null), pages = Object.create(null);
import {expandCatalogue} from "../src/catalog/expand.mjs";
const published = expandCatalogue([...officialRoadmaps,...approved]);
// A desktop checkout with no published books needs no private library index.
const {reviewedBook} = published.some(entry => entry.materialId)
  ? await import("../src/server/member-catalog.mjs") : {};
const entries = published.filter(entry => {
  if (!["subject","topic","roadmap","resource","book"].includes(entry.kind) ||
      (entry.url && !/^https?:\/\//.test(entry.url))) return false;
  if (!entry.materialId) return entry.kind !== "book";
  const book = reviewedBook(entry.materialId);
  if (!book) return false;
  books[entry.materialId] = book;
  for (const doc of book.documents) for (const page of doc.pages) {
    const path = "documents/"+page.file;
    const data = read("../src/catalog/library/"+path).replace(/\/study\/library\/(assets\/[a-f0-9]{64}\.(png|webp|jpg|svg))/g,(_,asset,ext) => {
      const type = {svg:"svg+xml",jpg:"jpeg"}[ext] || ext;
      return "data:image/"+type+";base64,"+readFileSync("../src/catalog/library/"+asset).toString("base64");
    });
    pages["/study/library/"+path] = JSON.parse(data);
  }
  return true;
});
output("catalog.json",{entries,books,pages});

rmSync("web",{force:true,recursive:true});
cpSync("../src/public","web",{recursive:true});
cpSync("../src/shared","web/shared",{recursive:true});
cpSync("ui","web",{recursive:true});
cpSync("web/odd-subject/favicon.svg","web/study/favicon.svg");
mkdirSync("web/focus");
await import("./notes-ui/build.mjs");
for (const [file,target] of [["notes/index.html","dot-dash/index.html"],["index.html","focus/index.html"],["odd-subject/index.html","index.html"],["auth.html","auth.html"]]) {
  const gate = target === "focus/index.html" || target === "index.html";
  const base = read("web/"+file).replace(/<script\b[^>]*><\/script>/g,"");
  const html = (gate ? base.replace("<html","<html data-auth-gate=\"pending\"") : base)
    .replace("</head>",'<link rel="stylesheet" href="/desktop.css"><link rel="stylesheet" href="/folder-progress.css"><script type="module" src="/desktop.mjs"></script></head>');
  writeFileSync("web/"+target,html);
}
cpSync("web/index.html","web/odd-subject/index.html");
