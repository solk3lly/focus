import assert from "node:assert/strict";
import {execFile} from "node:child_process";
import {mkdtempSync, rmSync, writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {test} from "node:test";
import {promisify} from "node:util";
import {
  breakFor, displaySubject, emptyState, formatDday, formatResultSummary, fromSnapshot,
  heatmapLevel, insightsFor, primaryDday, streakCount, studyFor,
} from "../public/model.mjs";
import {applyOwner} from "../mutations.mjs";
import {applyEvidence} from "../evidence-records.mjs";
import {verifyProof} from "../proof.mjs";
import {makeServer} from "../server.mjs";
import {createStore} from "../store.mjs";
import {defaultPreferences} from "../public/preferences.mjs";
import {closeRest, deadline, initialTimer, pause, SPARK_WARMUP_MS, timerReading} from "../public/timer.mjs";
import {consentForm, helpMarkup, renderProgress, renderTimer, subjectForm, timerControls, timerStatus} from "../public/views.mjs";
import {renderCalendar, renderSummary} from "../public/planner-views.mjs";
import {
  arcSummaries, buildFocusCapsule, capsuleSvg, detectIdleGap, oledDriftOffset,
  proportionalBreakMs, recoveryPulse, subjectMastery, syllabusTree, weekOverWeek,
} from "../public/insights.mjs";
import {deskStudioMarkup, recoveryBanner, renderArcsDialog, renderFocusCapsule, renderMasteryMapPanel} from "../public/studio-views.mjs";

const runFile = promisify(execFile);
const key = "a".repeat(64);
const proof = {hash: key, code: "A1bc2De3Fg4Hi5jk"};
const start = Date.parse("2026-11-24T04:59:00+08:00");
const pngSample = Buffer.from("89504e470d0a1a0a4567", "hex");

test("default local store starts completely empty with zero sample data", async () => {
  const store = createStore();
  assert.equal(store.source, "local");
  const {snapshot} = await store.read();
  assert.deepEqual(snapshot.subjects, []);
  assert.deepEqual(snapshot.sessions, []);
  assert.deepEqual(snapshot.breaks, []);
  assert.deepEqual(snapshot.practice, []);
  assert.deepEqual(snapshot.tasks, []);
  assert.deepEqual(snapshot.ddays, []);
  assert.deepEqual(snapshot.dayOffs, []);
});

test("a confirmed archive preserves history and blocks automatic restoration", () => {
  const data = emptyState();
  const saved = applyEvidence(data, proof, [{subject: "Geografi", correct: 8, total: 10}], "result-1");
  const subject = data.subjects[0];
  assert.equal(saved.createdSubjects.length, 1);
  assert.equal(saved.createdSubjects[0].name, "Geografi");
  assert.equal(data.practice[0].results[0].subjectId, subject.id);
  assert.equal(applyEvidence(data, proof, [{subject: " GeOgrafi ", correct: 8, total: 10}], "result-2").status, "duplicate");
  assert.throws(() => applyOwner(data, {action: "subject-archive", id: subject.id}), /confirmation/i);
  applyOwner(data, {action: "subject-archive", id: subject.id}, {id: subject.id, action: "subject-archive", name: "Geografi"});
  assert.equal(subject.archived, true);
  assert.equal(data.practice.length, 1);
  assert.throws(() => applyEvidence(data, {...proof, hash: "b".repeat(64)}, [{subject: "Geografi", correct: 9}], "result-3"), /restore/i);
  assert.equal(data.subjects.length, 1);
});

test("focus is split across the study boundary, rejects <1s, and supports deletion", () => {
  const data = emptyState();
  applyOwner(data, {action: "subject-create", id: "subject-1", name: "Physics"});
  assert.throws(
    () => applyOwner(data, {action: "session-save", id: "tiny", subjectId: "subject-1", kind: "timer", segments: [[start, start + 500]]}),
    /at least 1 second/i,
  );
  const command = {action: "session-save", id: "session-1", subjectId: "subject-1", kind: "timer", segments: [[start, start + 120000]]};
  applyOwner(data, command);
  applyOwner(data, command);
  assert.equal(data.sessions.length, 1);
  assert.equal(studyFor(data, "2026-11-23").durationSeconds, 60);
  assert.equal(studyFor(data, "2026-11-24").durationSeconds, 60);
  applyOwner(data, {action: "session-delete", id: "session-1"});
  assert.equal(data.sessions.length, 0);
});

test("version one attempts and sessions share a migrated subject ID", () => {
  const state = fromSnapshot({
    version: 1,
    practice: [{id: "p1", title: "Practice", source: "Photo", verification: "photo", results: [{subtest: "PK", correct: 2, wrong: 1, blank: 0}]}],
    sessions: [{id: "s1", subject: "Pengetahuan Kuantitatif", date: "2026-11-24", durationSeconds: 120}],
    studyDays: [],
  });
  assert.equal(state.practice[0].results[0].subjectId, state.sessions[0].subjectId);
  assert.equal(studyFor(state, "2026-11-24").durationSeconds, 120);
  assert.deepEqual(state.breaks, []);
  assert.deepEqual(state.tasks, []);
});

test("OCR matches bilingual labels, dates, and rejects fabricated values or duration as volume", () => {
  const multi = "Physics\nCorrect: 8.00\nTotal questions: 10\nKimia\nProgres: 40%\nNilai: 75 / 100\n";
  const items = verifyProof(multi, [{subject: "Physics", correct: 8, total: 10}, {subject: "Kimia", score: 75, scoreMax: 100}]);
  assert.equal(items[0].correct, 8);
  assert.equal(items[1].scoreMax, 100);
  assert.throws(() => verifyProof(multi, [{subject: "Physics", correct: 9}]), /match/i);
  assert.throws(() => verifyProof("Mathematics\nTotal 03:44:00", [{subject: "Mathematics", total: 3}]), /match/i);

  const customOcr = "Astrophysics Lab Report\n24 Nov 2026\n12/15 selesai\nSkor: 85 / 100\nAstrophysics Lab Summary";
  const custom = verifyProof(customOcr, [{subject: "Astrophysics Lab", completed: 12, total: 15, score: 85, scoreMax: 100, date: "2026-11-24"}]);
  assert.equal(custom[0].date, "2026-11-24");
  assert.equal(custom[0].completed, 12);
  assert.equal(custom[0].total, 15);
  assert.equal(formatResultSummary([{score: 85, scoreMax: 100}]), "85 / 100");
  assert.equal(formatResultSummary([{completed: 12, total: 15}]), "12 / 15 completed");
});

test("HTTP service expands arbitrary custom subjects and enforces strict consent for permanent deletion", async t => {
  const ocrText = "Astrophysics Lab\nDate: 24/11/2026\nScore: 90 / 100\n8 Correct";
  const server = makeServer({importToken: "test-import", ocr: async () => ocrText});
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const post = (path, body, headers = {}) => fetch(origin + path, {
    method: "POST", headers: {"Content-Type": "application/json", ...headers}, body: JSON.stringify(body),
  });
  const htmlPage = await (await fetch(origin + "/")).text();
  assert.ok(htmlPage.includes('lang="en"'));
  assert.ok(htmlPage.includes("FocusRoom"));
  assert.ok(!htmlPage.includes("Ruang UTBK"));
  assert.ok(!htmlPage.includes("Ruang Fokus"));
  assert.equal((await fetch(origin + "/planner-views.mjs")).status, 200);
  assert.equal((await fetch(origin + "/audio.mjs")).status, 200);
  assert.equal((await fetch(origin + "/insights.mjs")).status, 200);
  assert.equal((await fetch(origin + "/studio-views.mjs")).status, 200);

  const initialPayload = await (await fetch(origin + "/api/progress")).json();
  assert.equal(initialPayload.source, "local");
  assert.equal(initialPayload.snapshot.subjects.length, 0);

  const image = pngSample.toString("base64");
  const data = {image, items: [{subject: "Astrophysics Lab", score: 90, scoreMax: 100, correct: 8, date: "2026-11-24"}]};
  const auth = {Authorization: "Bearer test-import"};
  assert.equal((await post("/api/import", data)).status, 401);

  const result = await (await post("/api/import", data, auth)).json();
  assert.equal(result.status, "saved");
  assert.equal(result.createdSubjects[0].name, "Astrophysics Lab");
  assert.match(result.code, /^(?=.*[A-Z])(?=.*[a-z])(?=.*[0-9])[A-Za-z0-9]{16}$/);
  assert.equal((await (await post("/api/import", data, auth)).json()).status, "duplicate");

  const get = async () => (await (await fetch(origin + "/api/progress")).json()).snapshot;
  const view = await get();
  const subject = view.subjects.find(row => row.name === "Astrophysics Lab");
  assert.ok(subject);
  assert.ok(!Object.hasOwn(view, "evidence"));

  const delReq = {action: "subject-delete", id: subject.id};
  assert.equal((await post("/api/changes", delReq, auth)).status, 403);
  assert.equal((await post("/api/confirmation", delReq, auth)).status, 403);
  assert.equal((await post("/api/changes", delReq, {Origin: origin})).status, 409);

  const conf1 = await (await post("/api/confirmation", delReq, {Origin: origin})).json();
  assert.equal((await post("/api/changes", {...delReq, consent: conf1.token, confirmName: "WRONG"}, {Origin: origin})).status, 409);
  assert.equal((await post("/api/changes", {...delReq, consent: conf1.token, confirmName: "Astrophysics Lab"}, {Origin: origin})).status, 409);

  const conf2 = await (await post("/api/confirmation", delReq, {Origin: origin})).json();
  assert.equal((await post("/api/changes", {...delReq, consent: conf2.token, confirmName: "Astrophysics Lab"}, {Origin: origin})).status, 200);
  const after = await get();
  assert.equal(after.subjects.find(row => row.id === subject.id), undefined);
  const pastResult = after.practice.flatMap(p => p.results).find(r => r.subjectId === subject.id);
  assert.ok(pastResult);
  assert.equal(displaySubject(after, pastResult.subjectId, pastResult.subjectName), "Astrophysics Lab");
});

test("YPT core mechanics: 4-level heatmap, D-Day, separate breaks, Day Off, streak, and 3-state To-Do", () => {
  assert.equal(heatmapLevel(0), 0);
  assert.equal(heatmapLevel(1), 1);
  assert.equal(heatmapLevel(14399), 1);
  assert.equal(heatmapLevel(14400), 2);
  assert.equal(heatmapLevel(25199), 2);
  assert.equal(heatmapLevel(25200), 3);
  assert.equal(heatmapLevel(35999), 3);
  assert.equal(heatmapLevel(36000), 4);

  assert.equal(formatDday("2026-11-30", "2026-11-24"), "D - 6");
  assert.equal(formatDday("2026-11-24", "2026-11-24"), "D-Day");
  assert.equal(formatDday("2026-11-20", "2026-11-24"), "D + 4");
  const picked = primaryDday([{id: "a", title: "Past", date: "2026-11-20"}, {id: "b", title: "Soon", date: "2026-11-28"}], "2026-11-24");
  assert.equal(picked.id, "b");

  const data = emptyState();
  applyOwner(data, {action: "subject-create", id: "s-mat", name: "Mathematics"});
  const d1 = Date.parse("2026-11-22T09:00:00+08:00");
  const d3 = Date.parse("2026-11-24T09:00:00+08:00");
  applyOwner(data, {action: "session-save", id: "ses-1", subjectId: "s-mat", kind: "timer", segments: [[d1, d1 + 3600000]]}, d3 + 7200000);
  applyOwner(data, {action: "dayoff-toggle", date: "2026-11-23"}, d3 + 7200000);
  applyOwner(data, {action: "session-save", id: "ses-3", subjectId: "s-mat", kind: "timer", segments: [[d3, d3 + 3600000]]}, d3 + 7200000);
  applyOwner(data, {action: "break-save", id: "brk-1", kind: "rest", segments: [[d3 + 3600000, d3 + 4500000]]}, d3 + 7200000);

  assert.equal(studyFor(data, "2026-11-24").durationSeconds, 3600);
  assert.equal(breakFor(data, "2026-11-24"), 900);
  assert.equal(streakCount(data, "2026-11-24"), 2);

  const days = ["2026-11-22", "2026-11-23", "2026-11-24"].map(date => studyFor(data, date));
  const insights = insightsFor(data, days);
  assert.equal(insights.avgWithoutDayOff, 3600);
  assert.equal(insights.avgAllDays, 2400);
  assert.equal(insights.totalBreak, 900);

  applyOwner(data, {action: "task-save", id: "t-1", subjectId: "s-mat", title: "Chapter 1 exercises", date: "2026-11-24", status: "todo"});
  applyOwner(data, {action: "task-toggle", id: "t-1"});
  assert.equal(data.tasks[0].status, "half");
  applyOwner(data, {action: "task-toggle", id: "t-1"});
  assert.equal(data.tasks[0].status, "done");
  applyOwner(data, {action: "task-delete", id: "t-1"});
  assert.equal(data.tasks.length, 0);
});

test("CLI import_proof.py preserves --code for internal retries and reports createdSubjects", async t => {
  const server = makeServer({importToken: "cli-token", ocr: async () => "Astrophysics Lab\nScore: 95 / 100"});
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));

  const dir = mkdtempSync(join(tmpdir(), "study-proof-"));
  t.after(() => rmSync(dir, {recursive: true, force: true}));
  const imgFile = join(dir, "proof.png");
  const jsonFile = join(dir, "items.json");
  writeFileSync(imgFile, pngSample);
  writeFileSync(jsonFile, JSON.stringify([{subject: "Astrophysics Lab", score: 95, scoreMax: 100}]));

  const {stdout: output} = await runFile(
    "python3",
    ["skills/utbk-progress/scripts/import_proof.py", "--code", "Ab12Cd34Ef56Gh78", imgFile, jsonFile],
    {
      cwd: new URL("../..", import.meta.url),
      env: {
        ...process.env,
        STUDY_IMPORT_TOKEN: "cli-token",
        STUDY_IMPORT_URL: `http://127.0.0.1:${server.address().port}/api/import`,
      },
      encoding: "utf8",
    },
  );
  const parsed = JSON.parse(output);
  assert.equal(parsed.status, "saved");
  assert.equal(parsed.code, "Ab12Cd34Ef56Gh78");
  assert.equal(parsed.createdSubjects[0].name, "Astrophysics Lab");
});

