"use strict";

const fs = require("node:fs/promises");
const path = require("node:path");
const os = require("node:os");
const { spawn } = require("node:child_process");
const { inventory, scope } = require("./project");

// Use a known local build, never a repo-provided binary, npx download or shell command.
function npmRoots(platform = process.platform, env = process.env, home = os.homedir()) {
  const roots =
    platform === "win32"
      ? [
          env.APPDATA && path.join(env.APPDATA, "npm", "node_modules"),
          env.ProgramFiles && path.join(env.ProgramFiles, "nodejs", "node_modules"),
        ]
      : [
          "/usr/local/lib/node_modules",
          "/usr/lib/node_modules",
          "/opt/homebrew/lib/node_modules",
          path.join(home, ".local", "lib", "node_modules"),
        ];
  return roots.filter((dir) => dir && path.isAbsolute(dir) && !/^[\\/]{2}/.test(dir));
}

async function installations(home = os.homedir(), npm = npmRoots()) {
  const root = path.join(home, ".opscrew", "local-plugins");
  const names = await fs.readdir(root).catch(() => []);
  const entries = [];
  for (const name of names.filter((n) => /^snapshot-[a-f0-9]+$/.test(n))) {
    const file = path.join(root, name, "runtime", "dist", "opscrew.js");
    const stats = await fs.stat(file).catch(() => null);
    if (stats?.isFile()) entries.push({ label: name, detail: file, modified: stats.mtimeMs });
  }
  const installed = [];
  for (const dir of new Set(npm)) {
    const file = path.join(dir, "opscrew", "dist", "opscrew.js");
    if ((await fs.stat(file).catch(() => null))?.isFile())
      installed.push({ label: "OpsCrew (npm)", detail: file });
  }
  return [...installed, ...entries.sort((a, b) => b.modified - a.modified)];
}

function childEnv(env) {
  const keep = [
    "HOME",
    "USERPROFILE",
    "LOCALAPPDATA",
    "APPDATA",
    "PROGRAMDATA",
    "OPSCREW_HOME",
    "SystemRoot",
    "TEMP",
    "TMP",
    "TMPDIR",
    "PATH",
    "ProgramFiles",
    "LANG",
  ];
  return Object.fromEntries(keep.filter((k) => env[k]).map((k) => [k, env[k]]));
}

async function nodeBinary() {
  const candidates =
    process.platform === "win32"
      ? [path.join(process.env.ProgramFiles || "C:\\Program Files", "nodejs", "node.exe")]
      : ["/usr/bin/node", "/usr/local/bin/node", "/opt/homebrew/bin/node"];
  for (const file of candidates) {
    if (
      await fs.stat(file).then(
        (s) => s.isFile(),
        () => false,
      )
    )
      return file;
  }
  throw new Error(
    "Install Node.js 22.9 or later in a standard location to import OpsCrew projects.",
  );
}

const allow = new Set(["opscrew_app_list", "opscrew_env_list", "opscrew_runner_host_list"]);
// Stdio MCP, one outstanding request. No logging of tool responses or child output.
async function readOpsCrew(file, projectDir, node, launch = spawn) {
  return withMcp(file, projectDir, node, launch, (call) =>
    inventory(projectDir, (name, args) => {
      if (!allow.has(name)) throw Error();
      return call(name, args);
    }),
  );
}

// The saved credentials let OpsCrew offer a hosting account and infer the provider from a token.
async function interviewQuestions(file, projectDir, node, app, launch = spawn, credentials = {}) {
  scope(app, "prod");
  const { validCredential } = require("./runner");
  const extra = {};
  for (const [name, value] of Object.entries(credentials))
    if (validCredential(name) && typeof value === "string" && value) extra[name] = value;
  return withMcp(
    file,
    projectDir,
    node,
    launch,
    // Every question, the advanced settings included (OpsCrew 0.2.18 hides them otherwise); the
    // sidebar shows them only when the person chooses to customize them.
    (call) => call("opscrew_interview_questions", { projectDir, app, advanced: true }),
    extra,
  );
}

async function withMcp(file, projectDir, node, launch, read, extra = {}) {
  if (
    !path.isAbsolute(file) ||
    path.basename(file) !== "opscrew.js" ||
    !path.isAbsolute(projectDir)
  ) {
    throw new Error("Select a trusted OpsCrew dist/opscrew.js and a local repository.");
  }
  const proc = launch(node, [file, "mcp"], {
    env: { ...childEnv(process.env), ...extra },
    cwd: os.homedir(),
    windowsHide: true,
    stdio: ["pipe", "pipe", "ignore"],
  });
  const error = new Error(
    "OpsCrew could not load the requested data. Check the local build and selected app.",
  );
  let failed = false;
  let pending;
  let buffer = "";
  let serial = 0;
  function fail() {
    failed = true;
    pending?.reject(error);
  }
  const timer = setTimeout(fail, 30000);
  proc.on("error", fail).once("close", fail);
  proc.stdin.on("error", fail);
  proc.stdout.setEncoding("utf8");
  proc.stdout.on("error", fail).on("data", (chunk) => {
    buffer += chunk;
    if (buffer.length > 1024 * 1024) return fail();
    const lines = buffer.split("\n");
    buffer = lines.pop();
    for (const line of lines) {
      if (!line.trim()) continue;
      try {
        const response = JSON.parse(line);
        if (response.id == null) continue;
        if (!pending || response.id !== serial || response.error || !response.result) return fail();
        pending.resolve(response.result);
        pending = undefined;
      } catch {
        fail();
      }
    }
  });
  function send(message) {
    proc.stdin.write(JSON.stringify({ jsonrpc: "2.0", ...message }) + "\n");
  }
  function request(method, params) {
    if (failed) throw error;
    return new Promise((resolve, reject) => {
      pending = { resolve, reject };
      send({ id: ++serial, method, params });
    });
  }
  try {
    const init = await request("initialize", {
      protocolVersion: "2025-11-25",
      capabilities: {},
      clientInfo: { name: "opscrew-vscode", version: require("../package.json").version },
    });
    if (init.serverInfo?.name !== "opscrew") throw error;
    send({ method: "notifications/initialized" });
    return await read(async (name, args) => {
      const tool = await request("tools/call", { name, arguments: args });
      if (tool.isError || !tool.structuredContent) throw error;
      return tool.structuredContent;
    });
  } catch {
    throw error;
  } finally {
    clearTimeout(timer);
    proc.stdin.end();
    if (proc.exitCode === null) proc.kill();
  }
}

async function designOptions({ file, root, node, app, env }) {
  scope(app, env);
  return withMcp(file, root, node, spawn, (call) =>
    call("opscrew_design_options", { projectDir: root, app, environment: env }),
  );
}
async function selectDesign({ file, root, node, app, env }, optionId, stillCurrent) {
  scope(app, env);
  if (!/^[a-z0-9][a-z0-9._-]{0,119}$/i.test(optionId)) throw Error("Invalid design.");
  return withMcp(file, root, node, spawn, async (call) => {
    if (!(await stillCurrent())) throw Error("Project changed.");
    const result = await call("opscrew_select_design", {
      projectDir: root,
      app,
      environment: env,
      optionId,
    });
    return { id: result.chosen?.id, file: result.planFile, chosen: result.chosen };
  });
}
module.exports = {
  designOptions,
  selectDesign,
  installations,
  npmRoots,
  nodeBinary,
  readOpsCrew,
  interviewQuestions,
  childEnv,
};
