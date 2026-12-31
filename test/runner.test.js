"use strict";
const test = require("node:test"),
  assert = require("node:assert/strict");
const path = require("node:path"),
  os = require("node:os");
const runner = require("../src/runner");
const fake = path.join(__dirname, "..", "fixtures", "fake-mcp", "opscrew.js");
const target = { file: fake, node: process.execPath, root: os.tmpdir(), app: ".", env: "prod" };
const h = (c) => c.repeat(64);

test("credential names are provider variables only", () => {
  for (const name of ["HCLOUD_TOKEN", "CLOUDFLARE_API_TOKEN", "AWS_SECRET_ACCESS_KEY", "PORTAINER_API_KEY"])
    assert.ok(runner.validCredential(name), name);
  for (const name of ["PATH", "NODE_OPTIONS", "OPSCREW_HOME", "OPSCREW_APP_ENV_FILE", "hcloud_token", "HCLOUD", "GIT_SSH_COMMAND", "", undefined])
    assert.ok(!runner.validCredential(name), String(name));
  assert.ok(runner.knownCredentials.every((c) => runner.validCredential(c.name)));
});

test("apply arguments follow core's mapping of opscrew_plan's hashes", () => {
  assert.deepEqual(runner.applyArguments({ planHash: h("a"), hostPlanHash: h("b"), cloudflarePlanHash: h("c") }), {
    planHash: h("a"),
    hostPlanHash: h("b"),
    cloudflarePlanHash: h("c"),
  });
  // A host or stack plan alone takes the planHash name; a local plan likewise.
  assert.deepEqual(runner.applyArguments({ hostPlanHash: h("b") }), { planHash: h("b") });
  assert.deepEqual(runner.applyArguments({ stackPlanHash: h("d") }), { planHash: h("d") });
  assert.deepEqual(runner.applyArguments({ localPlanHash: h("e") }), { planHash: h("e") });
  assert.deepEqual(runner.applyArguments({ planHash: h("a"), stackPlanHash: h("d"), runnerHostPlanHashes: [h("f")] }), {
    planHash: h("a"),
    stackPlanHash: h("d"),
    runnerHostPlanHashes: [h("f")],
  });
  // OpsCrew 0.2.18 returns every other plan's hash as otherPlanHashes, for apply under that name.
  assert.deepEqual(runner.applyArguments({ planHash: h("a"), hostPlanHash: h("b"), stackPlanHash: h("c"), otherPlanHashes: [h("d")] }), {
    planHash: h("a"),
    hostPlanHash: h("b"),
    stackPlanHash: h("c"),
    otherPlanHashes: [h("d")],
  });
  assert.deepEqual(runner.applyArguments({ hostPlanHash: h("b"), stackPlanHash: h("c") }), { planHash: h("b"), stackPlanHash: h("c") });
  assert.deepEqual(runner.applyArguments({ otherPlanHashes: [h("d")] }), { otherPlanHashes: [h("d")] });
  assert.equal(runner.applyArguments({ planHash: h("a"), otherPlanHashes: ["x"] }), undefined);
  assert.deepEqual(runner.toolArguments("opscrew_apply", { planHash: h("a"), otherPlanHashes: [h("d")] }), { planHash: h("a"), otherPlanHashes: [h("d")] });
  assert.equal(runner.applyArguments({ upToDate: true, planHash: h("a") }), undefined);
  assert.equal(runner.applyArguments({}), undefined);
  assert.equal(runner.applyArguments({ planHash: "--yes" }), undefined);
  assert.equal(runner.applyArguments({ planHash: h("a"), runnerHostPlanHashes: ["x"] }), undefined);
  assert.equal(runner.applyArguments({ planHash: h("a"), runnerHostPlanHashes: "x" }), undefined);
});

