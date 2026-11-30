import {execFile} from "node:child_process";
import {createHash, randomInt} from "node:crypto";
import {subjectKey} from "./public/model.mjs";
import {InputError} from "./validation.mjs";
import {evidenceItem} from "./evidence-records.mjs";

const byteLimit = 8 * 1024 * 1024;
const alphabets = ["0123456789", "ABCDEFGHIJKLMNOPQRSTUVWXYZ", "abcdefghijklmnopqrstuvwxyz"];
const codePattern = /^(?=.*[A-Z])(?=.*[a-z])(?=.*[0-9])[A-Za-z0-9]{16}$/;

export function isUploadCode(value) {
  return typeof value === "string" && codePattern.test(value);
}

export function uploadCode() {
  const chars = alphabets.map(group => group[randomInt(group.length)]);
  const all = alphabets.join("");
  while (chars.length < 16) chars.push(all[randomInt(all.length)]);
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join("");
}

function supportedImage(bytes) {
  const png = bytes.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex"));
  const jpg = bytes.subarray(0, 3).equals(Buffer.from("ffd8ff", "hex"));
  const webp = bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP";
  return png || jpg || webp;
}

export function readProof(base64) {
  if (typeof base64 !== "string" || !/^[\w+/]+={0,2}$/.test(base64)) throw new InputError("Attach a PNG, JPEG, or WebP image.");
  const bytes = Buffer.from(base64, "base64");
  if (bytes.length > byteLimit) throw new InputError("Evidence image must be 8 MB or smaller.", 413);
  if (!supportedImage(bytes)) throw new InputError("Unsupported image format.");
  return {bytes, hash: createHash("sha256").update(bytes).digest("hex")};
}

export function recognize(bytes, language = process.env.STUDY_OCR_LANG || "ind+eng") {
  return new Promise((resolve, reject) => {
    const child = execFile("tesseract", ["stdin", "stdout", "-l", language, "--psm", "6"], {
      timeout: 16000, maxBuffer: 512000,
    }, (error, stdout) => {
      if (!error) resolve(stdout);
      else if (error.code === "ENOENT") reject(new InputError("Tesseract OCR is not installed on the import server.", 503));
      else reject(new InputError("OCR failed to read the evidence. Check the image clarity and Tesseract language data.", 422));
    });
    child.stdin.on("error", () => {});
    child.stdin.end(bytes);
  });
}

const labels = {
  correct: "(?:jawaban )?benar|correct|right",
  wrong: "(?:jawaban )?salah|incorrect|wrong",
  blank: "kosong|dilewati|tidak dijawab|unanswered|blank|skipped",
  total: "total soal|jumlah soal|total questions|jumlah tugas|total tugas",
  completed: "(?:soal|tugas|bab|modul|materi|latihan) selesai|selesai|tuntas|completed|attempted|soal dikerjakan|dikerjakan",
  score: "nilai|skor|score|poin|points?|akurasi|accuracy|persentase|progres|progress|capaian|hasil",
};

const monthNames = [
  "jan(?:uari|uary)?", "feb(?:ruari|ruary)?", "mar(?:et|ch)?", "apr(?:il)?",
  "mei|may", "jun(?:i|e)?", "jul(?:i|y)?", "agu(?:stus)?|agt|aug(?:ust)?",
  "sep(?:t(?:ember)?)?", "okt(?:ober)?|oct(?:ober)?", "nov(?:ember)?", "des(?:ember)?|dec(?:ember)?",
];

const decimal = "[0-9]+(?:[.,][0-9]+)?";
const amount = value => Number(value.replace(",", "."));

function labelFor(block, name) {
  const hasCounts = /(?:benar|correct|kosong|unanswered|salah|wrong|selesai|completed)\b/iu.test(block);
  return name === "total" && hasCounts ? `${labels[name]}|total` : labels[name];
}

function metricMatches(block, name) {
  const label = labelFor(block, name);
  const forward = new RegExp(
    `(?:^|[^\\p{L}\\p{N}])(?:${label})\\b[ \\t]*[:=–-]?[ \\t]*(?:\\n[ \\t]*)?(${decimal})(?:[ \\t]*(%)|[ \\t]*(?:/|dari|out of)[ \\t]*(${decimal}))?(?![0-9.,:/%])`,
    "giu",
  );
  const reverse = new RegExp(
    `(?:^|[^\\p{L}\\p{N}:/])(${decimal})(?:[ \\t]*(%)|[ \\t]*(?:/|dari|out of)[ \\t]*(${decimal}))?[ \\t]+(?:${label})\\b`,
    "giu",
  );
  const rows = [...block.matchAll(forward), ...block.matchAll(reverse)].map(([, numeric, percent, denominator]) => ({
    value: amount(numeric),
    scale: percent ? 100 : denominator ? amount(denominator) : null,
  }));
  if (name === "total") {
    const ratio = new RegExp(
      `(?:^|[^\\p{L}\\p{N}:/])${decimal}[ \\t]*(?:/|dari|out of)[ \\t]*(${decimal})[ \\t]+(?:soal|tugas|bab|modul|materi|selesai|benar|correct|completed)\\b`,
      "giu",
    );
    for (const [, denom] of block.matchAll(ratio)) rows.push({value: amount(denom), scale: null});
  }
  return rows;
}

