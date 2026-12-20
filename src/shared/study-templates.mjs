export const PRACTICE_COLUMN_KEYS = Object.freeze([
  "score", "percent", "correct", "wrong", "blank", "completed", "total", "duration",
]);

export const DEFAULT_STAGE_LABELS = Object.freeze({
  untouched: "Untouched",
  learning: "Learning",
  practiced: "Practiced",
  mastered: "Mastered",
});

export const BUILT_IN_RESULT_TEMPLATES = Object.freeze([
  {
    id: "utbk-tryout",
    name: "UTBK Tryout",
    subtests: [
      {code: "PU", name: "Penalaran Umum", scoreMax: 1000},
      {code: "PPU", name: "Pengetahuan dan Pemahaman Umum", scoreMax: 1000},
      {code: "PBM", name: "Pemahaman Bacaan dan Menulis", scoreMax: 1000},
      {code: "PK", name: "Pengetahuan Kuantitatif", scoreMax: 1000},
      {code: "LBI", name: "Literasi dalam Bahasa Indonesia", scoreMax: 1000},
      {code: "LBE", name: "Literasi dalam Bahasa Inggris", scoreMax: 1000},
      {code: "PM", name: "Penalaran Matematika", scoreMax: 1000},
    ],
  },
]);

function mix32(seed, text) {
  let h = seed >>> 0;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  h ^= h >>> 16;
  h = Math.imul(h, 0x7feb352d) >>> 0;
  h ^= h >>> 15;
  h = Math.imul(h, 0x846ca68b) >>> 0;
  h ^= h >>> 16;
  return (h >>> 0).toString(16).padStart(8, "0");
}

function deterministicUuid(seed, index) {
  const input = `${String(seed)}:${index}`;
  const hex = mix32(0x811c9dc5, input) + mix32(0x9e3779b9, input) + mix32(0x85ebca6b, input) + mix32(0xc2b2ae35, input);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-${((parseInt(hex[16], 16) & 0x3) | 0x8).toString(16)}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

export function buildTemplateCommands(template, {draftId, title, date, scores = {}, subjectMap = {}} = {}) {
  if (!template?.subtests?.length) return [];
  const commands = [];
  template.subtests.forEach((subtest, index) => {
    const rawScore = scores[subtest.code];
    if (rawScore === undefined || rawScore === null || rawScore === "") return;
    const score = Number(rawScore);
    if (!Number.isFinite(score)) return;
    const subjectId = subjectMap[subtest.code];
    commands.push({
      action: "practice-save",
      id: deterministicUuid(draftId, index),
      ...(subjectId ? {subjectId} : {newSubjectName: subtest.name}),
      title: `${title || template.name} — ${subtest.code}`.slice(0, 120),
      date,
      score,
      scoreMax: subtest.scoreMax,
      correct: null,
      wrong: null,
      blank: null,
      total: null,
      completed: null,
      durationSeconds: null,
    });
  });
  return commands;
}

export function filterPracticeColumns(selected = []) {
  const allowed = (Array.isArray(selected) ? selected : []).filter(k => PRACTICE_COLUMN_KEYS.includes(k));
  return allowed.length ? [...new Set(allowed)] : ["score"];
}

export function formatStageLabel(stage, overrides = {}) {
  const custom = overrides && typeof overrides === "object" ? overrides[stage] : null;
  if (typeof custom === "string" && custom.trim()) return custom.trim().slice(0, 40);
  return DEFAULT_STAGE_LABELS[stage] ?? String(stage ?? "");
}

export function validateStudyPlanTemplate(template) {
  if (!template || typeof template !== "object") return {ok: false, reason: "Invalid template"};
  const id = String(template.id ?? "").trim();
  const title = String(template.title ?? "").trim();
  if (!/^[a-zA-Z0-9_-]{1,80}$/.test(id)) return {ok: false, reason: "Invalid template id"};
  if (!title || title.length > 100) return {ok: false, reason: "Invalid template title"};
  const topicIds = Array.isArray(template.topicIds) ? [...new Set(template.topicIds.filter(x => typeof x === "string" && x.trim()))] : [];
  const tasks = Array.isArray(template.tasks)
    ? template.tasks.filter(t => t && typeof t.title === "string" && t.title.trim())
      .map(t => ({
        title: t.title.trim().slice(0, 160),
        dayOffset: Math.max(0, Math.min(365, Math.trunc(Number(t.dayOffset) || 0))),
        estimateMinutes: Math.max(1, Math.min(1440, Math.trunc(Number(t.estimateMinutes) || 30))),
        subjectId: typeof t.subjectId === "string" && t.subjectId.trim() ? t.subjectId.trim() : null,
      }))
    : [];
  return {ok: true, template: {id, title, topicIds, tasks}};
}

export function applyStudyPlanTemplate(template, {startDate, existingTasks = [], existingRoadmaps = []} = {}) {
  const valid = validateStudyPlanTemplate(template);
  if (!valid.ok) throw new Error(valid.reason);
  const {id, title, topicIds, tasks} = valid.template;
  const roadmapId = `tpl-roadmap-${id}`;
  const hasRoadmap = existingRoadmaps.some(r => r.id === roadmapId);
  const roadmap = !hasRoadmap && topicIds.length
    ? {id: roadmapId, title, topicIds, kind: "personal", prerequisites: {}}
    : null;
  const existingTaskIds = new Set(existingTasks.map(t => t.id));
  const baseMs = Date.parse(`${startDate}T00:00:00Z`);
  const createdTasks = [];
  tasks.forEach((task, idx) => {
    const date = new Date(baseMs + task.dayOffset * 86400000).toISOString().slice(0, 10);
    const taskId = `tpl-task-${id}-${startDate}-${idx}`;
    if (existingTaskIds.has(taskId)) return;
    createdTasks.push({
      id: taskId,
      subjectId: task.subjectId,
      title: task.title,
      date,
      status: "todo",
      estimateMinutes: task.estimateMinutes,
    });
  });
  return {roadmap, tasks: createdTasks};
}