test("only OpsCrew's approval forms and a Portainer's certificate are shown", () => {
  const form = (properties) => ({ mode: "form", message: "Approve?\x1b[31m\u202e", requestedSchema: { type: "object", properties } });
  assert.deepEqual(runner.parseAsk(form({ approve: { type: "boolean" } })), { message: "Approve?", phrase: null });
  assert.deepEqual(runner.parseAsk(form({ confirmation: { type: "string", title: 'Type "harbor" to approve' } })), {
    message: "Approve?",
    phrase: "harbor",
  });
  assert.equal(runner.parseAsk(form({ approve: { type: "boolean" }, token: { type: "string" } })), undefined);
  assert.equal(runner.parseAsk(form({ password: { type: "string" } })), undefined);
  assert.equal(runner.parseAsk(form({ confirmation: { type: "string", title: "Your token" } })), undefined);
  assert.equal(runner.parseAsk({ mode: "url", message: "x", url: "https://example.com" }), undefined);
  assert.equal(runner.parseAsk(null), undefined);
  // A Portainer's certificate fingerprint: a yes/no trust answer, shown like an approval.
  assert.deepEqual(runner.parseAsk(form({ trust: { type: "boolean" } })), { message: "Approve?", phrase: null, field: "trust" });
  assert.equal(runner.parseAsk(form({ trust: { type: "string" } })), undefined);
  assert.equal(runner.parseAsk(form({ trust: { type: "boolean" }, approve: { type: "boolean" } })), undefined);
});

test("interview answers are plain values by id, and hosting credentials are known names", () => {
  const save = (answers) => runner.toolArguments("opscrew_save_requirements", { answers });
  assert.deepEqual(save({ provider: "own", "server.host": "203.0.113.7", budgetMonthly: { amount: 14, currency: "EUR" }, "server.home": false }), {
    answers: { provider: "own", "server.host": "203.0.113.7", budgetMonthly: { amount: 14, currency: "EUR" }, "server.home": false },
  });
  assert.throws(() => save({}));
  assert.throws(() => save({ provider: "own\nnext" }));
  assert.throws(() => save({ "--yes": true }));
  assert.throws(() => save({ budgetMonthly: { amount: 14, currency: "GBP" } }));
  assert.throws(() => save({ budgetMonthly: { amount: 14, currency: "EUR", extra: 1 } }));
  assert.throws(() => save({ provider: { toString: "x" } }));
  for (const name of ["OPSCREW_HOSTING_URL", "OPSCREW_HOSTING_USER", "OPSCREW_HOSTING_TOKEN", "OPSCREW_SFTP_HOST", "OPSCREW_SFTP_USER", "OPSCREW_SFTP_KEY"])
    assert.ok(runner.knownCredentials.some((c) => c.name === name), name);
});

test("a plan run passes credentials only to its own process and reports cleaned progress", async () => {
  const steps = [];
  const run = runner.callTool({
    ...target,
    tool: "opscrew_plan",
    credentials: { HCLOUD_TOKEN: "t", NODE_OPTIONS: "--require evil", PATH: "/evil" },
    onProgress: (s) => steps.push(s),
  });
  const result = await run.done;
  assert.equal(result.ok, true);
  assert.deepEqual(steps, ["Planning infrastructure"]);
  assert.deepEqual(result.data.seen.names, ["HCLOUD_TOKEN"]);
  assert.equal(result.data.seen.nodeOptions, false);
  assert.deepEqual(result.data.seen.args, { projectDir: os.tmpdir(), app: ".", environment: "prod" });
  assert.equal(result.data.planHash, h("a"));
});

test("OpsCrew's error text is returned, not hidden", async () => {
  const result = await runner.callTool({ ...target, app: "broken", tool: "opscrew_plan" }).done;
  assert.equal(result.ok, false);
  assert.equal(result.text, "Set HCLOUD_TOKEN, then plan again.");
});

