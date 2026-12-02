import {execFile} from "node:child_process";
import {createHash, randomInt} from "node:crypto";
import {subjectKey} from "../shared/model.mjs";
import {subtests} from "../shared/data.mjs";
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

const upscaleScript = [
  "import io, sys",
  "from PIL import Image",
  "raw = sys.stdin.buffer.read()",
  "im = Image.open(io.BytesIO(raw))",
  "w, h = im.size",
  "if max(w, h) <= 1600:",
  "    im = im.resize((w * 2, h * 2), Image.Resampling.LANCZOS)",
  "    out = io.BytesIO()",
  "    im.save(out, format='PNG')",
  "    sys.stdout.buffer.write(out.getvalue())",
  "else:",
  "    sys.stdout.buffer.write(raw)",
].join("\n");

function prepareForOcr(bytes) {
  return new Promise(resolve => {
    const child = execFile("python3", ["-c", upscaleScript], {
      timeout: 5000, maxBuffer: 16 * 1024 * 1024, encoding: "buffer",
    }, (error, stdout) => {
      resolve(!error && Buffer.isBuffer(stdout) && stdout.length ? stdout : bytes);
    });
    child.stdin.on("error", () => {});
    child.stdin.end(bytes);
  });
}

export async function recognize(bytes, language = process.env.STUDY_OCR_LANG || "ind+eng") {
  const prepared = await prepareForOcr(bytes);
  return new Promise((resolve, reject) => {
    const child = execFile("tesseract", ["stdin", "stdout", "-l", language, "--psm", "3"], {
      timeout: 16000, maxBuffer: 512000,
    }, (error, stdout) => {
      if (!error) resolve(stdout);
      else if (error.code === "ENOENT") reject(new InputError("Tesseract OCR is not installed on the import server.", 503));
      else reject(new InputError("OCR failed to read the evidence. Check the image clarity and Tesseract language data.", 422));
    });
    child.stdin.on("error", () => {});
    child.stdin.end(prepared);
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

function assessmentSpans(line) {
  const reward = /\b(?:xp|exp|badges?|streaks?|level|lencana)\b|\brating\s+drill\b/iu;
  if (!reward.test(line)) return [line];
  const spans = line.split(/[;|·•]/u).filter(span => span.trim());
  const xpUnit = /^\s*(?:xp|exp)\s*$/iu;
  // A detached XP suffix qualifies its preceding span. Other reward text without
  // a value can make the entire line's assessment and reward ownership unclear.
  if (spans.some((span, index) => reward.test(span) && !/\d/u.test(span) && (index === 0 || !xpUnit.test(span)))) return [];
  const rewardProgress = /\b(?:badges?|streaks?|level|lencana)\b/iu.test(line);
  return spans.filter((span, index) => !reward.test(span) && !xpUnit.test(spans[index + 1] ?? "") &&
    !(rewardProgress && /^\s*(?:progress|progres|capaian|persentase)\b/iu.test(span)));
}

const emptyValue = value => /^(?:[-–—]+|n\/?a)?$/iu.test(value.trim());
const metricDelimiter = /^(?:[:=]|[-–](?=[ \t]*\d))[ \t]*/u;

function fieldLabels(line, block) {
  const found = [];
  for (const field of Object.keys(labels)) {
    const pattern = new RegExp(`(?<![\\p{L}\\p{N}])(?:${labelFor(block, field)})(?![\\p{L}\\p{N}])`, "giu");
    for (const match of line.matchAll(pattern)) found.push({field, start: match.index, end: match.index + match[0].length});
  }
  found.sort((a, b) => a.start - b.start || b.end - a.end);
  return found.filter((entry, index) => {
    if (found.slice(0, index).some(prior => prior.start <= entry.start && prior.end > entry.start)) return false;
    const unit = /^(?:points?|poin)$/iu.test(line.slice(entry.start, entry.end));
    return !(unit && !/^\s*[:=]/u.test(line.slice(entry.end)) &&
      found.slice(0, index).some(prior => prior.field !== "score") && /\d\s*$/u.test(line.slice(0, entry.start)));
  });
}

function metricValue(raw, field) {
  const value = raw.trim().replace(metricDelimiter, "").trim();
  if (emptyValue(value)) return {value: null, scale: null, state: "absent"};
  const pattern = new RegExp(`^(${decimal})(?:[ \t]*(%)|[ \t]*(?:/|dari|out of)[ \t]*(${decimal}))?(.*)$`, "iu");
  const match = value.match(pattern);
  if (match) {
    const [, numeric, percent, denominator, remainder] = match;
    const units = field === "score" ? /^(?:points?|poin|marks?)?$/iu : /^(?:answers?|questions?|soal|items?|tugas|bab|modul|materi)?$/iu;
    const tail = remainder.trim().replace(/^[,;|·•]+|[,;|·•]+$/gu, "").trim();
    if ((!percent || field === "score") && units.test(tail)) {
      return {value: amount(numeric), scale: percent ? 100 : denominator ? amount(denominator) : null, state: "observed"};
    }
  }
  return {value: null, scale: null, state: "ambiguous"};
}

function metricObservations(block) {
  const lines = block.split(/\r?\n/u);
  const spansByRow = lines.map(assessmentSpans);
  const assessment = spansByRow.flat().join("\n");
  const observations = [];
  const observe = (line, row) => {
    const fields = fieldLabels(line, assessment);
    let previousForward = false;
    fields.forEach((entry, index) => {
      const before = previousForward ? "" : line.slice(fields[index - 1]?.end ?? 0, entry.start).trim();
      const after = line.slice(entry.end, fields[index + 1]?.start ?? line.length).trim();
      const reverse = !metricDelimiter.test(after) && /^[\d?.–—-]/u.test(before);
      let raw = reverse ? before : after;
      if (line === lines[row] && !reverse && !raw.replace(/^[:=][ \t]*/u, "").trim() && index === fields.length - 1) {
        const next = spansByRow[row + 1]?.[0];
        if (next === lines[row + 1] && next && !fieldLabels(next, assessment).length) raw = next;
      }
      const parsed = metricValue(raw, entry.field);
      observations.push({field: entry.field, row, ...parsed});
      if (entry.field !== "score" && parsed.value !== null && parsed.scale !== null) {
        observations.push({field: "total", row, value: parsed.scale, scale: null, state: "observed"});
      }
      previousForward = !reverse;
    });
    // Printed volume ratios without an attempted/correct label still show a total.
    const volume = line.match(new RegExp(`^\\s*${decimal}\\s*(?:/|dari|out of)\\s*(${decimal})\\s+(?:soal|tugas|bab|modul|materi)\\s*$`, "iu"));
    if (volume) observations.push({field: "total", row, value: amount(volume[1]), scale: null, state: "observed"});
  };
  spansByRow.forEach((spans, row) => spans.forEach(span => observe(span, row)));
  return observations;
}

function metricMatches(block, name) {
  return metricObservations(block).filter(row => row.field === name && row.state === "observed");
}

function classifyMetric(block, name, value, scale) {
  const observations = metricObservations(block).filter(row => row.field === name);
  const matches = observations.filter(row => row.state === "observed");
  if (matches.some(row => row.value === value && (name !== "score" || row.scale === scale))) return "observed";
  if (matches.length) return "conflicting";
  return observations.some(row => row.state === "ambiguous") ? "ambiguous" : "absent";
}

function durationValue(value, allowClock = true) {
  const clock = allowClock && value.trim().match(/^(\d{1,3}):([0-5]\d)(?::([0-5]\d))?$/u);
  if (clock) return clock[3] == null
    ? Number(clock[1]) * 60 + Number(clock[2])
    : Number(clock[1]) * 3600 + Number(clock[2]) * 60 + Number(clock[3]);
  const units = value.trim().match(/^(?:(\d+)\s*(?:jam|hours?|hrs?)\s*)?(?:(\d+)\s*(?:mnt|menit|minutes?|mins?)\s*)?(?:(\d+)\s*(?:dtk|detik|seconds?|secs?)\s*)?$/iu);
  if (!units || units.slice(1).every(value => value == null)) return null;
  return Number(units[1] ?? 0) * 3600 + Number(units[2] ?? 0) * 60 + Number(units[3] ?? 0);
}

function durationState(observations, seconds) {
  const parsed = new Set(observations.map(({value, allowClock}) => durationValue(value, allowClock)).filter(value => value !== null));
  if (parsed.size) return parsed.size === 1 && parsed.has(seconds) ? "observed" : "conflicting";
  return observations.some(({value}) => !emptyValue(value)) ? "ambiguous" : "absent";
}

function classifyDuration(block, seconds, summary) {
  const lines = block.split(/\r?\n/u);
  const labeled = [];
  lines.forEach((line, index) => {
    const match = line.match(/^[ \t]*(?:durasi|waktu pengerjaan|elapsed(?: time)?|duration)\b[ \t]*[:=]?[ \t]*(.*)$/iu);
    if (!match) return;
    const value = match[1] || (durationValue(lines[index + 1] ?? "") !== null ? lines[index + 1] : "");
    labeled.push({value, allowClock: true});
  });
  if (summary) {
    const metadata = lines.map(line => line.match(/^[ \t]*\d+[ \t]+(?:soal|questions?)[ \t]*[-–—·•:|,][ \t]*(.*)$/iu)?.[1])
      .filter(value => value !== undefined).map(value => value.split(/[–—·•|,]|[ \t]+-[ \t]+/u)[0].trim());
    labeled.push(...metadata.map(value => ({value, allowClock: false})));
    if (!/\b(?:waktu|time|timer|durasi|duration|elapsed)\b/iu.test(block)) {
      labeled.push(...lines.filter(line => durationValue(line, false) !== null).map(value => ({value, allowClock: false})));
    }
  }
  return durationState(labeled, seconds);
}

function calendarDates(ocr) {
  const dates = new Set();
  const add = (year, month, day) => {
    const date = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    const ms = Date.parse(date);
    if (Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === date) dates.add(date);
  };
  for (const [, year, month, day] of ocr.matchAll(/(?<!\d)(\d{4})-(\d{2})-(\d{2})(?!\d)/gu)) add(year, month, day);
  for (const [, first, second, year] of ocr.matchAll(/(?<!\d)(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})(?!\d)/gu)) {
    // Preserve day-first dates, while recognizing the only possible calendar
    // interpretation when the second component cannot be a month.
    if (Number(second) > 12 && Number(first) <= 12) add(year, first, second);
    else add(year, second, first);
  }
  monthNames.forEach((name, index) => {
    const dmy = new RegExp(`(?<![\\p{L}\\p{N}])(\\d{1,2})[ \\t]+(?:${name})\\.?[ \\t]+(\\d{4})(?!\\d)`, "giu");
    const mdy = new RegExp(`(?<!\\p{L})(?:${name})\\.?[ \\t]+(\\d{1,2})(?:st|nd|rd|th)?,?[ \\t]+(\\d{4})(?!\\d)`, "giu");
    for (const [, day, year] of [...ocr.matchAll(dmy), ...ocr.matchAll(mdy)]) add(year, index + 1, day);
  });
  return dates;
}

function classifyDate(block, ocr, isoDate, singleResult) {
  let dates = calendarDates(block);
  if (!dates.size && singleResult) dates = calendarDates(ocr);
  if (!dates.size) return "absent";
  return dates.size === 1 && dates.has(isoDate) ? "observed" : "conflicting";
}

const subjectAliases = {
  "pemahaman bacaan dan menulis": ["kemampuan memahami bacaan dan menulis"],
  "literasi bahasa indonesia": ["literasi dalam bahasa indonesia"],
  "literasi bahasa inggris": ["literasi dalam bahasa inggris"],
};

function matchingSubjects(line, subjects) {
  const normalized = line.normalize("NFC").trim().toLowerCase().replace(/\s+/gu, " ");
  const exact = subjects.filter(key => [key, ...(subjectAliases[key] ?? [])].includes(normalized));
  if (exact.length) return exact;
  const matches = subjects.flatMap(key => [key, ...(subjectAliases[key] ?? [])].flatMap(label => {
    const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return [...normalized.matchAll(new RegExp(`(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`, "gu"))]
      .map(match => ({key, start: match.index, end: match.index + match[0].length}));
  }));
  return [...new Set(matches.filter(match => !matches.some(other => other.key !== match.key &&
    other.start <= match.start && other.end >= match.end && other.end - other.start > match.end - match.start)).map(match => match.key))];
}

function anchorKey(item) {
  return subjectKey(item.evidenceLabel ?? item.subject);
}

const historyHeading = /\b(?:riwayat|session history)\b/iu;
const conceptHeading = /^\s*per konsep\s*$/iu;
const breakdownHeading = /^\s*(?:answer (?:breakdown|summary)|rincian jawaban)\s*:?\s*$/iu;
const activityHeading = /^\s*(?:quiz|test|exam|assessment|practice|assignment|worksheet|report|kuis|latihan|ujian|laporan)\b/iu;
const elapsedHeading = /^\s*(?:duration|elapsed|durasi|waktu pengerjaan)\b/iu;
const dateHeading = /^\s*(?:session date|tanggal sesi|date|tanggal)\b/iu;

function isolatedResult(ocr) {
  if (historyHeading.test(ocr) || calendarDates(ocr).size > 1) return false;
  const overall = ocr.split(/\bper konsep\b/iu)[0];
  return Object.keys(labels).every(field => new Set(metricMatches(overall, field).map(row => `${row.value}/${row.scale}`)).size <= 1);
}

function resultCards(lines, subjects, labelKeys) {
  const whole = lines.join("\n");
  const history = historyHeading.test(whole);
  const markers = lines.map(line => matchingSubjects(line, subjects));
  const labelMarkers = lines.map(line => matchingSubjects(line, labelKeys));
  const metricRows = new Set(metricObservations(whole).map(({row}) => row));
  const metricLines = lines.map((_, index) => metricRows.has(index));
  const nearbyText = (index, step) => {
    for (let row = index + step; row >= 0 && row < lines.length; row += step) if (lines[row].trim()) return row;
    return -1;
  };
  const sameMarker = (a, b) => a.length === 1 && b.length === 1 && a[0] === b[0];
  const sameHeading = (a, b) => {
    const sameCourse = sameMarker(markers[a], markers[b]);
    if ((markers[a].length || markers[b].length) && !sameCourse) return false;
    if (labelMarkers[a].length || labelMarkers[b].length) return sameMarker(labelMarkers[a], labelMarkers[b]);
    return sameCourse;
  };
  const groups = [];
  let concepts = false;
  lines.forEach((line, index) => {
    const next = nearbyText(index, 1);
    const concept = conceptHeading.test(line);
    const generic = line.trim() && !metricLines[index] && !calendarDates(line).size &&
      !/^(?:[\d+?.–—-]|ringkasan sesi\b|session history\b|riwayat\b|soal\s+\d|question\s+\d)/iu.test(line.trim()) &&
      !/\b(?:xp|exp|level|badge|streak|rating|durasi|duration|elapsed|waktu|time)\b/iu.test(line) &&
      !breakdownHeading.test(line) && next >= 0 && (metricLines[next] || (history && elapsedHeading.test(lines[next])));
    if (!markers[index].length && !labelMarkers[index].length && !concept && !generic) return;
    const prior = groups.at(-1);
    const previous = nearbyText(index, -1);
    // A course can introduce an adjacent activity title in its own card.
    const courseAndTitle = (course, title) => markers[course].length === 1 && !markers[title].length &&
      !labelMarkers[course].length && (activityHeading.test(lines[title]) || (!history && labelMarkers[title].length === 1));
    const sharedHeader = prior?.headings.length === 1 && prior.headings[0] === previous &&
      (courseAndTitle(previous, index) || (!history && (sameHeading(previous, index) || courseAndTitle(index, previous))));
    if (!concepts && !concept && sharedHeader) prior.headings.push(index);
    else groups.push({start: index, headings: [index]});
    if (concept) concepts = true;
  });
  const footer = groups.at(-1);
  const report = groups.at(-2);
  if (!history && report && footer.headings.length === 1 && !metricLines.slice(footer.start).some(Boolean) &&
      !dateHeading.test(lines[nearbyText(footer.start, -1)] ?? "") && report.headings.some(heading => sameHeading(heading, footer.start))) {
    report.headings.push(...groups.pop().headings);
  }
  if (!groups.length) return [{start: 0, end: lines.length, headings: [], markers, dateAmbiguous: false}];
  // Leading assessment rows without a matching heading cannot belong to a later course.
  if (metricLines.slice(0, groups[0].start).some(Boolean)) groups.unshift({start: 0, headings: []});
  else groups[0].start = 0;
  groups.forEach((group, index) => {
    const previous = nearbyText(group.start, -1);
    if (previous < 0 || !calendarDates(lines[previous]).size) return;
    if (dateHeading.test(lines[previous])) group.start = previous;
    else if (index > 0) {
      // A bare date between cards has no reliable owner in flattened OCR.
      group.dateAmbiguous = true;
      groups[index - 1].dateAmbiguous = true;
      groups[index - 1].end = previous;
    }
  });
  return groups.map((group, index) => ({...group, end: group.end ?? groups[index + 1]?.start ?? lines.length, markers}));
}

function resolveBlock(lines, item, index, allItems, knownSubjects) {
  const key = subjectKey(item.subject);
  const subjects = [...new Set([...Object.values(subtests), ...knownSubjects, ...allItems.map(row => row.subject)].map(subjectKey))];
  const anchors = allItems.map(anchorKey);
  if (allItems.length > 1 && new Set(anchors).size !== anchors.length) {
    throw new InputError("Each result needs a unique, distinct OCR heading or evidence label anchor.", 422);
  }
  const cards = resultCards(lines, subjects, allItems.filter(row => row.evidenceLabel).map(anchorKey));
  const selectedCards = allItems.map(row => cards.flatMap((card, cardIndex) => {
    const matched = card.headings.some(position => row.evidenceLabel ? matchingSubjects(lines[position], [anchorKey(row)]).length :
      card.markers[position].includes(subjectKey(row.subject)));
    return matched ? [cardIndex] : [];
  }));
  const found = selectedCards[index];
  const whole = lines.join("\n");
  if (!found.length && !item.evidenceLabel && allItems.length === 1 && (item.supplements ?? []).includes("subject")) {
    const conflicting = cards[0].markers.some(matches => matches.some(subject => subject !== key));
    if (cards.length === 1 && !conflicting && isolatedResult(whole)) return {block: whole, subjectOrigin: "user-reported", singleResult: true};
  }
  if (found.length !== 1 || (allItems.length > 1 && (selectedCards.some(matches => matches.length !== 1) ||
      new Set(selectedCards.map(matches => matches[0])).size !== allItems.length))) {
    throw new InputError("Could not match each subject or evidence label to a unique result card. Provide distinct labels or individual evidence.", 422);
  }
  const card = cards[found[0]];
  const block = lines.slice(card.start, card.end).join("\n");
  return {block, dateAmbiguous: card.dateAmbiguous, subjectOrigin: item.evidenceLabel ? "user-reported" : "ocr", singleResult: cards.length === 1 && isolatedResult(block)};
}

function checkMetricAssociation(block, item) {
  const observations = metricObservations(block);
  for (const field of ["correct", "wrong", "blank", "completed", "total"]) {
    if (item[field] === null) continue;
    const rows = observations.filter(row => row.field === field && row.state === "observed");
    if (new Set(rows.map(row => row.value)).size > 1) {
      throw new InputError("Could not match counts to one result row. Provide a distinct result or concept label.", 422);
    }
    const ratios = rows.filter(row => row.scale !== null);
    if (field !== "total" && item.total !== null && ratios.length && !ratios.some(row => row.value === item[field] && row.scale === item.total)) {
      throw new InputError("Could not match the printed count/total ratio for this result.", 422);
    }
  }
}

function fieldOrigin(state, item, field) {
  if (state === "observed") return "ocr";
  if (state !== "conflicting" && (item.supplements ?? []).includes(field)) return "user-reported";
  throw new InputError(`Could not match "${field}" for ${item.subject} against the evidence (${state}).`, 422);
}

function applyDerivations(item, provenance, states) {
  const equations = [
    {total: 1, correct: -1, wrong: -1, blank: -1},
    {total: 1, completed: -1, blank: -1},
  ];
  const derivedFrom = {};
  for (const field of ["total", "correct", "wrong", "blank", "completed"]) {
    if (provenance[field] !== "user-reported" || states[field] !== "absent") continue;
    for (const equation of equations) {
      if (!Object.hasOwn(equation, field)) continue;
      const inputs = Object.keys(equation).filter(input => input !== field);
      if (inputs.every(input => provenance[input] === "ocr") &&
          Object.entries(equation).reduce((sum, [name, factor]) => sum + item[name] * factor, 0) === 0) {
        provenance[field] = "derived";
        derivedFrom[field] = inputs;
        break;
      }
    }
  }
  return derivedFrom;
}

export function verifyProof(ocr, proposed, {knownSubjects = []} = {}) {
  const validCount = Array.isArray(proposed) && proposed.length >= 1 && proposed.length <= 20;
  if (!validCount) {
    throw new InputError("Include between 1 and 20 results observed in the image.");
  }
  // Provenance is an internal verifier result, never a claim accepted from the client.
  const items = proposed.map(input => {
    if (!input || typeof input !== "object" || Array.isArray(input)) return evidenceItem(input);
    const {provenance, derivedFrom, ...request} = input;
    return evidenceItem(request);
  });
  const lines = ocr.split(/\r?\n/u);
  const summary = /\bringkasan sesi\b/iu.test(ocr);
  return items.map((item, index) => {
    const {block, dateAmbiguous, subjectOrigin, singleResult} = resolveBlock(lines, item, index, items, knownSubjects);
    checkMetricAssociation(block, item);
    const provenance = {subject: subjectOrigin};
    const states = {};
    for (const name of Object.keys(labels)) {
      if (item[name] === null) continue;
      states[name] = classifyMetric(block, name, item[name], item.scoreMax);
      provenance[name] = fieldOrigin(states[name], item, name);
    }
    if (!Object.keys(labels).some(field => provenance[field] === "ocr")) {
      throw new InputError("Each result must have at least one OCR-verified metric in the evidence.", 422);
    }
    if (item.durationSeconds !== null) provenance.durationSeconds = fieldOrigin(classifyDuration(block, item.durationSeconds, summary), item, "durationSeconds");
    if (item.durationApproximate && provenance.durationSeconds === "ocr") throw new InputError("An OCR-verified duration cannot be approximate.");
    let date = null;
    if (item.date) {
      const state = classifyDate(block, ocr, item.date, singleResult);
      if (state === "observed" || (item.supplements ?? []).includes("date")) {
        if (state !== "observed" && dateAmbiguous) throw new InputError("Could not associate the calendar date with this result card. Provide clearer individual evidence.", 422);
        provenance.date = fieldOrigin(state, item, "date");
        date = item.date;
      }
    }
    const titlePattern = item.title.normalize("NFC").toLowerCase();
    const observedTitle = block.normalize("NFC").toLowerCase().includes(titlePattern);
    const confirmedTitle = (item.supplements ?? []).includes("title") && item.title !== "Practice result";
    const title = observedTitle || confirmedTitle ? item.title : "Practice result";
    if (observedTitle || confirmedTitle) provenance.title = observedTitle ? "ocr" : "user-reported";
    const derivedFrom = applyDerivations(item, provenance, states);
    const {supplements, evidenceLabel, ...verified} = item;
    return evidenceItem({...verified, title, date, provenance,
      ...(evidenceLabel && subjectKey(evidenceLabel) !== subjectKey(item.subject) ? {evidenceLabel} : {}),
      ...(Object.keys(derivedFrom).length ? {derivedFrom} : {})});
  });
}
