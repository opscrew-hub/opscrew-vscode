"use strict";
const path = require("node:path");
const fs = require("node:fs/promises");
const { randomBytes } = require("node:crypto");
const project = require("./project");
const engine = require("./engine");
const interview = require("./interview");
const design = require("./design");
const events = require("./events");
const checks = require("./checks");
const changes = require("./changes");
const diffs = require("./diffs");
const infra = require("./infra");
const runner = require("./runner");
const progress = require("./progress");
const { isDeepStrictEqual } = require("node:util");

const previewScheme = "opscrew-preview";
const sampleChanges = [
  {
    label: "Dockerfile",
    description: "applied · dockerfile",
    detail: "Build the app in a container with a pinned runtime image.",
    change: "A",
  },
  {
    label: "src/server.ts",
    description: "pending · health-endpoint",
    detail: "Add a /health route so a deployment can check that the app started.",
    change: undefined,
  },
];
const sampleFiles = {
  Dockerfile: [
    "# Sample only. Nothing was written to your project.",
    "FROM node:22-slim AS build",
    "WORKDIR /app",
    "COPY package*.json ./",
    "RUN npm ci",
    "COPY . .",
    "RUN npm run build",
    "",
    "FROM node:22-slim",
    "WORKDIR /app",
    "COPY --from=build /app ./",
    "USER node",
    'CMD ["node", "dist/server.js"]',
    "",
  ].join("\n"),
};

const sampleInfra = {
  invalid: 0,
  plans: [
    {
      kind: "Infrastructure",
      status: "ready",
      hash: "5a3c0e9d27b14f6e8c2a9b0d1e4f7a6c3b8d2e5f9a0c1b4d7e6f3a2b9c8d5e1f",
      created: "2026-12-18T09:30:00.000Z",
      counts: { create: 4, update: 1, delete: 0, replace: 1 },
      destroy: true,
      changes: [
        { address: "hcloud_server.app", type: "hcloud_server", action: "create" },
        { address: "hcloud_volume.data", type: "hcloud_volume", action: "create" },
        { address: "hcloud_primary_ip.app", type: "hcloud_primary_ip", action: "create" },
        { address: "cloudflare_record.app", type: "cloudflare_record", action: "create" },
        { address: "hcloud_firewall.app", type: "hcloud_firewall", action: "replace" },
        { address: "hcloud_ssh_key.deploy", type: "hcloud_ssh_key", action: "update" },
      ],
      more: 0,
      failed: [
        {
          title: "Backups enabled",
          severity: "medium",
          message: "Scheduled snapshots are off for the data volume.",
        },
      ],
      passed: 11,
    },
  ],
};

const sampleRecord = {
  invalid: false,
  failed: undefined,
  phases: [
    {
      id: "adapt",
      title: "Prepare app",
      status: "ok",
      at: "2026-12-18T09:10:00.000Z",
      summary: "committed 3f2a9c1 on opscrew/prepare-deploy",
    },
    {
      id: "provision",
      title: "Provision",
      status: "ok",
      at: "2026-12-18T09:42:00.000Z",
      summary: "created 6 resources",
    },
    {
      id: "verify",
      title: "Verify",
      status: "failed",
      at: "2026-12-18T09:50:00.000Z",
      summary: "health check returned 502 for /health",
    },
  ],
};
sampleRecord.failed = "verify";

// Read-only Git access through VS Code's built-in Git extension. The extension
// itself starts no Git process. Any failure means "no diffs", never an error.
async function gitFor(vscode, root, fresh) {
  try {
    const ext = vscode.extensions?.getExtension("vscode.git");
    if (!ext) return;
    const exported = ext.isActive ? ext.exports : await ext.activate();
    if (!exported?.enabled) return;
    const api = exported.getAPI(1);
    const repo = api.getRepository(vscode.Uri.file(root));
    if (!repo) return;
    if (fresh) await repo.status();
    const map = (list) => {
      const result = new Map();
      for (const change of list || []) {
        const rel = path.relative(root, change.uri.fsPath);
        if (!rel || rel.startsWith("..") || path.isAbsolute(rel)) continue;
        result.set(rel.split(path.sep).join("/"), diffs.code(change.status));
      }
      return result;
    };
    const head = repo.state.HEAD;
    return {
      api,
      repo,
      facade: {
        head: { name: head?.name, commit: head?.commit },
        mergeBase: (ref) => repo.getMergeBase("HEAD", ref),
        committed: async (base) => map(await repo.diffBetween(base, "HEAD")),
        async local() {
          const index = map(repo.state.indexChanges);
          const work = map([
            ...(repo.state.workingTreeChanges || []),
            ...(repo.state.untrackedChanges || []),
          ]);
          const result = new Map();
          for (const key of new Set([...index.keys(), ...work.keys()])) {
            const change = diffs.combine(index.get(key), work.get(key));
            if (change) result.set(key, change);
          }
          return result;
        },
      },
    };
  } catch {
    return;
  }
}

const recentKey = "projects.v1",
  buildKey = "opscrew.build",
  credentialKey = "opscrew.credentialNames";
