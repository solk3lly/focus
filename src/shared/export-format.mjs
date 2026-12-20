const FORMULA_PREFIX = /^[=+\-@\t\r]/;

function escapeCsvCell(value) {
  let str = value == null ? "" : typeof value === "object" ? JSON.stringify(value) : String(value);
  if (FORMULA_PREFIX.test(str)) str = "'" + str;
  if (/[",\r\n]/.test(str)) return `"${str.replace(/"/g, '""')}"`;
  return str;
}

export function toCsv(rows = [], columns = null) {
  const list = Array.isArray(rows) ? rows : [];
  const cols = columns ?? [...new Set(list.flatMap(r => Object.keys(r ?? {})))];
  const header = cols.map(escapeCsvCell).join(",");
  const body = list.map(row => cols.map(col => escapeCsvCell(row?.[col])).join(","));
  return [header, ...body].join("\r\n");
}

export function buildDataExport(snapshot = {}, area = "all", format = "json") {
  const areas = {
    sessions: snapshot.sessions ?? [],
    breaks: snapshot.breaks ?? [],
    tasks: snapshot.tasks ?? [],
    subjects: snapshot.subjects ?? [],
    practice: snapshot.practice ?? [],
    preferences: snapshot.preferences ?? {},
    all: snapshot,
  };
  if (!Object.hasOwn(areas, area)) {
    throw new RangeError(`Unknown export area: ${area}`);
  }
  const selected = areas[area];
  if (format === "csv") {
    const rows = Array.isArray(selected) ? selected : [selected];
    return {
      name: `focus-${area}.csv`,
      mime: "text/csv;charset=utf-8",
      content: toCsv(rows),
    };
  }
  return {
    name: `focus-${area}-v1.json`,
    mime: "application/json",
    content: JSON.stringify({version: 1, area, exportedAt: new Date().toISOString(), data: selected}, null, 2),
  };
}

export function isAutoBackup(row) {
  if (row?.kind === "manual") return false;
  return typeof row?.label === "string" && /^Auto backup\b/i.test(row.label.trim());
}

export function shouldRunAutoBackup(existingBackups = [], intervalDays = 7, nowMs = Date.now()) {
  const days = Math.max(1, Math.min(30, Number(intervalDays) || 7));
  const autoRows = (Array.isArray(existingBackups) ? existingBackups : []).filter(isAutoBackup);
  if (!autoRows.length) return true;
  const latest = Math.max(...autoRows.map(r => Date.parse(r.created_at) || 0));
  return nowMs - latest >= days * 86400000;
}

export function selectBackupsToPrune(existingBackups = [], retentionCount = 10) {
  const keep = Math.max(1, Math.min(50, Math.trunc(Number(retentionCount) || 10)));
  const autoRows = (Array.isArray(existingBackups) ? existingBackups : [])
    .filter(isAutoBackup)
    .sort((a, b) => (Date.parse(b.created_at) || 0) - (Date.parse(a.created_at) || 0));
  return autoRows.slice(keep);
}