test("GitHub adds the subject and result in the same CAS commit", async () => {
  let head = "first";
  let snapshot = emptyState();
  let writes = 0;
  const response = body => ({ok: true, json: async () => body});
  const fetchData = async (url, options) => {
    if (url.includes("/contents/")) {
      assert.ok(url.endsWith(`?ref=${head}`));
      return response(structuredClone(snapshot));
    }
    const {query, variables} = JSON.parse(options.body);
    if (!query.includes("mutation")) return response({data: {repository: {ref: {target: {oid: head}}}}});
    assert.equal(variables.input.expectedHeadOid, head);
    if (++writes === 1) {
      head = "second";
      return response({errors: [{message: "Head changed"}]});
    }
    const [{path, contents}] = variables.input.fileChanges.additions;
    assert.equal(path, "data/progress.json");
    snapshot = JSON.parse(Buffer.from(contents, "base64").toString("utf8"));
    head = "third";
    return response({data: {createCommitOnBranch: {commit: {url: "https://github.com/owner/test/commit/third"}}}});
  };
  const store = createStore({repository: "owner/test", token: "example", fetchData});
  const operation = data => applyEvidence(data, proof, [{subject: "Geography", completed: 6}], "test-import");
  const saved = await store.update(operation, "Save test");
  assert.equal(saved.result.status, "saved");
  assert.equal(snapshot.practice[0].results[0].subjectId, snapshot.subjects[0].id);
  assert.deepEqual(Object.keys(snapshot.evidence[0]), ["hash", "code", "ids"]);
  assert.equal((await store.update(operation, "Repeat")).result.status, "duplicate");
  assert.equal(writes, 2);
});

