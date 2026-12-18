"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const path = require("node:path");
const os = require("node:os");
const p = require("../src/project");
const { childEnv, readOpsCrew } = require("../src/engine");
const { controller, markup } = require("../src/extension");
const manifest = require("../package.json");
async function fixture(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "opscrew-test-"));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  return dir;
}
async function write(root, file, contents = "fixture") {
  const f = path.join(root, file);
  await fs.mkdir(path.dirname(f), { recursive: true });
  await fs.writeFile(f, contents);
}
test("local discovery respects app, shared and environment file scopes", async (t) => {
  const root = await fixture(t);
  await write(
    root,
    "opscrew/SECURITY_SCAN.md",
    "| Critical | 1 |\n| High | 4 |\nnever send raw text",
  );
  await write(root, "opscrew/apps/web/architecture.json");
  await write(root, "opscrew/apps/web/requirements.yaml");
  await write(root, "opscrew/apps/web/environments/test/plan.yaml");
  const model = await p.local(root);
  assert.deepEqual(
    model.apps.map((a) => a.id),
    [".", "web"],
  );
  assert.deepEqual(
    model.apps[1].environments.map((e) => e.name),
    ["prod", "test"],
  );
  const files = await p.reports(root, "web", "test");
  assert.equal(files[0].urgent, 5);
  assert.ok(!JSON.stringify(files).includes("never send"));
  assert.ok(files.find((f) => f.id === "interview").shared);
  assert.equal(p.guide(files).find((s) => s.state === "current").id, "review");
  assert.equal(
    p.guide(await p.reports(root, ".", "prod")).find((s) => s.state === "current").id,
    "analyze",
  );
});
test("reject traversal, unsafe selectors and linked artifacts", async (t) => {
  const root = await fixture(t);
  for (const bad of ["../", "-x", "x/y", "host:9", "a b", "a;rm", "a\nb"]) {
    assert.throws(() => p.paths(bad, "prod"));
    assert.throws(() => p.scope(".", bad));
  }
  assert.equal(await p.safe(root, "../outside"), undefined);
  const target = await fixture(t);
  await write(target, "plan.yaml");
  await fs.symlink(
    target,
    path.join(root, "opscrew"),
    process.platform === "win32" ? "junction" : "dir",
  );
  assert.deepEqual(await p.reports(root, ".", "prod"), []);
});
test("guide follows first missing file, including an incomplete workflow", () => {
  const current = (files) =>
    p.guide(files.map((id) => ({ id }))).find((x) => x.state === "current").id;
  assert.equal(current([]), "scan");
  assert.equal(current(["design", "scan"]), "analyze");
  assert.equal(current(["scan", "analyze"]), "interview");
  assert.equal(current(["scan", "analyze", "interview"]), "design");
});
test("inventory allows just three local list calls and discards extra fields", async () => {
  const calls = [];
  const model = await p.inventory("folder", async (name, args) => {
    calls.push(name);
    assert.equal(args.projectDir, "folder");
    return {
      apps: [{}, { key: "api" }, { key: "../bad" }],
      machines: [{ name: "runner", address: "private", arch: "amd64", docker: true }],
      environments: [
        {
          name: "prod",
          target: "hetzner",
          runner: "host",
          runnerHost: "runner",
          from: "main",
          deployed: true,
          secret: "private",
        },
      ],
    };
  });
  assert.deepEqual(calls, [
    "opscrew_runner_host_list",
    "opscrew_app_list",
    "opscrew_env_list",
    "opscrew_env_list",
  ]);
  assert.equal(model.apps[0].environments[0].runner, "runner");
  assert.ok(!JSON.stringify(model).includes("private"));
  assert.deepEqual(
    childEnv({
      HOME: "ok",
      NODE_OPTIONS: "secret",
      HCLOUD_TOKEN: "secret",
      SSH_AUTH_SOCK: "secret",
    }),
    { HOME: "ok" },
  );
});
test("stdio rejects unrelated executables before spawn", async () => {
  let ran = false;
  await assert.rejects(
    readOpsCrew("malicious.js", process.cwd(), process.execPath, () => {
      ran = true;
    }),
  );
  assert.ok(!ran);
});
test("fixed workflow arguments exclude deployment and unknown actions", () => {
  assert.deepEqual(p.argumentsFor("scan", ".", "prod"), ["scan", "--offline"]);
  assert.deepEqual(p.argumentsFor("analyze", ".", "prod"), ["analyze", "--no-ai", "--app", "."]);
  assert.deepEqual(p.argumentsFor("design", "web", "uat"), [
    "design",
    "--app",
    "web",
    "--env",
    "uat",
  ]);
  for (const bad of ["provision", "destroy", "status", "apply", "--help"])
    assert.throws(() => p.argumentsFor(bad, ".", "prod"));
});
test("webview is limited to bundled assets and nonce scripts", () => {
  const html = markup({ cspSource: "vscode-resource:" }, (f) => f);
  assert.match(html, /default-src 'none'/);
  assert.match(html, /nonce-[a-f0-9]{36}/);
  assert.doesNotMatch(html, /unsafe-inline|unsafe-eval|https:/);
});
async function panel(t, configured = true) {
  const root = await fixture(t);
  const memory = new Map([["opscrew.build", path.join(root, "opscrew.js")]]);
  if (!configured) memory.clear();
  await write(root, "opscrew.js");
  const evt = () => ({ dispose() {} });
  const log = { states: [], terminals: [], commands: [], dialogs: 0, errors: [] };
  const api = {
    workspace: {
      isTrusted: true,
      workspaceFolders: [{ uri: { scheme: "file", fsPath: root } }],
      onDidChangeWorkspaceFolders: evt,
    },
    window: {
      registerWebviewViewProvider: evt,
      onDidCloseTerminal: evt,
      showWarningMessage: async () => {
        log.dialogs++;
      },
      showErrorMessage: (m) => log.errors.push(m),
      createTerminal: (opts) => {
        log.terminals.push(opts);
        return { show() {} };
      },
    },
    commands: {
      registerCommand: (id) => {
        log.commands.push(id);
        return evt();
      },
    },
    env: {},
    Uri: { joinPath: () => "file", file: (x) => x },
  };
  const ctx = {
    subscriptions: [],
    globalState: { get: (k, d) => memory.get(k) ?? d, update: (k, v) => memory.set(k, v) },
  };
  const c = controller(api, ctx);
  await c.provider.resolveWebviewView({
    webview: {
      onDidReceiveMessage: evt,
      postMessage: (d) => log.states.push(structuredClone(d)),
      asWebviewUri: () => "",
    },
    onDidDispose: evt,
  });
  return { api, log, c, root };
}
test("activating a project never launches a process or exposes a local path", async (t) => {
  const { log, root } = await panel(t);
  assert.deepEqual(
    [...log.commands].sort(),
    manifest.contributes.commands.map((c) => c.command).sort(),
  );
  assert.equal(log.dialogs, 0);
  assert.equal(log.terminals.length, 0);
  assert.ok(!JSON.stringify(log.states).includes(root));
});
test("sample walkthrough and forged messages never run commands", async (t) => {
  const { log, c } = await panel(t);
  await c.handle({ type: "run", value: "provision" });
  await c.handle({ type: "run", value: "design" });
  await c.handle({ type: "demo" });
  await c.handle({ type: "run", value: "scan" });
  await c.handle({ type: "preview" });
  assert.equal(log.states.at(-1).steps.find((x) => x.state === "current").id, "design");
  await c.handle({ type: "preview" });
  assert.equal(log.states.at(-1).steps.find((x) => x.state === "current").id, "review");
  assert.deepEqual(log.terminals, []);
  assert.equal(log.dialogs, 0);
});
test("cancellation, lost trust, remote context and stale messages cancel execution", async (t) => {
  const { log, api, c } = await panel(t);
  await c.handle({ type: "run", value: "scan" });
  assert.equal(log.dialogs, 1);
  await c.handle({ type: "run", value: "scan", revision: -1 });
  assert.equal(log.dialogs, 1);
  api.window.showWarningMessage = async () => {
    api.workspace.isTrusted = false;
    return "Open terminal";
  };
  await c.handle({ type: "run", value: "scan" });
  api.workspace.isTrusted = true;
  api.env.remoteName = "ssh-remote";
  await c.handle({ type: "run", value: "scan" });
  assert.equal(log.terminals.length, 0);
});
test("approving offline scan requests only the reviewed arguments", async (t) => {
  const { log, api, c, root } = await panel(t);
  api.window.showWarningMessage = async () => "Open terminal";
  await c.handle({ type: "run", value: "scan", path: "untrusted" });
  assert.equal(log.terminals.length, 1);
  const term = log.terminals[0];
  assert.equal(term.cwd, root);
  assert.deepEqual(term.shellArgs, [path.join(root, "opscrew.js"), "scan", "--offline"]);
});

