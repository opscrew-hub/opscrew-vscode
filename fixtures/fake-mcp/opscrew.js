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
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => {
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
process.stdin.on("end", () => process.exit(0));