function observedMetric(block, name, value, scale) {
  const matches = metricMatches(block, name);
  if (!matches.length) return false;
  return matches.some(row => row.value === value && (name !== "score" || row.scale === scale));
}

function observedDuration(block, seconds) {
  const matches = [...block.matchAll(/(?:durasi|waktu pengerjaan|elapsed|duration)\b\s*[:=]?\s*(\d{1,3}):(\d\d)(?::(\d\d))?/gi)];
  return matches.some(([, lead, middle, tail]) => (tail == null
    ? Number(lead) * 60 + Number(middle) === seconds
    : Number(lead) * 3600 + Number(middle) * 60 + Number(tail) === seconds));
}

function observedDate(ocr, isoDate) {
  if (!isoDate) return false;
  if (ocr.includes(isoDate)) return true;
  const [year, month, day] = isoDate.split("-").map(Number);
  const d = String(day).padStart(2, "0");
  const numeric = new RegExp(`(?:^|[^0-9])0?${day}[/.-]0?${month}[/.-]${year}(?:$|[^0-9])`);
  if (numeric.test(ocr)) return true;
  const monthRegex = monthNames[month - 1];
  const dmyText = new RegExp(`(?:^|[^0-9])(?:${d}|${day})\\s+(?:${monthRegex})\\.?\\s+${year}(?:$|[^0-9])`, "iu");
  const mdyText = new RegExp(`(?:${monthRegex})\\.?\\s+(?:${d}|${day})(?:st|nd|rd|th)?,?\\s+${year}(?:$|[^0-9])`, "iu");
  return dmyText.test(ocr) || mdyText.test(ocr);
}

function subjectBlock(lines, item, markers, singleSubject) {
  const key = subjectKey(item.subject);
  const line = markers.findIndex(matches => matches.includes(key));
  if (line === -1) throw new InputError(`Could not find subject "${item.subject}" in the evidence.`, 422);
  if (singleSubject) return lines.join("\n");
  const end = markers.findIndex((matches, index) => index > line && matches.some(other => other !== key));
  return lines.slice(line, end < 0 ? lines.length : end).join("\n");
}

function matchingSubjects(line, subjects) {
  const normalized = line.normalize("NFC").toLowerCase().replace(/\s+/gu, " ");
  return subjects.filter(key => {
    const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp(`(?:^|[^\\p{L}\\p{N}])${escaped}(?:$|[^\\p{L}\\p{N}])`, "u").test(normalized);
  });
}

function checkItem(block, item) {
  for (const name of Object.keys(labels)) {
    if (item[name] === null) continue;
    if (!observedMetric(block, name, item[name], item.scoreMax)) {
      throw new InputError(`Could not match "${name}" for ${item.subject} against the evidence.`, 422);
    }
  }
  if (item.durationSeconds !== null && !observedDuration(block, item.durationSeconds)) {
    throw new InputError("Could not match the recorded duration against the evidence.", 422);
  }
}

export function verifyProof(ocr, proposed) {
  const validCount = Array.isArray(proposed) && proposed.length >= 1 && proposed.length <= 20;
  if (!validCount) {
    throw new InputError("Include between 1 and 20 results observed in the image.");
  }
  const items = proposed.map(evidenceItem);
  const lines = ocr.split(/\r?\n/u);
  const keys = [...new Set(items.map(item => subjectKey(item.subject)))];
  const markers = lines.map(line => matchingSubjects(line, keys));
  const singleSubject = keys.length === 1;
  return items.map(item => {
    const block = subjectBlock(lines, item, markers, singleSubject);
    checkItem(block, item);
    const titlePattern = item.title.normalize("NFC").toLowerCase();
    const title = ocr.normalize("NFC").toLowerCase().includes(titlePattern) ? item.title : "Practice result";
    const date = item.date && observedDate(ocr, item.date) ? item.date : null;
    return {...item, title, date};
  });
}