const engine = require("../src/engine");
const interview = require("../src/interview");
async function interviewed(t) {
  const setup = await panel(t);
  const { root, api, log, c } = setup;
  await write(root, "opscrew/SECURITY_SCAN.md");
  await write(root, "opscrew/architecture.json", "{}");
  await c.handle({ type: "refresh" });
  const current = () => log.states.at(-1);
  api.window.showInformationMessage = async () => "Load questions";
  const read = t.mock.method(engine, "interviewQuestions", async () =>
    structuredClone(interview.sample),
  );
  const save = t.mock.method(interview, "save", async (target, answers, check) => {
    assert.equal(target.root, root);
    assert.equal(target.app, ".");
    assert.equal(await check(), true);
    await write(root, "opscrew/requirements.yaml", "fixture");
    return "success";
  });
  await c.handle({ type: "interview", revision: current().revision });
  const { id, questions } = current().interview;
  const answers = Object.fromEntries(
    questions.map((q) => [
      q.id,
      q.kind === "money" ? { amount: 14, currency: "EUR" } : (q.default ?? ""),
    ]),
  );
  const send = () => c.handle({ type: "saveInterview", revision: current().revision, id, answers });
  return { ...setup, current, send, save, read, answers };
}
test("review is scoped, cancellation retains the draft and ten submissions write only once", async (t) => {
  const { api, log, send, save, current, root } = await interviewed(t);
  await send();
  assert.equal(save.mock.callCount(), 0);
  assert.ok(current().interview);
  assert.ok(!JSON.stringify(current()).includes(root));
  api.window.showWarningMessage = async () => "Save requirements";
  await Promise.all(Array.from({ length: 10 }, send));
  assert.equal(save.mock.callCount(), 1);
  assert.equal(current().interview, undefined);
  assert.equal(current().steps.find((s) => s.state === "current").id, "design");
  assert.equal(log.terminals.length, 0);
});
test("a changed requirements file blocks save even after approval", async (t) => {
  const { api, send, save, current, root } = await interviewed(t);
  api.window.showWarningMessage = async () => {
    await write(root, "opscrew/requirements.yaml", "edited elsewhere");
    return "Save requirements";
  };
  await send();
  assert.equal(save.mock.callCount(), 0);
  assert.equal(current().interview.blocked, true);
  assert.equal(
    await fs.readFile(path.join(root, "opscrew/requirements.yaml"), "utf8"),
    "edited elsewhere",
  );
});
test("a disappeared provider blocks the write", async (t) => {
  const { api, send, save, current, read } = await interviewed(t);
  api.window.showWarningMessage = async () => "Save requirements";
  read.mock.mockImplementation(async () => {
    const raw = structuredClone(interview.sample);
    raw.questions.find((q) => q.id === "provider").options.pop();
    return raw;
  });
  await send();
  assert.equal(save.mock.callCount(), 0);
  assert.ok(current().interview.blocked);
});
test("discarding a draft or losing trust never launches the CLI", async (t) => {
  const { api, c, send, save, current } = await interviewed(t);
  await c.handle({ type: "refresh" });
  assert.ok(current().interview);
  api.window.showWarningMessage = async () => "Discard";
  await c.handle({ type: "cancelInterview", revision: current().revision });
  assert.equal(current().interview, undefined);
  await c.handle({ type: "interview", revision: current().revision });
  assert.ok(current().interview);
  api.workspace.isTrusted = false;
  await send();
  assert.equal(current().interview, undefined);
  assert.equal(save.mock.callCount(), 0);
});
test("unknown completion requires inspection before any retry", async (t) => {
  const { api, send, save, current } = await interviewed(t);
  api.window.showWarningMessage = async () => "Save requirements";
  save.mock.mockImplementation(async () => "unknown");
  await send();
  assert.match(current().note, /unknown/);
  assert.equal(current().interview.blocked, true);
  await send();
  assert.equal(save.mock.callCount(), 1);
});