test("all views, empty states, Desk Mode, and consent dialog render in clean English", () => {
  const empty = emptyState();
  const timer = initialTimer(45, 10);
  timer.preset = "custom";
  const now = Date.parse("2026-11-24T10:00:00+08:00");
  timer.active = {id: "t1", subjectId: "sub-1", started: now, segments: []};
  assert.equal(timerReading(timer, now + 60000).seconds, 44 * 60);
  pause(timer, now + 60000);
  assert.equal(timer.active.segments.length, 1);

  timer.active = null;
  timer.rest = {id: "r1", started: now, until: now + 300000, kind: "rest"};
  const restRecord = closeRest(timer, now + 120000);
  assert.equal(restRecord.segments[0][1] - restRecord.segments[0][0], 120000);

  const emptyStateUi = {
    today: "2026-11-24", calendarDay: "2026-11-24", period: "minggu", filter: "all",
    arcId: "all", masterySubjectId: null, capsuleScope: "week",
    subjectId: null, preferences: defaultPreferences(),
    timer, pending: [], pendingMessage: "",
  };
  const pages = [
    renderTimer(empty, emptyStateUi, recoveryBanner(empty, emptyStateUi)),
    renderCalendar(empty, emptyStateUi),
    renderSummary(empty, emptyStateUi),
    renderProgress(empty, emptyStateUi, renderMasteryMapPanel(empty, emptyStateUi)),
    deskStudioMarkup(empty, emptyStateUi, timerStatus(timer), timerControls(timer, false)),
    consentForm("subject-delete", "s1", "Astrophysics Lab", "tok-1"),
    helpMarkup(),
    subjectForm(),
  ];
  for (const markup of pages) {
    assert.ok(markup.length > 100);
    assert.ok(!/Mata pelajaran|Waktu belajar|Belum ada|Data contoh|Ruang Fokus|Ruang UTBK|BAHAHAGUGA/i.test(markup));
  }
  assert.ok(pages[0].includes("No subjects yet"));
  assert.ok(pages[0].includes("Desk Studio"));
  assert.ok(pages[0].includes("Spark 5"));
  assert.ok(pages[1].includes("Study Heatmap"));
  assert.ok(pages[2].includes("Study Insights"));
  assert.ok(pages[2].includes("Focus Capsule"));
  assert.ok(pages[3].includes("No imported results yet"));
  assert.ok(pages[3].includes("Mastery Map"));
  assert.ok(pages[5].includes('name="confirmName"'));
  assert.ok(pages[6].includes("16-character receipt code"));
  assert.ok(pages[6].includes("Rules &amp; safeguards"));
});

