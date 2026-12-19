"use strict";
const fs = require("node:fs/promises");
const path = require("node:path");
const valid = (s) => typeof s === "string" && /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,62}$/.test(s);
function scope(app, env) {
  if ((app !== "." && !valid(app)) || !valid(env)) throw Error("Invalid app or environment.");
  const base = app === "." ? "opscrew" : "opscrew/apps/" + app;
  const target = env === "prod" ? base : base + "/environments/" + env;
  return { base, target };
}
function paths(app, env) {
  const { base, target } = scope(app, env);
  return {
    scan: "opscrew/SECURITY_SCAN.md",
    analyze: base + "/architecture.json",
    architecture: base + "/ARCHITECTURE.md",
    interview: target + "/requirements.yaml",
    design: target + "/plan.yaml",
    runbook: target + "/RUNBOOK.md",
    security: target + "/SECURITY_REPORT.md",
  };
}
const labels = {
  scan: "Security scan",
  analyze: "Application analysis",
  architecture: "Architecture",
  interview: "Requirements",
  design: "Deployment plan",
  runbook: "Runbook",
  security: "Security report",
};
// Restrict file operations to known relative artifacts. Reject links at every level.
async function safe(root, rel, kind = "file") {
  if (
    !path.isAbsolute(root) ||
    !rel ||
    rel.split("/").some((x) => !x || x === "." || x === ".." || /[\\:]/.test(x))
  )
    return;
  let current = root;
  try {
    let item;
    for (const part of rel.split("/")) {
      current = path.join(current, part);
      item = await fs.lstat(current);
      if (item.isSymbolicLink()) return;
    }
    if (kind === "dir" ? item.isDirectory() : item.isFile() && item.nlink === 1) return current;
  } catch {
    return;
  }
}
async function dirs(root, rel) {
  const directory = await safe(root, rel, "dir");
  if (!directory) return [];
  return (await fs.readdir(directory, { withFileTypes: true }))
    .filter((d) => d.isDirectory() && valid(d.name))
    .map((d) => d.name)
    .sort();
}
async function local(root) {
  const apps = [];
  for (const id of [".", ...(await dirs(root, "opscrew/apps"))]) {
    const { base } = scope(id, "prod");
    const names = await dirs(root, base + "/environments");
    if ((await safe(root, base + "/plan.yaml")) || (await safe(root, base + "/requirements.yaml")))
      names.unshift("prod");
    apps.push({ id, environments: names.map((name) => ({ name })) });
  }
  return { apps, runners: [], loaded: false };
}
async function inventory(projectDir, call) {
  const { machines } = await call("opscrew_runner_host_list", { projectDir });
  const { apps } = await call("opscrew_app_list", { projectDir });
  if (!Array.isArray(apps) || !Array.isArray(machines)) throw Error("Invalid inventory.");
  const model = {
    apps: [],
    loaded: true,
    runners: machines
      .filter((m) => valid(m.name))
      .map((m) => ({
        name: m.name,
        arch: ["amd64", "arm64"].includes(m.arch) ? m.arch : "",
        docker: !!m.docker,
        environments: Array.isArray(m.environments) ? m.environments.filter(valid) : [],
      })),
  };
  for (const app of apps) {
    const id = app.key ?? ".";
    if (id !== "." && !valid(id)) continue;
    const { environments } = await call("opscrew_env_list", { projectDir, app: id });
    model.apps.push({
      id,
      environments: environments
        .filter((e) => valid(e.name))
        .map((e) => ({
          name: e.name,
          target: valid(e.target) ? e.target : "",
          runner: valid(e.runnerHost) ? e.runnerHost : valid(e.runner) ? e.runner : "",
          source: valid(e.from) ? e.from : "",
          deployed: e.deployed === true,
        })),
    });
  }
  if (!model.apps.length) model.apps.push({ id: ".", environments: [] });
  return model;
}
const steps = [
  [
    "scan",
    "Scan repository",
    "Run offline scan",
    "Check the repository with local scanners. Offline mode skips online dependency checks.",
  ],
  [
    "analyze",
    "Analyze app",
    "Analyze locally",
    "Identify frameworks and services and write the architecture report without a model.",
  ],
  [
    "interview",
    "Set requirements",
    "Start interview",
    "Choose traffic, budget and hosting in the sidebar. Review the shared requirements before saving.",
  ],
  [
    "design",
    "Design deployment",
    "Compare options",
    "Review hosting alternatives and estimated cost with OpsCrew. Select a design to write the plan.",
  ],
  [
    "review",
    "Review plan",
    "Open plan",
    "Check the target, cost, storage and pending changes. A saved plan does not authorize deployment.",
  ],
];
function guide(files) {
  const done = new Set(files.map((f) => f.id));
  const active = steps.findIndex(([id]) => !done.has(id));
  return steps.map(([id, title, action, body], i) => ({
    id,
    title,
    action,
    body,
    state: i === active ? "current" : i < active ? "done" : "waiting",
  }));
}
async function reports(root, app, env) {
  const map = paths(app, env);
  const files = [];
  for (const [id, rel] of Object.entries(map)) {
    const file = await safe(root, rel);
    if (file) {
      const report = { id, title: labels[id], file: path.basename(rel) };
      if (id === "scan") {
        const handle = await fs.open(file, "r").catch(() => null);
        if (handle)
          try {
            const { buffer, bytesRead } = await handle.read(Buffer.alloc(4096), 0, 4096, 0);
            const rows = buffer.toString("utf8", 0, bytesRead);
            const high = /^\| High \| (\d{1,8}) \|\s*$/m.exec(rows);
            const critical = /^\| Critical \| (\d{1,8}) \|\s*$/m.exec(rows);
            if (high && critical) report.urgent = Number(high[1]) + Number(critical[1]);
          } finally {
            await handle.close();
          }
      }
      files.push(report);
    }
  }
  if (env !== "prod" && !files.some((f) => f.id === "interview")) {
    const shared = paths(app, "prod").interview;
    if (await safe(root, shared))
      files.push({
        id: "interview",
        title: "Shared requirements",
        file: path.basename(shared),
        shared: true,
      });
  }
  return files;
}
function argumentsFor(action, app, environment, value) {
  scope(app, environment);
  const which = ["--app", app];
  switch (action) {
    case "scan":
      return ["scan", "--offline"];
    case "analyze":
      return ["analyze", "--no-ai", ...which];
    case "interview":
      return ["interview", ...which];
    case "design":
      return ["design", ...which, "--env", environment];
    // Adapt prepares changes on its own branch and asks before each commit,
    // push and pull request. The pull request action never starts the model.
    case "prepare":
      return ["adapt", ...which, "--env", environment, "--no-push", "--no-ai"];
    case "prepareAi":
      return ["adapt", ...which, "--env", environment, "--no-push"];
    case "pullRequest":
      return ["adapt", ...which, "--env", environment, "--no-ai"];
    // Plans and runs the policy checks only. Never --approve, --confirm or --yes.
    case "planInfra":
      return ["provision", ...which, "--env", environment, "--plan-only"];
    // Fresh observations of a deployment. Read-only in the deployment.
    case "liveStatus":
      return ["status", ...which, "--env", environment];
    case "verify":
      return ["verify", ...which, "--env", environment];
    case "logs":
      return ["logs", ...which, "--env", environment];
    // Production-changing operations. OpsCrew asks again in the terminal; the
    // sidebar never passes --confirm or --yes.
    case "apply":
    {
      const hashes = Array.isArray(value) ? value : [value];
      if (!hashes.length || hashes.length > 10 || !hashes.every((h) => typeof h === "string" && /^[a-f0-9]{64}$/.test(h)))
        throw Error("Invalid plan hash.");
      return ["provision", ...which, "--env", environment, ...hashes.flatMap((h) => ["--approve", h])];
    }
    // After a sidebar apply: OpsCrew finds no infrastructure change, then asks for the production
    // values in the terminal and stores the deploy secrets. No --approve: it asks for each plan.
    case "finish":
      return ["provision", ...which, "--env", environment];
    case "rollback":
      return ["rollback", ...which, "--env", environment];
    case "snapshots":
      return ["snapshot", "list", ...which, "--env", environment];
    case "restore":
      if (typeof value !== "string" || !/^[0-9A-Za-z]{1,64}$/.test(value))
        throw Error("A snapshot ID has only letters and digits.");
      return ["restore", value, ...which, "--env", environment];
    case "drill":
      return ["restore", "--drill", ...which, "--env", environment];
    default:
      throw Error("Unsupported workflow action.");
  }
}
module.exports = { scope, paths, guide, valid, safe, local, inventory, reports, argumentsFor };
