import {randomUUID} from "node:crypto";
import {readFileSync} from "node:fs";
import {mkdir, open, rename, rm} from "node:fs/promises";
import {dirname, resolve} from "node:path";
import {emptyState} from "../shared/model.mjs";
import {fromSnapshot} from "./snapshot.mjs";

export function createLocalStore(path) {
  const file = resolve(path);
  let data = emptyState();
  let scope = randomUUID();
  let version = 0;
  let dirReady = false;
  try {
    const saved = JSON.parse(readFileSync(file, "utf8"));
    if (typeof saved.scope !== "string" || !saved.scope) throw new Error("Invalid local data scope.");
    data = fromSnapshot(saved.snapshot);
    scope = saved.scope;
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  let pending = Promise.resolve();

  async function persist(snapshot) {
    if (!dirReady) {
      await mkdir(dirname(file), {recursive: true, mode: 0o700});
      dirReady = true;
    }
    const temporary = `${file}.${randomUUID()}.tmp`;
    try {
      const handle = await open(temporary, "wx", 0o600);
      try {
        await handle.writeFile(JSON.stringify({scope, snapshot}) + "\n");
        await handle.sync();
      } finally {
        await handle.close();
      }
      await rename(temporary, file);
    } catch (error) {
      dirReady = false;
      throw error;
    } finally {
      await rm(temporary, {force: true});
    }
  }

  return {
    source: "local", scope,
    async read() {
      await pending;
      return {snapshot: structuredClone(data)};
    },
    async readSnapshot() {
      await pending;
      return {snapshot: data, version};
    },
    update(change) {
      const operation = pending.then(async () => {
        const next = structuredClone(data);
        const result = change(next);
        if (result.status === "saved") {
          await persist(next);
          data = next;
          version += 1;
        }
        return {result, snapshot: structuredClone(data)};
      });
      pending = operation.catch(() => {});
      return operation;
    },
  };
}
