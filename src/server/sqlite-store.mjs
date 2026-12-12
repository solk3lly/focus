import {randomUUID} from "node:crypto";
import {closeSync, mkdirSync, openSync} from "node:fs";
import {createRequire} from "node:module";
import {dirname, resolve} from "node:path";
import {getActiveTimeZone, isValidIsoDate, monthGrid, setActiveTimeZone} from "../shared/data.mjs";
import {emptyState, indexStudyData, streakCount} from "../shared/model.mjs";
import {applyOwner} from "./mutations.mjs";

// Load the optional Node module only when this store is selected.
export function createSqliteStore(path) {
  const {DatabaseSync} = createRequire(import.meta.url)("node:sqlite");
  const file = resolve(path);
  mkdirSync(dirname(file), {recursive:true, mode:0o700});
  closeSync(openSync(file, "a", 0o600));
  const db = new DatabaseSync(file);
  db.exec(`PRAGMA busy_timeout=5000;
    PRAGMA synchronous=EXTRA;
    CREATE TABLE IF NOT EXISTS focus_info(id INTEGER PRIMARY KEY CHECK(id=1), scope TEXT NOT NULL, version INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS focus_rows(collection TEXT, position INTEGER, body TEXT NOT NULL,
      PRIMARY KEY(collection, position)) WITHOUT ROWID;`);
  db.prepare("INSERT OR IGNORE INTO focus_info VALUES (1, ?, 0)").run(randomUUID());
  const info = db.prepare("SELECT scope,version FROM focus_info");
  const {scope} = info.get();
  const rows = db.prepare("SELECT * FROM focus_rows ORDER BY collection, position");
  const write = db.prepare("INSERT OR REPLACE INTO focus_rows VALUES (?,?,?)");
  const trim = db.prepare("DELETE FROM focus_rows WHERE collection=? AND position>=?");
  let version, snapshot, index;

  function transaction(change, taskId) {
    db.exec(change ? "BEGIN IMMEDIATE" : "BEGIN");
    try {
      const current = info.get().version;
      if (current !== version) {
        const fresh = emptyState();
        for (const row of rows.all()) {
          const value = JSON.parse(row.body);
          if (row.position === -1) fresh[row.collection] = value;
          else fresh[row.collection].push(value);
        }
        snapshot = fresh;
        version = current;
      }
      let next = snapshot;
      let result;
      if (change) {
        // Task handlers touch only one record. Other callbacks get a fully isolated draft.
        const taskIndex = taskId === undefined ? -1 : snapshot.tasks.findIndex(row => row.id === taskId);
        const draft = taskId === undefined ? structuredClone(snapshot) : {...snapshot,tasks:snapshot.tasks.slice()};
        if (taskIndex >= 0) draft.tasks[taskIndex] = {...draft.tasks[taskIndex]};
        result = change(draft);
        if (result.status === "saved") {
          for (const [key, value] of Object.entries(draft)) {
            const before = snapshot[key];
            if (value === before) continue;
            if (!Array.isArray(value)) {
              if (JSON.stringify(before) !== JSON.stringify(value)) write.run(key,-1,JSON.stringify(value));
              continue;
            }
            let changed = value.length !== before.length;
            for (let i = 0; i < value.length; i++) {
              if (before[i] === value[i]) continue;
              const body = JSON.stringify(value[i]);
              if (body === JSON.stringify(before[i])) continue;
              changed = true;
              write.run(key,i,body);
            }
            if (value.length < before.length) trim.run(key,value.length);
            if (!changed) draft[key] = before;
          }
          db.exec("UPDATE focus_info SET version=version+1");
          next = draft;
        }
      }
      db.exec("COMMIT");
      if (next !== snapshot) version++;
      snapshot = next;
      return {snapshot,version,result};
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }

  // Synchronous projection keeps the server's study zone scoped to this calculation.
  function project(data, headers) {
    const view = headers["x-focus-view"];
    const day = headers["x-focus-day"];
    if (!["timer","calendar"].includes(view) || !isValidIsoDate(day)) return data;
    const zone = getActiveTimeZone();
    try {
      setActiveTimeZone(data.settings.timeZone);
      if (index?.source !== data) index = indexStudyData(data,index);
      const sessions = [...(index.sessionsByDay.get(day) ?? [])];
      const viewMeta = {view,day};
      if (view === "timer") {
        viewMeta.streak = streakCount(data,day,index);
        const latest = index.latestSession?.session;
        if (latest && !sessions.includes(latest)) sessions.push(latest);
        viewMeta.mastery = [...index.masteryBySubject];
      } else {
        const dates = monthGrid(day).map(item => item.day);
        viewMeta.durations = dates.map(date => [date,index.durationByDay.get(date) ?? 0]);
        viewMeta.taskDates = dates.filter(date => index.taskDates.has(date));
      }
      return {...emptyState(),viewMeta,subjects:data.subjects,settings:data.settings,ddays:data.ddays,
        seasons:data.seasons,dayOffs:data.dayOffs,sessions,breaks:index.breaksByDay.get(day) ?? [],
        tasks:index.tasksByDay.get(day) ?? [],studyDays:index.legacyByDay.has(day) ? [index.legacyByDay.get(day)] : []};
    } finally { setActiveTimeZone(zone); }
  }

  return {
    source:"local",scope,project,
    async readSnapshot() { return transaction(); },
    async read() { return {snapshot:structuredClone(transaction().snapshot)}; },
    async update(change) { return structuredClone(transaction(change)); },
    async apply(command, approval) {
      const single = ["task-save","task-delete","task-toggle","task-reschedule"].includes(command.action);
      return transaction(data => applyOwner(data,command,approval),single ? String(command.id).trim() : undefined);
    },
    close: () => db.close(),
  };
}