test("Spark 5, Recovery Pulse, and Desk Studio faces with OLED drift behave accurately", () => {
  const timer = initialTimer(45, 10);
  timer.preset = "spark5";
  const t0 = Date.parse("2026-11-25T09:00:00+08:00");
  timer.active = {id: "sp-1", subjectId: "sub-1", started: t0, segments: []};
  assert.equal(deadline(timer), Infinity);
  const warm = timerReading(timer, t0 + 120000);
  assert.equal(warm.sparkPhase, "warmup");
  assert.equal(warm.seconds, 180);
  assert.equal(warm.done, false);
  const ignited = timerReading(timer, t0 + SPARK_WARMUP_MS + 60000);
  assert.equal(ignited.sparkPhase, "ignited");
  assert.equal(ignited.seconds, 360);
  assert.equal(ignited.done, false);

  assert.equal(proportionalBreakMs(20 * 60000), 0);
  assert.equal(proportionalBreakMs(30 * 60000), 5 * 60000);
  assert.equal(proportionalBreakMs(60 * 60000), 10 * 60000);
  assert.equal(proportionalBreakMs(180 * 60000), 30 * 60000);
  assert.equal(detectIdleGap(t0, t0 + 10 * 60000), null);
  assert.equal(detectIdleGap(t0, t0 + 20 * 60000).gapMs, 20 * 60000);

  const data = emptyState();
  applyOwner(data, {action: "subject-create", id: "sub-1", name: "Physics"});
  applyOwner(data, {action: "session-save", id: "s1", subjectId: "sub-1", kind: "timer", segments: [[t0, t0 + 100 * 60000]]}, t0 + 110 * 60000);
  const pulse = recoveryPulse(data, "2026-11-25", 0);
  assert.ok(pulse);
  assert.equal(pulse.suggestedMinutes, 20);
  applyOwner(data, {action: "break-save", id: "b1", kind: "rest", segments: [[t0 + 100 * 60000, t0 + 105 * 60000]]}, t0 + 110 * 60000);
  assert.equal(recoveryPulse(data, "2026-11-25", 0), null);

  const driftA = oledDriftOffset(1);
  const driftB = oledDriftOffset(2);
  assert.notDeepEqual(driftA, driftB);
  for (const face of ["minimal", "flip", "halo", "oled"]) {
    const uiState = {
      today: "2026-11-25", subjectId: "sub-1", timer,
      preferences: {...defaultPreferences(), deskFace: face},
    };
    const markup = deskStudioMarkup(data, uiState, timerStatus(timer), timerControls(timer, true));
    assert.ok(markup.includes(`data-desk-face="${face}"`));
    if (face === "flip") assert.ok(markup.includes("data-clock-h"));
    if (face === "halo") assert.ok(markup.includes("data-halo-ring"));
    if (face === "oled") assert.ok(markup.includes("OLED pixel drift active"));
  }
});