function markup(webview, uri) {
  const nonce = randomBytes(18).toString("hex");
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
 <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource}; script-src 'nonce-${nonce}'; img-src ${webview.cspSource};">
 <meta name="viewport" content="width=device-width, initial-scale=1">
 <link rel="stylesheet" href="${uri("view.css")}"></head><body>
 <main id="app" aria-label="OpsCrew projects"></main>
 <script nonce="${nonce}" src="${uri("fields.js")}"></script>
 <script nonce="${nonce}" src="${uri("interview.js")}"></script>
 <script nonce="${nonce}" src="${uri("design.js")}"></script>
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
    sample = false,
    pullRequest = false,
    plans,
    record;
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
      checking,
      checkResult: permitted() && !sample ? checkResult : undefined,
      comparison: permitted() ? comparison?.panel : undefined,
      interview: permitted() ? draft?.panel : undefined,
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
      pullRequest: permitted() && !sample && pullRequest,
      infrastructure: permitted() ? infraSummary() : undefined,
      deployment: !permitted()
        ? undefined
        : sample
          ? files.some((f) => f.id === "design")
            ? sampleRecord
            : undefined
          : record,
      run: permitted() ? runState() : undefined,
      credentials: sample ? 0 : credentialNames().length,
      choices: permitted() && !sample ? choiceWords(choicesFor()) : [],
    };
    void view.webview.postMessage(state);
  };
  async function refresh(reset = true) {
    roots = projects();
    pullRequest = false;
    plans = record = undefined;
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
    pullRequest = await pullRequestReady();
    if (files.some((f) => f.id === "design")) {
      plans = await infra.read(root, app, env);
      record = await progress.read(root, app, env);
    }
  }
  // What the card shows: the newest plan's summary, never addresses or messages.
  function infraSummary() {
    const source = sample ? (files.some((f) => f.id === "design") ? sampleInfra : undefined) : plans;
    if (!source) return;
    const [latest] = source.plans;
    return {
      total: source.plans.length,
      invalid: source.invalid,
      latest: latest && {
        kind: latest.kind,
        status: latest.status,
        created: latest.created,
        counts: latest.counts,
        destroy: latest.destroy,
        failed: latest.failed.length,
        severe: latest.failed.filter((f) => ["critical", "high"].includes(f.severity)).length,
        hash: latest.hash.slice(0, 12),
        applicable: !sample && applicable(latest),
      },
    };
  }
  // Offer the pull request only on the app's OpsCrew branch whose last commit
  // is OpsCrew's own and not yet on its upstream. Core checks again.
  async function pullRequestReady() {
    if (sample || !root || !files.some((f) => f.id === "design")) return false;
    try {
      const git = await gitFor(vscode, root, false);
      const head = git?.repo.state.HEAD;
      if (!head?.commit || !diffs.prepareBranch(head.name, app)) return false;
      if (head.upstream && !(head.ahead > 0)) return false;
      const commit = await git.repo.getCommit(head.commit);
      return String(commit?.message).split("\n")[0].trim() === diffs.commitSubject;
    } catch {
      return false;
    }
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
      [
        ...candidates,
        { label: "Browse for a trusted dist/opscrew.js file…" },
        { label: "How to install OpsCrew", guide: true },
      ],
      { title: "OpsCrew · select a trusted CLI installation", matchOnDetail: true },
    );
    if (!pick) return;
    if (pick.guide) {
      await guide();
      return;
    }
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
    if (force) note = "CLI selected. You can change it with OpsCrew: Select CLI Installation.";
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
  const preview = (kind, label) =>
    vscode.Uri.from({ scheme: previewScheme, path: "/" + kind + "/" + label });
  const icons = { A: "diff-added", M: "diff-modified", D: "diff-removed" };
  const changeWords = { A: "new file", M: "changed", D: "removed" };
  // A searchable list. Enter opens the diff when one exists; the item button
  // always opens the plan entry instead.
  function choosePlanned(title, placeholder, items) {
    return new Promise((resolve) => {
      const pick = ui.createQuickPick();
      let done = false;
      const finish = (value) => {
        if (done) return;
        done = true;
        resolve(value);
        pick.dispose();
      };
      Object.assign(pick, {
        title,
        placeholder,
        matchOnDescription: true,
        matchOnDetail: true,
        items: items.map((item) => ({
          label: "$(" + (icons[item.change] || "circle-outline") + ") " + item.label,
          description:
            item.description + " · " + (item.change ? changeWords[item.change] : "no diff"),
          detail: item.detail,
          buttons: [{ iconPath: new vscode.ThemeIcon("go-to-file"), tooltip: "Show plan entry" }],
          planned: item,
        })),
      });
      pick.onDidAccept(() => {
        const [selected] = pick.selectedItems;
        finish(selected && { item: selected.planned, entry: false });
      });
      pick.onDidTriggerItemButton((e) => finish({ item: e.item.planned, entry: true }));
      pick.onDidHide(() => finish(undefined));
      pick.show();
    });
  }
  async function reviewSample() {
    const picked = await choosePlanned(
      "OpsCrew · Planned files · sample",
      "Sample changes. Select the Dockerfile to see a diff. Nothing is read from your project.",
      sampleChanges,
    );
    if (!picked || !sample) return;
    if (picked.entry || !picked.item.change) {
      note =
        "Sample: " +
        picked.item.label +
        " is not prepared yet. In a project this opens its plan entry.";
      return;
    }
    await vscode.commands.executeCommand(
      "vscode.diff",
      preview("empty", picked.item.label),
      preview("sample", picked.item.label),
      picked.item.label + " · sample new file",
      { preview: true },
    );
  }
  async function reviewFiles() {
    if (!permitted() || !files.some((f) => f.id === "design")) return;
    if (sample) return reviewSample();
    if (!root) return;
    const snap = selections();
    const snapshot = await changes.read(root, app, env);
    if (!snapshot.items.length) {
      note = "The saved plan lists no application file changes.";
      return;
    }
    const git = await gitFor(vscode, root, true);
    const compared = await diffs.compare(git?.facade, snapshot.items);
    if (!still(snap)) return;
    const picked = await choosePlanned(
      "OpsCrew · Planned files · " + app + " / " + env,
      compared.base
        ? "Diffs compare with " +
            compared.base.label +
            ". Select a file. The file button shows its plan entry."
        : compared.reason,
      compared.items,
    );
    if (!picked || !still(snap)) return;
    const current = await project.safe(root, project.paths(app, env).design);
    const stale = "The plan changed. Save or refresh it and review again.";
    if (current !== snapshot.file) throw Error(stale);
    const doc = await vscode.workspace.openTextDocument(vscode.Uri.file(current));
    if (doc.isDirty || doc.getText() !== snapshot.text || !still(snap)) throw Error(stale);
    const { item } = picked;
    if (!picked.entry && item.change && item.change !== "D") {
      // Only a path Git reports as changed, inside the project and free of
      // links at every level, becomes an editor target.
      const file = await project.safe(root, item.label);
      if (!file)
        throw Error(
          item.label + " is unavailable or linked. Open its plan entry with the file button.",
        );
      const right = vscode.Uri.file(file);
      const left =
        item.change === "A" ? preview("empty", item.label) : git.api.toGitUri(right, compared.base.ref);
      await vscode.commands.executeCommand(
        "vscode.diff",
        left,
        right,
        item.label + " · " + (item.change === "A" ? "new file" : "since " + compared.base.label),
        { preview: true },
      );
      return;
    }
    if (!picked.entry)
      note =
        item.change === "D"
          ? item.label + " was removed. Showing its plan entry."
          : item.label + " has no change against " + (compared.base?.label || "Git") + ". Showing its plan entry.";
    await ui.showTextDocument(doc, {
      preview: true,
      selection: new vscode.Range(doc.positionAt(item.start), doc.positionAt(item.end)),
    });
  }
  const actionWords = {
    create: ["diff-added", "create"],
    update: ["diff-modified", "update in place"],
    replace: ["arrow-swap", "replace (delete, then create)"],
    delete: ["diff-removed", "delete"],
  };
  const statusWords = {
    ready: "Ready for review",
    applied: "Already applied",
    superseded: "Superseded by a newer plan",
    outdated: "The deployment plan changed since. Plan again.",
  };
  // Read-only, searchable list of one saved plan: failed policies first.
  async function reviewInfra() {
    const source = sample ? sampleInfra : plans;
    if (!source?.plans.length || !files.some((f) => f.id === "design")) return;
    const snap = selections();
    let plan = source.plans[0];
    if (source.plans.length > 1) {
      const chosen = await ui.showQuickPick(
        source.plans.map((p) => ({
          label: p.kind + " · " + new Date(p.created).toLocaleString(),
          description: statusWords[p.status],
          detail: "Hash " + p.hash,
          plan: p,
        })),
        { title: "OpsCrew · Saved infrastructure plans · " + app + " / " + env },
      );
      if (!chosen || (!sample && !still(snap))) return;
      plan = chosen.plan;
    }
    const separator = vscode.QuickPickItemKind?.Separator ?? -1;
    const items = [];
    if (plan.failed.length)
      items.push({ label: "Failed policy checks", kind: separator });
    for (const rule of plan.failed)
      items.push({
        label: "$(warning) " + rule.title,
        description: rule.severity,
        detail: rule.message,
      });
    items.push({ label: "Resource changes", kind: separator });
    for (const change of plan.changes) {
      const [glyph, words] = actionWords[change.action];
      items.push({ label: "$(" + glyph + ") " + change.address, description: words + " · " + change.type });
    }
    if (!plan.changes.length) items.push({ label: "No resource changes" });
    if (plan.more)
      items.push({ label: plan.more + " more changes", detail: "Run the plan in a terminal to see every change." });
    await ui.showQuickPick(items, {
      title: "OpsCrew · " + plan.kind + " plan · " + app + " / " + env,
      placeHolder:
        statusWords[plan.status] +
        " · " +
        plan.passed +
        " checks passed · hash " +
        plan.hash.slice(0, 12) +
        " · read-only",
      matchOnDescription: true,
      matchOnDetail: true,
    });
  }
  // Checks that run in the sidebar through OpsCrew's read-only MCP tools. Verify and the security
  // check write their report into the repository, as in the terminal; none changes the deployment.
  const liveChecks = {
    liveStatus: { tool: "opscrew_status", title: "Checking status" },
    verify: { tool: "opscrew_verify", title: "Verifying the deployment" },
    logs: { tool: "opscrew_logs", title: "Reading logs" },
    snapshots: { tool: "opscrew_snapshots", title: "Listing snapshots" },
    drift: { tool: "opscrew_drift", title: "Checking for drift" },
    secure: { tool: "opscrew_secure", title: "Security check" },
    advise: { tool: "opscrew_advise", title: "Advice" },
  };
  async function checkOptions(kind) {
    if (kind === "logs") {
      const choice = await ui.showQuickPick(
        [
          { label: "Latest lines", description: "Default", args: {} },
          { label: "Last 15 minutes", args: { since: "15m" } },
          { label: "Last hour", args: { since: "1h" } },
          { label: "Last day", args: { since: "1d" } },
          {
            label: "The failed version's lines",
            detail: "What a new version printed before it failed its checks",
            args: { failed: true },
          },
          { label: "Another service…", detail: "A worker, cron job, cron or edge", service: true, args: {} },
        ],
        { title: "OpsCrew · Logs · " + app + " / " + env, placeHolder: "Secrets are masked. Read-only." },
      );
      if (!choice) return;
      if (!choice.service) return choice.args;
      const service = await ui.showInputBox({
        title: "OpsCrew · Logs · service",
        prompt: "The service's name as the plan names it, or cron or edge",
        placeHolder: "worker",
        ignoreFocusOut: true,
        validateInput: (v) =>
          /^[A-Za-z0-9][A-Za-z0-9_.-]{0,62}$/.test(v.trim()) ? undefined : "Use the service's name.",
      });
      return service?.trim() ? { service: service.trim() } : undefined;
    }
    if (kind === "secure") {
      const choice = await ui.showQuickPick(
        [
          { label: "Security check", description: "Default", args: {} },
          { label: "Without the online lookup", detail: "Skips the online dependency lookup", args: { offline: true } },
          {
            label: "Deep check",
            detail: "Adds Lynis, ssh-audit and testssl.sh. Takes longer and uses server resources.",
            args: { deep: true },
          },
        ],
        {
          title: "OpsCrew · Security check · " + app + " / " + env,
          placeHolder: "Writes opscrew/SECURITY_REPORT.md. Changes nothing in the deployment.",
        },
      );
      return choice?.args;
    }
    return {};
  }
  async function liveCheck(kind) {
    if (!root || sample || !model || !permitted() || !Object.hasOwn(liveChecks, kind)) return;
    if (!files.some((f) => f.id === "design")) return;
    if (!targetAvailable()) throw Error("Finish or close the active OpsCrew task for this project first.");
    const snap = selections();
    const args = await checkOptions(kind);
    if (!args || !still(snap)) return;
    await startRun(kind, undefined, args);
  }
  // The project's apps and environments, and read-only views, through OpsCrew's own tools. The
  // removals and promotion are OpsCrew dialog tools: OpsCrew asks for approval in a card.
  const manageActions = {
    secretsStatus: { tool: "opscrew_secrets_status", title: "Recovery copy" },
    valuesList: { tool: "opscrew_values_list", title: "App values" },
    addonStatus: { tool: "opscrew_addon_status", title: "Add-ons" },
    portainerStatus: { tool: "opscrew_portainer_status", title: "Portainer" },
    appAdd: { tool: "opscrew_app_add", title: "Adding an app", change: true },
    appRemove: { tool: "opscrew_app_remove", title: "Removing an app", change: true },
    envAdd: { tool: "opscrew_env_add", title: "Adding an environment", change: true },
    envSet: { tool: "opscrew_env_set", title: "Changing how the environment deploys", change: true },
    envRemove: { tool: "opscrew_env_remove", title: "Removing an environment", change: true },
    promote: { tool: "opscrew_promote", title: "Promoting", change: true },
    addonEnable: { tool: "opscrew_addon_enable", title: "Turning an add-on on", change: true },
    addonDisable: { tool: "opscrew_addon_disable", title: "Turning an add-on off", change: true },
    portainerEnable: { tool: "opscrew_portainer_enable", title: "Turning Portainer on", change: true },
    portainerDisable: { tool: "opscrew_portainer_disable", title: "Turning Portainer off", change: true },
    valuesSet: { tool: "opscrew_values_set", title: "Setting an app value", change: true },
    credentialsList: { tool: "opscrew_credentials", title: "Credentials and their age" },
    previewList: { tool: "opscrew_preview_list", title: "Previews" },
    domainCheck: { tool: "opscrew_domain_check", title: "Domain availability" },
    // Without a hash OpsCrew only shows the switch's plan; the switch itself is a second run.
    dbPlan: { tool: "opscrew_db_promote", title: "Database standby: the plan" },
    dbSwitch: { tool: "opscrew_db_promote", title: "Switching to the database standby", change: true },
    runnerAdd: { tool: "opscrew_runner_host_add", title: "Setting up a runner machine", change: true },
    runnerSet: { tool: "opscrew_runner_host_set", title: "Changing a runner machine's hardening", change: true },
    runnerRemove: { tool: "opscrew_runner_host_remove", title: "Removing a runner machine", change: true },
    recoveryFolder: { tool: "opscrew_secrets_folder", title: "Recovery copy folder", change: true },
    recoveryKey: { tool: "opscrew_secrets_rotate", title: "New recovery key", change: true },
    saveRequirements: { tool: "opscrew_save_requirements", title: "Saving requirements", change: true },
    designPreview: { tool: "opscrew_design_options", title: "Deployment option" },
    designSave: { tool: "opscrew_select_design", title: "Saving the design", change: true },
    preflight: { tool: "opscrew_init_check", title: "Setup check" },
    plugins: { tool: "opscrew_plugins", title: "Provider plugins" },
    placement: { tool: "opscrew_placement_estimate", title: "A service on its own server" },
    recoveryRestore: { tool: "opscrew_secrets_restore", title: "Restoring from the recovery copy", change: true },
  };
  // Another drive on Windows gives an absolute relative path: that is outside too.
  const outsideRoot = (p) => {
    const rel = path.relative(root, p);
    return path.isAbsolute(rel) || rel === ".." || rel.startsWith(".." + path.sep);
  };
  // The option OpsCrew offered for a server you have, your Portainer, a hosting account or a
  // serverless service: saved only from the Run card that showed it.
  let designOffered;
  const designOfferedFor = () =>
    designOffered && designOffered.root === root && designOffered.app === app && designOffered.env === env && !sample
      ? designOffered
      : undefined;
  // A restore from the recovery copy that stopped on files both sides changed: the user picks a
  // side in the Run card, and the same restore runs again with that choice.
  let restoreConflict;
  const restoreConflictFor = () =>
    restoreConflict && restoreConflict.root === root && restoreConflict.app === app && restoreConflict.env === env && !sample
      ? restoreConflict
      : undefined;
  // OpsCrew's own commands in event mode (CLI 0.2.18 and later): each question in the Run card or
  // a native picker, each approval in a card. A terminal stays the alternative.
  const cliActions = {
    cliRollback: { title: "Rolling back the release", terminal: "Roll back the release" },
    cliRestore: { title: "Restoring data from a snapshot", terminal: "Restore data from a snapshot" },
    cliDrill: { title: "Testing a restore", terminal: "Test a restore" },
    cliFinish: { title: "Finishing the deployment", terminal: "Finish deployment" },
    cliPlan: { title: "Planning infrastructure", terminal: "Plan infrastructure" },
    cliApply: { title: "Applying the plan", terminal: "Apply plan" },
  };
  let cliPlanned;
  const cliPlannedFor = () =>
    cliPlanned && cliPlanned.root === root && cliPlanned.app === app && cliPlanned.env === env && !sample ? cliPlanned : undefined;
  async function sidebarOrTerminal(title, detail) {
    const pick = await ui.showWarningMessage(title, { modal: true, detail }, "Run in the sidebar", "Open terminal");
    return pick === "Run in the sidebar" ? "sidebar" : pick === "Open terminal" ? "terminal" : undefined;
  }
  let dbPlanned;
  const dbPlannedFor = () =>
    dbPlanned && dbPlanned.root === root && dbPlanned.app === app && dbPlanned.env === env && !sample ? dbPlanned : undefined;
  const addressList = (v) => v.split(/[\s,;]+/).filter(Boolean);
  const addressCheck = (v) =>
    !v || addressList(v).every((a) => /^[0-9A-Fa-f.:]{2,45}(\/[0-9]{1,3})?$/.test(a))
      ? undefined
      : "Give addresses or ranges such as 203.0.113.7 or 2001:db8::/32, separated by commas.";
  async function hardening(title, current) {
    const parts = await ui.showQuickPick(
      [
        { label: "Harden SSH", description: "Keys only, no root password login", value: "ssh", picked: !!current?.includes("ssh") },
        { label: "Firewall", description: "Only SSH and what the runner needs", value: "firewall", picked: !!current?.includes("firewall") },
      ],
      { title: "OpsCrew · " + title, canPickMany: true, placeHolder: "Pick none to leave the machine as it is" },
    );
    if (!parts) return;
    const out = parts.map((p) => p.value);
    let sshFrom;
    if (out.includes("firewall")) {
      const v = await ask(title + " · SSH from", "Addresses that may reach SSH, separated by commas. Leave empty for any.", addressCheck);
      if (v === undefined) return;
      if (v) sshFrom = addressList(v);
    }
    return { parts: out, sshFrom };
  }
  async function machineOptions(kind) {
    const runners = (model?.runners || []).map((r) => r.name);
    if (kind === "runnerAdd") {
      const name = await ask("Runner machine · name", "A short name: lower-case letters, digits and -", (v) =>
        !nameRule.test(v) ? "Use lower-case letters, digits and -, such as build-box." : runners.includes(v) ? "That name is taken." : undefined,
      );
      if (!name) return;
      const host = await ask("Runner machine · address", "Its address or host name. It stays on this computer.", (v) =>
        /^[A-Za-z0-9][A-Za-z0-9.:-]{0,252}$/.test(v) ? undefined : "Use an address or host name.",
      );
      if (!host) return;
      const user = await ask("Runner machine · SSH user", "root, or a user with passwordless sudo", (v) =>
        /^[a-z_][a-z0-9_-]{0,31}$/.test(v) ? undefined : "Use the SSH user's name.",
        { value: "root" },
      );
      if (!user) return;
      const port = await ask("Runner machine · SSH port", "Leave 22 unless SSH listens elsewhere", (v) =>
        /^[0-9]{1,5}$/.test(v) && +v >= 1 && +v <= 65535 ? undefined : "Use a port from 1 to 65535.",
        { value: "22" },
      );
      if (!port) return;
      const login = await ui.showQuickPick(
        [
          { label: "The SSH agent", description: "Default", value: "agent" },
          { label: "A key file…", description: "OpsCrew reads it; the sidebar never does", value: "file" },
        ],
        { title: "OpsCrew · How OpsCrew logs in" },
      );
      if (!login) return;
      let keyFile;
      if (login.value === "file") {
        keyFile = (await ui.showOpenDialog({ title: "OpsCrew · SSH private key", canSelectFiles: true, canSelectMany: false, openLabel: "Use this key" }))?.[0]?.fsPath;
        if (!keyFile) return;
      }
      const harden = await hardening("Runner machine · hardening");
      if (!harden) return;
      const args = {
        name,
        user,
        host,
        ...(+port === 22 ? {} : { port: +port }),
        ...(keyFile ? { keyFile } : {}),
        ...(harden.parts.length ? { harden: harden.parts } : {}),
        ...(harden.sshFrom ? { sshFrom: harden.sshFrom } : {}),
      };
      runner.toolArguments("opscrew_runner_host_add", args);
      const ok = await confirmChange(
        "Set up " + name + " as a runner machine?",
        [
          user + " on your machine, port " + port + (keyFile ? ", with the chosen key file" : ", with the SSH agent"),
          "OpsCrew connects over SSH and asks you to confirm the machine's host key in the sidebar. It shows its setup plan with a hash and applies it only after you approve it. Then choose it under How <env> deploys.",
        ],
        "Continue",
      );
      return ok ? args : undefined;
    }
    if (kind === "runnerSet" || kind === "runnerRemove") {
      if (!runners.length) throw Error("No runner machine is registered. Load the inventory first.");
      const name = (await ui.showQuickPick(runners.map((label) => ({ label })), { title: "OpsCrew · Runner machine" }))?.label;
      if (!name) return;
      if (kind === "runnerRemove") {
        const ok = await confirmChange(
          "Remove the runner machine " + name + "?",
          [
            "OpsCrew undoes its setup on the machine and forgets its login. It refuses while a deploy job runs there. Type its name in the sidebar to approve.",
          ],
          "Continue",
        );
        return ok ? { name } : undefined;
      }
      const change = await ui.showQuickPick(
        [
          { label: "Turn SSH hardening on", value: ["harden", "ssh"] },
          { label: "Turn the firewall on", value: ["harden", "firewall"] },
          { label: "Turn SSH hardening off", value: ["noHarden", "ssh"] },
          { label: "Turn the firewall off", value: ["noHarden", "firewall"] },
        ],
        { title: "OpsCrew · " + name + " · hardening", canPickMany: true },
      );
      if (!change?.length) return;
      const args = { name };
      for (const { value: [field, part] } of change) args[field] = [...(args[field] || []), part];
      if (args.harden && args.noHarden?.some((p) => args.harden.includes(p)))
        throw Error("Choose on or off for each part, not both.");
      if (args.harden?.includes("firewall")) {
        const v = await ask(name + " · SSH from", "Addresses that may reach SSH, separated by commas. Leave empty for any.", addressCheck);
        if (v === undefined) return;
        if (v) args.sshFrom = addressList(v);
      }
      runner.toolArguments("opscrew_runner_host_set", args);
      return args;
    }
    if (kind === "domainCheck") {
      const query = await ask("Domain availability", "A name or domain, such as shopapp or shopapp.com", (v) =>
        /^[a-z0-9][a-z0-9.-]{0,252}$/i.test(v) ? undefined : "Use a name or a domain.",
      );
      if (!query) return;
      const where = await ui.showQuickPick(
        [
          { label: "Cloudflare", description: "Default", value: false },
          { label: "Every registrar set up", description: "Compare prices", value: true },
        ],
        { title: "OpsCrew · Where to check " + query, placeHolder: "Checks only. Buying a domain stays in a terminal." },
      );
      if (!where) return;
      return { query: query.toLowerCase(), ...(where.value ? { compare: true } : {}) };
    }
    if (kind === "dbPlan") {
      const db = await ask("Database standby", "The database's name, only when several have a standby. Leave empty otherwise.", (v) =>
        !v || /^[A-Za-z0-9_-]{1,63}$/.test(v) ? undefined : "Use the database's name.",
      );
      if (db === undefined) return;
      return db ? { db } : {};
    }
    if (kind === "preflight") {
      const pick = await ui.showQuickPick(
        [
          { label: "Full check", description: "Also tries each saved token with its service", value: false },
          { label: "Offline", description: "Only whether each token is set", value: true },
        ],
        { title: "OpsCrew · Setup check", placeHolder: "Git, OpenTofu or Terraform, ssh, tokens and scanners. Changes nothing." },
      );
      if (!pick) return;
      return pick.value ? { offline: true } : {};
    }
    if (kind === "placement") {
      const service = await ask("A service on its own server", "The service's name in the plan, such as db", (v) =>
        /^[a-z0-9][a-z0-9_-]{0,62}$/i.test(v) ? undefined : "Use the service's name from the plan.",
      );
      if (!service) return;
      const where = await ui.showQuickPick(
        [
          { label: "A server you have", value: "own" },
          ...interview.cloudProviders.map((id) => ({ label: id, description: "A new cloud server", value: id })),
        ],
        { title: "OpsCrew · Where " + service + " would run", placeHolder: "An estimate only. Nothing is written." },
      );
      if (!where) return;
      if (where.value === "own") return { service, provider: "own" };
      const location = await ask("Location", "The server's location, such as fsn1. The app's own location gives the shortest hop.", (v) =>
        /^[a-z0-9][a-z0-9-]{0,40}$/i.test(v) ? undefined : "Use a location id, such as fsn1.",
      );
      if (!location) return;
      const serverType = await ask("Server type", "Leave empty for the smallest that fits.", (v) =>
        !v || /^[a-z0-9][a-z0-9._-]{0,60}$/i.test(v) ? undefined : "Use a server type id, such as cx22.",
      );
      if (serverType === undefined) return;
      return { service, provider: where.value, location, ...(serverType ? { serverType } : {}) };
    }
    if (kind === "recoveryRestore") {
      const conflict = restoreConflictFor();
      if (conflict) {
        const side = await ui.showQuickPick(
          [
            { label: "Use the copy's files", description: "Replaces this computer's versions", value: "use-copy" },
            { label: "Keep this computer's files", description: "Restores only the rest", value: "keep-local" },
          ],
          { title: "OpsCrew · Files changed on both sides", placeHolder: "The Run card lists them." },
        );
        if (!side || restoreConflictFor() !== conflict) return;
        if (
          side.value === "use-copy" &&
          !(await confirmChange("Replace this computer's files with the copy's?", ["The files the Run card lists are overwritten."], "Replace them"))
        )
          return;
        return { ...conflict.args, onConflict: side.value };
      }
      const pickFile = async (title, openLabel) =>
        (await ui.showOpenDialog({ title: "OpsCrew · " + title, canSelectFiles: true, canSelectFolders: false, canSelectMany: false, openLabel }))?.[0]?.fsPath;
      const keyFile = await pickFile("Your recovery key file", "Use this key");
      if (!keyFile) return;
      if (!outsideRoot(keyFile)) throw Error("Keep the recovery key outside the repository, then choose it there.");
      const source = await ui.showQuickPick(
        [
          { label: "The repository's copy", description: "opscrew/secrets.sops.json", value: "repo" },
          { label: "Another copy…", description: "Such as the folder copy", value: "other" },
        ],
        { title: "OpsCrew · Restore from" },
      );
      if (!source) return;
      const from = source.value === "other" ? await pickFile("The copy to restore from", "Restore from this copy") : undefined;
      if (source.value === "other" && !from) return;
      const ok = await confirmChange(
        "Restore OpsCrew's local files from the recovery copy?",
        [
          "OpsCrew reads the key file you chose and writes the files this computer is missing. A file changed on both sides stops the restore with nothing written, and you choose which side to keep.",
        ],
        "Restore",
      );
      return ok ? { keyFile, ...(from ? { from } : {}) } : undefined;
    }
    if (kind === "designSave") {
      const shown = designOfferedFor();
      if (!shown) return;
      const ok = await confirmChange(
        "Save this deployment design?",
        [
          "App · " + app + "   /   Environment · " + env,
          shown.title + " (" + shown.id + ")",
          "OpsCrew writes " + project.paths(app, env).design + " with the code changes the app needs first. Nothing is created or deployed.",
        ],
        "Save design",
      );
      if (!ok || designOfferedFor() !== shown) return;
      return { optionId: shown.id };
    }
    if (kind === "dbSwitch") {
      const shown = dbPlannedFor();
      if (!shown) return;
      const ok = await ui.showWarningMessage(
        "Switch the app to the database standby?",
        {
          modal: true,
          detail: [
            root,
            "App · " + app + "   /   Environment · " + env,
            "Plan hash " + shown.hash,
            "OpsCrew promotes the standby and points the app at it. The old primary stops for good. You type the server name OpsCrew asks for in the sidebar.",
          ].join("\n\n"),
        },
        "Continue",
      );
      if (ok !== "Continue" || dbPlannedFor() !== shown) return;
      return { ...shown.args, planHash: shown.hash };
    }
    if (kind === "recoveryFolder") {
      const pick = await ui.showQuickPick(
        [
          { label: "Choose a folder…", description: "Outside the repository, such as a synced drive", value: "pick" },
          { label: "Stop copying to a folder", value: "stop" },
        ],
        { title: "OpsCrew · Recovery copy folder", placeHolder: "This computer's setting" },
      );
      if (!pick) return;
      if (pick.value === "stop") return { folder: null };
      const folder = (await ui.showOpenDialog({ title: "OpsCrew · Recovery copy folder", canSelectFolders: true, canSelectFiles: false, canSelectMany: false, openLabel: "Use this folder" }))?.[0]?.fsPath;
      if (!folder) return;
      if (!outsideRoot(folder)) throw Error("Choose a folder outside the repository.");
      return { folder };
    }
    if (kind === "recoveryKey") {
      const target = await ui.showSaveDialog({ title: "OpsCrew · Where to save the new recovery key", saveLabel: "Save the key here" });
      const keyOut = target?.fsPath;
      if (!keyOut) return;
      if (!outsideRoot(keyOut)) throw Error("Save the key outside the repository.");
      const ok = await confirmChange(
        "Make a new recovery key?",
        [
          "OpsCrew writes the new key once to the file you chose, re-encrypts the recovery copy and proposes it in a pull request, asking for your approval in the sidebar at each step. Keep the key file safe: it opens the copy.",
        ],
        "Continue",
      );
      return ok ? { keyOut } : undefined;
    }
  }
  const addonNames = {
    beszel: ["Beszel", "Server figures and alerts"],
    "grafana-cloud": ["Grafana Cloud", "Metrics and logs sent to your Grafana Cloud stack"],
    monitoring: ["Monitoring", "Self-hosted Grafana with metrics and logs"],
    gitea: ["Gitea", "Git hosting on the app's server"],
    headscale: ["Headscale", "A private network for your devices"],
  };
  const ask = async (title, prompt, check, extra = {}) => {
    const v = await ui.showInputBox({ title: "OpsCrew · " + title, prompt, ignoreFocusOut: true, ...extra, validateInput: (x) => check(x.trim()) });
    return v === undefined ? undefined : v.trim();
  };
  const hostCheck = (v) =>
    /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)*$/.test(v)
      ? undefined
      : "Use a name such as beszel, or a full name in the app's domain.";
  const emailList = (v) => v.split(/[\s,;]+/).filter(Boolean);
  const emailCheck = (v) =>
    emailList(v).length && emailList(v).every((e) => /^[^\s@]{1,64}@[a-z0-9.-]{1,189}\.[a-z]{2,24}$/i.test(e))
      ? undefined
      : "Give one or more email addresses, separated by commas.";
  const urlCheck = (v) =>
    /^https:\/\/[A-Za-z0-9.-]{1,253}(:[0-9]{1,5})?(\/[^\s]{0,300})?$/.test(v) ? undefined : "Use an https:// address.";
  const accountCheck = (v) => (/^[A-Za-z0-9._@-]{1,100}$/.test(v) ? undefined : "Use the user or instance ID Grafana shows.");
  // A subdomain behind Cloudflare Access: its name and the emails Access lets in.
  async function subdomainAccess(what) {
    const hostname = await ask(what + " · subdomain", "The subdomain's name, in the app's domain on Cloudflare", hostCheck, {
      placeHolder: what.toLowerCase(),
    });
    if (!hostname) return;
    const emails = await ask(what + " · who may open it", "Email addresses Cloudflare Access lets in, separated by commas", emailCheck);
    return emails ? { hostname, allowEmails: emailList(emails) } : undefined;
  }
  // An add-on token must be saved as a credential before the run that needs it.
  async function needToken(name, what) {
    if (credentialNames().includes(name)) return true;
    const go = await ui.showWarningMessage(
      what + " needs its token",
      {
        modal: true,
        detail: "Save " + name + " with Manage Credentials first. It is kept in VS Code's secret storage and sent only to OpsCrew for this run.",
      },
      "Add credential…",
    );
    if (go === "Add credential…") await manageCredentials();
    return false;
  }
  async function addonOptions(kind) {
    if (kind === "addonEnable" || kind === "addonDisable") {
      const pick = await ui.showQuickPick(
        Object.entries(addonNames).map(([value, [label, description]]) => ({ label, description, value })),
        { title: "OpsCrew · Turn an add-on " + (kind === "addonEnable" ? "on" : "off") + " · " + app + " / " + env },
      );
      if (!pick) return;
      const addon = pick.value;
      const name = addonNames[addon][0];
      if (kind === "addonDisable") {
        const ok = await confirmChange(
          "Turn " + name + " off?",
          [
            "App · " + app + "   /   Environment · " + env,
            "OpsCrew plans removing it from the app's server and asks for your approval in the sidebar before each change." +
              (addon === "beszel" ? " Beszel's history stays; deleting it is terminal-only (opscrew addon disable beszel)." : "") +
              (addon === "monitoring" ? " For monitoring, OpsCrew writes the plan; apply it from the Infrastructure card." : ""),
          ],
          "Continue",
        );
        return ok ? { addon } : undefined;
      }
      let settings = {};
      if (addon === "beszel") {
        const how = await ui.showQuickPick(
          [
            { label: "On this server", description: "Reached through an SSH tunnel", value: "local" },
            { label: "On this server, at a subdomain", description: "Behind Cloudflare Access", value: "subdomain" },
            { label: "As an agent of my own hub", description: "Sends figures to a Beszel hub you run", value: "agent" },
          ],
          { title: "OpsCrew · Beszel · where its dashboard runs" },
        );
        if (!how) return;
        if (how.value === "subdomain") {
          const access = await subdomainAccess("Beszel");
          if (!access) return;
          settings = { access: "subdomain", ...access };
        } else if (how.value === "agent") {
          if (!(await needToken("OPSCREW_BESZEL_TOKEN", "Beszel's agent"))) return;
          const hubUrl = await ask("Beszel · hub", "Your hub's address", urlCheck, { placeHolder: "https://beszel.example.com" });
          if (!hubUrl) return;
          const hubKey = await ask(
            "Beszel · hub key",
            "The public key your hub shows under Add system",
            (v) => (/^ssh-ed25519 [A-Za-z0-9+/=]{20,200}$/.test(v) ? undefined : "Paste the key starting with ssh-ed25519."),
          );
          if (!hubKey) return;
          settings = { mode: "agent", hubUrl, hubKey };
        }
      } else if (addon === "grafana-cloud") {
        if (!(await needToken("OPSCREW_GRAFANA_CLOUD_TOKEN", "Grafana Cloud"))) return;
        const fields = [
          ["metricsUrl", "Prometheus address", "The remote-write address of your stack's Prometheus", urlCheck],
          ["metricsUser", "Prometheus user", "The Prometheus user or instance ID", accountCheck],
          ["logsUrl", "Loki address", "The push address of your stack's Loki", urlCheck],
          ["logsUser", "Loki user", "The Loki user or instance ID", accountCheck],
        ];
        for (const [id, title, prompt, check] of fields) {
          const v = await ask("Grafana Cloud · " + title, prompt, check);
          if (!v) return;
          settings[id] = v;
        }
      } else if (addon === "monitoring") {
        const on = await ui.showQuickPick(
          [
            { label: "On the app's server", description: "Needs 4 GB of memory or more", value: "app" },
            { label: "On a server of its own", value: "server" },
          ],
          { title: "OpsCrew · Monitoring · where it runs" },
        );
        if (!on) return;
        settings = { on: on.value };
      } else if (addon === "gitea") {
        const email = await ask("Gitea · admin email", "The admin account's email. Leave empty for OpsCrew's default.", (v) =>
          !v || /^[^\s@]{1,64}@[a-z0-9.-]{1,189}\.[a-z]{2,24}$/i.test(v) ? undefined : "Use an email address.",
        );
        if (email === undefined) return;
        if (email) settings = { adminEmail: email };
      }
      const args = { addon, ...settings };
      runner.toolArguments("opscrew_addon_enable", args);
      const ok = await confirmChange(
        "Turn " + name + " on?",
        [
          "App · " + app + "   /   Environment · " + env,
          addon === "monitoring"
            ? "OpsCrew writes the monitoring plan. Apply it from the Infrastructure card."
            : "OpsCrew plans the change, shows it with its hash and asks for your approval in the sidebar before it changes the server.",
        ],
        "Continue",
      );
      return ok ? args : undefined;
    }
    if (kind === "portainerEnable") {
      const how = await ui.showQuickPick(
        [
          { label: "Through an SSH tunnel", description: "Default: not reachable from the internet", value: "tunnel" },
          { label: "At a subdomain", description: "Behind Cloudflare Access", value: "subdomain" },
        ],
        { title: "OpsCrew · Turn Portainer on" },
      );
      if (!how) return;
      let args = {};
      if (how.value === "subdomain") {
        const access = await subdomainAccess("Portainer");
        if (!access) return;
        args = { subdomain: access.hostname, allowEmails: access.allowEmails };
      }
      runner.toolArguments("opscrew_portainer_enable", args);
      const ok = await confirmChange(
        "Turn Portainer on?",
        [
          "OpsCrew installs Portainer CE on the deployment's server and asks for your approval in the sidebar before each change. Its admin password stays on this computer.",
        ],
        "Continue",
      );
      return ok ? args : undefined;
    }
    if (kind === "portainerDisable") {
      const ok = await confirmChange(
        "Turn Portainer off?",
        [
          "OpsCrew removes Portainer from the server, and its subdomain's tunnel and Access if it has one. Its data stays: deleting it is terminal-only (opscrew portainer disable --delete-data). OpsCrew asks for your approval in the sidebar first.",
        ],
        "Continue",
      );
      return ok ? {} : undefined;
    }
    if (kind === "valuesSet") {
      const variable = await ask(
        "Set an app value · " + app + " / " + env,
        "A declared plain variable (secret: false), as App values lists it",
        (v) => (/^[A-Z_][A-Z0-9_]{0,63}$/.test(v) ? undefined : "Use the variable's name, such as APP_THEME."),
        { placeHolder: "APP_THEME" },
      );
      if (!variable) return;
      const value = await ask(
        variable,
        "Its plain value. OpsCrew refuses secrets and secret-shaped values: set those in a terminal.",
        (v) => (v && v.length <= 2000 ? undefined : "Enter a value."),
      );
      if (!value) return;
      const redeploy = await ui.showQuickPick(
        [
          { label: "Set it", description: "Used by the next deploy", value: false },
          { label: "Set it and redeploy", value: true },
        ],
        { title: "OpsCrew · " + variable },
      );
      if (!redeploy) return;
      const args = { values: { [variable]: value }, ...(redeploy.value ? { redeploy: true } : {}) };
      runner.toolArguments("opscrew_values_set", args);
      return args;
    }
  }
  const readOnly = (kind) =>
    Object.hasOwn(liveChecks, kind) || (Object.hasOwn(manageActions, kind) && !manageActions[kind].change);
  const nameRule = /^[a-z0-9][a-z0-9-]{0,39}$/;
  const environmentsOf = () => model?.apps?.find((a) => a.id === app)?.environments?.map((e) => e.name) || [];
  async function confirmChange(title, detail, action) {
    const ok = await ui.showInformationMessage(
      title,
      { modal: true, detail: [root, ...detail].join("\n\n") },
      action,
    );
    return ok === action;
  }
  async function manageOptions(kind) {
    if (["designSave", "preflight", "placement"].includes(kind)) return machineOptions(kind);
    if (["domainCheck", "dbPlan"].includes(kind) || /^(runner|recovery|db)/.test(kind)) return machineOptions(kind);
    if (!manageActions[kind].change) return {};
    if (/^(addon|portainer)|^valuesSet$/.test(kind)) return addonOptions(kind);
    if (kind === "appAdd") {
      const taken = (model?.apps || []).map((a) => a.id);
      const key = (
        await ui.showInputBox({
          title: "OpsCrew · Add an app",
          prompt: "A short key for the app: lower-case letters, digits and -",
          placeHolder: "docs",
          ignoreFocusOut: true,
          validateInput: (v) =>
            !nameRule.test(v.trim())
              ? "Use lower-case letters, digits and -, such as docs."
              : taken.includes(v.trim())
                ? "That app exists already."
                : undefined,
        })
      )?.trim();
      if (!key || !nameRule.test(key)) return;
      const picked = await ui.showOpenDialog({
        title: "OpsCrew · The app's folder in this repository",
        canSelectFolders: true,
        canSelectFiles: false,
        canSelectMany: false,
        defaultUri: vscode.Uri.file(root),
        openLabel: "Use this folder",
      });
      const folder = picked?.[0]?.fsPath;
      if (!folder) return;
      const rel = path.relative(root, folder);
      const dir = rel.split(path.sep).join("/");
      if (!rel || path.isAbsolute(rel) || rel.startsWith("..")) {
        throw Error("Choose a folder inside the repository, not the repository itself.");
      }
      runner.toolArguments("opscrew_app_add", { key, dir });
      const ok = await confirmChange(
        "Add the app " + key + "?",
        [
          "Folder · " + dir,
          "OpsCrew checks the folder and that the app's names are free, and writes opscrew/apps/" +
            key +
            "/app.yaml. Nothing is deployed. Then answer its interview and design it with the app selected.",
        ],
        "Add app",
      );
      return ok ? { key, dir } : undefined;
    }
    if (kind === "appRemove") {
      if (app === ".") throw Error("The first app can't be removed. Select a further app.");
      const ok = await confirmChange(
        "Remove the app " + app + "?",
        [
          "OpsCrew removes the app's OpsCrew files and local data. Its folder and code stay.",
          "OpsCrew refuses while the app is deployed: remove its deployment first with opscrew destroy --app " +
            app +
            " in a terminal. You type the app's key in the sidebar to approve.",
        ],
        "Continue",
      );
      return ok ? { key: app } : undefined;
    }
    if (kind === "envAdd") {
      const taken = environmentsOf();
      const name = (
        await ui.showInputBox({
          title: "OpsCrew · Add an environment · " + app,
          prompt: "Its name: lower-case letters, digits and -",
          placeHolder: "staging",
          ignoreFocusOut: true,
          validateInput: (v) =>
            !nameRule.test(v.trim())
              ? "Use lower-case letters, digits and -, such as staging."
              : taken.includes(v.trim())
                ? "That environment exists already."
                : undefined,
        })
      )?.trim();
      if (!name || !nameRule.test(name)) return;
      const ok = await confirmChange(
        "Add the environment " + name + "?",
        [
          "App · " + app,
          "OpsCrew designs it like prod with OpsCrew's recommended option and shows its cost. It writes the environment's files and deploys nothing. Plan and apply it afterwards with the environment selected.",
        ],
        "Add environment",
      );
      return ok ? { name } : undefined;
    }
    if (kind === "envSet") {
      const field = await ui.showQuickPick(
        [
          { id: "from", label: "Deploy from", detail: "main, or the environment it is promoted from" },
          { id: "branch", label: "Branch", detail: "The branch it follows when it deploys from main" },
          { id: "runner", label: "Runner", detail: "Where its deploy runs" },
          { id: "build", label: "Image build", detail: "Where its image builds" },
        ],
        { title: "OpsCrew · " + app + " / " + env + " · How it deploys" },
      );
      if (!field) return;
      let value;
      if (field.id === "from")
        value = (
          await ui.showQuickPick(
            ["main", ...environmentsOf().filter((e) => e !== env)].map((label) => ({ label })),
            { title: "OpsCrew · Deploy " + env + " from" },
          )
        )?.label;
      else if (field.id === "branch")
        value = (
          await ui.showInputBox({
            title: "OpsCrew · Branch for " + env,
            placeHolder: "main",
            ignoreFocusOut: true,
            validateInput: (v) =>
              /^(?!-)(?!.*\.\.)[A-Za-z0-9._/-]{1,100}$/.test(v.trim()) ? undefined : "Use a branch name.",
          })
        )?.trim();
      else if (field.id === "runner") {
        const runners = (model?.runners || []).map((r) => r.name);
        const pick = await ui.showQuickPick(
          [
            { label: "GitHub Actions", value: "github" },
            { label: "The app's server", value: "server" },
            { label: "This computer", value: "local" },
            ...runners.map((name) => ({ label: "Runner machine " + name, value: "host", host: name })),
          ],
          { title: "OpsCrew · Runner for " + env },
        );
        if (pick) value = pick.host ? { runner: "host", runnerHost: pick.host } : pick.value;
      } else
        value = (
          await ui.showQuickPick(
            [
              { label: "GitHub Actions", value: "github" },
              { label: "The runner", value: "runner" },
            ],
            { title: "OpsCrew · Image build for " + env },
          )
        )?.value;
      if (!value) return;
      const args = { name: env, ...(typeof value === "object" ? value : { [field.id]: value }) };
      runner.toolArguments("opscrew_env_set", args);
      return args;
    }
    if (kind === "envRemove") {
      if (env === "prod") throw Error("prod can't be removed. Select another environment.");
      const ok = await confirmChange(
        "Remove the environment " + env + "?",
        [
          "App · " + app,
          "OpsCrew removes the environment's files and local data. It refuses while the environment is deployed (opscrew destroy --env " +
            env +
            " in a terminal first) or another environment is promoted from it. You type its name in the sidebar to approve.",
        ],
        "Continue",
      );
      return ok ? { name: env } : undefined;
    }
    if (kind === "promote") {
      const ok = await confirmChange(
        "Promote to " + env + "?",
        [
          "App · " + app,
          "OpsCrew deploys the image or build of the environment " +
            env +
            " is promoted from. It checks the source first and shows what it deploys, with its hash, in the sidebar for your approval. To go back afterwards, roll back in a terminal.",
        ],
        "Continue",
      );
      return ok ? { to: env } : undefined;
    }
  }
  async function manage(kind) {
    if (!root || sample || !model || !permitted() || !Object.hasOwn(manageActions, kind)) return;
    if (!targetAvailable()) throw Error("Finish or close the active OpsCrew task for this project first.");
    const snap = selections();
    const args = await manageOptions(kind);
    if (!args || !still(snap)) return;
    await startRun(kind, undefined, args);
  }
  // Plan choices: the user's answers to what OpsCrew asks while planning, for this project, app and
  // environment, in memory only. Sent to the plan and to the apply of that plan, never guessed.
  const choiceStore = new Map();
  const choiceKey = () => [root, app, env].join("\0");
  const choicesFor = () => (sample ? {} : { ...(choiceStore.get(choiceKey()) || {}) });
  const choiceText = {
    engine: { auto: "Engine: automatic", tofu: "OpenTofu", terraform: "Terraform" },
    passwordLogins: { off: "Password logins off", keep: "Password logins kept" },
    publicImage: { true: "Public image", false: "Private image" },
  };
  function choiceWords(c) {
    const out = [];
    for (const name of ["engine", "passwordLogins", "publicImage"])
      if (c[name] !== undefined) out.push(choiceText[name][String(c[name])]);
    if (c.replaceTokens) out.push("Resend the " + c.replaceTokens.join(" and ") + " token");
    if (c.pagesVerification) out.push("Pages verification set");
    if (c.skipOtherAppsCheck) out.push("Other-apps check skipped");
    return out;
  }
  const choiceItems = [
    { id: "engine", label: "IaC engine" },
    { id: "passwordLogins", label: "Password logins", detail: "A server you have, when OpsCrew asks" },
    { id: "publicImage", label: "Portainer image", detail: "Your Portainer: whether the app's image is public" },
    { id: "replaceTokens", label: "Resend tokens", detail: "Your Portainer, after you rotated a token" },
    { id: "pagesVerification", label: "GitHub Pages verification", detail: "When OpsCrew asks for the value" },
    {
      id: "skipOtherAppsCheck",
      label: "Skip the other-apps check",
      detail: "Approves nothing: OpsCrew still asks before each change",
    },
  ];
  const choiceValues = {
    engine: [
      { label: "Automatic", value: "auto" },
      { label: "OpenTofu", value: "tofu" },
      { label: "Terraform", value: "terraform" },
    ],
    passwordLogins: [
      { label: "Turn password logins off", value: "off" },
      { label: "Keep password logins", value: "keep" },
    ],
    publicImage: [
      { label: "Public image", value: true },
      { label: "Private image", value: false },
    ],
    skipOtherAppsCheck: [{ label: "Skip the other-apps check", value: true }],
  };
  async function choiceValue(item, current) {
    if (Object.hasOwn(choiceValues, item.id)) {
      const v = await ui.showQuickPick(
        [...choiceValues[item.id], { label: "Not set", description: "Leave it to OpsCrew", value: undefined }],
        { title: "OpsCrew · " + item.label },
      );
      return v && { value: v.value };
    }
    if (item.id === "replaceTokens") {
      const picked = await ui.showQuickPick(
        ["repository", "registry"].map((value) => ({
          label: value === "repository" ? "Repository token" : "Registry token",
          value,
          picked: !!current?.includes(value),
        })),
        { title: "OpsCrew · " + item.label, canPickMany: true },
      );
      return picked && { value: picked.length ? picked.map((p) => p.value) : undefined };
    }
    const v = await ui.showInputBox({
      title: "OpsCrew · " + item.label,
      prompt: "The verification value OpsCrew asked for. Leave empty to unset.",
      value: current ?? "",
      ignoreFocusOut: true,
      validateInput: (v) => (!v.trim() || /^[\x21-\x7e]{1,256}$/.test(v.trim()) ? undefined : "One value, no spaces."),
    });
    return v !== undefined ? { value: v.trim() || undefined } : undefined;
  }
  async function planChoices() {
    if (!root || sample || !permitted()) return;
    const snap = selections();
    const key = choiceKey();
    for (;;) {
      const c = choicesFor();
      const pick = await ui.showQuickPick(
        [
          ...choiceItems.map((item) => ({
            ...item,
            description: c[item.id] === undefined ? "Not set" : choiceWords({ [item.id]: c[item.id] })[0],
          })),
          { id: "clear", label: "Clear all choices" },
        ],
        {
          title: "OpsCrew · Plan choices · " + app + " / " + env,
          placeHolder: "Set only what OpsCrew asked you. Used by the next plan and its apply.",
        },
      );
      if (!pick || !still(snap) || choiceKey() !== key) return;
      let next;
      if (pick.id === "clear") next = {};
      else {
        const chosen = await choiceValue(pick, c[pick.id]);
        if (!chosen || !still(snap) || choiceKey() !== key) continue;
        next = { ...choicesFor(), [pick.id]: chosen.value };
        if (next[pick.id] === undefined) delete next[pick.id];
      }
      runner.toolArguments("opscrew_plan", next);
      Object.keys(next).length ? choiceStore.set(key, next) : choiceStore.delete(key);
      // A plan made with other answers is not the one to apply.
      if (plannedFor()) planned = undefined;
      send();
    }
  }
  // Only the newest provision plan, unapplied and made after the deployment plan.
  // Removal, move, rotation and bucket plans belong to other commands.
  const applicable = (plan) =>
    !!plan && plan.status === "ready" && ["Infrastructure", "AWS", "Azure", "Google Cloud"].includes(plan.kind);
  const plural = (n, word) => n + " " + word + (n === 1 ? "" : "s");
  async function applyInfra(shown) {
    if (!root || sample || !model || !permitted() || !files.some((f) => f.id === "design")) return;
    const latest = plans?.plans[0];
    if (!applicable(latest) || typeof shown !== "string" || latest.hash.slice(0, 12) !== shown) return;
    if (!targetAvailable()) throw Error("Finish or close the active OpsCrew task for this project first.");
    const snap = selections();
    const stale = "The saved plan changed. Refresh and review the new plan before applying.";
    // The plan on disk must still be the newest, unapplied plan with this hash.
    const fresh = async () => {
      const now = (await infra.read(root, app, env)).plans[0];
      return applicable(now) && now.hash === latest.hash && still(snap) && targetAvailable();
    };
    const file = await pickBuild();
    if (!file || !still(snap)) return;
    const node = await engine.nodeBinary();
    if (!(await fresh())) throw Error(stale);
    const args = project.argumentsFor("apply", app, env, latest.hash);
    const c = latest.counts;
    const ok = await ui.showWarningMessage(
      "Apply this infrastructure plan?",
      {
        modal: true,
        detail: [
          root,
          "App · " + app + "   /   Environment · " + env + "   /   " + latest.kind,
          "Plan hash " + latest.hash,
          [
            plural(c.create, "resource") + " to create",
            c.update + " to update",
            c.replace + " to replace",
            c.delete + " to delete",
          ].join(" · ") +
            (latest.destroy ? "\nDeletes or replaces resources. Data on them can be lost." : "") +
            (latest.failed.length ? "\n" + plural(latest.failed.length, "policy check") + " failed." : ""),
          file,
          "opscrew " + args.join(" "),
          "This changes real infrastructure and can cost money. OpsCrew applies only the saved plan with this hash, shows it again and asks you to approve it: in a card in the sidebar, or in the terminal. Deletes and replaces need the app's name typed.",
        ].join("\n\n"),
      },
      "Apply in the sidebar",
      "Apply in terminal",
    );
    if (!ok || !(await fresh())) {
      if (ok) throw Error(stale);
      return;
    }
    if (ok === "Apply in the sidebar") return startCli("cliApply", file, node, args);
    openTerminal("Apply plan", file, node, args);
  }
  const recoveries = {
    snapshots: {
      label: "List snapshots",
      description: "Read-only",
      detail: "Show the data snapshots of this environment with their IDs, here in the sidebar.",
    },
    drill: {
      label: "Test a restore",
      description: "Throwaway copy",
      detail: "Restore the latest snapshot into a copy with no internet, check the app on it, then remove it.",
      title: "Test a restore?",
      effect: "Restores the latest snapshot into a throwaway copy with no internet and none of the production .env, starts the app on it and checks it, then removes the copy. Production stays as it is. Uses server resources while it runs. You confirm by typing <app>-drill where OpsCrew asks.",
    },
    rollback: {
      label: "Roll back the release",
      description: "Changes production",
      detail: "Go back to the version before the one running now.",
      title: "Roll back the release?",
      effect: "Goes back to the version before the one running now. OpsCrew shows the version it returns to and how it treats the database, and asks you to confirm. Depending on that choice, data written since can be lost.",
    },
    restore: {
      label: "Restore data from a snapshot…",
      description: "Changes production",
      detail: "Put a snapshot's data back. Everything written since it is lost.",
      title: "Restore this snapshot?",
      effect: "Puts the snapshot's data back in this environment. Everything written since the snapshot is lost. OpsCrew takes a copy of the current data first and puts it back if the restore fails. You confirm by typing the app's name where OpsCrew asks.",
    },
  };
  async function recover() {
    if (!root || sample || !model || !permitted() || !record?.phases.some((p) => p.id === "provision")) return;
    if (!targetAvailable()) throw Error("Finish or close the active OpsCrew task for this project first.");
    const snap = selections();
    const choice = await ui.showQuickPick(
      Object.entries(recoveries).map(([id, r]) => ({ ...r, id })),
      {
        title: "OpsCrew · Recover · " + app + " / " + env,
        placeHolder: "Start with the logs or a restore test. The steps that change data ask you again.",
      },
    );
    if (!choice || !still(snap) || !Object.hasOwn(recoveries, choice.id)) return;
    if (choice.id === "snapshots") return startRun("snapshots", undefined, {});
    let snapshot;
    if (choice.id === "restore") {
      snapshot = await ui.showInputBox({
        title: "OpsCrew · Restore · " + app + " / " + env,
        prompt: "Snapshot ID, as List snapshots shows it",
        placeHolder: "20261218T090000Z",
        ignoreFocusOut: true,
        validateInput: (v) =>
          /^[0-9A-Za-z]{1,64}$/.test(v.trim()) ? undefined : "A snapshot ID has only letters and digits.",
      });
      if (!snapshot || !still(snap)) return;
      snapshot = snapshot.trim();
    }
    const file = await pickBuild();
    if (!file || !still(snap)) return;
    const node = await engine.nodeBinary();
    const r = recoveries[choice.id];
    const args = project.argumentsFor(choice.id, app, env, snapshot);
    const ok = await sidebarOrTerminal(
      r.title,
      [
          root,
          "App · " + app + "   /   Environment · " + env + (snapshot ? "   /   Snapshot · " + snapshot : ""),
          file,
          "opscrew " + args.join(" "),
          r.effect,
        ].join("\n\n"),
    );
    if (!ok || !still(snap)) return;
    if (!targetAvailable()) throw Error("Finish or close the active OpsCrew task for this project first.");
    if (ok === "sidebar") return startCli({ drill: "cliDrill", rollback: "cliRollback", restore: "cliRestore" }[choice.id], file, node, args);
    openTerminal(r.label.replace("…", ""), file, node, args);
  }
  // Credentials: values only in VS Code's secret storage, names (never values) in globalState.
  // They go only into the environment of the one OpsCrew process of a sidebar plan or apply run.
  const credentialNames = () => store.get(credentialKey, []).filter(runner.validCredential);
  const secretKey = (name) => "opscrew.credential." + name;
  async function loadCredentials() {
    const out = {};
    for (const name of credentialNames()) {
      const value = await context.secrets.get(secretKey(name));
      if (value) out[name] = value;
    }
    return out;
  }
  async function manageCredentials() {
    const saved = credentialNames();
    const names = [...new Set([...saved, ...runner.knownCredentials.map((c) => c.name)])];
    const label = (name) => runner.knownCredentials.find((c) => c.name === name)?.label;
    const choice = await ui.showQuickPick(
      [
        ...names.map((name) => ({
          label: name,
          description: (saved.includes(name) ? "Saved" : "Not set") + (label(name) ? " · " + label(name) : ""),
          name,
        })),
        { label: "Other provider variable…", name: "" },
      ],
      {
        title: "OpsCrew · Credentials",
        placeHolder: "Stored in VS Code's secret storage. Sent only to OpsCrew while it plans or applies.",
        matchOnDescription: true,
      },
    );
    if (!choice) return;
    let name = choice.name;
    if (!name) {
      name = await ui.showInputBox({
        title: "OpsCrew · Credential name",
        prompt: "The environment variable OpsCrew reads, as its guide names it",
        placeHolder: "HCLOUD_TOKEN",
        ignoreFocusOut: true,
        validateInput: (v) =>
          runner.validCredential(v.trim())
            ? undefined
            : "Use a provider, Cloudflare, GitHub or Portainer variable in capitals, such as HCLOUD_TOKEN.",
      });
      if (!name) return;
      name = name.trim();
      if (!runner.validCredential(name)) return;
    }
    if (credentialNames().includes(name)) {
      const action = await ui.showQuickPick(
        [
          { label: "Replace value", id: "replace" },
          { label: "Remove", id: "remove" },
        ],
        { title: "OpsCrew · " + name },
      );
      if (!action) return;
      if (action.id === "remove") {
        await context.secrets.delete(secretKey(name));
        await store.update(credentialKey, credentialNames().filter((n) => n !== name));
        note = name + " removed.";
        return;
      }
    }
    const value = await ui.showInputBox({
      title: "OpsCrew · " + name,
      prompt: "Paste the value. It is stored in VS Code's secret storage and never shown again.",
      password: true,
      ignoreFocusOut: true,
      validateInput: (v) =>
        !v.trim() ? "Enter a value." : /[\r\n\0]/.test(v) ? "A credential is one line." : undefined,
    });
    if (!value?.trim() || /[\r\n\0]/.test(value)) return;
    await context.secrets.store(secretKey(name), value.trim());
    if (!credentialNames().includes(name)) await store.update(credentialKey, [...credentialNames(), name]);
    note = name + " saved.";
  }

  // A sidebar run: one OpsCrew MCP process for opscrew_plan or opscrew_apply, its progress and the
  // approval OpsCrew is waiting for. Only one at a time; answers bind to the run and the request.
  let job,
    jobSerial = 0,
    askSerial = 0,
    planned;
  const running = () => job && (job.state === "running" || job.state === "waiting");
  const runState = () =>
    job && {
      id: job.id,
      kind: job.kind,
      title: job.title,
      project: path.basename(job.root),
      app: job.app,
      env: job.env,
      here: job.root === root && job.app === app && job.env === env && !sample,
      state: job.state,
      steps: job.steps.slice(-60),
      ask: job.ask && {
        id: job.ask.id,
        message: job.ask.message,
        phrase: job.ask.phrase ?? null,
        trust: job.ask.field === "trust",
        // A question of OpsCrew's own command: answered in a native picker or input, never here.
        ...(job.ask.cli && job.ask.kind !== "approval"
          ? { kind: job.ask.kind, error: job.ask.error, canDecline: job.ask.kind === "password" }
          : {}),
        ...(job.ask.planHash ? { planHash: job.ask.planHash } : {}),
      },
      cli: !!job.cli,
      canTerminal: !running() && !!job.cli && (job.noEvents === true || job.needsTerminal === true),
      canApplyCli: !running() && job.kind === "cliPlan" && !!cliPlannedFor(),
      headline: job.headline,
      report: job.report,
      canApply: !running() && job.kind === "plan" && !!plannedFor(),
      canFinish: !running() && !!job.finish && job.root === root && job.app === app && job.env === env,
      pullRequest: !running() && !!job.pullRequest,
      // A change stops only by declining its approval; a plan or a read-only run stops any time.
      canStop: job.state === "waiting" || (job.state === "running" && (job.kind === "plan" || readOnly(job.kind))),
      check: Object.hasOwn(liveChecks, job.kind) || Object.hasOwn(manageActions, job.kind) || !!job.cli,
      reload:
        !running() &&
        job.state === "done" &&
        job.kind !== "saveRequirements" &&
        Object.hasOwn(manageActions, job.kind) &&
        !!manageActions[job.kind].change,
      canSwitchDb: !running() && job.kind === "dbPlan" && !!dbPlannedFor(),
      canSaveDesign: !running() && job.kind === "designPreview" && !!designOfferedFor(),
      canResolveRestore: !running() && job.kind === "recoveryRestore" && !!restoreConflictFor(),
    };
  const plannedFor = () =>
    planned && planned.root === root && planned.app === app && planned.env === env && !sample ? planned : undefined;
  function headlineFor(kind, result) {
    const d = result.data;
    if (!result.ok) return "OpsCrew stopped. Its report below says why and what to do next.";
    if (Object.hasOwn(liveChecks, kind))
      return kind === "verify"
        ? "Finished. The report is below and in opscrew/RUNBOOK.md."
        : kind === "secure"
          ? "Finished. The report is below and in opscrew/SECURITY_REPORT.md."
          : "Finished. OpsCrew's report is below.";
    if (kind === "recoveryRestore" && Array.isArray(d.conflicts) && d.conflicts.length)
      return "Nothing was written: some files changed on both sides. Choose which side to keep.";
    if (kind === "recoveryRestore") return "Done. OpsCrew's report lists what it restored.";
    if (kind === "designPreview") return "OpsCrew's option is below. Save it from here, or read why it doesn't fit.";
    if (kind === "designSave") return "Saved. Review the plan and the code changes next. Nothing was deployed.";
    if (kind === "saveRequirements")
      return files.some((f) => f.id === "design")
        ? "Saved. Design again to update your existing plan."
        : "Saved. Design is next. No deployment started.";
    if (Object.hasOwn(manageActions, kind))
      return manageActions[kind].change
        ? "Done. Reload the inventory to see the change."
        : "Finished. OpsCrew's report is below.";
    if (kind === "plan")
      return d.upToDate === true
        ? "Nothing to apply: the infrastructure already matches the plan."
        : runner.applyArguments(d)
          ? "Plan ready. Read the report, then apply it from here."
          : "Finished. Read the report: it says what comes next.";
    if (d.applied === false && d.upToDate !== true) return "Finished. OpsCrew applied no change.";
    return d.secretsStored === false && typeof d.nextStep === "string"
      ? "Applied. The deploy secrets are not stored yet: finish in the terminal, where OpsCrew asks for the production values."
      : "Applied.";
  }
  async function startRun(kind, shown, extra) {
    const managed = Object.hasOwn(manageActions, kind);
    // Apps, environments and their status need no deployment design; the rest do.
    if (!root || sample || !model || !permitted() || (!managed && !files.some((f) => f.id === "design"))) return;
    const check = Object.hasOwn(liveChecks, kind) ? liveChecks[kind] : managed ? manageActions[kind] : undefined;
    if (!check && kind !== "plan" && kind !== "apply") return;
    if (!targetAvailable()) throw Error("Finish or close the active OpsCrew task for this project first.");
    const snap = selections();
    let args = check ? extra : kind === "plan" ? choicesFor() : {};
    let source;
    if (kind === "apply") {
      const fromRun = plannedFor();
      const latest = plans?.plans[0];
      if (shown === "planned" && fromRun) {
        args = fromRun.args;
        source = fromRun;
      } else if (typeof shown === "string" && applicable(latest) && latest.hash.slice(0, 12) === shown) {
        // A plan made in a terminal: the choices set here are the answers sent with it.
        args = { ...choicesFor(), planHash: latest.hash };
      } else return;
    }
    const tool = check ? check.tool : kind === "plan" ? "opscrew_plan" : "opscrew_apply";
    runner.toolArguments(tool, args);
    const file = await pickBuild();
    if (!file || !still(snap)) return;
    const node = await engine.nodeBinary();
    const credentials = await loadCredentials();
    // A check without credentials still runs: OpsCrew's report names what it could not reach.
    if (!check && !Object.keys(credentials).length) {
      const go = await ui.showWarningMessage(
        "No credentials saved",
        {
          modal: true,
          detail:
            "OpsCrew needs your cloud provider's or Portainer's token to " +
            (kind === "plan" ? "plan" : "apply") +
            ". The sidebar never uses your terminal's environment. GitHub can use the GitHub CLI's login.",
        },
        "Add credential…",
        "Continue without",
      );
      if (go === "Add credential…") return manageCredentials();
      if (go !== "Continue without" || !still(snap)) return;
    }
    if (kind === "apply") {
      // The saved plan must still be the one the user saw.
      const now = source ? undefined : (await infra.read(root, app, env)).plans[0];
      if (source ? plannedFor() !== source : !applicable(now) || now.hash !== args.planHash)
        throw Error("The saved plan changed. Refresh and review the new plan before applying.");
    }
    if (!targetAvailable() || !still(snap)) throw Error("Finish or close the active OpsCrew task for this project first.");
    const current = {
      id: ++jobSerial,
      kind,
      title: check ? check.title : kind === "plan" ? "Planning infrastructure" : "Applying the plan",
      root,
      app,
      env,
      state: "running",
      steps: [],
      choices: kind === "plan" ? args : undefined,
      args,
    };
    if (kind === "dbPlan" || kind === "dbSwitch") dbPlanned = undefined;
    if (kind === "designPreview" || kind === "designSave") designOffered = undefined;
    if (kind === "recoveryRestore") restoreConflict = undefined;
    job = current;
    if (kind !== "plan" && !check) planned = undefined;
    current.handle = runner.callTool({
      file,
      node,
      root,
      app,
      env,
      tool,
      args,
      credentials,
      onProgress(step) {
        if (job !== current) return;
        current.steps.push(step);
        if (current.steps.length > 200) current.steps.shift();
        send();
      },
      onAsk(ask) {
        return new Promise((resolve) => {
          if (job !== current) return resolve({ approve: false });
          current.ask = { ...ask, id: ++askSerial, resolve };
          current.state = "waiting";
          send();
          void ui
            .showInformationMessage("OpsCrew is waiting for your approval in the sidebar.", "Show")
            .then((v) => v === "Show" && vscode.commands.executeCommand("opscrew.dashboard.focus"));
        });
      },
    });
    current.handle.done.then(
      (result) => {
        current.state = result.ok ? "done" : "failed";
        current.headline = headlineFor(kind, result);
        current.report = result.text;
        if (result.ok && kind === "plan") {
          // OpsCrew needs the plan's answers again with its apply.
          const args = runner.applyArguments(result.data);
          if (args) planned = { root: current.root, app: current.app, env: current.env, args: { ...current.choices, ...args } };
        }
        // The standby switch's plan: its hash goes with the switch the user starts from the card.
        const promotion = result.data.promotionHash;
        if (result.ok && kind === "recoveryRestore" && Array.isArray(result.data.conflicts) && result.data.conflicts.length && !current.args.onConflict)
          restoreConflict = { root: current.root, app: current.app, env: current.env, args: current.args };
        if (result.ok && kind === "designPreview") designOffered = offeredDesign(current, result.data);
        if (result.ok && kind === "dbPlan" && typeof promotion === "string" && /^[0-9a-f]{64}$/i.test(promotion))
          dbPlanned = { root: current.root, app: current.app, env: current.env, args: current.args, hash: promotion.toLowerCase() };
        if (result.ok && kind === "apply") {
          current.finish = result.data.secretsStored === false && typeof result.data.nextStep === "string";
          const url = result.data.prUrl;
          if (typeof url === "string" && /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/\d+$/.test(url))
            current.pullRequest = url;
        }
        finishRun(current);
      },
      (error) => {
        current.state = "failed";
        current.headline = current.stopped ? "Stopped. The check changed nothing." : error.message;
        finishRun(current);
      },
    );
    note = "";
  }
  // OpsCrew's recommended option (or its only one), with an id and title the sidebar can show.
  function offeredDesign(current, data) {
    const options = Array.isArray(data?.options) ? data.options : [];
    const id = typeof data?.recommendedId === "string" ? data.recommendedId : options[0]?.id;
    const option = options.find((o) => o?.id === id);
    if (!option || runner.toolArguments("opscrew_select_design", { optionId: id }).optionId !== id) return;
    const title = runner.clean(typeof option.title === "string" ? option.title : id, 120) || id;
    return { root: current.root, app: current.app, env: current.env, id, title };
  }
  function finishRun(current) {
    current.ask = undefined;
    if (job !== current) return;
    if (!busy && current.root === root && !sample) void handle({ type: "refresh" });
    else send();
  }
  function answer(msg) {
    const ask = job?.ask;
    if (!ask || msg.job !== job.id || msg.ask !== ask.id) return;
    if (ask.cli) return answerCli(ask, msg);
    if (typeof msg.approve !== "boolean") return;
    let reply = { approve: false };
    if (msg.approve && permitted()) {
      if (ask.phrase !== null) {
        if (typeof msg.typed !== "string" || msg.typed.trim() !== ask.phrase) return;
        reply = { approve: true, typed: msg.typed.trim() };
      } else reply = { approve: true };
    }
    job.ask = undefined;
    job.state = "running";
    ask.resolve(reply);
    send();
  }
  // An answer to OpsCrew's own command. The value of a password goes only to OpsCrew's process.
  function answerCli(ask, msg) {
    let reply;
    if (msg.cancel === true) {
      reply = { cancel: true };
      job.cancelled = true;
    }
    else if (msg.decline === true && ask.kind === "password") reply = { decline: true };
    else if (ask.kind === "approval" && typeof msg.approve === "boolean") {
      if (!msg.approve || !permitted()) reply = ask.phrase === null ? { value: false } : { cancel: true };
      else if (ask.phrase === null) reply = { value: true };
      else if (typeof msg.typed === "string" && msg.typed.trim() === ask.phrase) reply = { value: ask.phrase };
      else return;
    } else if (Object.hasOwn(msg, "value") && ask.kind !== "approval" && permitted()) reply = { value: msg.value };
    else return;
    if (!events.answerLine(ask, reply)) return;
    job.ask = undefined;
    job.state = "running";
    ask.resolve(reply);
    send();
  }
  // Opens the native picker or input for a question; dismissing it leaves the question open.
  async function openAsk(msg) {
    const current = job;
    const ask = current?.ask;
    if (!ask?.cli || ask.kind === "approval" || msg.job !== current.id || msg.ask !== ask.id) return;
    const title = "OpsCrew · " + current.title;
    const open = () => job === current && current.ask === ask;
    let value;
    if (ask.kind === "select" || ask.kind === "confirm") {
      const items =
        ask.kind === "confirm"
          ? [{ label: "Yes", value: true }, { label: "No", value: false }].sort((a, b) => (a.value === ask.initial ? -1 : b.value === ask.initial ? 1 : 0))
          : ask.options.map((o) => ({ label: o.label, description: o.hint, value: o.value })).sort((a, b) => (a.value === ask.initial ? -1 : b.value === ask.initial ? 1 : 0));
      const pick = await ui.showQuickPick(items, { title, placeHolder: ask.message, ignoreFocusOut: true });
      if (!pick) return;
      value = pick.value;
    } else if (ask.kind === "multiselect") {
      const picks = await ui.showQuickPick(
        ask.options.map((o) => ({ label: o.label, description: o.hint, value: o.value, picked: ask.initial.includes(o.value) })),
        { title, placeHolder: ask.message, canPickMany: true, ignoreFocusOut: true },
      );
      if (!picks) return;
      if (ask.required && !picks.length) return void ui.showWarningMessage("Choose at least one.");
      value = picks.map((p) => p.value);
    } else {
      // Text or a password: one line. A password input is masked and its value is kept nowhere.
      value = await ui.showInputBox({
        title,
        prompt: ask.message,
        placeHolder: ask.placeholder,
        value: ask.kind === "text" ? ask.initial : undefined,
        password: ask.kind === "password",
        ignoreFocusOut: true,
        validateInput: (v) => (/[\x00-\x08\x0a-\x1f\x7f]/.test(v) ? "Use one line." : undefined),
      });
      if (value === undefined) return;
    }
    if (open()) answerCli(ask, { value });
  }
  async function startCli(kind, file, node, args) {
    if (!Object.hasOwn(cliActions, kind) || !targetAvailable()) throw Error("Finish or close the active OpsCrew task for this project first.");
    const credentials = await loadCredentials();
    if (!targetAvailable()) throw Error("Finish or close the active OpsCrew task for this project first.");
    const current = { id: ++jobSerial, kind, title: cliActions[kind].title, root, app, env, state: "running", steps: [], args, cli: { file, node, args } };
    if (kind === "cliPlan" || kind === "cliApply") cliPlanned = undefined;
    planned = undefined;
    job = current;
    current.handle = events.runCommand({
      file,
      node,
      root,
      args,
      credentials,
      onProgress(step) {
        if (job !== current) return;
        current.steps.push(step);
        if (current.steps.length > 200) current.steps.shift();
        send();
      },
      onAsk(ask) {
        return new Promise((resolve) => {
          if (job !== current) return resolve({ cancel: true });
          current.ask = { ...ask, cli: true, id: ++askSerial, resolve };
          current.state = "waiting";
          send();
          if (ask.kind !== "approval") void openAsk({ job: current.id, ask: current.ask.id });
          else
            void ui
              .showInformationMessage("OpsCrew is waiting for your approval in the sidebar.", "Show")
              .then((v) => v === "Show" && vscode.commands.executeCommand("opscrew.dashboard.focus"));
        });
      },
    });
    current.handle.done.then(
      (result) => {
        current.state = result.ok ? "done" : "failed";
        current.report = result.text;
        // A step OpsCrew runs only in a terminal (a declined password, a secret shown once).
        current.needsTerminal = !result.ok && result.data.code === "INTERACTIVE_REQUIRED";
        current.headline = current.cancelled
          ? "Stopped at your cancel. OpsCrew's report says what it did before that."
          : current.needsTerminal
            ? "OpsCrew needs this step in a terminal. Open it there to go on."
            : result.ok
          ? kind === "cliPlan"
            ? result.data.plans
              ? "Plan ready. Read the report, then apply it from here."
              : "Finished. OpsCrew's report is below."
            : kind === "cliFinish"
              ? "Finished. The deploy secrets are stored; OpsCrew's report is below."
              : "Done. OpsCrew's report is below."
          : result.data.code === "APPROVAL_REFUSED"
            ? "Not approved, so OpsCrew stopped there. Its report says what it did before that."
            : "OpsCrew stopped. Its report below says why and what to do next.";
        if (result.ok && kind === "cliPlan" && result.data.plans)
          cliPlanned = { root: current.root, app: current.app, env: current.env, plans: result.data.plans };
        finishRun(current);
      },
      (error) => {
        current.state = "failed";
        current.headline = error.message;
        current.noEvents = error.code === "NO_EVENTS";
        finishRun(current);
      },
    );
    note = "";
    send();
  }
  // After a CLI without event mode: the same command in a terminal, where OpsCrew asks.
  async function cliTerminal(msg) {
    const done = job;
    if (!done?.cli || msg.job !== done.id || !(done.noEvents || done.needsTerminal) || running()) return;
    if (done.root !== root || done.app !== app || done.env !== env || sample) return;
    if (!targetAvailable()) throw Error("Finish or close the active OpsCrew task for this project first.");
    openTerminal(cliActions[done.kind].terminal, done.cli.file, done.cli.node, done.cli.args);
    job = undefined;
  }
  // Applies the plan the Run card's CLI plan made, by its hash.
  async function applyCliPlan(msg) {
    const shown = cliPlannedFor();
    if (!shown || !job || msg.job !== job.id || job.kind !== "cliPlan" || running()) return;
    const ok = await ui.showWarningMessage(
      "Apply this infrastructure plan?",
      {
        modal: true,
        detail: [
          root,
          "App · " + app + "   /   Environment · " + env,
          shown.plans.map((p) => p.label + " · " + p.hash).join("\n"),
          "This changes real infrastructure and can cost money. OpsCrew applies only " +
            (shown.plans.length > 1 ? "these " + shown.plans.length + " plans, shows each again and asks you to approve each" : "this plan, shows it again and asks you to approve it") +
            " in a card. Deletes and replaces need the app's name typed.",
        ].join("\n\n"),
      },
      "Continue",
    );
    if (ok !== "Continue" || cliPlannedFor() !== shown) return;
    const { file, node } = job.cli;
    return startCli("cliApply", file, node, project.argumentsFor("apply", app, env, shown.plans.map((p) => p.hash)));
  }
  async function stopRun(msg) {
    if (!job || msg.job !== job.id) return;
    if (job.state === "waiting")
      return job.ask.cli ? answer({ job: job.id, ask: job.ask.id, cancel: true }) : answer({ job: job.id, ask: job.ask.id, approve: false });
    if (job.state !== "running" || !(job.kind === "plan" || readOnly(job.kind))) return;
    const current = job;
    // A check changes nothing in the deployment: it stops at once.
    if (readOnly(current.kind)) {
      current.stopped = true;
      return current.handle.stop();
    }
    const ok = await ui.showWarningMessage(
      "Stop planning?",
      { modal: true, detail: "OpsCrew stops. A plan it already saved stays; nothing is applied." },
      "Stop",
    );
    if (ok === "Stop" && job === current && current.state === "running") current.handle.stop();
  }
  function dismissRun(msg) {
    if (job && msg.job === job.id && !running()) job = undefined;
    send();
  }
  async function finishInTerminal(msg) {
    if (!job || msg.job !== job.id || running() || !job.finish) return;
    if (job.root !== root || job.app !== app || job.env !== env || sample) return;
    if (!targetAvailable()) throw Error("Finish or close the active OpsCrew task for this project first.");
    const snap = selections();
    const file = await pickBuild();
    if (!file || !still(snap)) return;
    const node = await engine.nodeBinary();
    const args = project.argumentsFor("finish", app, env);
    const ok = await sidebarOrTerminal(
      "Finish the deployment?",
      [
          root,
          "App · " + app + "   /   Environment · " + env,
          file,
          "opscrew " + args.join(" "),
          "OpsCrew finds no infrastructure change, then asks for the production values and stores the deploy secrets in GitHub. It asks again before any change. In the sidebar each value is a masked input, sent only to OpsCrew and never stored or shown.",
        ].join("\n\n"),
    );
    if (!ok || !still(snap)) return;
    if (!targetAvailable()) throw Error("Finish or close the active OpsCrew task for this project first.");
    if (ok === "sidebar") return startCli("cliFinish", file, node, args);
    openTerminal("Finish deployment", file, node, args);
    job = undefined;
  }
  async function openPullRequest(msg) {
    if (!job || msg.job !== job.id || !job.pullRequest) return;
    await vscode.env.openExternal(vscode.Uri.parse(job.pullRequest));
  }
  async function terminalRoute() {
    if (!root || sample || !model || !permitted() || !files.some((f) => f.id === "design")) return;
    const latest = plans?.plans[0];
    const choice = await ui.showQuickPick(
      [
        {
          label: "Plan in terminal",
          detail: "Use the credentials in your terminal. Needed for choices OpsCrew asks only there.",
          id: "plan",
        },
        ...(applicable(latest)
          ? [{ label: "Apply in terminal", detail: "Approve the newest saved plan in the terminal.", id: "apply" }]
          : []),
      ],
      { title: "OpsCrew · Use a terminal · " + app + " / " + env },
    );
    if (choice?.id === "plan") return planInfra();
    if (choice?.id === "apply") return applyInfra(latest.hash.slice(0, 12));
  }
  async function planInfra() {
    if (!root || sample || !model || !permitted() || !files.some((f) => f.id === "design")) return;
    if (!targetAvailable()) throw Error("Finish or close the active OpsCrew task for this project first.");
    const snap = selections();
    const file = await pickBuild();
    if (!file || !still(snap)) return;
    const node = await engine.nodeBinary();
    const args = project.argumentsFor("planInfra", app, env);
    const ok = await sidebarOrTerminal(
      "Plan infrastructure?",
      [
          root,
          "App · " + app + "   /   Environment · " + env,
          file,
          "opscrew " + args.join(" "),
          "Reads your cloud and GitHub: in the sidebar with the credentials saved in VS Code, in a terminal with your terminal's environment. OpsCrew asks its own questions, such as a hosting account's choices. Writes generated infrastructure files and a saved plan under .opscrew. Changes no infrastructure and applies nothing.",
          "Run only in a project you trust. OpsCrew shows the plan and its hash.",
        ].join("\n\n"),
    );
    if (!ok || !still(snap)) return;
    if (!targetAvailable()) throw Error("Finish or close the active OpsCrew task for this project first.");
    if (ok === "sidebar") return startCli("cliPlan", file, node, args);
    openTerminal("Plan infrastructure", file, node, args);
  }
  const adaptTexts = {
    prepare:
      "Needs a clean working tree. Creates an OpsCrew branch (opscrew/prepare-deploy…), writes the planned files and updates the plan’s statuses. No model is called. OpsCrew asks before committing. Nothing is pushed.",
    prepareAi:
      "Needs a clean working tree. Creates an OpsCrew branch (opscrew/prepare-deploy…), writes the planned files and runs the Code-change agent with your configured model for the remaining changes. The agent can edit other files and can cost up to USD 3 by default. OpsCrew asks before committing. Nothing is pushed.",
    pullRequest:
      "Pushes OpsCrew’s commit on this branch and opens a pull request into the default branch. OpsCrew asks before pushing and again before opening the pull request. GitHub access comes from your environment or the GitHub CLI.",
  };
  async function adapt(kind) {
    if (!root || sample || !model || !permitted() || !files.some((f) => f.id === "design")) return;
    if (kind === "pullRequest" ? !pullRequest : kind !== "prepare") return;
    if (!targetAvailable()) throw Error("Finish or close the active OpsCrew task for this project first.");
    const snap = selections();
    let action = kind;
    if (kind === "prepare") {
      const choice = await ui.showQuickPick(
        [
          {
            label: "Templates only",
            description: "No model",
            detail:
              "Write the Dockerfile, .dockerignore, .env.example and known framework edits. Remaining changes are listed for you.",
            action: "prepare",
          },
          {
            label: "Templates and Code-change agent",
            description: "Uses your model · up to USD 3",
            detail:
              "Also ask your configured model to make the remaining changes. Review its edits before committing.",
            action: "prepareAi",
          },
        ],
        { title: "OpsCrew · Prepare changes · " + app + " / " + env },
      );
      if (!choice || !still(snap)) return;
      action = choice.action;
    }
    const file = await pickBuild();
    if (!file || !still(snap)) return;
    const node = await engine.nodeBinary();
    const args = project.argumentsFor(action, app, env);
    const title = kind === "pullRequest" ? "Open pull request" : "Prepare changes";
    const ok = await ui.showWarningMessage(
      title + "?",
      {
        modal: true,
        detail: [
          root,
          file,
          "opscrew " + args.join(" "),
          adaptTexts[action],
          "Run only in a project you trust. The terminal will show the result.",
        ].join("\n\n"),
      },
      "Open terminal",
    );
    if (ok !== "Open terminal" || !still(snap)) return;
    if (kind === "pullRequest" && !(await pullRequestReady()))
      throw Error("The branch changed. Refresh and check it before opening a pull request.");
    if (!targetAvailable() || !still(snap))
      throw Error("Finish or close the active OpsCrew task for this project first.");
    openTerminal(title, file, node, args);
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
    if (!targetAvailable())
      throw Error("Finish or close the active OpsCrew task for this project first.");
    openTerminal(step.title, file, node, args);
  }
  function openTerminal(title, file, node, args) {
    const terminal = ui.createTerminal({
      name: "OpsCrew · " + title,
      cwd: vscode.Uri.file(root),
      shellPath: node,
      shellArgs: [file, ...args],
      waitOnExit: true,
      env: { NODE_OPTIONS: null, NODE_PATH: null },
    });
    sessions.set(terminal, root);
    planned = undefined;
    terminal.show();
    note = "Review the terminal, then refresh to see the new files.";
  }
  let checkResult, checking;
  async function localCheck(kind) {
    if (!root || sample || !model || !["scan", "analyze"].includes(kind)) return;
    const step = project.guide(files).find((s) => s.id === kind);
    if (!step || step.state === "waiting") return;
    if (!targetAvailable()) throw Error("Close the previous OpsCrew task and refresh first.");
    const snap = selections(),
      owner = view,
      file = await pickBuild();
    if (!file || !still(snap) || view !== owner) return;
    const node = await engine.nodeBinary();
    const current = () =>
      still(snap) && owner === view && targetAvailable() && store.get(buildKey) === file;
    const detail = [
      root,
      file,
      "opscrew " + project.argumentsFor(kind, app, env).join(" "),
      kind === "scan"
        ? "Write local security reports for this repository. Network dependency checks are skipped."
        : "Write architecture reports for the selected app without a model.",
      "This runs the selected CLI with your local user permissions.",
    ].join("\n\n");
    if (
      (await ui.showWarningMessage(step.title + "?", { modal: true, detail }, "Run check")) !==
        "Run check" ||
      !current()
    )
      return;
    checking = kind;
    send();
    try {
      const result = await checks.run({ root, app, file, node }, kind, current);
      if (!current()) return;
      await refresh(false);
      if (current()) checkResult = { kind, ...result };
    } finally {
      checking = undefined;
    }
  }
  let comparison;
  async function compareDesigns() {
    if (!model || !project.guide(files).some((s) => s.id === "design" && s.state !== "waiting"))
      return;
    const id = randomBytes(12).toString("hex");
    const destination = project.paths(app, env).design;
    if (sample) {
      comparison = { panel: { id, destination, ...design.present(design.sample, "hetzner") } };
      return;
    }
    const snap = selections(),
      owner = view;
    if (!targetAvailable()) throw Error("Close the current OpsCrew task and refresh first.");
    // A server you have, your Portainer, a hosting account or a serverless service: OpsCrew offers
    // one option, shown in the Run card, which may ask to confirm the server's host key there.
    const saved = await design.provider(root, app, env);
    if (!still(snap) || owner !== view) return;
    if (!interview.isCloudProvider(saved)) return startRun("designPreview", undefined, {});
    const file = await pickBuild();
    if (!file || !still(snap) || owner !== view) return;
    const node = await engine.nodeBinary(),
      target = { root, app, env, node, file };
    const detail = [
      root,
      "App · " + app + "   /   Environment · " + env,
      file,
      "Load estimates for the saved requirements. OpsCrew can check pricing online. The sidebar does not forward cloud credentials from your shell. No plan will be saved.",
    ].join("\n\n");
    if (
      (await ui.showInformationMessage(
        "Compare deployment options?",
        { modal: true, detail },
        "Load estimates",
      )) !== "Load estimates" ||
      !still(snap) ||
      owner !== view
    )
      return;
    const baseline = await design.snapshot(root, app, env);
    if (!still(snap) || owner !== view || !targetAvailable()) return;
    const quote = design.present(await engine.designOptions(target), baseline.provider);
    if (!still(snap) || owner !== view || !targetAvailable()) return;
    comparison = { target, baseline, owner, quote, panel: { id, destination, ...quote } };
  }
  async function chooseDesign(msg) {
    const active = comparison;
    if (!active || msg.id !== active.panel.id || active.panel.blocked) return;
    const option = active.panel.options.find((o) => o.id === msg.optionId && o.selectable);
    if (!option) return;
    if (sample) {
      files.push({ id: "design", title: "Deployment plan", file: "plan.yaml" });
      comparison = undefined;
      note = "Sample selected · " + option.title + ". No plan was written.";
      return;
    }
    const { target, panel, baseline, quote, owner } = active;
    const snap = selections();
    const current = () =>
      comparison === active &&
      still(snap) &&
      targetAvailable() &&
      view === owner &&
      target.root === root &&
      target.app === app &&
      target.env === env &&
      store.get(buildKey) === target.file;
    const unchanged = async () =>
      current() &&
      isDeepStrictEqual(baseline, await design.snapshot(target.root, target.app, target.env)) &&
      current();
    if (!current()) return;
    const detail = [
      root,
      "App · " + app + "   /   " + env + "   /   " + panel.provider,
      option.title + " · " + option.location + " · " + option.id,
      option.monthly + " per month · " + option.tax + " · " + option.fit,
      option.pricing,
      panel.destination,
      "OpsCrew will recheck the choices and write the selected plan. It will not provision resources or deploy the app.",
    ].join("\n\n");
    if (
      (await ui.showWarningMessage(
        baseline.plan ? "Update the existing deployment plan?" : "Save this deployment plan?",
        { modal: true, detail },
        "Save plan",
      )) !== "Save plan" ||
      !current()
    )
      return;
    const stale = () => {
      panel.blocked = true;
      note = "Files or prices changed. Load a fresh comparison before saving.";
    };
    if (!(await unchanged())) return stale();
    const next = design.present(await engine.designOptions(target), baseline.provider);
    if (!isDeepStrictEqual(next, quote) || !(await unchanged())) return stale();
    let outcome;
    try {
      const saved = await engine.selectDesign(target, option.id, unchanged);
      const after = await design.snapshot(target.root, target.app, target.env);
      const finalOption = design.present({ options: [saved.chosen] }, baseline.provider).options[0];
      outcome =
        saved.file === panel.destination &&
        saved.id === option.id &&
        after.plan !== null &&
        after.plan !== baseline.plan &&
        finalOption.monthly === option.monthly &&
        finalOption.location === option.location;
    } catch {
      outcome = false;
    }
    if (!current()) return;
    if (!outcome) {
      panel.blocked = true;
      note =
        "Could not confirm the saved choice. Close this comparison and inspect Files before retrying.";
      return;
    }
    comparison = undefined;
    await refresh(false);
    note =
      "Saved " + panel.destination + " · " + option.monthly + " per month. No deployment started.";
  }
  let draft;
  function targetAvailable() {
    return !running() && ![...sessions.values()].includes(root) && projects().includes(root);
  }
  async function startInterview() {
    if (!model || !project.guide(files).some((s) => s.id === "interview" && s.state !== "waiting"))
      return;
    const id = randomBytes(12).toString("hex");
    const destination = project.paths(app, "prod").interview;
    if (sample) {
      draft = {
        panel: { id, questions: interview.fields(interview.sample), destination, prefilled: false },
      };
      return;
    }
    if (!targetAvailable())
      throw Error("Finish any active OpsCrew task and refresh the project first.");
    if (env !== "prod" && files.some((f) => f.id === "interview" && !f.shared))
      throw Error(
        "This environment has its own requirements. Select the main app environment to edit shared requirements.",
      );
    const snap = selections(),
      owner = view,
      file = await pickBuild();
    if (!file || !still(snap) || owner !== view) return;
    const node = await engine.nodeBinary();
    const detail = [
      root,
      "App · " + app + "   /   " + destination,
      file,
      "Read the app’s questions and defaults. OpsCrew may check repository visibility on GitHub. Shared requirements affect all environments that use this file. Nothing is saved yet.",
    ].join("\n\n");
    if (
      (await ui.showInformationMessage(
        "Load requirements questions?",
        { modal: true, detail },
        "Load questions",
      )) !== "Load questions" ||
      !still(snap) ||
      owner !== view
    )
      return;
    const baseline = await interview.snapshot(root, app);
    if (!still(snap) || owner !== view || !targetAvailable()) return;
    const reach = hostingReach();
    const raw = await engine.interviewQuestions(file, root, node, app, undefined, await loadCredentials());
    if (!still(snap) || !targetAvailable() || owner !== view) return;
    const questions = interview.fields(raw, reach);
    if (raw.prefilled !== (baseline.requirements !== null))
      throw Error("Check the app’s saved requirements in the terminal before editing.");
    draft = {
      panel: { id, questions, destination, prefilled: raw.prefilled },
      target: { root, app, node, file, reach },
      baseline,
      owner,
    };
  }
  // How OpsCrew reaches a hosting account, from the credential names saved (never their values).
  function hostingReach() {
    const names = credentialNames();
    return names.includes("OPSCREW_SFTP_HOST") ? "sftp" : names.includes("OPSCREW_HOSTING_URL") ? "panel" : undefined;
  }
  async function submitInterview(msg) {
    const active = draft;
    if (!active || msg.id !== active.panel.id || active.panel.blocked) return;
    const answers = interview.toSave(active.panel.questions, interview.validate(active.panel.questions, msg.answers));
    if (sample) {
      files = files.filter((f) => f.id !== "interview");
      files.push({ id: "interview", title: "Requirements", file: "requirements.yaml" });
      draft = undefined;
      note = "Sample complete. Nothing was saved.";
      return;
    }
    const snap = selections();
    const { panel, target, baseline } = active;
    const current = () =>
      still(snap) &&
      draft === active &&
      view === active.owner &&
      targetAvailable() &&
      root === target.root &&
      app === target.app &&
      store.get(buildKey) === target.file;
    if (!current()) throw Error("Project changed. Reopen the interview.");
    const detail = [
      root,
      panel.destination,
      target.file,
      "App · " +
        app +
        "   /   " +
        answers.provider +
        "   /   " +
        (answers.budgetMonthly
          ? answers.budgetMonthly.amount + " " + answers.budgetMonthly.currency + " per month"
          : "no budget: you already pay for it"),
      "OpsCrew will check the questions again, validate your answers and write shared requirements and local interview state. It may check GitHub and repeat analysis for a selected app folder. No design or deployment will start." +
        (interview.savesInTerminalFlow(answers)
          ? ""
          : " OpsCrew may contact your server, Portainer, cluster or hosting account with the saved credentials, and asks you to trust a Portainer's certificate in the sidebar."),
    ].join("\n\n");
    if (
      (await ui.showWarningMessage(
        panel.prefilled ? "Update shared requirements?" : "Save shared requirements?",
        { modal: true, detail },
        "Save requirements",
      )) !== "Save requirements" ||
      !current()
    )
      return;
    const fresh = await engine.interviewQuestions(target.file, root, target.node, app, undefined, await loadCredentials());
    const unchanged = async () =>
      isDeepStrictEqual(baseline, await interview.snapshot(target.root, target.app)) && current();
    if (
      !current() ||
      !isDeepStrictEqual(panel.questions, interview.fields(fresh, target.reach)) ||
      fresh.prefilled !== panel.prefilled ||
      !(await unchanged())
    ) {
      panel.blocked = true;
      throw Error(
        "The app or available choices changed. Cancel and reload the interview before saving.",
      );
    }
    // A server you have, your Portainer, a hosting account or a site without a server: OpsCrew's
    // MCP tool saves them and shows its checks (a Portainer's certificate) in the Run card. An
    // empty answer is left out, which keeps a saved address.
    if (!interview.savesInTerminalFlow(answers)) {
      const given = Object.fromEntries(Object.entries(answers).filter(([, v]) => v !== "" && v !== undefined));
      runner.toolArguments("opscrew_save_requirements", { answers: given });
      draft = undefined;
      await startRun("saveRequirements", undefined, { answers: given });
      return;
    }
    let result, after;
    try {
      result = await interview.save(target, answers, unchanged);
      after = await interview.snapshot(target.root, target.app);
    } catch {
      result = "unknown";
    }
    if (!current()) return;
    if (
      result === "success" &&
      after.requirements !== null &&
      after.requirements !== baseline.requirements
    ) {
      draft = undefined;
      await refresh(false);
      note =
        "Saved " +
        panel.destination +
        (files.some((f) => f.id === "design")
          ? ". Run design again to update your existing plan."
          : ". Design is next. No deployment started.");
    } else if (result === "failed" && isDeepStrictEqual(baseline, after)) {
      note =
        "OpsCrew could not save these answers. Review them or open the terminal interview for details.";
    } else {
      panel.blocked = true;
      note =
        "Save status unknown. Close the interview and inspect the requirements before retrying.";
    }
  }
  async function discard() {
    if (!draft) return true;
    if (
      !draft.panel.blocked &&
      (await ui.showWarningMessage(
        "Discard this interview?",
        { modal: true, detail: "Unsaved answers will be lost." },
        "Discard",
      )) !== "Discard"
    )
      return false;
    draft = undefined;
    return true;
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
    // A run's card answers outside the busy flag: they bind to the run and its request instead.
    if (msg.type === "answer") return answer(msg);
    if (msg.type === "dismissRun") return dismissRun(msg);
    if (msg.type === "stopRun") return stopRun(msg);
    // A question's picker opens while the sidebar is busy too: the command waits for it.
    if (msg.type === "openAsk") return openAsk(msg);
    if (busy || (msg.revision !== undefined && msg.revision !== revision)) return;
    if (msg.type === "guide") return guide();
    if (
      [
        "interview",
        "saveInterview",
        "cancelInterview",
        "compareDesigns",
        "chooseDesign",
        "closeDesign",
        "localCheck",
        "dismissResult",
        "plannedFiles",
        "prepareChanges",
        "pullRequest",
        "planInfra",
        "reviewInfra",
        "liveCheck",
        "applyInfra",
        "recover",
        "planRun",
        "applyRun",
        "credentials",
        "planChoices",
        "manage",
        "terminalRoute",
        "finishTerminal",
        "cliTerminal",
        "applyCliPlan",
        "openPullRequest",
      ].includes(msg.type) &&
      msg.revision !== revision
    )
      return;
    if (!permitted()) {
      draft = comparison = checkResult = undefined;
      send();
      return;
    }
    busy = true;
    if (!["report", "ready"].includes(msg.type)) checkResult = undefined;
    note = "";
    revision++;
    send();
    try {
      if (draft && msg.type !== "saveInterview") {
        if (
          ![
            "cancelInterview",
            "refresh",
            "add",
            "app",
            "env",
            "select",
            "exitDemo",
            "demo",
            "run",
            "engine",
            "inventory",
          ].includes(msg.type)
        )
          return;
        if (msg.type === "run" && msg.value !== "interview") return;
        if (!(await discard()) || !permitted()) return;
        if (msg.type === "cancelInterview") {
          await refresh(false);
          return;
        }
      }
      if (comparison && msg.type !== "chooseDesign") {
        if (msg.type === "run" && msg.value !== "design") return;
        if (
          ![
            "closeDesign",
            "refresh",
            "add",
            "app",
            "env",
            "select",
            "exitDemo",
            "demo",
            "run",
            "engine",
            "inventory",
          ].includes(msg.type)
        )
          return;
        comparison = undefined;
        if (msg.type === "closeDesign") {
          await refresh(false);
          return;
        }
      }
      const i = msg.index;
      switch (msg.type) {
        case "localCheck":
          await localCheck(msg.value);
          break;
        case "dismissResult":
          break;
        case "compareDesigns":
          await compareDesigns();
          break;
        case "chooseDesign":
          await chooseDesign(msg);
          break;
        case "interview":
          await startInterview();
          break;
        case "saveInterview":
          await submitInterview(msg);
          break;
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
        case "plannedFiles":
          await reviewFiles();
          break;
        case "prepareChanges":
          await adapt("prepare");
          break;
        case "pullRequest":
          await adapt("pullRequest");
          break;
        case "planInfra":
          await planInfra();
          break;
        case "liveCheck":
          await liveCheck(msg.value);
          break;
        case "applyInfra":
          await applyInfra(msg.value);
          break;
        case "recover":
          await recover();
          break;
        case "planRun":
          await startRun("plan");
          break;
        case "applyRun":
          await startRun("apply", msg.value);
          break;
        case "credentials":
          if (!sample) await manageCredentials();
          break;
        case "planChoices":
          await planChoices();
          break;
        case "manage":
          await manage(msg.value);
          break;
        case "terminalRoute":
          await terminalRoute();
          break;
        case "finishTerminal":
          await finishInTerminal(msg);
          break;
        case "cliTerminal":
          await cliTerminal(msg);
          break;
        case "applyCliPlan":
          await applyCliPlan(msg);
          break;
        case "openPullRequest":
          await openPullRequest(msg);
          break;
        case "reviewInfra":
          await reviewInfra();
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
        if (view === next) {
          view = undefined;
          draft = comparison = undefined;
        }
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
    // Read-only documents for the left side of a new file's diff and for the
    // sample. They never read the disk.
    ws.registerTextDocumentContentProvider(previewScheme, {
      provideTextDocumentContent(uri) {
        const [, kind, ...rest] = uri.path.split("/");
        return kind === "sample" ? sampleFiles[rest.join("/")] || "" : "";
      },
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
  for (const id of ["open", "refresh", "engine", "inventory", "add", "guide", "demo", "credentials"]) {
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