test("apply waits for the card and passes the answer through", async () => {
  const asks = [];
  const approve = await runner.callTool({
    ...target,
    tool: "opscrew_apply",
    args: { planHash: h("a") },
    onAsk: async (ask) => (asks.push(ask), { approve: true }),
  }).done;
  assert.deepEqual(approve.data.answer, { action: "accept", content: { approve: true } });
  assert.equal(asks[0].phrase, null);
  assert.deepEqual(approve.data.seen.args.planHash, h("a"));

  const typed = await runner.callTool({
    ...target,
    env: "staging",
    tool: "opscrew_apply",
    args: { planHash: h("a") },
    onAsk: async () => ({ approve: true, typed: " harbr " }),
  }).done;
  // The sidebar passes what was typed; OpsCrew decides whether it matches.
  assert.deepEqual(typed.data.answer, { action: "accept", content: { confirmation: "harbr" } });

  const declined = await runner.callTool({
    ...target,
    tool: "opscrew_apply",
    args: { planHash: h("a") },
    onAsk: async () => ({ approve: false }),
  }).done;
  assert.deepEqual(declined.data.answer, { action: "decline" });

  const failed = await runner.callTool({
    ...target,
    tool: "opscrew_apply",
    args: { planHash: h("a") },
    onAsk: async () => {
      throw Error("view closed");
    },
  }).done;
  assert.deepEqual(failed.data.answer, { action: "cancel" });
});

test("each tool gets only its own, checked arguments", () => {
  const args = runner.toolArguments;
  assert.deepEqual(args("opscrew_status", {}), {});
  assert.throws(() => args("opscrew_status", { url: "https://x" }));
  assert.deepEqual(args("opscrew_logs", { service: "worker", since: "15m", tail: 50 }), {
    service: "worker",
    since: "15m",
    tail: 50,
  });
  assert.deepEqual(args("opscrew_logs", { failed: true, since: undefined }), { failed: true });
  for (const bad of [{ since: "1y" }, { tail: 501 }, { tail: 1.5 }, { service: "-x" }, { failed: true, since: "2h" }])
    assert.throws(() => args("opscrew_logs", bad), JSON.stringify(bad));
  assert.deepEqual(args("opscrew_secure", { deep: true, offline: false }), { deep: true, offline: false });
  assert.throws(() => args("opscrew_secure", { deep: "yes" }));
  const choices = {
    engine: "tofu",
    passwordLogins: "off",
    publicImage: false,
    replaceTokens: ["registry"],
    pagesVerification: "abc123",
    skipOtherAppsCheck: true,
  };
  assert.deepEqual(args("opscrew_plan", choices), choices);
  assert.deepEqual(args("opscrew_apply", { ...choices, planHash: h("a"), runnerHostPlanHashes: [h("b")] }), {
    ...choices,
    planHash: h("a"),
    runnerHostPlanHashes: [h("b")],
  });
  for (const bad of [
    { engine: "pulumi" },
    { passwordLogins: "on" },
    { replaceTokens: ["registry", "registry"] },
    { replaceTokens: ["all"] },
    { pagesVerification: "a b" },
    { planHash: h("a") },
    { yes: true },
  ])
    assert.throws(() => args("opscrew_plan", bad), JSON.stringify(bad));
  assert.throws(() => args("opscrew_apply", { planHash: "--yes" }));
  assert.throws(() => args("opscrew_destroy", {}));
});