test("Mastery Map, Focus Arcs, Pace Echo, and Focus Capsule work end-to-end", () => {
  const data = emptyState();
  applyOwner(data, {action: "subject-create", id: "sub-m", name: "Calculus"});
  applyOwner(data, {action: "syllabus-save", id: "ch-1", subjectId: "sub-m", title: "Chapter 1: Limits", stage: "learning"});
  applyOwner(data, {action: "syllabus-save", id: "tp-1", subjectId: "sub-m", parentId: "ch-1", title: "Epsilon-Delta", stage: "untouched"});
  applyOwner(data, {action: "syllabus-cycle", id: "tp-1"});
  assert.equal(data.syllabus.find(row => row.id === "tp-1").stage, "learning");
  applyOwner(data, {action: "syllabus-cycle", id: "tp-1", stage: "mastered"});
  assert.equal(subjectMastery(data, "sub-m").mastered, 1);
  assert.equal(syllabusTree(data, "sub-m")[0].children.length, 1);

  const priorDay = Date.parse("2026-11-18T10:00:00+08:00");
  const curDay = Date.parse("2026-11-25T10:00:00+08:00");
  applyOwner(data, {action: "session-save", id: "s-prev", subjectId: "sub-m", kind: "timer", segments: [[priorDay, priorDay + 3600000]]}, curDay + 7200000);
  applyOwner(data, {action: "session-save", id: "s-cur", subjectId: "sub-m", kind: "timer", segments: [[curDay, curDay + 7200000]]}, curDay + 7200000);

  const wow = weekOverWeek(data, "2026-11-25");
  assert.equal(wow.currentTotal, 7200);
  assert.equal(wow.priorTotal, 3600);
  assert.equal(wow.deltaSeconds, 3600);
  assert.equal(wow.deltaPercent, 100);

  applyOwner(data, {action: "season-save", id: "arc-1", name: "Fall Term", startDate: "2026-11-20", endDate: "2026-11-30", active: true});
  const summaries = arcSummaries(data, "2026-11-25");
  assert.equal(summaries[0].studySeconds, 7200);

  const capsule = buildFocusCapsule(data, "2026-11-25", "week", null);
  assert.equal(capsule.insights.totalStudy, 7200);
  assert.equal(capsule.mastery.masteredCount, 1);
  assert.equal(capsule.peakWindow, "10:00–11:00");
  const svg = capsuleSvg(capsule);
  assert.ok(svg.startsWith("<?xml"));
  assert.ok(svg.includes("Weekly Focus Capsule"));
  assert.ok(svg.includes("Calculus"));

  const uiState = {
    today: "2026-11-25", calendarDay: "2026-11-25", period: "minggu", filter: "all",
    arcId: "all", masterySubjectId: "sub-m", capsuleScope: "week",
    subjectId: "sub-m", preferences: defaultPreferences(),
    timer: initialTimer(), pending: [], pendingMessage: "",
  };
  assert.ok(renderSummary(data, uiState).includes("Pace Echo:"));
  assert.ok(renderArcsDialog(data, uiState).includes("Fall Term"));
  assert.ok(renderFocusCapsule(data, uiState).includes("Download SVG Card"));

  applyOwner(data, {action: "syllabus-delete", id: "ch-1"});
  assert.equal(data.syllabus.length, 0);
  applyOwner(data, {action: "season-delete", id: "arc-1"});
  assert.equal(data.seasons.length, 0);
  assert.equal(data.sessions.length, 2);
});

