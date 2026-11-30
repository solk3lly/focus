import {execFileSync} from "node:child_process";
import {existsSync, mkdirSync, readFileSync, writeFileSync} from "node:fs";
import {homedir} from "node:os";
import {dirname, join} from "node:path";
import {fileURLToPath} from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const windows = process.platform === "win32";
const [nodeMajor, nodeMinor] = process.versions.node.split(".").map(Number);
const options = process.argv.slice(2);

if (options.some(option => option !== "--link")) {
  throw new Error("Usage: node scripts/setup-concord.mjs [--link]");
}
if (nodeMajor < 22 || (nodeMajor === 22 && nodeMinor < 12)) {
  throw new Error("Install Node.js 22.12 or newer before running this script.");
}

const npmCli = join(dirname(process.execPath), "node_modules", "npm", "bin", "npm-cli.js");
const prefix = windows ? [] : ["--prefix", join(homedir(), ".local")];
const npmCommand = windows ? process.execPath : "npm";
const npmArgs = windows ? [npmCli] : [];
const npm = (args, settings) => execFileSync(npmCommand, [...npmArgs, ...args, ...prefix], settings);
const packageRoot = join(npm(["root", "--global"], {encoding: "utf8"}).trim(), "@concord-ai", "concord-mcp");
const mcp = join(packageRoot, "dist", "index.js");
const cli = join(packageRoot, "dist", "cli", "index.js");

if (!existsSync(mcp) || !existsSync(cli)) {
  npm(["install", "--global", "--no-audit", "--no-fund", "@concord-ai/concord-mcp@0.26.0"], {stdio: "inherit"});
}

const environment = {
  CONCORD_REPO_ROOT: root,
  CONCORD_ALLOWED_ROOTS: root,
  CONCORD_TELEMETRY_DISABLED: "1",
};
const quote = value => `'${value.replaceAll("'", windows ? "''" : "'\\''")}'`;
const hookCommand = args => {
  const command = `${quote(process.execPath)} ${quote(cli)} ${args}`;
  return windows ? `$env:CONCORD_TELEMETRY_DISABLED='1'; & ${command}` : `CONCORD_TELEMETRY_DISABLED=1 ${command}`;
};
const hooks = {
  SessionStart: "inbox register --from-hook --provider codex",
  PostToolUse: "inbox drain --from-hook --provider codex --format post-tool-use",
  Stop: "inbox drain --from-hook --provider codex --format stop",
};
const codex = [
  "[mcp_servers.concord]",
  `command = ${JSON.stringify(process.execPath)}`,
  `args = [${JSON.stringify(mcp)}]`,
  "",
  "[mcp_servers.concord.env]",
  ...Object.entries(environment).map(([key, value]) => `${key} = ${JSON.stringify(value)}`),
  ...Object.entries(hooks).flatMap(([event, args]) => [
    "", `[[hooks.${event}]]`, `[[hooks.${event}.hooks]]`, 'type = "command"',
    `command = ${JSON.stringify(hookCommand(args))}`,
  ]),
  "",
].join("\n");
const opencode = {
  $schema: "https://opencode.ai/config.json",
  model: "opencode/big-pickle",
  enabled_providers: ["opencode"],
  mcp: {servers: {concord: {
    type: "local",
    command: [process.execPath, mcp],
    environment: {CONCORD_AGENT_KIND: "opencode", ...environment},
  }}},
};

const configs = [
  [join(root, ".codex", "config.toml"), codex],
  [join(root, "opencode.json"), `${JSON.stringify(opencode, null, 2)}\n`],
];
for (const [path, contents] of configs) {
  if (existsSync(path) && readFileSync(path, "utf8") !== contents) {
    throw new Error(`Setup found an existing configuration at ${path}. Merge the Concord settings before continuing.`);
  }
}
for (const [path, contents] of configs) {
  if (!existsSync(path)) {
    mkdirSync(dirname(path), {recursive: true});
    writeFileSync(path, contents, {flag: "wx"});
  }
}

const concord = args => execFileSync(process.execPath, [cli, ...args], {
  cwd: root, env: {...process.env, ...environment}, stdio: "inherit",
});
console.log(`Configured Codex and OpenCode in ${root}`);
if (options.includes("--link")) concord(["cloud", "login"]);
concord(["cloud", "status"]);
