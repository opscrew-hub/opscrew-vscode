"use strict";
// A stand-in for `opscrew mcp`: speaks newline-delimited JSON-RPC, reports progress, asks for one
// approval through elicitation and echoes what it received. It never prints environment values,
// only whether credential names are present.
let buffer = "";
let serial = 1000;
const waiting = new Map();
const write = (m) => process.stdout.write(JSON.stringify({ jsonrpc: "2.0", ...m }) + "\n");
function ask(params) {
  const id = ++serial;
  write({ id, method: "elicitation/create", params });
  return new Promise((resolve) => waiting.set(id, resolve));
}
async function call(msg) {
  const { name, arguments: args, _meta } = msg.params;
  const progress = (n, message) =>
    write({ method: "notifications/progress", params: { progressToken: _meta.progressToken, progress: n, message } });
  const seen = {
    names: Object.keys(process.env).filter((k) => /TOKEN|KEY|SECRET/.test(k)).sort(),
    nodeOptions: process.env.NODE_OPTIONS !== undefined,
    args,
    name,
  };
  if (name === "opscrew_plan") {
    progress(1, "Planning \x1b[31minfrastructure\x1b[0m");
    if (args.app === "broken")
      return write({ id: msg.id, result: { isError: true, content: [{ type: "text", text: "Set HCLOUD_TOKEN, then plan again." }] } });
    return write({
      id: msg.id,
      result: {
        content: [{ type: "text", text: "Plan ready. " + JSON.stringify({ names: seen.names, args }) }],
        structuredContent: { planHash: "a".repeat(64), cloudflarePlanHash: "b".repeat(64), seen },
      },
    });
  }
  const dialog = [
    "opscrew_apply",
    "opscrew_app_remove",
    "opscrew_env_remove",
    "opscrew_promote",
    "opscrew_addon_enable",
    "opscrew_addon_disable",
    "opscrew_portainer_enable",
    "opscrew_portainer_disable",
    "opscrew_values_set",
    "opscrew_runner_host_add",
    "opscrew_runner_host_set",
    "opscrew_runner_host_remove",
    "opscrew_secrets_rotate",
  ];
  // The standby switch: without a hash only its plan, with one the typed confirmation.
  if (name === "opscrew_db_promote" && args.planHash === undefined) {
    progress(1, "Reading the standby");
    return write({
      id: msg.id,
      result: {
        content: [{ type: "text", text: "Standby plan " + JSON.stringify(args) }],
        structuredContent: { promotionHash: "C".repeat(64), confirm: "db-1", seen },
      },
    });
  }
  if (name === "opscrew_db_promote") dialog.push(name);
  // Saving a Portainer's answers: OpsCrew asks to trust its certificate first.
  if (name === "opscrew_save_requirements" && args.answers?.provider === "portainer") {
    const answer = await ask({
      mode: "form",
      message: "OpsCrew connects to the user's Portainer for the first time. Its SHA-256 fingerprint is:\n\n    SHA256:fake",
      requestedSchema: {
        type: "object",
        properties: { trust: { type: "boolean", title: "Trust this certificate", default: false } },
        required: ["trust"],
      },
    });
    return write({
      id: msg.id,
      result: { content: [{ type: "text", text: "Saved " + JSON.stringify({ args, answer }) }], structuredContent: { seen } },
    });
  }
  // A server the user has: design confirms its host key once, then offers its one option.
  if (name === "opscrew_design_options") {
    const answer = await ask({
      mode: "form",
      message: "Confirm the SSH host key of your server: SHA256:fakehostkey",
      requestedSchema: { type: "object", properties: { approve: { type: "boolean", title: "Approve" } }, required: ["approve"] },
    });
    if (answer.action !== "accept" || answer.content?.approve !== true)
      return write({ id: msg.id, result: { isError: true, content: [{ type: "text", text: "Declined. Nothing was changed." }] } });
    return write({
      id: msg.id,
      result: {
        content: [{ type: "text", text: "Deployment on the user's own server:\n\n- own-server: Your server" }],
        structuredContent: { options: [{ id: "own-server", title: "Your server\x1b[31m" }], recommendedId: "own-server", ownServer: true },
      },
    });
  }
  // The recovery copy: a file changed on both sides stops the first restore with nothing written.
  if (name === "opscrew_secrets_restore") {
    const data = args.onConflict
      ? { restored: [".opscrew/state.json"] }
      : { restored: [], conflicts: [".opscrew/state.json"] };
    return write({
      id: msg.id,
      result: { content: [{ type: "text", text: "Restore " + JSON.stringify({ args, data }) }], structuredContent: data },
    });
  }
  if (name === "opscrew_select_design") {
    require("node:fs").writeFileSync(require("node:path").join(args.projectDir, "opscrew", "plan.yaml"), "provider: own\n");
    return write({
      id: msg.id,
      result: { content: [{ type: "text", text: "Saved opscrew/plan.yaml: " + JSON.stringify(args) }], structuredContent: { seen } },
    });
  }
  if (!dialog.includes(name)) {
    // The read-only checks: one progress line, then a report naming the tool and its arguments.
    progress(1, "Reading " + name.replace("opscrew_", ""));
    if (args.service === "slow") return;
    return write({
      id: msg.id,
      result: {
        content: [{ type: "text", text: name + " report " + JSON.stringify(args) }],
        structuredContent: { seen },
      },
    });
  }
  progress(1, "Checking the saved plan");
  const phrase =
    args.environment === "staging" || args.name === "staging" || /^[fc]/.test(args.planHash ?? "") ? "harbor" : undefined;
  const answer = await ask({
    mode: "form",
    message: "OpsCrew asks for your approval: Apply infrastructure plan\n\n1 to create",
    requestedSchema: {
      type: "object",
      properties: phrase
        ? { confirmation: { type: "string", title: `Type "${phrase}" to approve`, description: "Apply" } }
        : { approve: { type: "boolean", title: "Approve", description: "Apply", default: false } },
      required: [phrase ? "confirmation" : "approve"],
    },
  });
  progress(2, "Applying");
  write({
    id: msg.id,
    result: {
      content: [{ type: "text", text: "Done. " + JSON.stringify({ names: seen.names, args, answer }) }],
      structuredContent: { answer, seen, secretsStored: false, nextStep: "opscrew provision" },
    },
  });
}
// The CLI's event mode (protocol 1): a stand-in for rollback, restore, the restore test and
// provision. It reports whether a password arrived (its length), never the value.
function events(argv) {
  const out = (m) => process.stdout.write(JSON.stringify(m) + "\n");
  // The command without the event flags, which come first.
  const flags = new Set(["--ui", "--ui-client", "--ui-timeout"]);
  if (argv[0] !== "--ui") throw Error("event flags must come first");
  const cmd = argv.filter((a, i) => !flags.has(a) && !flags.has(argv[i - 1]));
  let id = 0;
  const pending = new Map();
  const asked = (m) =>
    new Promise((resolve) => {
      const n = m.id ?? ++id;
      pending.set(n, { m: { type: "ask", ...m, id: n }, resolve });
      out({ type: "ask", ...m, id: n });
    });
  let rest = "";
  process.stdin.setEncoding("utf8");
  process.stdin.on("data", (chunk) => {
    rest += chunk;
    const lines = rest.split("\n");
    rest = lines.pop();
    for (const line of lines) {
      if (!line.trim()) continue;
      const a = JSON.parse(line);
      const p = pending.get(a.id);
      if (!p) { out({ type: "invalid", id: a.id, message: "Nothing asked." }); continue; }
      pending.delete(a.id);
      p.resolve(a);
    }
  });
  process.stdin.on("end", () => {
    for (const p of pending.values()) p.resolve({ cancel: true });
    pending.clear();
  });
  // As the real CLI: a refused approval is APPROVAL_REFUSED; a cancelled question ends the
  // command's own way, with no code.
  const stop = (code) => { out(code === "APPROVAL_REFUSED" ? { type: "result", ok: false, exitCode: 1, code, message: "Not approved. Nothing was changed.", hint: "Run opscrew " + cmd.join(" ") + " again." } : { type: "result", ok: false, exitCode: 1 }); process.exit(0); };
  const ok = (extra = {}) => { out({ type: "result", ok: true, exitCode: 0, ...extra }); process.exit(0); };
  out({ type: "hello", protocol: 1, version: "0.2.18", client: argv[argv.indexOf("--ui-client") + 1] });
  out({ type: "progress", stream: "stdout", text: "Running opscrew \x1b[1m" + cmd.join(" ") + "\x1b[0m" });
  (async () => {
    if (cmd[0] === "rollback" || cmd[0] === "restore") {
      if (cmd[0] === "restore" && !cmd.includes("--drill")) {
        const db = await asked({ kind: "select", message: "Which database?", options: [{ value: "main", label: "main" }, { value: "jobs", label: "jobs", hint: "the queue" }], initial: "main" });
        if (db.cancel) return stop("CANCELLED");
        out({ type: "progress", stream: "stdout", text: "Database " + db.value });
      }
      const phrase = cmd.includes("--drill") ? "shop-drill" : "shop";
      const yes = await asked({ kind: "approval", title: "Roll back shop (prod)", lines: ["Returns to v1.2.2", "The database stays as it is."], planHash: "sha256:" + "e".repeat(64), phrase });
      if (yes.cancel || yes.value !== phrase) return stop("APPROVAL_REFUSED");
      return ok();
    }
    if (cmd[0] === "provision" && cmd.includes("--plan-only")) {
      const use = await asked({ kind: "confirm", message: "Use this hosting account?", initial: true });
      if (use.cancel) return stop("CANCELLED");
      let name = await asked({ kind: "text", message: "Type the app's name", placeholder: "shop" });
      while (!name.cancel && name.value !== "shop") {
        out({ type: "invalid", id: 2, message: 'Type exactly "shop".' });
        name = await asked({ id: 2, kind: "text", message: "Type the app's name", placeholder: "shop" });
      }
      if (name.cancel) return stop("CANCELLED");
      const parts = await asked({ kind: "multiselect", message: "What to set up?", options: [{ value: "app", label: "The app" }, { value: "db", label: "Its database" }], initial: ["app"], required: true });
      if (parts.cancel) return stop("CANCELLED");
      out({ type: "progress", stream: "stdout", text: "Parts " + parts.value.join(",") + "; account " + use.value });
      return ok({ plans: [{ label: "infrastructure", hash: "sha256:" + "d".repeat(64) }, { label: "host plan for your server", hash: "sha256:" + "c".repeat(64) }], approve: "opscrew provision --approve sha256:" + "d".repeat(64) });
    }
    if (cmd[0] === "provision" && cmd.includes("--approve")) {
      const hashes = cmd.filter((a, i) => cmd[i - 1] === "--approve");
      for (const hash of hashes) {
        const yes = await asked({ kind: "approval", title: "Apply plan", lines: ["1 to create"], planHash: hash });
        if (yes.cancel || yes.value !== true) return stop("APPROVAL_REFUSED");
        out({ type: "progress", stream: "stdout", text: "Applied " + hash });
      }
      return ok();
    }
    if (cmd[0] === "provision") {
      const secret = await asked({ kind: "password", message: "DATABASE_URL for production" });
      if (secret.decline) { out({ type: "result", ok: false, exitCode: 1, code: "INTERACTIVE_REQUIRED", message: "opscrew-vscode declined the password question, so OpsCrew stopped there.", hint: "Run opscrew " + cmd.join(" ") + " in a terminal." }); process.exit(0); }
      if (secret.cancel) return stop("CANCELLED");
      out({ type: "progress", stream: "stdout", text: "Stored a value of " + secret.value.length + " characters." });
      return ok();
    }
    stop("UNSUPPORTED");
  })();
}
if (process.argv.includes("--ui")) events(process.argv.slice(2));
else process.stdin.setEncoding("utf8");
if (!process.argv.includes("--ui")) process.stdin.on("data", (chunk) => {
  buffer += chunk;
  const lines = buffer.split("\n");
  buffer = lines.pop();
  for (const line of lines) {
    if (!line.trim()) continue;
    const msg = JSON.parse(line);
    if (msg.method === "initialize")
      write({ id: msg.id, result: { protocolVersion: "2025-11-25", capabilities: {}, serverInfo: { name: "opscrew", version: "0" }, seenCapabilities: msg.params.capabilities } });
    else if (msg.method === "tools/call") void call(msg);
    else if (msg.id !== undefined && waiting.has(msg.id)) {
      waiting.get(msg.id)(msg.result);
      waiting.delete(msg.id);
    }
  }
});
if (!process.argv.includes("--ui")) process.stdin.on("end", () => process.exit(0));