test("app and environment changes take only valid names and folders", () => {
  const args = runner.toolArguments;
  assert.deepEqual(args("opscrew_app_add", { key: "docs", dir: "sites/docs" }), { key: "docs", dir: "sites/docs" });
  for (const dir of ["../x", "/etc", "sites/../x", "a\\b", "./a", "a//b", ""])
    assert.throws(() => args("opscrew_app_add", { key: "docs", dir }), dir);
  for (const key of [".", "Docs", "-x", "a_b", "x".repeat(41)])
    assert.throws(() => args("opscrew_app_remove", { key }), key);
  assert.deepEqual(args("opscrew_env_set", { name: "staging", from: "main", branch: "release/1.2", runner: "host", runnerHost: "box-1", build: "runner" }), {
    name: "staging",
    from: "main",
    branch: "release/1.2",
    runner: "host",
    runnerHost: "box-1",
    build: "runner",
  });
  for (const bad of [{ branch: "--force" }, { branch: "a..b" }, { runner: "ssh" }, { build: "local" }, { from: "Main" }])
    assert.throws(() => args("opscrew_env_set", { name: "staging", ...bad }), JSON.stringify(bad));
  assert.deepEqual(args("opscrew_promote", { to: "prod" }), { to: "prod" });
  assert.throws(() => args("opscrew_promote", { to: "prod", overrideCheck: true }));
});

test("add-ons, Portainer and plain values take only checked settings", () => {
  const args = runner.toolArguments;
  const beszel = { addon: "beszel", access: "subdomain", hostname: "beszel", allowEmails: ["me@example.com"] };
  assert.deepEqual(args("opscrew_addon_enable", beszel), beszel);
  const agent = { addon: "beszel", mode: "agent", hubUrl: "https://hub.example.com", hubKey: "ssh-ed25519 " + "A".repeat(68) };
  assert.deepEqual(args("opscrew_addon_enable", agent), agent);
  for (const bad of [
    { addon: "wordpress" },
    { addon: "beszel", hostname: "-x" },
    { addon: "beszel", allowEmails: ["not an email"] },
    { addon: "beszel", hubUrl: "http://hub.example.com" },
    { addon: "beszel", hubKey: "ssh-rsa AAAA" },
    { addon: "grafana-cloud", logSampling: 0 },
    { addon: "gitea", database: "mysql" },
  ])
    assert.throws(() => args("opscrew_addon_enable", bad), JSON.stringify(bad));
  assert.throws(() => args("opscrew_portainer_disable", { deleteData: true }));
  assert.deepEqual(args("opscrew_values_set", { values: { APP_THEME: "dark" }, redeploy: true }), {
    values: { APP_THEME: "dark" },
    redeploy: true,
  });
  for (const values of [{}, { app_theme: "x" }, { APP_THEME: "" }, { APP_THEME: "a\nb" }, []])
    assert.throws(() => args("opscrew_values_set", { values }), JSON.stringify(values));
  assert.ok(runner.validCredential("OPSCREW_GRAFANA_CLOUD_TOKEN") && runner.validCredential("OPSCREW_BESZEL_TOKEN"));
});

test("runner machines, the standby switch and the recovery copy take checked values", () => {
  const args = runner.toolArguments;
  const key = path.join(os.tmpdir(), "id_ed25519");
  const machine = { name: "build-box", user: "root", host: "build.example.com", port: 2222, keyFile: key, harden: ["ssh", "firewall"], sshFrom: ["203.0.113.7", "2001:db8::/32"] };
  assert.deepEqual(args("opscrew_runner_host_add", machine), machine);
  for (const bad of [{ host: "-oProxyCommand=x" }, { user: "Root" }, { port: 0 }, { keyFile: "id_ed25519" }, { harden: ["ssh", "ssh"] }, { sshFrom: ["anywhere"] }, { password: "x" }])
    assert.throws(() => args("opscrew_runner_host_add", { ...machine, ...bad }), JSON.stringify(bad));
  assert.deepEqual(args("opscrew_db_promote", { db: "main", planHash: h("c") }), { db: "main", planHash: h("c") });
  assert.throws(() => args("opscrew_db_promote", { planHash: "x" }));
  assert.deepEqual(args("opscrew_secrets_folder", { folder: null }), { folder: null });
  assert.throws(() => args("opscrew_secrets_folder", { folder: "relative" }));
  assert.throws(() => args("opscrew_secrets_rotate", { keyOut: "key.txt" }));
  assert.deepEqual(args("opscrew_domain_check", { query: "shopapp.com", compare: true }), { query: "shopapp.com", compare: true });
  assert.throws(() => args("opscrew_domain_check", { query: "shop app" }));
});