const design = require("../src/design");
async function comparing(t) {
  const setup = await panel(t);
  const { root, c, api, log } = setup;
  await write(root, "opscrew/SECURITY_SCAN.md");
  await write(root, "opscrew/architecture.json", "{}");
  await write(root, "opscrew/requirements.yaml", "provider: hetzner");
  const current = () => log.states.at(-1);
  const click = (type, extra = {}) => c.handle({ type, revision: current().revision, ...extra });
  api.window.showInformationMessage = async () => "Load estimates";
  api.window.showWarningMessage = async () => "Save plan";
  const preview = t.mock.method(engine, "designOptions", async () =>
    structuredClone(design.sample),
  );
  const select = t.mock.method(engine, "selectDesign", async (target, id, check) => {
    assert.equal(id, "medium");
    assert.equal(target.env, "prod");
    assert.equal(await check(), true);
    await write(root, "opscrew/plan.yaml", "provider: hetzner");
    return { file: "opscrew/plan.yaml", id, chosen: design.sample.options[1] };
  });
  await click("refresh");
  await click("compareDesigns");
  const id = current().comparison.id;
  const choose = (optionId = "medium") => click("chooseDesign", { id, optionId });
  return { ...setup, current, choose, preview, select, click };
}
test("saving the second option is explicit, scoped and single-use", async (t) => {
  const { select, choose, current, api, log } = await comparing(t);
  await choose("injected");
  assert.equal(select.mock.callCount(), 0);
  api.window.showWarningMessage = async () => undefined;
  await choose();
  assert.ok(current().comparison);
  assert.equal(select.mock.callCount(), 0);
  api.window.showWarningMessage = async () => "Save plan";
  await Promise.all(Array.from({ length: 10 }, () => choose()));
  assert.equal(select.mock.callCount(), 1);
  assert.equal(current().comparison, undefined);
  assert.equal(current().steps.find((s) => s.state === "current").id, "review");
  assert.equal(log.terminals.length, 0);
});
test("a stale quote cannot be saved after its price changes", async (t) => {
  const { preview, select, choose, current } = await comparing(t);
  preview.mock.mockImplementation(async () => {
    const raw = structuredClone(design.sample);
    raw.options[1].cost.monthly.amount += 1;
    return raw;
  });
  await choose();
  assert.equal(current().comparison.blocked, true);
  assert.equal(select.mock.callCount(), 0);
});
test("a changed plan prevents a fresh quote or write", async (t) => {
  const { root, select, choose, preview, current } = await comparing(t);
  await write(root, "opscrew/plan.yaml", "edited by a teammate");
  await choose();
  assert.equal(preview.mock.callCount(), 1);
  assert.equal(select.mock.callCount(), 0);
  assert.equal(current().comparison.blocked, true);
});
test("closing the comparison invalidates old selection messages", async (t) => {
  const { select, choose, click } = await comparing(t);
  await click("closeDesign");
  await click("compareDesigns");
  await choose();
  assert.equal(select.mock.callCount(), 0);
});
test("a failed acknowledgement never silently retries a design", async (t) => {
  const { select, choose, current } = await comparing(t);
  select.mock.mockImplementation(async () => {
    throw Error("private");
  });
  await choose();
  await choose();
  assert.equal(select.mock.callCount(), 1);
  assert.ok(current().comparison.blocked);
  assert.ok(!JSON.stringify(current()).includes("private"));
});

