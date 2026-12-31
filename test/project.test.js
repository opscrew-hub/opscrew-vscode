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
  const log = { states: [], terminals: [], commands: [], dialogs: 0, errors: [], providers: {} };
  const api = {
    workspace: {
      isTrusted: true,
      workspaceFolders: [{ uri: { scheme: "file", fsPath: root } }],
      onDidChangeWorkspaceFolders: evt,
      registerTextDocumentContentProvider: (scheme, provider) => {
        log.providers[scheme] = provider;
        return evt();
      },
    },
    window: {
      registerWebviewViewProvider: evt,
      onDidCloseTerminal: evt,
      showWarningMessage: async () => {
        log.dialogs++;
      },
      showErrorMessage: (m) => log.errors.push(m),
      showInformationMessage: async () => undefined,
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
    secrets: {
      get: async (k) => secrets.get(k),
      store: async (k, v) => void secrets.set(k, v),
      delete: async (k) => void secrets.delete(k),
    },
  };
  const secrets = new Map();
  const c = controller(api, ctx);
  await c.provider.resolveWebviewView({
    webview: {
      onDidReceiveMessage: evt,
      postMessage: (d) => log.states.push(structuredClone(d)),
      asWebviewUri: () => "",
    },
    onDidDispose: evt,
  });
  return { api, log, c, root, secrets, memory };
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

// Planned files: diffs through a fake Git extension, and the separate adapt actions.
const planText =
  "codeChanges:\n  - id: one\n    path: Dockerfile\n    kind: dockerfile\n    status: applied\n    reason: Build it.\n  - id: two\n    path: src/api.ts\n    kind: health-endpoint\n    status: pending\n    reason: Add a route.\n";
function fakeGit(root, { name = "opscrew/prepare-deploy", subject, upstream, ahead = 0 } = {}) {
  const file = (rel) => ({ fsPath: path.join(root, ...rel.split("/")) });
  const repo = {
    state: {
      HEAD: { name, commit: "a".repeat(40), upstream, ahead },
      indexChanges: [],
      workingTreeChanges: [{ uri: file("Dockerfile"), status: 7 }],
      untrackedChanges: [],
    },
    status: async () => {},
    getMergeBase: async () => undefined,
    diffBetween: async () => [],
    getCommit: async () => ({ message: (subject ?? "chore(opscrew): prepare app for deployment") + "\n\nbody" }),
  };
  const api = {
    getRepository: () => repo,
    toGitUri: (uri, ref) => ({ git: uri.fsPath ?? uri, ref }),
  };
  return { getExtension: () => ({ isActive: true, exports: { enabled: true, getAPI: () => api } }) };
}
async function planned(t, gitOptions) {
  const setup = await panel(t);
  const { api, root, c, log } = setup;
  await write(root, "opscrew/plan.yaml", planText);
  await write(root, "Dockerfile", "FROM node");
  if (gitOptions !== false) api.extensions = fakeGit(root, gitOptions);
  api.ThemeIcon = class {
    constructor(id) {
      this.id = id;
    }
  };
  api.Uri.from = (parts) => ({ ...parts });
  api.Range = class {};
  api.workspace.openTextDocument = async () => ({
    isDirty: false,
    getText: () => planText,
    positionAt: (n) => n,
  });
  log.opened = [];
  log.executed = [];
  api.window.showTextDocument = async (doc, options) => log.opened.push(options);
  api.commands.executeCommand = async (...args) => log.executed.push(args);
  setup.pick = (choose) => {
    api.window.createQuickPick = () => {
      const handlers = {};
      const pick = {
        selectedItems: [],
        onDidAccept: (f) => (handlers.accept = f),
        onDidTriggerItemButton: (f) => (handlers.button = f),
        onDidHide: (f) => (handlers.hide = f),
        dispose() {},
        show() {
          log.items = pick.items;
          log.placeholder = pick.placeholder;
          choose(pick, handlers);
        },
      };
      return pick;
    };
  };
  await c.handle({ type: "refresh" });
  setup.send = (type) => c.handle({ type, revision: log.states.at(-1).revision });
  return setup;
}
test("planned files open a native diff only for a path Git reports as changed", async (t) => {
  const { log, send, pick, root } = await planned(t, { name: "feature" });
  pick((p, on) => {
    p.selectedItems = [p.items[0]];
    on.accept();
  });
  await send("plannedFiles");
  assert.deepEqual(
    log.items.map((i) => i.description),
    ["applied · dockerfile · new file", "pending · health-endpoint · no diff"],
  );
  assert.match(log.placeholder, /the last commit/);
  const [command, left, right, title] = log.executed[0];
  assert.equal(command, "vscode.diff");
  assert.equal(left.scheme, "opscrew-preview");
  assert.equal(right, path.join(root, "Dockerfile"));
  assert.equal(title, "Dockerfile · new file");
  assert.equal(log.providers["opscrew-preview"].provideTextDocumentContent(left), "");
  assert.deepEqual(log.terminals, []);
  // A pending item with no change, or the item button, opens the plan entry.
  pick((p, on) => {
    p.selectedItems = [p.items[1]];
    on.accept();
  });
  await send("plannedFiles");
  pick((p, on) => on.button({ item: p.items[0] }));
  await send("plannedFiles");
  assert.equal(log.executed.length, 1);
  assert.equal(log.opened.length, 2);
});
test("planned files fall back to plan entries without Git and never follow links", async (t) => {
  const { log, send, pick } = await planned(t, false);
  pick((p, on) => {
    p.selectedItems = [p.items[0]];
    on.accept();
  });
  await send("plannedFiles");
  assert.match(log.placeholder, /Git extension/);
  assert.equal(log.executed.length, 0);
  assert.equal(log.opened.length, 1);
  const linked = await planned(t);
  // A hard link works on Windows without extra privileges and is refused like a symlink.
  await fs.rm(path.join(linked.root, "Dockerfile"));
  await write(linked.root, "other.txt");
  await fs.link(path.join(linked.root, "other.txt"), path.join(linked.root, "Dockerfile"));
  linked.pick((p, on) => {
    p.selectedItems = [p.items[0]];
    on.accept();
  });
  await linked.send("plannedFiles");
  assert.equal(linked.log.executed.length, 0);
  assert.match(linked.log.errors[0], /unavailable or linked/);
});
test("prepare changes is explicit and defaults to no model and no push", async (t) => {
  const { log, api, send, root } = await planned(t);
  let offered;
  api.window.showQuickPick = async (items) => {
    offered = items;
    return undefined;
  };
  await send("prepareChanges");
  assert.equal(offered.length, 2);
  assert.equal(log.terminals.length, 0);
  api.window.showQuickPick = async (items) => items[0];
  api.window.showWarningMessage = async () => undefined;
  await send("prepareChanges");
  assert.equal(log.terminals.length, 0);
  let detail;
  api.window.showWarningMessage = async (m, o) => {
    detail = o.detail;
    return "Open terminal";
  };
  await send("prepareChanges");
  assert.deepEqual(log.terminals[0].shellArgs, [
    path.join(root, "opscrew.js"),
    "adapt",
    "--app",
    ".",
    "--env",
    "prod",
    "--no-push",
    "--no-ai",
  ]);
  assert.match(detail, /No model is called/);
  api.window.showQuickPick = async (items) => items[1];
  await send("prepareChanges");
  assert.equal(log.terminals.length, 1, "a second task for the same project is refused");
});
test("the pull request action needs OpsCrew's unpushed commit on its branch", async (t) => {
  for (const options of [
    false,
    { name: "main" },
    { subject: "fix: something else" },
    { upstream: { name: "x" }, ahead: 0 },
  ]) {
    const { log, api, send } = await planned(t, options);
    api.window.showWarningMessage = async () => "Open terminal";
    assert.equal(log.states.at(-1).pullRequest, false);
    await send("pullRequest");
    assert.equal(log.terminals.length, 0);
  }
  const { log, api, send, root } = await planned(t, { upstream: { name: "x" }, ahead: 1 });
  assert.equal(log.states.at(-1).pullRequest, true);
  api.window.showWarningMessage = async () => "Open terminal";
  await send("pullRequest");
  assert.deepEqual(log.terminals[0].shellArgs, [
    path.join(root, "opscrew.js"),
    "adapt",
    "--app",
    ".",
    "--env",
    "prod",
    "--no-ai",
  ]);
});
test("the sample shows a planned diff without touching the project", async (t) => {
  const { log, api, c, pick } = await planned(t);
  await c.handle({ type: "demo" });
  await c.handle({ type: "preview" });
  await c.handle({ type: "preview" });
  const revision = () => log.states.at(-1).revision;
  pick((p, on) => {
    p.selectedItems = [p.items[0]];
    on.accept();
  });
  await c.handle({ type: "plannedFiles", revision: revision() });
  const [, left, right] = log.executed[0];
  assert.match(log.providers["opscrew-preview"].provideTextDocumentContent(right), /Sample only/);
  assert.equal(left.path, "/empty/Dockerfile");
  await c.handle({ type: "prepareChanges", revision: revision() });
  api.window.showWarningMessage = async () => "Open terminal";
  await c.handle({ type: "pullRequest", revision: revision() });
  assert.deepEqual(log.terminals, []);
  assert.equal(log.opened.length, 0);
});

// Infrastructure plans: plan in a reviewed terminal, review read-only.
test("planning infrastructure is reviewed and never approves", async (t) => {
  const { log, api, send, root, c } = await planned(t);
  assert.deepEqual(log.states.at(-1).infrastructure, { total: 0, invalid: 0, latest: undefined });
  let detail;
  api.window.showWarningMessage = async (m, o) => {
    detail = o.detail;
    return "Open terminal";
  };
  await send("planInfra");
  const args = log.terminals[0].shellArgs;
  assert.deepEqual(args, [path.join(root, "opscrew.js"), "provision", "--app", ".", "--env", "prod", "--plan-only"]);
  assert.ok(!args.some((a) => ["--approve", "--confirm", "--yes"].includes(a)));
  assert.match(detail, /Changes no infrastructure/);
  await c.handle({ type: "reviewInfra", revision: log.states.at(-1).revision });
  assert.equal(log.terminals.length, 1);
});
test("saved plans reach the sidebar as summaries and the review is read-only", async (t) => {
  const { log, api, send, root, c } = await planned(t);
  await write(
    root,
    ".opscrew/plans/2026-12-18T10-00-00-000Z.tfplan.json",
    JSON.stringify({
      planHash: "e".repeat(64),
      createdAt: new Date(Date.now() + 60000).toISOString(),
      changes: [{ address: "hcloud_server.app", type: "hcloud_server", action: "delete" }],
      counts: { create: 0, update: 0, delete: 1, replace: 0 },
      hasDestroy: true,
      policy: [{ title: "Protect data", severity: "critical", passed: false, message: "Volume deleted." }],
      planJson: { token: "hidden-value" },
    }),
  );
  await c.handle({ type: "refresh" });
  const card = log.states.at(-1).infrastructure;
  assert.equal(card.latest.status, "ready");
  assert.equal(card.latest.severe, 1);
  assert.equal(card.latest.hash, "e".repeat(12));
  assert.ok(!JSON.stringify(log.states).includes("hidden-value"));
  assert.ok(!JSON.stringify(log.states).includes("hcloud_server.app"));
  let shown;
  api.window.showQuickPick = async (items, options) => {
    shown = { items, options };
  };
  await send("reviewInfra");
  assert.deepEqual(
    shown.items.map((i) => i.label),
    ["Failed policy checks", "$(warning) Protect data", "Resource changes", "$(diff-removed) hcloud_server.app"],
  );
  assert.match(shown.options.placeHolder, /read-only/);
  assert.deepEqual(log.terminals, []);
});
test("the sample shows an infrastructure plan without running anything", async (t) => {
  const { log, api, c } = await panel(t);
  await c.handle({ type: "demo" });
  assert.equal(log.states.at(-1).infrastructure, undefined);
  await c.handle({ type: "preview" });
  await c.handle({ type: "preview" });
  const card = log.states.at(-1).infrastructure;
  assert.equal(card.latest.destroy, true);
  let items;
  api.window.showQuickPick = async (list) => {
    items = list;
  };
  await c.handle({ type: "reviewInfra", revision: log.states.at(-1).revision });
  assert.ok(items.some((i) => /replace/.test(i.description || "")));
  await c.handle({ type: "planInfra", revision: log.states.at(-1).revision });
  assert.deepEqual(log.terminals, []);
});

// Deployment progress: recorded history plus reviewed live checks.
test("recorded deployment progress is labelled as history and checks are read-only", async (t) => {
  const { log, api, root, c, send } = await planned(t);
  await write(
    root,
    ".opscrew/state.json",
    JSON.stringify({
      schemaVersion: 1,
      phases: { provision: { status: "failed", at: "2026-12-18T09:00:00.000Z", summary: "quota reached" } },
    }),
  );
  await c.handle({ type: "refresh" });
  const record = log.states.at(-1).deployment;
  assert.equal(record.failed, "provision");
  assert.equal(record.phases[0].summary, "quota reached");
  await fs.copyFile(fakeMcp, path.join(root, "opscrew.js"));
  const picks = [];
  api.window.showQuickPick = async (items, options) => {
    picks.push(options.title);
    return items.find((i) => i.label === "Last hour");
  };
  await send("liveCheck");
  await c.handle({ type: "liveCheck", value: "__proto__", revision: log.states.at(-1).revision });
  await c.handle({ type: "liveCheck", value: "destroy", revision: log.states.at(-1).revision });
  assert.equal(log.states.at(-1).run, undefined);
  await c.handle({ type: "liveCheck", value: "logs", revision: log.states.at(-1).revision });
  const state = await until(log, (s) => s.run?.state === "done");
  // The check runs in the sidebar, with the chosen range only, and opens no terminal.
  assert.equal(state.run.check, true);
  assert.deepEqual(state.run.steps, ["Reading logs"]);
  assert.match(state.run.report, /^opscrew_logs report .*"since":"1h"/);
  assert.match(state.run.headline, /report is below/);
  assert.deepEqual(log.terminals, []);
  assert.deepEqual(picks, ["OpsCrew · Logs · . / prod"]);
  assert.deepEqual(log.errors, []);
});
test("each live check runs its own read-only tool, and Stop ends one at once", async (t) => {
  const { log, api, root, c } = await planned(t);
  await fs.copyFile(fakeMcp, path.join(root, "opscrew.js"));
  const rev = () => log.states.at(-1).revision;
  api.window.showQuickPick = async (items) => items.find((i) => i.label === "Deep check");
  for (const [value, tool] of [
    ["liveStatus", "opscrew_status"],
    ["verify", "opscrew_verify"],
    ["drift", "opscrew_drift"],
    ["advise", "opscrew_advise"],
    ["secure", "opscrew_secure"],
  ]) {
    await c.handle({ type: "liveCheck", value, revision: rev() });
    const state = await until(log, (s) => s.run?.state === "done");
    assert.match(state.run.report, new RegExp("^" + tool + " report"));
    if (value === "secure") assert.match(state.run.report, /"deep":true/);
    await c.handle({ type: "dismissRun", job: state.run.id });
  }
  // A service that never answers: Stop needs no confirmation for a check.
  api.window.showQuickPick = async (items) => items.find((i) => i.service);
  api.window.showInputBox = async (o) => {
    assert.ok(o.validateInput("../x"));
    return "slow";
  };
  api.window.showWarningMessage = async () => {
    throw Error("no confirmation for a check");
  };
  await c.handle({ type: "liveCheck", value: "logs", revision: rev() });
  let state = await until(log, (s) => s.run?.steps.length === 1);
  assert.equal(state.run.canStop, true);
  await c.handle({ type: "stopRun", job: state.run.id });
  state = await until(log, (s) => s.run?.state === "failed");
  assert.equal(state.run.headline, "Stopped. The check changed nothing.");
  assert.deepEqual(log.errors, []);
});
test("the sample shows a recorded failure and runs no live check", async (t) => {
  const { log, c } = await panel(t);
  await c.handle({ type: "demo" });
  await c.handle({ type: "preview" });
  await c.handle({ type: "preview" });
  assert.equal(log.states.at(-1).deployment.failed, "verify");
  await c.handle({ type: "liveCheck", value: "verify", revision: log.states.at(-1).revision });
  assert.deepEqual(log.terminals, []);
});

// Approved operations: apply exactly the reviewed plan, recover through OpsCrew's prompts.
function savedPlan(extra = {}) {
  return JSON.stringify({
    planHash: "f".repeat(64),
    createdAt: new Date(Date.now() + 60000).toISOString(),
    changes: [{ address: "hcloud_server.app", type: "hcloud_server", action: "create" }],
    counts: { create: 1, update: 0, delete: 0, replace: 0 },
    hasDestroy: false,
    policy: [],
    ...extra,
  });
}
test("apply runs OpsCrew for exactly the reviewed hash and refuses a changed plan", async (t) => {
  const { log, api, root, c } = await planned(t);
  const sidecar = ".opscrew/plans/2026-12-18T10-00-00-000Z.tfplan.json";
  await write(root, sidecar, savedPlan());
  await c.handle({ type: "refresh" });
  const rev = () => log.states.at(-1).revision;
  assert.equal(log.states.at(-1).infrastructure.latest.applicable, true);
  let dialogs = 0;
  api.window.showWarningMessage = async (m, o) => {
    dialogs++;
    assert.match(o.detail, new RegExp("f".repeat(64)));
    return "Apply in terminal";
  };
  await c.handle({ type: "applyInfra", value: "0".repeat(12), revision: rev() });
  assert.equal(dialogs, 0, "a hash the user did not see is ignored");
  await c.handle({ type: "applyInfra", value: "f".repeat(12), revision: rev() });
  const args = log.terminals[0].shellArgs.slice(1);
  assert.deepEqual(args, ["provision", "--app", ".", "--env", "prod", "--approve", "f".repeat(64)]);
  assert.ok(!args.includes("--confirm") && !args.includes("--yes"));
  // A plan applied (or replaced) while the dialog was open is refused.
  const second = await planned(t);
  await write(second.root, sidecar, savedPlan());
  await second.c.handle({ type: "refresh" });
  second.api.window.showWarningMessage = async () => {
    await write(second.root, sidecar, savedPlan({ appliedAt: new Date().toISOString() }));
    return "Apply in terminal";
  };
  await second.c.handle({ type: "applyInfra", value: "f".repeat(12), revision: second.log.states.at(-1).revision });
  assert.deepEqual(second.log.terminals, []);
  assert.match(second.log.errors[0], /plan changed/);
  await second.c.handle({ type: "refresh" });
  assert.equal(second.log.states.at(-1).infrastructure.latest.applicable, false);
});
test("recovery offers OpsCrew's own commands and validates the snapshot ID", async (t) => {
  const { log, api, root, c } = await planned(t);
  const rev = () => log.states.at(-1).revision;
  api.window.showQuickPick = async () => {
    throw Error("not offered before provisioning");
  };
  await c.handle({ type: "recover", revision: rev() });
  log.errors.length = 0;
  await write(
    root,
    ".opscrew/state.json",
    JSON.stringify({ schemaVersion: 1, phases: { provision: { status: "ok", at: "2026-12-18T09:00:00.000Z" } } }),
  );
  await c.handle({ type: "refresh" });
  let pick = "restore";
  let id = "../../etc";
  api.window.showQuickPick = async (items) => items.find((i) => i.id === pick);
  api.window.showInputBox = async (options) => {
    assert.equal(options.validateInput(id), "A snapshot ID has only letters and digits.");
    return id;
  };
  api.window.showWarningMessage = async () => "Open terminal";
  await c.handle({ type: "recover", revision: rev() });
  assert.deepEqual(log.terminals, []);
  id = "20261218T090000Z";
  api.window.showInputBox = async () => id;
  await c.handle({ type: "recover", revision: rev() });
  assert.deepEqual(log.terminals[0].shellArgs.slice(1), ["restore", id, "--app", ".", "--env", "prod"]);
  const second = await planned(t);
  await write(
    second.root,
    ".opscrew/state.json",
    JSON.stringify({ schemaVersion: 1, phases: { provision: { status: "ok", at: "2026-12-18T09:00:00.000Z" } } }),
  );
  await second.c.handle({ type: "refresh" });
  for (const [choice, expected] of [
    ["rollback", ["rollback", "--app", ".", "--env", "prod"]],
  ]) {
    second.api.window.showQuickPick = async (items) => items.find((i) => i.id === choice);
    second.api.window.showWarningMessage = async () => "Open terminal";
    await second.c.handle({ type: "recover", revision: second.log.states.at(-1).revision });
    const last = second.log.terminals.at(-1).shellArgs.slice(1);
    assert.deepEqual(last, expected);
    assert.ok(!last.includes("--confirm") && !last.includes("--yes"));
  }
  assert.deepEqual(require("../src/project").argumentsFor("drill", "web", "uat"), [
    "restore",
    "--drill",
    "--app",
    "web",
    "--env",
    "uat",
  ]);
});

// Sidebar runs: OpsCrew's approval forms as cards, progress in the view, credentials only in the
// run's own process.
const fakeMcp = path.join(__dirname, "..", "fixtures", "fake-mcp", "opscrew.js");
async function until(log, check) {
  for (let i = 0; i < 400; i++) {
    const state = log.states.at(-1);
    // A finished run refreshes the view; the buttons stay disabled until that ends.
    if (state && !state.busy && check(state)) return state;
    await new Promise((r) => setTimeout(r, 25));
  }
  throw Error("timed out: " + JSON.stringify(log.states.at(-1)?.run));
}
async function saveCredential(setup, name, value) {
  const { api, c, log } = setup;
  api.window.showQuickPick = async (items) => items.find((i) => i.name === name);
  api.window.showInputBox = async (options) => {
    assert.equal(options.password, true);
    return value;
  };
  await c.handle({ type: "credentials", revision: log.states.at(-1).revision });
}
test("credentials live in secret storage and never reach the view", async (t) => {
  const setup = await planned(t);
  const { api, c, log, secrets, memory } = setup;
  await saveCredential(setup, "HCLOUD_TOKEN", "  hc-secret-value ");
  assert.equal(secrets.get("opscrew.credential.HCLOUD_TOKEN"), "hc-secret-value");
  assert.deepEqual(memory.get("opscrew.credentialNames"), ["HCLOUD_TOKEN"]);
  assert.equal(log.states.at(-1).credentials, 1);
  assert.ok(!JSON.stringify(log.states).includes("hc-secret-value"));
  // Other names must be provider variables, never ones that change how Node or OpsCrew run.
  api.window.showQuickPick = async (items) => items.at(-1);
  let checked = false;
  api.window.showInputBox = async (options) => {
    assert.ok(options.validateInput("NODE_OPTIONS"));
    assert.ok(options.validateInput("PATH"));
    assert.ok(options.validateInput("OPSCREW_HOME"));
    assert.equal(options.validateInput("SCW_SECRET_KEY"), undefined);
    checked = true;
    return "NODE_OPTIONS";
  };
  await c.handle({ type: "credentials", revision: log.states.at(-1).revision });
  assert.ok(checked);
  assert.deepEqual(memory.get("opscrew.credentialNames"), ["HCLOUD_TOKEN"]);
  // Remove.
  api.window.showQuickPick = async (items) => items.find((i) => i.name === "HCLOUD_TOKEN" || i.id === "remove");
  await c.handle({ type: "credentials", revision: log.states.at(-1).revision });
  assert.equal(secrets.has("opscrew.credential.HCLOUD_TOKEN"), false);
  assert.deepEqual(memory.get("opscrew.credentialNames"), []);
});
test("a sidebar plan and apply show progress and wait for the approval card", async (t) => {
  const setup = await planned(t);
  const { api, c, log, root } = setup;
  await fs.copyFile(fakeMcp, path.join(root, "opscrew.js"));
  await saveCredential(setup, "HCLOUD_TOKEN", "hc-secret-value");
  await c.handle({ type: "planRun", revision: log.states.at(-1).revision });
  let state = await until(log, (s) => s.run?.state === "done");
  assert.ok(state.run.steps.includes("Planning infrastructure"));
  assert.match(state.run.report, /"names":\["HCLOUD_TOKEN"\]/);
  assert.equal(state.run.canApply, true);
  await c.handle({ type: "applyRun", value: "planned", revision: log.states.at(-1).revision });
  state = await until(log, (s) => s.run?.state === "waiting");
  assert.equal(state.run.kind, "apply");
  assert.match(state.run.ask.message, /OpsCrew asks for your approval/);
  assert.equal(state.run.ask.phrase, null);
  // Nothing else starts while OpsCrew waits, and stale answers are ignored.
  await c.handle({ type: "run", value: "scan", revision: log.states.at(-1).revision });
  assert.deepEqual(log.terminals, []);
  c.handle({ type: "answer", job: state.run.id + 1, ask: state.run.ask.id, approve: true });
  c.handle({ type: "answer", job: state.run.id, ask: state.run.ask.id + 1, approve: true });
  assert.equal(log.states.at(-1).run.state, "waiting");
  c.handle({ type: "answer", job: state.run.id, ask: state.run.ask.id, approve: true });
  state = await until(log, (s) => s.run?.state === "done");
  // Every hash opscrew_plan returned, under its own name.
  assert.match(state.run.report, new RegExp('"planHash":"' + "a".repeat(64) + '","cloudflarePlanHash":"' + "b".repeat(64)));
  assert.match(state.run.report, /"answer":\{"action":"accept","content":\{"approve":true\}\}/);
  assert.match(state.run.headline, /finish in the terminal/);
  assert.ok(!JSON.stringify(log.states).includes("hc-secret-value"));
  api.window.showWarningMessage = async () => "Open terminal";
  await c.handle({ type: "finishTerminal", job: state.run.id, revision: log.states.at(-1).revision });
  const terminal = log.terminals.at(-1);
  assert.deepEqual(terminal.shellArgs.slice(1), ["provision", "--app", ".", "--env", "prod"]);
  assert.ok(!JSON.stringify(terminal).includes("hc-secret-value"));
});
test("a plan that deletes needs the name typed, and a wrong name is not sent", async (t) => {
  const setup = await planned(t);
  const { c, log, root } = setup;
  await fs.copyFile(fakeMcp, path.join(root, "opscrew.js"));
  await saveCredential(setup, "HCLOUD_TOKEN", "x");
  await write(root, ".opscrew/plans/2026-12-18T10-00-00-000Z.tfplan.json", savedPlan({ hasDestroy: true }));
  await c.handle({ type: "refresh" });
  await c.handle({ type: "applyRun", value: "0".repeat(12), revision: log.states.at(-1).revision });
  assert.equal(log.states.at(-1).run, undefined, "a hash the user did not see is ignored");
  await c.handle({ type: "applyRun", value: "f".repeat(12), revision: log.states.at(-1).revision });
  let state = await until(log, (s) => s.run?.state === "waiting");
  assert.equal(state.run.ask.phrase, "harbor");
  c.handle({ type: "answer", job: state.run.id, ask: state.run.ask.id, approve: true, typed: "harbr" });
  assert.equal(log.states.at(-1).run.state, "waiting");
  c.handle({ type: "answer", job: state.run.id, ask: state.run.ask.id, approve: true, typed: " harbor " });
  state = await until(log, (s) => s.run?.state === "done");
  assert.match(state.run.report, /"planHash":"f{64}"/);
  assert.match(state.run.report, /"confirmation":"harbor"/);
});
test("stop declines a waiting approval", async (t) => {
  const setup = await planned(t);
  const { c, log, root } = setup;
  await fs.copyFile(fakeMcp, path.join(root, "opscrew.js"));
  await saveCredential(setup, "HCLOUD_TOKEN", "x");
  await write(root, ".opscrew/plans/2026-12-18T10-00-00-000Z.tfplan.json", savedPlan());
  await c.handle({ type: "refresh" });
  await c.handle({ type: "applyRun", value: "f".repeat(12), revision: log.states.at(-1).revision });
  let state = await until(log, (s) => s.run?.state === "waiting");
  await c.handle({ type: "stopRun", job: state.run.id });
  state = await until(log, (s) => s.run?.state === "done");
  assert.match(state.run.report, /"answer":\{"action":"decline"\}/);
  await c.handle({ type: "dismissRun", job: state.run.id });
  assert.equal(log.states.at(-1).run, undefined);
});
test("plan choices go to the plan and to the apply of that plan, and only when set", async (t) => {
  const setup = await planned(t);
  const { api, c, log, root } = setup;
  await fs.copyFile(fakeMcp, path.join(root, "opscrew.js"));
  await saveCredential(setup, "HCLOUD_TOKEN", "x");
  const rev = () => log.states.at(-1).revision;
  // Menu → engine → OpenTofu, menu → Portainer image → Private, menu → closed.
  const script = [
    (items) => items.find((i) => i.id === "engine"),
    (items) => items.find((i) => i.label === "OpenTofu"),
    (items) => items.find((i) => i.id === "publicImage"),
    (items) => items.find((i) => i.label === "Private image"),
    () => undefined,
  ];
  api.window.showQuickPick = async (items) => script.shift()(items);
  await c.handle({ type: "planChoices", revision: rev() });
  assert.deepEqual(log.states.at(-1).choices, ["OpenTofu", "Private image"]);
  await c.handle({ type: "planRun", revision: rev() });
  let state = await until(log, (s) => s.run?.state === "done");
  assert.match(state.run.report, /"args":\{[^}]*"engine":"tofu","publicImage":false\}/);
  await c.handle({ type: "applyRun", value: "planned", revision: rev() });
  state = await until(log, (s) => s.run?.state === "waiting");
  c.handle({ type: "answer", job: state.run.id, ask: state.run.ask.id, approve: true });
  state = await until(log, (s) => s.run?.state === "done");
  assert.match(state.run.report, /"engine":"tofu","publicImage":false,"planHash":"a{64}"/);
  // Changing a choice drops the plan made with the old answers; clearing sends nothing.
  await c.handle({ type: "dismissRun", job: state.run.id });
  await c.handle({ type: "planRun", revision: rev() });
  state = await until(log, (s) => s.run?.state === "done");
  assert.equal(state.run.canApply, true);
  script.push((items) => items.find((i) => i.id === "clear"), () => undefined);
  await c.handle({ type: "planChoices", revision: rev() });
  assert.deepEqual(log.states.at(-1).choices, []);
  assert.equal(log.states.at(-1).run.canApply, false);
  await c.handle({ type: "dismissRun", job: state.run.id });
  await c.handle({ type: "planRun", revision: rev() });
  state = await until(log, (s) => s.run?.state === "done");
  assert.doesNotMatch(state.run.report, /engine|publicImage/);
});
test("recover lists snapshots in the sidebar and keeps data changes in the terminal", async (t) => {
  const { log, api, root, c } = await planned(t);
  await fs.copyFile(fakeMcp, path.join(root, "opscrew.js"));
  await write(
    root,
    ".opscrew/state.json",
    JSON.stringify({ schemaVersion: 1, phases: { provision: { status: "ok", at: "2026-12-18T09:00:00.000Z" } } }),
  );
  await c.handle({ type: "refresh" });
  api.window.showQuickPick = async (items) => items.find((i) => i.id === "snapshots");
  api.window.showWarningMessage = async () => {
    throw Error("listing asks nothing");
  };
  await c.handle({ type: "recover", revision: log.states.at(-1).revision });
  const state = await until(log, (s) => s.run?.state === "done");
  assert.match(state.run.report, /^opscrew_snapshots report/);
  assert.deepEqual(log.terminals, []);
  assert.deepEqual(log.errors, []);
});
test("adding an app takes a valid key and a folder inside the repository", async (t) => {
  const { log, api, root, c } = await planned(t);
  await fs.copyFile(fakeMcp, path.join(root, "opscrew.js"));
  const rev = () => log.states.at(-1).revision;
  let folder = path.dirname(root);
  api.window.showInputBox = async (o) => {
    assert.ok(o.validateInput("Docs"));
    assert.ok(o.validateInput("."));
    assert.equal(o.validateInput("docs"), undefined);
    return "docs";
  };
  api.window.showOpenDialog = async () => [{ fsPath: folder }];
  const confirmed = [];
  api.window.showInformationMessage = async (title, o, action) => {
    confirmed.push(o.detail);
    return action;
  };
  await c.handle({ type: "manage", value: "appAdd", revision: rev() });
  assert.match(log.errors.at(-1), /inside the repository/);
  assert.equal(log.states.at(-1).run, undefined);
  folder = path.join(root, "sites", "docs");
  await c.handle({ type: "manage", value: "appAdd", revision: rev() });
  const state = await until(log, (s) => s.run?.state === "done");
  assert.match(confirmed.at(-1), /Folder · sites\/docs/);
  // No app or environment is sent to a tool that takes neither.
  assert.equal(state.run.report, 'opscrew_app_add report {"projectDir":' + JSON.stringify(root) + ',"key":"docs","dir":"sites/docs"}');
  assert.equal(state.run.reload, true);
  assert.match(state.run.headline, /Reload the inventory/);
  // The first app and prod can't be removed; unknown actions do nothing.
  await c.handle({ type: "dismissRun", job: state.run.id });
  await c.handle({ type: "manage", value: "appRemove", revision: rev() });
  assert.match(log.errors.at(-1), /first app/);
  await c.handle({ type: "manage", value: "envRemove", revision: rev() });
  assert.match(log.errors.at(-1), /prod can't be removed/);
  await c.handle({ type: "manage", value: "__proto__", revision: rev() });
  await c.handle({ type: "manage", value: "destroy", revision: rev() });
  assert.equal(log.states.at(-1).run, undefined);
});
test("removing and promoting an environment wait for OpsCrew's approval card", async (t) => {
  const { log, api, root, c } = await planned(t);
  await fs.copyFile(fakeMcp, path.join(root, "opscrew.js"));
  await write(root, "opscrew/environments/staging/plan.yaml", planText);
  await c.handle({ type: "refresh" });
  await c.handle({ type: "env", value: "staging", revision: log.states.at(-1).revision });
  assert.equal(log.states.at(-1).env, "staging");
  const rev = () => log.states.at(-1).revision;
  api.window.showInformationMessage = async (title, o, action) => action;
  await c.handle({ type: "manage", value: "promote", revision: rev() });
  let state = await until(log, (s) => s.run?.state === "waiting");
  assert.equal(state.run.ask.phrase, null);
  // A change is stopped only by declining it.
  assert.equal(state.run.canStop, true);
  c.handle({ type: "answer", job: state.run.id, ask: state.run.ask.id, approve: true });
  state = await until(log, (s) => s.run?.state === "done");
  assert.match(state.run.report, /"to":"staging"/);
  assert.doesNotMatch(state.run.report, /"environment"/);
  await c.handle({ type: "dismissRun", job: state.run.id });
  await c.handle({ type: "manage", value: "envRemove", revision: rev() });
  state = await until(log, (s) => s.run?.state === "waiting");
  assert.equal(state.run.ask.phrase, "harbor");
  await c.handle({ type: "stopRun", job: state.run.id });
  state = await until(log, (s) => s.run?.state === "done");
  assert.match(state.run.report, /"name":"staging"/);
  assert.match(state.run.report, /"answer":\{"action":"decline"\}/);
});
test("changing how an environment deploys sends one checked setting", async (t) => {
  const { log, api, root, c } = await planned(t);
  await fs.copyFile(fakeMcp, path.join(root, "opscrew.js"));
  const script = [(items) => items.find((i) => i.id === "runner"), (items) => items.find((i) => i.value === "github")];
  api.window.showQuickPick = async (items) => script.shift()(items);
  await c.handle({ type: "manage", value: "envSet", revision: log.states.at(-1).revision });
  let state = await until(log, (s) => s.run?.state === "done");
  assert.match(state.run.report, /^opscrew_env_set report \{"projectDir":.*,"app":".","name":"prod","runner":"github"\}$/);
  await c.handle({ type: "dismissRun", job: state.run.id });
  // Status views are read-only and stop at once.
  await c.handle({ type: "manage", value: "portainerStatus", revision: log.states.at(-1).revision });
  state = await until(log, (s) => s.run?.state === "done");
  assert.equal(state.run.report, 'opscrew_portainer_status report {"projectDir":' + JSON.stringify(root) + "}");
  assert.equal(state.run.reload, false);
});
test("turning an add-on on asks its settings, needs its token and waits for approval", async (t) => {
  const setup = await planned(t);
  const { log, api, root, c } = setup;
  await fs.copyFile(fakeMcp, path.join(root, "opscrew.js"));
  const rev = () => log.states.at(-1).revision;
  api.window.showInformationMessage = async (title, o, action) => action;
  // Beszel at a subdomain: its name and the emails Access lets in.
  let script = [(items) => items.find((i) => i.value === "beszel"), (items) => items.find((i) => i.value === "subdomain")];
  api.window.showQuickPick = async (items) => script.shift()(items);
  const answers = ["beszel", "me@example.com, you@example.com"];
  api.window.showInputBox = async (o) => {
    assert.ok(o.validateInput("-bad") || o.validateInput("not mail"));
    return answers.shift();
  };
  await c.handle({ type: "manage", value: "addonEnable", revision: rev() });
  let state = await until(log, (s) => s.run?.state === "waiting");
  c.handle({ type: "answer", job: state.run.id, ask: state.run.ask.id, approve: true });
  state = await until(log, (s) => s.run?.state === "done");
  assert.match(
    state.run.report,
    /"args":\{"projectDir":.*,"app":".","environment":"prod","addon":"beszel","access":"subdomain","hostname":"beszel","allowEmails":\["me@example.com","you@example.com"\]\}/,
  );
  await c.handle({ type: "dismissRun", job: state.run.id });
  // Grafana Cloud without its token: nothing runs until it is saved.
  script = [(items) => items.find((i) => i.value === "grafana-cloud")];
  let warned = 0;
  api.window.showWarningMessage = async () => {
    warned++;
    return undefined;
  };
  await c.handle({ type: "manage", value: "addonEnable", revision: rev() });
  assert.equal(warned, 1);
  assert.equal(log.states.at(-1).run, undefined);
  await saveCredential(setup, "OPSCREW_GRAFANA_CLOUD_TOKEN", "grafana-secret-value");
  script = [(items) => items.find((i) => i.value === "grafana-cloud")];
  api.window.showQuickPick = async (items) => script.shift()(items);
  const fields = ["https://prometheus.example.net/api/prom/push", "123456", "https://logs.example.net/loki/api/v1/push", "654321"];
  api.window.showInputBox = async () => fields.shift();
  await c.handle({ type: "manage", value: "addonEnable", revision: rev() });
  state = await until(log, (s) => s.run?.state === "waiting");
  c.handle({ type: "answer", job: state.run.id, ask: state.run.ask.id, approve: true });
  state = await until(log, (s) => s.run?.state === "done");
  assert.match(state.run.report, /"names":\["OPSCREW_GRAFANA_CLOUD_TOKEN"\]/);
  assert.match(state.run.report, /"metricsUser":"123456","logsUrl":"https:\/\/logs\.example\.net\/loki\/api\/v1\/push","logsUser":"654321"/);
  assert.ok(!JSON.stringify(log.states).includes("grafana-secret-value"));
});
test("Portainer off never deletes its data, and an app value is set as given", async (t) => {
  const { log, api, root, c } = await planned(t);
  await fs.copyFile(fakeMcp, path.join(root, "opscrew.js"));
  const rev = () => log.states.at(-1).revision;
  api.window.showInformationMessage = async (title, o, action) => action;
  await c.handle({ type: "manage", value: "portainerDisable", revision: rev() });
  let state = await until(log, (s) => s.run?.state === "waiting");
  c.handle({ type: "answer", job: state.run.id, ask: state.run.ask.id, approve: true });
  state = await until(log, (s) => s.run?.state === "done");
  assert.match(state.run.report, /"args":\{"projectDir":[^,]*\}/);
  await c.handle({ type: "dismissRun", job: state.run.id });
  const inputs = ["APP_THEME", "dark"];
  api.window.showInputBox = async (o) => {
    if (inputs.length === 2) assert.ok(o.validateInput("app_theme"));
    return inputs.shift();
  };
  api.window.showQuickPick = async (items) => items.find((i) => i.value === true);
  await c.handle({ type: "manage", value: "valuesSet", revision: rev() });
  state = await until(log, (s) => s.run?.state === "waiting");
  c.handle({ type: "answer", job: state.run.id, ask: state.run.ask.id, approve: false });
  state = await until(log, (s) => s.run?.state === "done");
  assert.match(state.run.report, /"values":\{"APP_THEME":"dark"\},"redeploy":true/);
  assert.match(state.run.report, /"answer":\{"action":"decline"\}/);
});
test("a runner machine is set up with the key file's path only and approved in cards", async (t) => {
  const { log, api, root, c } = await planned(t);
  await fs.copyFile(fakeMcp, path.join(root, "opscrew.js"));
  const rev = () => log.states.at(-1).revision;
  const key = path.join(path.dirname(root), "id_ed25519");
  const inputs = ["build-box", "build.example.com", "deploy", "22", "203.0.113.7"];
  api.window.showInputBox = async () => inputs.shift();
  const picks = [
    (items) => items.find((i) => i.value === "file"),
    (items) => items.filter((i) => i.value === "firewall"),
  ];
  api.window.showQuickPick = async (items) => picks.shift()(items);
  api.window.showOpenDialog = async () => [{ fsPath: key }];
  api.window.showInformationMessage = async (title, o, action) => action;
  await c.handle({ type: "manage", value: "runnerAdd", revision: rev() });
  let state = await until(log, (s) => s.run?.state === "waiting");
  c.handle({ type: "answer", job: state.run.id, ask: state.run.ask.id, approve: true });
  state = await until(log, (s) => s.run?.state === "done");
  assert.ok(
    state.run.report.includes(
      '"name":"build-box","user":"deploy","host":"build.example.com","keyFile":' +
        JSON.stringify(key) +
        ',"harden":["firewall"],"sshFrom":["203.0.113.7"]}',
    ),
    state.run.report,
  );
  assert.doesNotMatch(state.run.report, /"environment"/);
});
test("the standby switch shows OpsCrew's plan first, then switches with that hash", async (t) => {
  const { log, api, root, c } = await planned(t);
  await fs.copyFile(fakeMcp, path.join(root, "opscrew.js"));
  const rev = () => log.states.at(-1).revision;
  api.window.showInputBox = async () => "";
  await c.handle({ type: "manage", value: "dbPlan", revision: rev() });
  let state = await until(log, (s) => s.run?.state === "done");
  assert.match(state.run.report, /^Standby plan \{"projectDir"/);
  assert.equal(state.run.canSwitchDb, true);
  api.window.showWarningMessage = async (title, o, action) => {
    assert.match(o.detail, /c{64}/);
    return action;
  };
  await c.handle({ type: "manage", value: "dbSwitch", revision: rev() });
  state = await until(log, (s) => s.run?.state === "waiting");
  assert.equal(state.run.ask.phrase, "harbor");
  c.handle({ type: "answer", job: state.run.id, ask: state.run.ask.id, approve: true, typed: "harbor" });
  state = await until(log, (s) => s.run?.state === "done");
  assert.match(state.run.report, /"planHash":"c{64}"/);
  // The plan is used once.
  await c.handle({ type: "manage", value: "dbSwitch", revision: rev() });
  assert.equal(log.states.at(-1).run.id, state.run.id);
});
test("the recovery copy's folder and key stay outside the repository", async (t) => {
  const { log, api, root, c } = await planned(t);
  await fs.copyFile(fakeMcp, path.join(root, "opscrew.js"));
  const rev = () => log.states.at(-1).revision;
  api.window.showQuickPick = async (items) => items.find((i) => i.value === "pick");
  api.window.showOpenDialog = async () => [{ fsPath: path.join(root, "backup") }];
  await c.handle({ type: "manage", value: "recoveryFolder", revision: rev() });
  assert.match(log.errors.at(-1), /outside the repository/);
  api.window.showSaveDialog = async () => ({ fsPath: path.join(root, "key.txt") });
  await c.handle({ type: "manage", value: "recoveryKey", revision: rev() });
  assert.match(log.errors.at(-1), /outside the repository/);
  assert.equal(log.states.at(-1).run, undefined);
  api.window.showQuickPick = async (items) => items.find((i) => i.value === "stop");
  await c.handle({ type: "manage", value: "recoveryFolder", revision: rev() });
  const state = await until(log, (s) => s.run?.state === "done");
  assert.match(state.run.report, /"folder":null/);
});
test("a Portainer interview saves through OpsCrew, with its certificate trusted in a card", async (t) => {
  const setup = await panel(t);
  const { root, api, log, c } = setup;
  await write(root, "opscrew/SECURITY_SCAN.md");
  await write(root, "opscrew/architecture.json", "{}");
  await fs.copyFile(fakeMcp, path.join(root, "opscrew.js"));
  await c.handle({ type: "refresh" });
  const raw = structuredClone(interview.sample);
  raw.questions.find((q) => q.id === "provider").options.push({ value: "portainer", label: "Your Portainer" });
  raw.portainerQuestions = [
    { id: "portainer.url", kind: "text", prompt: "Its address?", required: true },
    { id: "portainer.web", kind: "single-select", prompt: "How visitors reach it?", required: true, options: [{ value: "tunnel", label: "A tunnel" }, { value: "proxy", label: "Your proxy" }] },
    { id: "portainer.port", kind: "text", prompt: "Its port?", required: false },
  ];
  const credentialsSeen = [];
  t.mock.method(engine, "interviewQuestions", async (file, root, node, app, launch, credentials) => {
    credentialsSeen.push(Object.keys(credentials));
    return structuredClone(raw);
  });
  const cliSave = t.mock.method(interview, "save", async () => "success");
  api.window.showInformationMessage = async (title, o, action) => action ?? "Load questions";
  await c.handle({ type: "interview", revision: log.states.at(-1).revision });
  const { id, questions } = log.states.at(-1).interview;
  assert.ok(questions.some((q) => q.id === "portainer.url" && q.when.provider === "portainer"));
  const answers = Object.fromEntries(
    questions.map((q) => [q.id, q.kind === "money" ? { amount: 14, currency: "EUR" } : (q.default ?? "")]),
  );
  Object.assign(answers, { provider: "portainer", "portainer.url": "https://nas.local:9443", "portainer.web": "tunnel" });
  api.window.showWarningMessage = async (title, o, action) => {
    assert.match(o.detail, /trust a Portainer's certificate/);
    return action;
  };
  await c.handle({ type: "saveInterview", revision: log.states.at(-1).revision, id, answers });
  let state = await until(log, (s) => s.run?.state === "waiting");
  assert.equal(state.run.ask.trust, true);
  assert.match(state.run.ask.message, /SHA256:fake/);
  c.handle({ type: "answer", job: state.run.id, ask: state.run.ask.id, approve: true });
  state = await until(log, (s) => s.run?.state === "done");
  // The applicable answers only, the empty ones left out, and the certificate trusted.
  assert.match(state.run.report, /"provider":"portainer"/);
  assert.match(state.run.report, /"portainer.url":"https:\/\/nas.local:9443"/);
  assert.match(state.run.report, /"portainer.web":"tunnel"/);
  assert.doesNotMatch(state.run.report, /portainer\.port|"domain":""/);
  assert.match(state.run.report, /"content":\{"trust":true\}/);
  assert.match(state.run.headline, /^Saved\./);
  assert.equal(state.interview, undefined);
  assert.equal(cliSave.mock.callCount(), 0);
  assert.equal(credentialsSeen.length, 2);
});
test("a server you have designs in the Run card: its host key in a card, then its one option saved", async (t) => {
  const { root, api, log, c } = await panel(t);
  await write(root, "opscrew/SECURITY_SCAN.md");
  await write(root, "opscrew/architecture.json", "{}");
  await write(root, "opscrew/requirements.yaml", "provider: own");
  await fs.copyFile(fakeMcp, path.join(root, "opscrew.js"));
  const options = t.mock.method(engine, "designOptions", async () => assert.fail("no cloud comparison"));
  const click = (type, extra = {}) => c.handle({ type, revision: log.states.at(-1).revision, ...extra });
  await click("refresh");
  await click("compareDesigns");
  let state = await until(log, (s) => s.run?.state === "waiting");
  assert.equal(state.run.kind, "designPreview");
  assert.match(state.run.ask.message, /SSH host key/);
  assert.equal(state.comparison, undefined);
  c.handle({ type: "answer", job: state.run.id, ask: state.run.ask.id, approve: true });
  state = await until(log, (s) => s.run?.state === "done");
  assert.equal(state.run.canSaveDesign, true);
  assert.match(state.run.report, /own-server: Your server/);
  // Saving asks first; declining saves nothing.
  const asked = [];
  api.window.showInformationMessage = async (title, o, action) => {
    asked.push(o.detail);
    return undefined;
  };
  await click("manage", { value: "designSave" });
  assert.match(asked[0], /Your server \(own-server\)/);
  assert.doesNotMatch(asked[0], /\x1b/);
  assert.equal(log.states.at(-1).run.kind, "designPreview");
  api.window.showInformationMessage = async (title, o, action) => action;
  await click("manage", { value: "designSave" });
  state = await until(log, (s) => s.run?.kind === "designSave" && s.run.state === "done");
  assert.match(state.run.report, /"optionId":"own-server"/);
  assert.match(state.run.headline, /^Saved\./);
  assert.equal(await fs.readFile(path.join(root, "opscrew/plan.yaml"), "utf8"), "provider: own\n");
  // The offer is used once.
  assert.equal(state.run.canSaveDesign, false);
  await click("manage", { value: "designSave" });
  assert.equal(log.states.at(-1).run.id, state.run.id);
  assert.equal(options.mock.callCount(), 0);
});
test("restoring from the recovery copy: the key stays outside, and a conflict is resolved from the Run card", async (t) => {
  const { log, api, root, c } = await planned(t);
  await fs.copyFile(fakeMcp, path.join(root, "opscrew.js"));
  const rev = () => log.states.at(-1).revision;
  const outside = path.join(path.dirname(root), "recovery-key.txt");
  api.window.showOpenDialog = async () => [{ fsPath: path.join(root, "key.txt") }];
  await c.handle({ type: "manage", value: "recoveryRestore", revision: rev() });
  assert.match(log.errors.at(-1), /outside the repository/);
  assert.equal(log.states.at(-1).run, undefined);
  api.window.showOpenDialog = async () => [{ fsPath: outside }];
  api.window.showQuickPick = async (items) => items.find((i) => i.value === "repo");
  api.window.showInformationMessage = async (title, o, action) => action;
  await c.handle({ type: "manage", value: "recoveryRestore", revision: rev() });
  let state = await until(log, (s) => s.run?.state === "done");
  assert.match(state.run.headline, /^Nothing was written/);
  assert.equal(state.run.canResolveRestore, true);
  // The key's path reaches the page only in OpsCrew's own report (the fake echoes its inputs).
  const { report, ...shown } = state.run;
  assert.ok(!JSON.stringify({ ...state, run: shown }).includes("recovery-key"));
  // Keeping this computer's files runs the same restore with that choice, once.
  api.window.showQuickPick = async (items) => items.find((i) => i.value === "keep-local");
  await c.handle({ type: "manage", value: "recoveryRestore", revision: rev() });
  state = await until(log, (s) => s.run?.state === "done" && s.run.canResolveRestore === false);
  assert.match(state.run.report, /"onConflict":"keep-local"/);
  assert.ok(state.run.report.includes(JSON.stringify(outside).slice(1, -1)));
  assert.match(state.run.headline, /^Done\./);
});
test("the setup check, provider plugins and a placement estimate run read-only with checked inputs", async (t) => {
  const { log, api, root, c } = await planned(t);
  await fs.copyFile(fakeMcp, path.join(root, "opscrew.js"));
  const rev = () => log.states.at(-1).revision;
  api.window.showQuickPick = async (items) => items.find((i) => i.value === true);
  await c.handle({ type: "manage", value: "preflight", revision: rev() });
  let state = await until(log, (s) => s.run?.kind === "preflight" && s.run.state === "done");
  assert.match(state.run.report, /^opscrew_init_check report \{"projectDir":"[^"]+","offline":true\}$/);
  await c.handle({ type: "manage", value: "plugins", revision: rev() });
  state = await until(log, (s) => s.run?.kind === "plugins" && s.run.state === "done");
  assert.match(state.run.report, /^opscrew_plugins report \{"projectDir":"[^"]+"\}$/);
  const inputs = ["db", "fsn1", ""];
  api.window.showInputBox = async () => inputs.shift();
  api.window.showQuickPick = async (items) => items.find((i) => i.value === "hetzner");
  await c.handle({ type: "manage", value: "placement", revision: rev() });
  state = await until(log, (s) => s.run?.kind === "placement" && s.run.state === "done");
  assert.match(state.run.report, /"service":"db","provider":"hetzner","location":"fsn1"\}$/);
  assert.match(state.run.report, /"app":"\.","environment":"prod"/);
});
async function provisioned(t) {
  const setup = await planned(t);
  await fs.copyFile(fakeMcp, path.join(setup.root, "opscrew.js"));
  await write(
    setup.root,
    ".opscrew/state.json",
    JSON.stringify({ schemaVersion: 1, phases: { provision: { status: "ok", at: "2026-12-18T09:00:00.000Z" } } }),
  );
  await setup.c.handle({ type: "refresh" });
  return { ...setup, rev: () => setup.log.states.at(-1).revision };
}
test("a rollback runs in the sidebar through OpsCrew's event mode, its typed approval in a card", async (t) => {
  const { log, api, c, rev } = await provisioned(t);
  api.window.showQuickPick = async (items) => items.find((i) => i.id === "rollback");
  api.window.showWarningMessage = async (title, o, ...actions) => {
    assert.deepEqual(actions, ["Run in the sidebar", "Open terminal"]);
    return "Run in the sidebar";
  };
  await c.handle({ type: "recover", revision: rev() });
  let state = await until(log, (s) => s.run?.state === "waiting");
  assert.equal(state.run.kind, "cliRollback");
  assert.equal(state.run.ask.phrase, "shop");
  assert.equal(state.run.ask.kind, undefined);
  assert.match(state.run.ask.message, /^Roll back shop \(prod\)\nReturns to v1\.2\.2/);
  assert.match(state.run.ask.planHash, /^sha256:e{64}$/);
  // A wrong name is not sent; the right one is.
  c.handle({ type: "answer", job: state.run.id, ask: state.run.ask.id, approve: true, typed: "shap" });
  assert.equal(log.states.at(-1).run.state, "waiting");
  c.handle({ type: "answer", job: state.run.id, ask: state.run.ask.id, approve: true, typed: "shop" });
  state = await until(log, (s) => s.run?.state === "done");
  assert.match(state.run.headline, /^Done\./);
  assert.match(state.run.report, /^Running opscrew rollback --app \. --env prod$/m);
  assert.deepEqual(log.terminals, []);
});
test("planning in OpsCrew's own flow answers its questions natively, then applies the plan from the card", async (t) => {
  const { log, api, c, rev } = await provisioned(t);
  api.window.showWarningMessage = async (title, o, ...actions) => (actions.includes("Run in the sidebar") ? "Run in the sidebar" : "Continue");
  const typed = ["shap", "shop"];
  const prompts = [];
  api.window.showInputBox = async (o) => {
    prompts.push([o.prompt, o.password]);
    return typed.shift();
  };
  api.window.showQuickPick = async (items, o) => (o.canPickMany ? items : items.find((i) => i.label === "No"));
  await c.handle({ type: "planInfra", revision: rev() });
  let state = await until(log, (s) => s.run?.kind === "cliPlan" && s.run.state === "done");
  assert.deepEqual(prompts, [["Type the app's name", false], ["Type the app's name", false]]);
  assert.match(state.run.report, /Parts app,db; account false/);
  assert.equal(state.run.canApplyCli, true);
  await c.handle({ type: "applyCliPlan", job: state.run.id, revision: rev() });
  // Both plans the run stopped before, each approved in its own card.
  for (const hash of ["d".repeat(64), "c".repeat(64)]) {
    state = await until(log, (s) => s.run?.kind === "cliApply" && s.run.state === "waiting" && s.run.ask.planHash === hash);
    assert.equal(state.run.ask.phrase, null);
    c.handle({ type: "answer", job: state.run.id, ask: state.run.ask.id, approve: true });
  }
  state = await until(log, (s) => s.run?.kind === "cliApply" && s.run.state === "done");
  assert.match(state.run.report, new RegExp("Applied " + "d".repeat(64) + "\\nApplied " + "c".repeat(64)));
  assert.deepEqual(log.terminals, []);
});
test("a declined approval says OpsCrew stopped there, never that nothing changed", async (t) => {
  const { log, api, c, rev } = await provisioned(t);
  api.window.showQuickPick = async (items) => items.find((i) => i.id === "rollback");
  api.window.showWarningMessage = async () => "Run in the sidebar";
  await c.handle({ type: "recover", revision: rev() });
  let state = await until(log, (s) => s.run?.state === "waiting");
  c.handle({ type: "answer", job: state.run.id, ask: state.run.ask.id, approve: false });
  state = await until(log, (s) => s.run?.state === "failed");
  // An earlier approval of the same run may already have been applied.
  assert.match(state.run.headline, /^Not approved, so OpsCrew stopped there\. Its report says what it did before that/);
});
test("a question can be cancelled from the card, which stops the command before any change", async (t) => {
  const { log, api, c, rev } = await provisioned(t);
  api.window.showQuickPick = async (items) => items.find((i) => i.id === "restore") ?? undefined;
  api.window.showInputBox = async () => "20261218T090000Z";
  api.window.showWarningMessage = async () => "Run in the sidebar";
  await c.handle({ type: "recover", revision: rev() });
  let state = await until(log, (s) => s.run?.state === "waiting");
  // The picker was dismissed: the question stays open in the card.
  assert.equal(state.run.ask.kind, "select");
  assert.equal(state.run.canStop, true);
  c.handle({ type: "answer", job: state.run.id, ask: state.run.ask.id, cancel: true });
  state = await until(log, (s) => s.run?.state === "failed");
  assert.match(state.run.headline, /^Stopped at your cancel/);
  assert.equal(state.run.canTerminal, false);
});
test("the production values are masked inputs that never reach the page", async (t) => {
  const setup = await planned(t);
  const { api, c, log, root } = setup;
  await fs.copyFile(fakeMcp, path.join(root, "opscrew.js"));
  await saveCredential(setup, "HCLOUD_TOKEN", "x");
  await c.handle({ type: "planRun", revision: log.states.at(-1).revision });
  let state = await until(log, (s) => s.run?.state === "done");
  await c.handle({ type: "applyRun", value: "planned", revision: log.states.at(-1).revision });
  state = await until(log, (s) => s.run?.state === "waiting");
  c.handle({ type: "answer", job: state.run.id, ask: state.run.ask.id, approve: true });
  state = await until(log, (s) => s.run?.state === "done");
  const value = "postgres-" + Math.random().toString(36).slice(2);
  const masked = [];
  api.window.showWarningMessage = async () => "Run in the sidebar";
  api.window.showInputBox = async (o) => {
    masked.push(o.password);
    return value;
  };
  await c.handle({ type: "finishTerminal", job: state.run.id, revision: log.states.at(-1).revision });
  state = await until(log, (s) => s.run?.kind === "cliFinish" && s.run.state === "done");
  assert.deepEqual(masked, [true]);
  assert.match(state.run.report, new RegExp("Stored a value of " + value.length + " characters"));
  assert.ok(!JSON.stringify(log.states).includes(value));
  assert.deepEqual(log.terminals, []);
});
test("with a CLI older than 0.2.18 the Run card says so and opens the same command in a terminal", async (t) => {
  const { log, api, c, rev, root } = await provisioned(t);
  await fs.writeFile(path.join(root, "opscrew.js"), "process.stderr.write(\"error: unknown option '--ui'\\n\"); process.exit(1);\n");
  api.window.showQuickPick = async (items) => items.find((i) => i.id === "drill");
  api.window.showWarningMessage = async () => "Run in the sidebar";
  await c.handle({ type: "recover", revision: rev() });
  const state = await until(log, (s) => s.run?.state === "failed");
  assert.match(state.run.headline, /needs OpsCrew 0\.2\.18 or later/);
  assert.equal(state.run.canTerminal, true);
  await c.handle({ type: "cliTerminal", job: state.run.id, revision: rev() });
  assert.deepEqual(log.terminals[0].shellArgs.slice(1), ["restore", "--drill", "--app", ".", "--env", "prod"]);
});
test("declining a password stops before any change and offers the same command in a terminal", async (t) => {
  const setup = await planned(t);
  const { api, c, log, root } = setup;
  await fs.copyFile(fakeMcp, path.join(root, "opscrew.js"));
  await saveCredential(setup, "HCLOUD_TOKEN", "x");
  await c.handle({ type: "planRun", revision: log.states.at(-1).revision });
  let state = await until(log, (s) => s.run?.state === "done");
  await c.handle({ type: "applyRun", value: "planned", revision: log.states.at(-1).revision });
  state = await until(log, (s) => s.run?.state === "waiting");
  c.handle({ type: "answer", job: state.run.id, ask: state.run.ask.id, approve: true });
  state = await until(log, (s) => s.run?.state === "done");
  api.window.showWarningMessage = async () => "Run in the sidebar";
  api.window.showInputBox = async () => undefined;
  await c.handle({ type: "finishTerminal", job: state.run.id, revision: log.states.at(-1).revision });
  state = await until(log, (s) => s.run?.kind === "cliFinish" && s.run.state === "waiting");
  assert.equal(state.run.ask.kind, "password");
  assert.equal(state.run.ask.canDecline, true);
  c.handle({ type: "answer", job: state.run.id, ask: state.run.ask.id, decline: true });
  state = await until(log, (s) => s.run?.kind === "cliFinish" && s.run.state === "failed");
  assert.match(state.run.headline, /needs this step in a terminal/);
  assert.equal(state.run.canTerminal, true);
  await c.handle({ type: "cliTerminal", job: state.run.id, revision: log.states.at(-1).revision });
  assert.deepEqual(log.terminals.at(-1).shellArgs.slice(1), ["provision", "--app", ".", "--env", "prod"]);
});