test("each tool gets only the app and environment it takes", async () => {
  const seen = async (tool, args) =>
    (await runner.callTool({ ...target, app: "web", env: "staging", tool, args }).done).data.seen.args;
  assert.deepEqual(await seen("opscrew_app_add", { key: "docs", dir: "docs" }), {
    projectDir: os.tmpdir(),
    key: "docs",
    dir: "docs",
  });
  assert.deepEqual(await seen("opscrew_env_add", { name: "dev" }), { projectDir: os.tmpdir(), app: "web", name: "dev" });
  assert.deepEqual(await seen("opscrew_secrets_status", {}), { projectDir: os.tmpdir(), app: "web", environment: "staging" });
});

test("a check runs its tool with its arguments and returns the report", async () => {
  const steps = [];
  const result = await runner.callTool({
    ...target,
    tool: "opscrew_logs",
    args: { since: "2h" },
    onProgress: (s) => steps.push(s),
  }).done;
  assert.equal(result.ok, true);
  assert.deepEqual(steps, ["Reading logs"]);
  assert.deepEqual(result.data.seen.args, { projectDir: os.tmpdir(), app: ".", environment: "prod", since: "2h" });
  assert.throws(() => runner.callTool({ ...target, tool: "opscrew_logs", args: { tail: 9999 } }));
});

test("stop ends the run and other tools or builds are refused", async () => {
  const run = runner.callTool({ ...target, tool: "opscrew_apply", args: { planHash: h("a") }, onAsk: () => new Promise(() => {}) });
  setTimeout(run.stop, 200);
  await assert.rejects(run.done, /Stopped/);
  assert.throws(() => runner.callTool({ ...target, tool: "opscrew_destroy" }));
  assert.throws(() => runner.callTool({ ...target, tool: "opscrew_plan", file: path.join(os.tmpdir(), "evil.js") }));
  assert.throws(() => runner.callTool({ ...target, tool: "opscrew_plan", app: "../x" }));
});

test("design for other targets: no inputs to preview, one option id to save", () => {
  assert.deepEqual(runner.toolArguments("opscrew_design_options", {}), {});
  assert.throws(() => runner.toolArguments("opscrew_design_options", { optionId: "own-server" }));
  assert.deepEqual(runner.toolArguments("opscrew_select_design", { optionId: "own-server" }), { optionId: "own-server" });
  for (const optionId of ["--yes", "", "a b", "x".repeat(121), 7]) assert.throws(() => runner.toolArguments("opscrew_select_design", { optionId }));
});

test("setup check, plugins, placement and restore take only their checked inputs", () => {
  const args = runner.toolArguments;
  assert.deepEqual(args("opscrew_init_check", { offline: true }), { offline: true });
  assert.throws(() => args("opscrew_init_check", { offline: "yes" }));
  assert.deepEqual(args("opscrew_plugins", {}), {});
  assert.deepEqual(args("opscrew_placement_estimate", { service: "db", provider: "own" }), { service: "db", provider: "own" });
  assert.throws(() => args("opscrew_placement_estimate", { service: "db", provider: "localhost" }));
  assert.throws(() => args("opscrew_placement_estimate", { service: "db", provider: "hetzner", location: "fsn1 --yes" }));
  const key = path.resolve("/keys/opscrew.age");
  assert.deepEqual(args("opscrew_secrets_restore", { keyFile: key, onConflict: "keep-local" }), { keyFile: key, onConflict: "keep-local" });
  assert.throws(() => args("opscrew_secrets_restore", { keyFile: "relative.age" }));
  assert.throws(() => args("opscrew_secrets_restore", { keyFile: key, onConflict: "both" }));
});
