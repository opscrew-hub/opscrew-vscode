"use strict";
const vscode = acquireVsCodeApi();
const mount = document.querySelector("#app");
let data;
let tab = vscode.getState()?.tab || "Workflow";
const glyph = {
  plus: "M12 5v14M5 12h14",
  reload: "M20 11a8 8 0 1 0-2 6M20 5v6h-6",
  left: "m14 6-6 6 6 6",
  right: "m9 6 6 6-6 6",
  arrow: "M5 12h14m-6-6 6 6-6 6",
  folder: "M3 6a1 1 0 0 1 1-1h6l2 3h8a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1Z",
  check: "m5 12 4 4L19 6",
  book: "M5 4h14v16H5zM8 4v16M11 9h5M11 13h4",
  play: "m8 5 11 7-11 7Z",
  host: "M3 4h18v6H3zM3 14h18v6H3zM6 7h1M6 17h1",
  file: "M6 3h8l4 4v14H6zM14 3v5h4M9 12h6m-6 4h5",
  down: "m6 9 6 6 6-6",
  cube: "m12 2 9 5v10l-9 5-9-5V7zM3 7l9 5 9-5m-9 5v10",
  close: "m6 6 12 12M6 18 18 6",
  diff: "M6 3h8l4 4v14H6zM9 10h6m-3-3v6m-3 5h6",
  shield: "M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6zM9 12l2 2 4-4",
  lightbulb: "M9 18h6M10 21h4M12 3a6 6 0 0 0-4 10.5c.7.7 1 1.5 1 2.5h6c0-1 .3-1.8 1-2.5A6 6 0 0 0 12 3",
  settings: "M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M19 18h1M14 4v4M8 10v4M16 16v4",
  terminal: "M3 5h18v14H3zM7 9l3 3-3 3M12 15h5",
  "pull-request":
    "M6 3a2 2 0 1 0 0 4 2 2 0 1 0 0-4M6 7v10m0 0a2 2 0 1 0 0 4 2 2 0 1 0 0-4M18 21a2 2 0 1 0 0-4 2 2 0 1 0 0 4m0-4V9a3 3 0 0 0-3-3h-4m2-2-2 2 2 2",
};
function el(tag, cls, text) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
}
function row(...children) {
  const r = el("div", "row");
  r.append(...children);
  return r;
}
function icon(id) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  const path = document.createElementNS(svg.namespaceURI, "path");
  path.setAttribute("d", glyph[id]);
  svg.append(path);
  return svg;
}
function send(type, extra = {}) {
  vscode.postMessage({ type, revision: data?.revision, ...extra });
}
function button(label, action, cls = "text", symbol) {
  const b = el("button", cls);
  b.type = "button";
  b.disabled = !!data?.busy;
  b.title = label;
  b.setAttribute("aria-label", label);
  if (symbol) b.append(icon(symbol));
  if (cls !== "icon") b.append(el("span", "", label));
  b.onclick = typeof action === "function" ? action : () => send(action);
  return b;
}
function select(name, items, current, change) {
  const wrap = el("label", "picker");
  const pick = el("select");
  pick.setAttribute("aria-label", name);
  pick.disabled = data.busy;
  for (const item of items) {
    const option = el("option", "", item.text);
    option.value = item.value;
    option.selected = item.value === current;
    pick.append(option);
  }
  pick.onchange = () => change(pick.value);
  wrap.append(pick, icon("down"));
  return wrap;
}
function brand() {
  const head = el("header");
  const mark = el("div", "logo");
  for (let i = 0; i < 3; i++) mark.append(el("i"));
  head.append(mark, el("strong", "", "OpsCrew"), el("span", "spacer"));
  if (data.sample) head.append(button("Exit sample", "exitDemo", "quiet", "left"));
  else if (!data.disabled)
    head.append(
      button("Add local project", "add", "icon", "plus"),
      button("Refresh project files", "refresh", "icon", "reload"),
    );
  head.append(button("Open setup guide", "guide", "icon", "book"));
  mount.append(head);
}
function start() {
  const intro = el("section", "welcome");
  intro.append(
    el("h1", "", data.disabled ? "Open a trusted local window" : "Start with a project"),
    el(
      "p",
      "",
      data.disabled
        ? "OpsCrew reads files and runs tools on this computer. Open a trusted folder in a local VS Code window."
        : "Choose a repository to see its apps, review plans and work through setup.",
    ),
  );
  if (!data.disabled)
    intro.append(
      button("Choose project folder", "add", "primary", "folder"),
      button("Explore a sample project", "demo", "secondary", "play"),
    );
  else intro.append(button("Read setup guide", "guide", "secondary", "book"));
  mount.append(intro);
}
function changeTab(next) {
  tab = next;
  vscode.setState({ tab });
  render();
}
function projectHeader() {
  const head = el("div", "project");
  if (data.sample) head.append(row(el("h1", "", data.project), el("span", "tag", "Sample")));
  else {
    const picker = select(
      "Local project",
      data.projects.map((p) => ({ text: p.name, value: String(p.index) })),
      String(data.projects.find((x) => x.active)?.index),
      (v) => send("select", { index: Number(v) }),
    );
    picker.classList.add("name");
    head.append(picker);
  }
  const scope = row();
  const app = data.apps.find((a) => a.id === data.app);
  if (app) {
    const a = select(
      "Application",
      data.apps.map((a) => ({ text: a.id === "." ? "Main app" : a.id, value: a.id })),
      data.app,
      (v) => send("app", { value: v }),
    );
    scope.append(a);
    if (app.environments.length)
      scope.append(
        select(
          "Environment",
          app.environments.map((e) => ({ text: e.name, value: e.name })),
          data.env,
          (v) => send("env", { value: v }),
        ),
      );
    else scope.append(el("small", "", "No environments"));
    head.append(scope);
  }
  const tabs = el("nav");
  for (const name of ["Workflow", "Inventory", "Files"]) {
    const b = button(name, () => changeTab(name), tab === name ? "tab active" : "tab");
    b.setAttribute("aria-pressed", String(tab === name));
    tabs.append(b);
  }
  head.append(tabs);
  mount.append(head);
}
function workflow() {
  const area = el("section", "steps");
  const current = data.steps.find((s) => s.state === "current");
  const count = data.steps.filter((s) => s.state === "done").length;
  const meter = el("div", "meter");
  for (const s of data.steps) meter.append(el("i", s.state));
  const title = row(
    el("h2", "", "Project setup"),
    el("small", "", "Step " + (count + 1) + " of " + data.steps.length),
  );
  area.append(title, meter);
  const list = el("ol", "timeline");
  for (const [idx, s] of data.steps.entries()) {
    const li = el("li", s.state);
    const dot = el("span", "dot", s.state === "done" ? "" : idx + 1);
    if (s.state === "done") dot.append(icon("check"));
    const content = el("div", "content");
    const line = row(el("strong", "", s.title));
    if (s.state === "done" && !data.sample) {
      line.append(button("Open " + s.title, () => send("report", { value: s.id }), "icon", "file"));
    }
    content.append(line);
    const count = data.files.find((f) => f.id === s.id)?.urgent;
    if (s.id === "scan" && Number.isInteger(count)) {
      const info = el(
        "small",
        count ? "alert" : "",
        count ? count + " high or critical findings" : "No high or critical findings reported",
      );
      content.append(info);
    }
    if (s === current) {
      content.append(el("p", "", s.body));
      if (!data.sample && ["scan", "analyze"].includes(s.id)) {
        content.append(
          button(s.action, () => send("localCheck", { value: s.id }), "primary", "play"),
          button("Run in terminal", () => send("run", { value: s.id }), "text"),
        );
      } else if (s.id === "interview") {
        content.append(
          button(data.sample ? "Try interview" : s.action, "interview", "primary", "arrow"),
        );
        content.append(
          data.sample
            ? button("Preview next step", "preview", "text")
            : button("Interview in terminal", () => send("run", { value: "interview" }), "text"),
        );
      } else if (s.id === "design") {
        content.append(button("Compare options", "compareDesigns", "primary", "arrow"));
        content.append(
          data.sample
            ? button("Preview next step", "preview", "text")
            : button("Design in terminal", () => send("run", { value: "design" }), "text"),
        );
      } else if (data.sample) {
        content.append(
          button(
            s.id === "review" ? "Restart walkthrough" : "Preview next step",
            "preview",
            "primary",
            "arrow",
          ),
        );
      } else {
        content.append(
          button(
            s.action,
            () => send("run", { value: s.id }),
            "primary",
            s.id === "review" ? "file" : "play",
          ),
        );
      }
    }
    li.append(dot, content);
    list.append(li);
  }
  area.append(list);
  area.append(
    el("p", "caption", "A check means a file exists. Review its contents before deploying."),
  );
  mount.append(area);
  if (data.infrastructure) infrastructure(data.infrastructure);
  if (data.deployment) deployment(data.deployment);
}
const phaseWords = { ok: "Completed", failed: "Failed", skipped: "Stopped or skipped" };
function deployment(info) {
  const area = el("section", "infra deployment");
  area.append(
    row(el("h2", "", "Deployment"), el("small", info.failed ? "alert" : "", info.failed ? "Needs attention" : "Last recorded")),
  );
  if (info.invalid)
    area.append(el("p", "alert", "OpsCrew's local record could not be read. Check status in a terminal."));
  else if (!info.phases.length)
    area.append(el("p", "", "Nothing recorded yet. Prepare the app and provision it to start."));
  const list = el("ol", "phases");
  for (const p of info.phases) {
    const item = el("li", p.status === "failed" ? "alert" : "");
    item.append(
      row(el("strong", "", p.title), el("small", "", phaseWords[p.status])),
      el("small", "caption", new Date(p.at).toLocaleString()),
    );
    if (p.summary) item.append(el("p", "caption", p.summary));
    list.append(item);
  }
  if (info.phases.length) area.append(list);
  area.append(
    el("p", "caption", "OpsCrew's record on this computer. The checks below look at the live deployment."),
  );
  const active = data.run && ["running", "waiting"].includes(data.run.state);
  if (!data.sample && !active) {
    const check = (label, value, icon, kind = "text") => button(label, () => send("liveCheck", { value }), kind, icon);
    area.append(
      check("Check status", "liveStatus", "reload", info.failed ? "primary" : "text"),
      check("Verify deployment", "verify", "check"),
      check("Show logs…", "logs", "file"),
      check("Check for drift", "drift", "diff"),
      check("Security check…", "secure", "shield"),
      check("Advice", "advise", "lightbulb"),
    );
  }
  if (!data.sample && info.phases.some((p) => p.id === "provision"))
    area.append(button("Recover…", "recover", "text", "reload"));
  if (info.failed)
    area.append(
      el(
        "p",
        "caption",
        "To recover, read the logs first. Recover lists snapshots, tests a restore, rolls back or restores data. OpsCrew shows the consequences and asks you to confirm, here with OpsCrew 0.2.18 or later, or in a terminal.",
      ),
    );
  mount.append(area);
}
const runWords = { running: "Running", waiting: "Waiting for you", done: "Finished", failed: "Stopped" };
let typed = { ask: 0, value: "" };
function answer(run, approve) {
  vscode.postMessage({ type: "answer", job: run.id, ask: run.ask.id, approve, typed: typed.value });
}
function live(b) {
  b.disabled = false;
  return b;
}
function runCard(run) {
  const area = el("section", "infra run" + (run.ask ? " asking" : ""));
  area.setAttribute("aria-label", "OpsCrew run");
  area.append(
    row(
      el("h2", "", run.title),
      el("small", run.state === "failed" || run.ask ? "alert" : "", runWords[run.state]),
    ),
  );
  if (!run.here) area.append(el("p", "caption", run.project + " · " + run.app + " / " + run.env));
  if (run.steps.length) {
    const steps = el("ol", "steps");
    steps.setAttribute("aria-live", "polite");
    run.steps.slice(-12).forEach((text, i, all) => {
      const last = i === all.length - 1 && run.state === "running";
      steps.append(el("li", last ? "current" : "", text));
    });
    area.append(steps);
  } else if (run.state === "running") area.append(el("p", "caption", "Starting OpsCrew…"));
  if (run.ask?.kind) {
    // A question of OpsCrew's own command: answered in VS Code's picker or input (a password's is
    // masked), which opens by itself; this card reopens it or cancels the command.
    const ask = el("div", "ask");
    ask.setAttribute("role", "group");
    ask.setAttribute("aria-label", "OpsCrew's question");
    ask.append(el("h3", "", "OpsCrew asks"), el("pre", "message", run.ask.message));
    if (run.ask.error) ask.append(el("p", "alert", run.ask.error));
    const reply = (extra) => () => vscode.postMessage({ type: "answer", job: run.id, ask: run.ask.id, ...extra });
    ask.append(
      row(
        live(button(run.ask.kind === "password" ? "Enter it…" : "Answer…", () => vscode.postMessage({ type: "openAsk", job: run.id, ask: run.ask.id }), "primary", "arrow")),
        ...(run.ask.canDecline ? [live(button("Use a terminal instead", reply({ decline: true }), "text", "close"))] : []),
        live(button("Cancel", reply({ cancel: true }), "text", "close")),
      ),
    );
    if (run.ask.kind === "password") ask.append(el("p", "caption", "Sent only to OpsCrew. Never stored or shown."));
    area.append(ask);
  } else if (run.ask) {
    const ask = el("div", "ask");
    ask.setAttribute("role", "group");
    ask.setAttribute("aria-label", "Approval request");
    ask.append(
      el("h3", "", run.ask.trust ? "Check your Portainer's certificate" : "OpsCrew asks for your approval"),
      el("pre", "message", run.ask.message + (run.ask.planHash ? "\n\nPlan hash " + run.ask.planHash : "")),
    );
    if (typed.ask !== run.ask.id) typed = { ask: run.ask.id, value: "" };
    const approve = live(
      button(run.ask.trust ? "Trust this certificate" : "Approve", () => answer(run, true), "primary", "check"),
    );
    if (run.ask.phrase !== null) {
      const label = el("label", "confirm");
      label.append(el("span", "", "Type " + run.ask.phrase + " to approve"));
      const input = el("input");
      input.type = "text";
      input.value = typed.value;
      input.spellcheck = false;
      input.autocomplete = "off";
      input.setAttribute("aria-label", "Type " + run.ask.phrase + " to approve");
      input.oninput = () => {
        typed.value = input.value;
        approve.disabled = input.value.trim() !== run.ask.phrase;
      };
      label.append(input);
      ask.append(label);
      approve.disabled = typed.value.trim() !== run.ask.phrase;
    }
    ask.append(row(approve, live(button("Decline", () => answer(run, false), "text", "close"))));
    area.append(ask);
  }
  if (run.headline) area.append(el("p", run.state === "failed" ? "alert" : "", run.headline));
  if (run.report) {
    const more = el("details");
    // A check's report is its result: shown open.
    if (run.check) more.open = true;
    more.append(el("summary", "", "OpsCrew's report"), el("pre", "message", run.report));
    area.append(more);
  }
  const post = (type) => () => send(type, { job: run.id });
  if (run.canApply) area.append(button("Apply this plan", () => send("applyRun", { value: "planned" }), "primary", "play"));
  if (run.canFinish) area.append(button("Finish deployment…", post("finishTerminal"), "primary", "play"));
  if (run.canApplyCli) area.append(button("Apply this plan…", post("applyCliPlan"), "primary", "play"));
  if (run.canTerminal) area.append(button("Open in terminal", post("cliTerminal"), "primary", "terminal"));
  if (run.pullRequest) area.append(button("Open pull request", post("openPullRequest"), "text", "pull-request"));
  if (run.reload && run.here) area.append(button("Reload inventory", "inventory", "primary", "reload"));
  if (run.canResolveRestore) area.append(button("Choose which side to keep…", () => send("manage", { value: "recoveryRestore" }), "primary", "play"));
  if (run.canSaveDesign) area.append(button("Save this design…", () => send("manage", { value: "designSave" }), "primary", "play"));
  if (run.canSwitchDb) area.append(button("Switch to the standby…", () => send("manage", { value: "dbSwitch" }), "primary", "play"));
  if (run.canStop && !run.ask)
    area.append(live(button("Stop", () => vscode.postMessage({ type: "stopRun", job: run.id }), "text", "close")));
  if (!["running", "waiting"].includes(run.state))
    area.append(live(button("Dismiss", () => vscode.postMessage({ type: "dismissRun", job: run.id }), "text", "close")));
  if (run.kind === "apply" && run.state === "running")
    area.append(el("p", "caption", "Keep VS Code open until OpsCrew finishes."));
  mount.append(area);
}
const planStatus = {
  ready: "Ready for review",
  applied: "Already applied",
  superseded: "Superseded by a newer plan",
  outdated: "Deployment plan changed since. Plan again.",
};
function infrastructure(info) {
  const area = el("section", "infra");
  const latest = info.latest;
  const active = data.run && ["running", "waiting"].includes(data.run.state);
  area.append(
    row(
      el("h2", "", "Infrastructure"),
      el("small", latest?.status === "ready" ? "" : "alert", latest ? planStatus[latest.status] : "No plan yet"),
    ),
  );
  if (latest) {
    area.append(
      el("p", "", latest.kind + " plan · " + new Date(latest.created).toLocaleString()),
    );
    const c = latest.counts;
    const counts = el("ul", "counts");
    for (const [n, words] of [
      [c.create, "to create"],
      [c.update, "to update"],
      [c.replace, "to replace"],
      [c.delete, "to delete"],
    ])
      counts.append(el("li", n && (words === "to delete" || words === "to replace") ? "alert" : "", n + " " + words));
    area.append(counts);
    if (latest.destroy)
      area.append(el("p", "alert", "Deletes or replaces resources. Check each one before applying."));
    if (latest.failed)
      area.append(
        el(
          "p",
          latest.severe ? "alert" : "",
          latest.failed +
            (latest.failed === 1 ? " policy check failed" : " policy checks failed") +
            (latest.severe ? " · " + latest.severe + " high or critical" : ""),
        ),
      );
    else area.append(el("p", "", "All policy checks passed."));
    area.append(el("p", "caption", "Hash " + latest.hash + "…"));
    area.append(button("Review changes", "reviewInfra", "primary", "file"));
    if (latest.applicable && !active && !data.run?.canApply)
      area.append(button("Apply", () => send("applyRun", { value: latest.hash }), "text", "play"));
  } else {
    area.append(
      el(
        "p",
        "",
        "Plan the infrastructure to see what OpsCrew would create, change or delete. Planning changes nothing.",
      ),
    );
  }
  if (info.invalid)
    area.append(
      el(
        "p",
        "alert",
        info.invalid + (info.invalid === 1 ? " saved plan file" : " saved plan files") + " could not be read.",
      ),
    );
  if (!data.sample) {
    if (data.choices.length) area.append(el("p", "caption", "Plan choices · " + data.choices.join(" · ")));
    if (!active)
      area.append(
        button(latest ? "Plan again" : "Plan infrastructure", "planRun", latest ? "text" : "primary", "play"),
        button(data.choices.length ? "Change plan choices…" : "Plan choices…", "planChoices", "text", "settings"),
      );
    area.append(
      button(
        data.credentials ? "Credentials · " + data.credentials + " saved" : "Add credentials…",
        "credentials",
        "text",
        "host",
      ),
      button("Use a terminal…", "terminalRoute", "text", "cube"),
    );
  }
  area.append(
    el(
      "p",
      "caption",
      "OpsCrew applies exactly the reviewed plan. It shows each change here and waits for your approval before it changes anything.",
    ),
  );
  mount.append(area);
}
function inventory() {
  const area = el("section", "inventory");
  const active = data.apps.find((a) => a.id === data.app);
  area.append(
    row(el("h2", "", "Environments"), el("small", "", String(active?.environments.length || 0))),
  );
  if (!active?.environments.length)
    area.append(el("p", "", "No environment plans found for this app."));
  for (const e of active?.environments || []) {
    const detail = el("details", "record");
    detail.open = e.name === data.env;
    const label = el("summary");
    label.append(
      icon("cube"),
      el("strong", "", e.name),
      el("small", "", e.target || "Local files"),
      icon("down"),
    );
    detail.append(label);
    const items = [
      ["Source", e.source],
      ["Runner", e.runner],
      [
        "Deployment",
        e.deployed === undefined ? "Unknown" : e.deployed ? "Recorded" : "Not recorded",
      ],
    ];
    for (const [label, value] of items)
      if (value) detail.append(row(el("small", "", label), el("span", "", value)));
    area.append(detail);
  }
  area.append(
    row(
      el("h2", "", "Runner hosts"),
      el("small", "", data.loaded ? String(data.runners.length) : "Not loaded"),
    ),
  );
  if (data.loaded && !data.runners.length)
    area.append(el("p", "", "No runner hosts registered for this project."));
  for (const r of data.runners) {
    const line = row(icon("host"), el("strong", "", r.name), el("small", "", r.arch));
    line.classList.add("machine");
    area.append(
      line,
      el(
        "p",
        "caption",
        [r.docker ? "Docker detected" : "Docker not recorded", ...r.environments].join(" · "),
      ),
    );
  }
  if (!data.sample) {
    area.append(
      el(
        "p",
        "caption",
        "Inventory comes from local OpsCrew records. It does not check server health.",
      ),
      button(data.loaded ? "Reload inventory" : "Load inventory", "inventory", "primary", "reload"),
    );
  }
  mount.append(area);
  if (!data.sample) manageSection();
}
// Changes go through OpsCrew: removals and promotion wait for your approval in the Run card.
function manageSection() {
  if (data.run && ["running", "waiting"].includes(data.run.state)) return;
  const area = el("section", "manage");
  const action = (label, value, icon) => button(label, () => send("manage", { value }), "text", icon);
  area.append(row(el("h2", "", "Apps and environments"), el("small", "", data.app + " / " + data.env)));
  area.append(action("Add an app…", "appAdd", "plus"));
  if (data.app !== ".") area.append(action("Remove app " + data.app + "…", "appRemove", "close"));
  area.append(
    action("Add an environment…", "envAdd", "plus"),
    action("How " + data.env + " deploys…", "envSet", "settings"),
  );
  if (data.env !== "prod")
    area.append(
      action("Promote to " + data.env + "…", "promote", "arrow"),
      action("Remove " + data.env + "…", "envRemove", "close"),
    );
  area.append(row(el("h2", "", "App values"), el("small", "", "Plain values only")));
  area.append(action("Show app values", "valuesList", "file"), action("Set an app value…", "valuesSet", "settings"));
  area.append(el("h2", "", "Add-ons and Portainer"));
  area.append(
    action("Add-on status", "addonStatus", "cube"),
    action("Turn an add-on on…", "addonEnable", "plus"),
    action("Turn an add-on off…", "addonDisable", "close"),
    action("Portainer status", "portainerStatus", "host"),
    action("Turn Portainer on…", "portainerEnable", "plus"),
    action("Turn Portainer off…", "portainerDisable", "close"),
  );
  area.append(el("h2", "", "Runner machines"));
  area.append(action("Set up a runner machine…", "runnerAdd", "plus"));
  if (data.runners.length)
    area.append(
      action("Change hardening…", "runnerSet", "shield"),
      action("Remove a runner machine…", "runnerRemove", "close"),
    );
  area.append(el("h2", "", "Database"));
  area.append(action("Switch to the standby…", "dbPlan", "diff"));
  area.append(
    el("p", "caption", "Shows OpsCrew's plan first. The switch starts from the plan, after you read it."),
  );
  area.append(el("h2", "", "Setup, credentials, previews and domains"));
  area.append(
    action("Credentials and their age", "credentialsList", "shield"),
    action("Previews", "previewList", "file"),
    action("Check a domain…", "domainCheck", "check"),
    action("Setup check…", "preflight", "check"),
    action("Provider plugins", "plugins", "file"),
    action("A service on its own server…", "placement", "lightbulb"),
  );
  area.append(el("h2", "", "Recovery copy"));
  area.append(
    action("Recovery copy status", "secretsStatus", "shield"),
    action("Recovery copy folder…", "recoveryFolder", "folder"),
    action("New recovery key…", "recoveryKey", "reload"),
    action("Restore from the copy…", "recoveryRestore", "reload"),
  );
  area.append(
    el(
      "p",
      "caption",
      "OpsCrew asks for your approval in the sidebar before it removes, promotes or changes a server. Status views are read-only and show no secrets.",
    ),
  );
  mount.append(area);
}
function files() {
  const area = el("section", "files");
  area.append(el("h2", "", "Project files"));
  if (!data.files.length)
    area.append(el("p", "", "Reports and plans will appear here after the first workflow step."));
  for (const f of data.files) {
    const b = button(f.title, () => send("report", { value: f.id }), "report", "file");
    b.disabled = data.sample || data.busy;
    b.append(el("small", "", f.file));
    area.append(b);
    if (f.id === "design") {
      area.append(button("Review planned files", "plannedFiles", "text", "diff"));
      if (!data.sample) area.append(button("Prepare changes", "prepareChanges", "text", "play"));
      if (data.pullRequest)
        area.append(button("Open pull request", "pullRequest", "text", "pull-request"));
    }
  }
  if (!data.sample) {
    const rerun = data.steps.filter((s) => s.state === "done");
    if (rerun.length) area.append(el("h2", "", "Update files"));
    for (const s of rerun) {
      if (["scan", "analyze"].includes(s.id))
        area.append(button(s.action, () => send("localCheck", { value: s.id }), "text", "play"));
      if (s.id === "design")
        area.append(button("Compare options", "compareDesigns", "text", "reload"));
      if (s.id === "interview")
        area.append(button("Edit shared requirements", "interview", "text", "reload"));
      area.append(
        button(
          s.id === "interview" ? "Interview in terminal" : s.title + " in terminal",
          () => send("run", { value: s.id }),
          "text",
          "reload",
        ),
      );
    }
  }
  mount.append(area);
}
function checkSummary(result) {
  const area = el("section", "check-result");
  area.setAttribute("role", "status");
  const title = el("strong", result.status === "complete" ? "" : "alert", result.title);
  area.append(
    row(title, button("Dismiss result", "dismissResult", "icon", "close")),
    el("p", "caption", result.detail),
  );
  if (data.files.some((f) => f.id === result.kind))
    area.append(
      button("Open report", () => send("report", { value: result.kind }), "text", "file"),
    );
  area.append(
    button("Run again", () => send("localCheck", { value: result.kind }), "text", "reload"),
  );
  mount.append(area);
}
function render() {
  if (!data) return;
  const focused = document.activeElement?.getAttribute("aria-label");
  mount.replaceChildren();
  brand();
  if (data.busy || data.note) {
    const msg = el(
      "div",
      "note",
      data.busy
        ? data.checking === "scan"
          ? "Scanning offline…"
          : data.checking === "analyze"
            ? "Analyzing without a model…"
            : "Working…"
        : data.note,
    );
    msg.setAttribute("role", "status");
    mount.append(msg);
  }
  if (!data.project || data.disabled) {
    start();
    return;
  }
  if (data.interview) {
    renderInterview(data.interview);
    return;
  }
  resetInterview();
  if (data.comparison) {
    renderDesign(data.comparison);
    return;
  }
  projectHeader();
  if (data.checkResult) checkSummary(data.checkResult);
  if (data.run) runCard(data.run);
  if (tab === "Workflow") workflow();
  else if (tab === "Files") files();
  else inventory();
  const bottom = el("footer");
  if (data.sample)
    bottom.append(el("p", "caption", "Sample data only. No commands run in this preview."));
  else {
    if (!data.configured)
      bottom.append(
        el(
          "p",
          "caption",
          "To run checks or load inventory, install the OpsCrew CLI manually and select it once.",
        ),
        button("Installation guide", "guide", "text", "book"),
        button("Select installed CLI", "engine", "text", "cube"),
      );
    if (data.folderSaved)
      bottom.append(button("Remove from recent projects", "forget", "text", "close"));
  }
  if (bottom.childElementCount) mount.append(bottom);
  if (focused && focused !== "OpsCrew projects") {
    [...mount.querySelectorAll("[aria-label]")]
      .find((e) => e.getAttribute("aria-label") === focused)
      ?.focus({ preventScroll: true });
  }
}
window.addEventListener("message", (e) => {
  data = e.data;
  render();
});
send("ready");