test("local checks use fixed targets, report progress and block duplicate requests", async (t) => {
  const { c, api, log } = await panel(t);
  const checks = require("../src/checks");
  const request = (value) =>
    c.handle({ type: "localCheck", value, revision: log.states.at(-1).revision });
  const action = t.mock.method(checks, "run", async (target, kind, current) => {
    assert.equal(kind, "scan");
    assert.equal(current(), true);
    assert.equal(log.states.at(-1).checking, "scan");
    return { status: "partial", title: "Limited coverage", detail: "One skipped" };
  });
  await request("scan");
  await request("provision");
  assert.equal(action.mock.callCount(), 0);
  api.window.showWarningMessage = async () => "Run check";
  await Promise.all([request("scan"), request("scan")]);
  assert.equal(action.mock.callCount(), 1);
  assert.equal(log.states.at(-1).checkResult.status, "partial");
  await c.handle({ type: "demo" });
  await request("scan");
  assert.equal(action.mock.callCount(), 1);
  assert.equal(log.states.at(-1).checkResult, undefined);
});

test("fresh profile offers a manual setup guide without running or installing a CLI", async (t) => {
  const { api, c, log } = await panel(t, false);
  assert.equal(log.states.at(-1).configured, false);
  const opened = [];
  api.commands.executeCommand = async (...args) => opened.push(args);
  api.window.showQuickPick = async (items) => items.find((item) => item.guide);
  await c.handle({ type: "engine" });
  assert.equal(opened[0][0], "markdown.showPreview");
  assert.equal(log.states.at(-1).configured, false);
  assert.deepEqual(log.terminals, []);
  assert.deepEqual(log.errors, []);
});
test("manual npm install is discoverable but must be selected explicitly", async (t) => {
  const { api, c, log, root } = await panel(t, false);
  const cli = path.join(root, "npm", "node_modules", "opscrew", "dist", "opscrew.js");
  await write(root, "npm/node_modules/opscrew/dist/opscrew.js");
  assert.equal((await engine.installations(root, [])).length, 0);
  const candidates = await engine.installations(root, [path.join(root, "npm", "node_modules")]);
  assert.deepEqual(candidates, [{ label: "OpsCrew (npm)", detail: cli }]);
  api.window.showQuickPick = async () => candidates[0];
  await c.handle({ type: "engine" });
  assert.equal(log.states.at(-1).configured, true);
  assert.deepEqual(log.terminals, []);
  assert.ok(!JSON.stringify(log.states).includes(cli));
});
