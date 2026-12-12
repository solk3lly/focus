import {createHash, randomUUID} from "node:crypto";
import {emptyState} from "../shared/model.mjs";
import {fromSnapshot} from "./snapshot.mjs";
import {InputError} from "./validation.mjs";
import {createSqliteStore} from "./sqlite-store.mjs";
import {createLocalStore} from "./local-store.mjs";

const api = "https://api.github.com";
const path = "data/progress.json";

function localStore() {
  let data = emptyState();
  let version = 0;
  return {
    source: "local",
    scope: randomUUID(),
    async read() { return {snapshot: structuredClone(data)}; },
    async readSnapshot() { return {snapshot: data, version}; },
    async update(change) {
      const next = structuredClone(data);
      const result = change(next);
      if (result.status === "saved") {
        data = next;
        version += 1;
      }
      return {result, snapshot: structuredClone(data)};
    },
  };
}

function githubRequest(token, fetchData) {
  return (url, options = {}) => fetchData(url, {
    ...options,
    redirect: "error",
    signal: AbortSignal.timeout(10000),
    headers: {...(token ? {Authorization: `Bearer ${token}`} : {}), ...options.headers},
  });
}

async function graphql(request, query, variables) {
  const response = await request(`${api}/graphql`, {
    method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify({query, variables}),
  });
  if (!response.ok) throw new Error("GitHub request failed.");
  const payload = await response.json();
  if (payload.errors?.length) throw new Error("GitHub rejected the operation.");
  return payload.data;
}

async function headOf(request, owner, name) {
  const query = `query($owner:String!,$name:String!) {
    repository(owner:$owner,name:$name) { ref(qualifiedName:"refs/heads/main") { target { oid } } }
  }`;
  const data = await graphql(request, query, {owner, name});
  const head = data?.repository?.ref?.target?.oid;
  if (!head) throw new Error("Branch main was not found.");
  return head;
}

async function contents(request, repository, ref, allowMissing = false) {
  const response = await request(`${api}/repos/${repository}/contents/${path}?ref=${encodeURIComponent(ref)}`, {
    headers: {Accept: "application/vnd.github.raw+json"},
  });
  if (allowMissing && response.status === 404) return emptyState();
  if (!response.ok) throw new Error("Could not read progress data from main.");
  return fromSnapshot(await response.json());
}

async function readHeadAndSnapshot(request, repository, owner, name) {
  const query = `query($owner:String!,$name:String!,$path:String!) {
    repository(owner:$owner,name:$name) {
      ref(qualifiedName:"refs/heads/main") {
        target {
          oid
          ... on Commit {
            file(path:$path) { object { ... on Blob { isTruncated text } } }
          }
        }
      }
    }
  }`;
  const data = await graphql(request, query, {owner, name, path});
  const target = data?.repository?.ref?.target;
  const head = target?.oid;
  if (!head) throw new Error("Branch main was not found.");
  if (Object.hasOwn(target, "file")) {
    if (!target.file) return {head, snapshot: emptyState()};
    const blob = target.file.object;
    const text = blob?.text;
    if (blob?.isTruncated || text == null) return {head, snapshot: await contents(request, repository, head)};
    return {head, snapshot: fromSnapshot(JSON.parse(text))};
  }
  return {head, snapshot: await contents(request, repository, head, true)};
}

async function commit(request, repository, head, {snapshot, message}) {
  const query = `mutation($input:CreateCommitOnBranchInput!) {
    createCommitOnBranch(input:$input) { commit { url } }
  }`;
  const data = await graphql(request, query, {
    input: {
      branch: {repositoryNameWithOwner: repository, branchName: "main"},
      expectedHeadOid: head,
      message: {headline: message},
      fileChanges: {additions: [{path, contents: Buffer.from(JSON.stringify(snapshot) + "\n").toString("base64")}]},
    },
  });
  const url = data?.createCommitOnBranch?.commit?.url;
  if (!url) throw new Error("Commit could not be confirmed.");
  return url;
}

async function updateBranch(request, repository, change, message) {
  const [owner, name] = repository.split("/");
  for (let attempt = 0; attempt < 3; attempt++) {
    const {head, snapshot} = await readHeadAndSnapshot(request, repository, owner, name);
    const result = change(snapshot);
    if (result.status !== "saved") return {result, snapshot};
    try {
      const url = await commit(request, repository, head, {snapshot, message});
      return {result, snapshot, commit: url};
    } catch (error) {
      if (attempt === 2) {
        const latest = await headOf(request, owner, name);
        if (latest === head) throw error;
      }
    }
  }
  throw new InputError("Changes could not be confirmed. Please try again.", 503);
}

export function createStore({repository, token, fetchData = fetch, localPath, sqlitePath} = {}) {
  if (sqlitePath && (repository || localPath)) throw new Error("Choose only one study storage backend.");
  if (sqlitePath) return createSqliteStore(sqlitePath);
  if (!repository) return localPath ? createLocalStore(localPath) : localStore();
  if (!/^[\w-]+\/[\w.-]+$/.test(repository) || /\/\.{1,2}$/.test(repository)) {
    throw new Error("Repository must follow the owner/repo format.");
  }
  const request = githubRequest(token, fetchData);
  const [owner, name] = repository.split("/");
  return {
    source: "github",
    scope: createHash("sha256").update(repository.toLowerCase()).digest("hex").slice(0, 16),
    async read() {
      if (!token) return {snapshot: await contents(request, repository, "main")};
      const {snapshot} = await readHeadAndSnapshot(request, repository, owner, name);
      return {snapshot};
    },
    update(change, message) {
      if (!token) throw new InputError("GitHub write access is not configured.", 503);
      return updateBranch(request, repository, change, message);
    },
  };
}
