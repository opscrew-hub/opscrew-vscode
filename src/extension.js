"use strict";
const path = require("node:path");
const fs = require("node:fs/promises");
const { randomBytes } = require("node:crypto");
const project = require("./project");
const engine = require("./engine");

const recentKey = "projects.v1",
  buildKey = "opscrew.build";
function markup(webview, uri) {
  const nonce = randomBytes(18).toString("hex");
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
 <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource}; script-src 'nonce-${nonce}'; img-src ${webview.cspSource};">
 <meta name="viewport" content="width=device-width, initial-scale=1">
 <link rel="stylesheet" href="${uri("view.css")}"></head><body>
 <main id="app" aria-label="OpsCrew projects"></main>
 <script nonce="${nonce}" src="${uri("view.js")}"></script>
 </body></html>`;
}

function controller(vscode, context) {
  const ui = vscode.window,
    ws = vscode.workspace,
    store = context.globalState;
  let view,
    root,
    model,
    app = ".",
    env = "prod",
    files = [],
    busy = false,
    note = "",
    sample = false;
  let revision = 0;
  let roots = [];
  const permitted = () => ws.isTrusted && !vscode.env.remoteName;
  const validRoot = (p) => typeof p === "string" && path.isAbsolute(p) && !/^[\\/]{2}/.test(p);
  function projects() {
    const folders = (ws.workspaceFolders || [])
      .filter((f) => f.uri.scheme === "file")
      .map((f) => f.uri.fsPath);
    return [...new Set([...folders, ...store.get(recentKey, [])].filter(validRoot))];
  }
  const selections = () => ({ root, app, env, revision });
  const still = (snap) =>
    permitted() &&
    !sample &&
    root === snap.root &&
    app === snap.app &&
    env === snap.env &&
    revision === snap.revision;
  const send = () => {
    if (!view) return;
    const state = {
      revision,
      busy,
      note,
      sample,
      disabled: !permitted(),
      project: sample ? "Harbor Studio" : root ? path.basename(root) : "",
      projects: roots.map((p, index) => ({
        index,
        name: path.basename(p),
        active: p === root && !sample,
      })),
      folderSaved: !sample && store.get(recentKey, []).includes(root),
      configured: !!store.get(buildKey),
      app,
      env,
      files,
      steps: project.guide(files),
      apps: model?.apps || [],
      runners: model?.runners || [],
      loaded: !!model?.loaded,
    };
    void view.webview.postMessage(state);
  };
  async function refresh(reset = true) {
    roots = projects();
    if (!permitted()) {
      root = model = undefined;
      files = [];
      return;
    }
    if (sample) return;
    if (!roots.includes(root)) {
      root = roots[0];
      reset = true;
    }
    if (!root) {
      model = undefined;
      files = [];
      return;
    }
    if (reset) {
      model = undefined;
      files = [];
      if (!(await fs.stat(root).catch(() => null))?.isDirectory())
        throw Error("Folder unavailable. Choose another project or forget this entry.");
      model = await project.local(root);
    }
    const selected = model.apps.find((a) => a.id === app) || model.apps[0];
    app = selected.id;
    env =
      selected.environments.find((e) => e.name === env)?.name ||
      selected.environments[0]?.name ||
      "prod";
    files = await project.reports(root, app, env);
  }
  async function add() {
    const [picked] =
      (await ui.showOpenDialog({
        canSelectFiles: false,
        canSelectFolders: true,
        canSelectMany: false,
        openLabel: "Add local project",
      })) || [];
    if (!picked) return;
    if (picked.scheme !== "file" || !validRoot(picked.fsPath))
      throw Error("Choose a local folder.");
    const folder = await fs.realpath(picked.fsPath);
    if (!validRoot(folder)) throw Error("Choose a local folder.");
    await store.update(
      recentKey,
      [folder, ...store.get(recentKey, []).filter((p) => p !== folder)].slice(0, 30),
    );
    sample = false;
    root = folder;
    app = ".";
    env = "prod";
    await refresh();
  }
  async function pickBuild(force = false) {
    const saved = store.get(buildKey);
    if (
      !force &&
      validRoot(saved) &&
      (await fs.stat(saved).then(
        (s) => s.isFile(),
        () => false,
      ))
    )
      return saved;
    const candidates = await engine.installations();
    const pick = await ui.showQuickPick(
      [...candidates, { label: "Choose a trusted dist/opscrew.js file…" }],
      { title: "OpsCrew · local installation", matchOnDetail: true },
    );
    if (!pick) return;
    let file = pick.detail;
    if (!file) {
      const [item] =
        (await ui.showOpenDialog({ canSelectMany: false, filters: { "OpsCrew CLI": ["js"] } })) ||
        [];
      if (!item || item.scheme !== "file") return;
      file = item.fsPath;
    }
    if (!validRoot(file) || path.basename(file) !== "opscrew.js")
      throw Error("Choose the dist/opscrew.js entry point of a trusted OpsCrew installation.");
    const real = await fs.realpath(file);
    if (!validRoot(real) || path.basename(real) !== "opscrew.js")
      throw Error("Invalid OpsCrew entry point.");
    await store.update(buildKey, real);
    return real;
  }
  async function loadInventory() {
    if (!root || sample) return;
    const snap = selections(),
      file = await pickBuild();
    if (!file) return;
    const node = await engine.nodeBinary();
    const ok = await ui.showInformationMessage(
      "Load local OpsCrew inventory?",
      {
        modal: true,
        detail: [
          root,
          file,
          "Run this trusted installation to list apps, environments and runner names. No live status checks or deployment.",
        ].join("\n\n"),
      },
      "Load inventory",
    );
    if (!ok || !still(snap)) return;
    const result = await engine.readOpsCrew(file, root, node);
    if (!still(snap)) return;
    model = result;
    await refresh(false);
    note = "Inventory loaded from local OpsCrew records.";
  }
  async function openReport(id) {
    const report = files.find((f) => f.id === id);
    if (!report || !root || sample) return;
    const rel = project.paths(app, report.shared ? "prod" : env)[id];
    const file = await project.safe(root, rel);
    if (!file) throw Error("Report changed or unavailable. Refresh the project.");
    await ui.showTextDocument(vscode.Uri.file(file), { preview: true });
  }
  function guide() {
    return vscode.commands.executeCommand(
      "markdown.showPreview",
      vscode.Uri.joinPath(context.extensionUri, "docs", "SETUP.md"),
    );
  }
  const sessions = new Map();
  async function run(id) {
    if (!root || sample || !model || !permitted()) return;
    if (id === "review") return openReport("design");
    const step = project.guide(files).find((s) => s.id === id);
    if (!step || step.state === "waiting") return;
    const args = project.argumentsFor(id, app, env);
    const snap = selections(),
      file = await pickBuild();
    if (!file) return;
    const node = await engine.nodeBinary();
    const warning =
      id === "scan"
        ? "Writes scan reports. Skips online dependency checks."
        : id === "analyze"
          ? "Writes local architecture files without calling a model."
          : id === "interview"
            ? "Interactive terminal. Updates the app's shared requirements. Your answers may lead to network or provider checks."
            : "Interactive terminal. Writes a design and may query providers. Review cost and target before selecting an option.";
    const ok = await ui.showWarningMessage(
      "Start " + step.title + "?",
      {
        modal: true,
        detail: [
          root,
          file,
          "opscrew " + args.join(" "),
          warning,
          "Run only in a project you trust. The terminal will show the result.",
        ].join("\n\n"),
      },
      "Open terminal",
    );
    if (!ok || !still(snap)) return;
    if ([...sessions.values()].includes(root))
      throw Error("Finish or close the active OpsCrew task for this project first.");
    const terminal = ui.createTerminal({
      name: "OpsCrew · " + step.title,
      cwd: vscode.Uri.file(root),
      shellPath: node,
      shellArgs: [file, ...args],
      waitOnExit: true,
      env: { NODE_OPTIONS: null, NODE_PATH: null },
    });
    sessions.set(terminal, root);
    terminal.show();
    note = "Review the terminal, then refresh to see the new files.";
  }
  function demo() {
    sample = true;
    app = ".";
    env = "staging";
    model = {
      loaded: true,
      apps: [
        {
          id: ".",
          environments: [
            {
              name: "staging",
              target: "hetzner",
              source: "main",
              runner: "build-box",
              deployed: false,
            },
            {
              name: "prod",
              target: "hetzner",
              source: "staging",
              runner: "github",
              deployed: false,
            },
          ],
        },
      ],
      runners: [{ name: "build-box", arch: "amd64", docker: true, environments: ["staging"] }],
    };
    files = [
      { id: "scan", title: "Security scan", file: "SECURITY_SCAN.md" },
      { id: "analyze", title: "Application analysis", file: "architecture.json" },
    ];
  }
  async function handle(msg) {
    if (!msg || typeof msg.type !== "string") return;
    if (msg.type === "ready") {
      send();
      return;
    }
    if (busy || (msg.revision !== undefined && msg.revision !== revision)) return;
    if (msg.type === "guide") return guide();
    if (!permitted()) {
      send();
      return;
    }
    busy = true;
    note = "";
    revision++;
    send();
    try {
      const i = msg.index;
      switch (msg.type) {
        case "init":
        case "refresh":
          await refresh();
          break;
        case "demo":
          demo();
          break;
        case "preview":
          if (!sample) break;
          if (files.length === 2)
            files.push({ id: "interview", title: "Requirements", file: "requirements.yaml" });
          else if (files.length === 3)
            files.push({ id: "design", title: "Deployment plan", file: "plan.yaml" });
          else demo();
          break;
        case "exitDemo":
          sample = false;
          await refresh();
          break;
        case "add":
          await add();
          break;
        case "select":
          if (Number.isInteger(i) && roots[i]) {
            root = roots[i];
            app = ".";
            env = "prod";
            sample = false;
            await refresh();
          }
          break;
        case "forget":
          if (
            root &&
            !sample &&
            (await ui.showWarningMessage(
              "Remove " + path.basename(root) + " from recent projects?",
              { modal: true, detail: "No files are deleted. Open VS Code folders remain visible." },
              "Remove",
            ))
          ) {
            await store.update(
              recentKey,
              store.get(recentKey, []).filter((p) => p !== root),
            );
            root = undefined;
            await refresh();
          }
          break;
        case "engine":
          await pickBuild(true);
          break;
        case "inventory":
          await loadInventory();
          break;
        case "app":
          if (model?.apps.some((a) => a.id === msg.value)) {
            app = msg.value;
            env = "prod";
            await refresh(false);
          }
          break;
        case "env":
          if (
            model?.apps.find((a) => a.id === app)?.environments.some((e) => e.name === msg.value)
          ) {
            env = msg.value;
            await refresh(false);
          }
          break;
        case "report":
          await openReport(msg.value);
          break;
        case "run":
          await run(msg.value);
          break;
      }
    } catch (err) {
      note = "Could not finish. " + (err.code ? "Check local access and refresh." : err.message);
      void ui.showErrorMessage("OpsCrew · " + note);
    } finally {
      busy = false;
      send();
    }
  }
  const provider = {
    async resolveWebviewView(next) {
      view = next;
      const webview = view.webview;
      const media = vscode.Uri.joinPath(context.extensionUri, "media");
      webview.options = { enableScripts: true, localResourceRoots: [media] };
      webview.onDidReceiveMessage(handle, undefined, context.subscriptions);
      next.onDidDispose(() => {
        if (view === next) view = undefined;
      });
      webview.html = markup(webview, (file) =>
        webview.asWebviewUri(vscode.Uri.joinPath(media, file)),
      );
      if (!model && !sample) await handle({ type: "init" });
    },
  };
  const subs = context.subscriptions;
  subs.push(
    ui.registerWebviewViewProvider("opscrew.dashboard", provider, {
      webviewOptions: { retainContextWhenHidden: true },
    }),
    ui.onDidCloseTerminal((t) => {
      const folder = sessions.get(t);
      sessions.delete(t);
      if (folder && folder === root && !sample) void handle({ type: "refresh" });
    }),
    ws.onDidChangeWorkspaceFolders(() => {
      void handle({ type: "refresh" });
    }),
  );
  for (const id of ["open", "refresh", "engine", "inventory", "add", "guide"]) {
    subs.push(
      vscode.commands.registerCommand("opscrew." + id, async () => {
        if (id === "guide") return guide();
        await vscode.commands.executeCommand("opscrew.dashboard.focus");
        if (id !== "open") await handle({ type: id });
      }),
    );
  }
  return { handle, provider };
}
function activate(context) {
  controller(require("vscode"), context);
}
module.exports = { activate, controller, markup };
