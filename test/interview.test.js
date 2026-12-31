"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const os = require("node:os");
const path = require("node:path");
const fs = require("node:fs/promises");
const interview = require("../src/interview");
const fixture = () => structuredClone(interview.sample);
const answers = () => ({
  expectedMonthlyUsers: "<1k",
  budgetMonthly: { amount: 12, currency: "EUR" },
  provider: "hetzner",
  region: "eu-central",
  uptime: "standard",
  domain: "",
  signImages: false,
  deployTags: "off",
  customizeAdvanced: true,
});
function everyTarget() {
  const raw = fixture();
  const provider = raw.questions.find((q) => q.id === "provider");
  provider.options.push(
    { value: "own", label: "A server you have" },
    { value: "portainer", label: "Your Portainer" },
    { value: "hosting", label: "Your hosting account" },
    { value: "localhost", label: "This computer" },
  );
  raw.componentQuestions = [
    { id: "keepExternalServices.postgres", kind: "confirm", prompt: "Keep your hosted Postgres?", required: false, default: true },
    { id: "workerCommands.mailer", kind: "text", prompt: "What starts the mailer?", required: true },
  ];
  raw.serverQuestions = [
    { id: "server.host", kind: "text", prompt: "Its address?", required: true, default: "203.0.113.9" },
    { id: "server.home", kind: "confirm", prompt: "At home?", required: true, default: false },
    { id: "server.reachable", kind: "confirm", prompt: "Reachable?", required: true },
  ];
  raw.portainerQuestions = [
    { id: "portainer.web", kind: "single-select", prompt: "How visitors reach it?", required: true, options: [{ value: "proxy", label: "Your proxy" }, { value: "tunnel", label: "A tunnel" }] },
    { id: "portainer.port", kind: "text", prompt: "Its port?", required: false },
  ];
  return raw;
}
test("Only supported questions and non-sensitive values reach the panel", () => {
  const raw = everyTarget();
  raw.questions[0].extra = "private";
  const fields = interview.fields(raw);
  // A saved server address never reaches the page: leaving it empty keeps it.
  assert.ok(!JSON.stringify(fields).includes("203.0.113.9"));
  assert.ok(!JSON.stringify(fields).includes("private"));
  assert.equal(fields.find((q) => q.id === "server.host").required, false);
  // This computer is for an environment beside prod; a hosting account only once it is reachable.
  const providers = fields.find((q) => q.id === "provider").options.map((o) => o.value);
  assert.ok(providers.includes("own") && providers.includes("portainer"));
  assert.ok(!providers.includes("localhost") && !providers.includes("hosting"));
  assert.ok(!fields.some((q) => q.id.startsWith("hosting.")));
  assert.throws(() => interview.fields({ ...raw, componentQuestions: [{}] }));
  assert.throws(() => interview.fields({ ...raw, questions: [...raw.questions, { id: "password", kind: "text" }] }));
  assert.throws(() =>
    interview.fields({ ...raw, questions: [...raw.questions, { id: "tags", kind: "multi-select", prompt: "Tags?", required: false }] }),
  );
  assert.throws(() => interview.fields({ ...raw, questions: raw.questions.slice(2) }));
});
test("Follow-ups apply only to their target, and a hosting account adds its own", () => {
  const { applicable } = require("../media/fields");
  const fields = interview.fields(everyTarget(), "sftp");
  const ids = (answers) => applicable(fields, answers).map((q) => q.id);
  const cloud = ids({ provider: "hetzner" });
  assert.ok(cloud.includes("keepExternalServices.postgres") && cloud.includes("workerCommands.mailer"));
  assert.ok(!cloud.some((id) => /^(server|portainer|hosting)\./.test(id)));
  const advanced = { customizeAdvanced: true };
  assert.ok(ids({ provider: "own", "server.home": false, ...advanced }).includes("server.reachable"));
  assert.ok(!ids({ provider: "own", "server.home": true, ...advanced }).includes("server.reachable"));
  assert.ok(!ids({ provider: "portainer", "portainer.web": "tunnel" }).includes("portainer.port"));
  assert.ok(ids({ provider: "portainer", "portainer.web": "proxy" }).includes("portainer.port"));
  assert.deepEqual(
    ids({ provider: "hosting" }).filter((id) => id.startsWith("hosting.")),
    ["hosting.hostname", "hosting.port", "hosting.folder", "hosting.phpPath", "hosting.hostKey"],
  );
  assert.deepEqual(
    interview.fields(everyTarget(), "panel").filter((q) => q.id.startsWith("hosting.")).map((q) => q.id),
    ["hosting.hostname"],
  );
  // One-line answers: OpsCrew validates them; the sidebar refuses only what can't be one line.
  const answers = {
    expectedMonthlyUsers: "<1k",
    budgetMonthly: { amount: 5, currency: "EUR" },
    provider: "own",
    region: "eu-central",
    uptime: "standard",
    domain: "",
    signImages: false,
    deployTags: "off",
    "keepExternalServices.postgres": true,
    "workerCommands.mailer": " node mailer.js ",
    "server.host": "",
    "server.home": true,
    customizeAdvanced: false,
  };
  assert.equal(interview.validate(fields, answers)["workerCommands.mailer"], "node mailer.js");
  assert.throws(() => interview.validate(fields, { ...answers, "workerCommands.mailer": "a\nb" }));
  assert.equal(interview.savesInTerminalFlow(answers), false);
  assert.equal(interview.savesInTerminalFlow({ provider: "hetzner" }), true);
});
test("Review rejects injected keys, invalid options, negative amounts and URL credentials", () => {
  const fields = interview.fields(fixture());
  for (const changes of [
    { provider: "own" },
    { provider: "unavailable" },
    { region: "elsewhere" },
    { signImages: "false" },
    { "server.host": "private" },
    { budgetMonthly: { amount: -1, currency: "USD" } },
    { budgetMonthly: { amount: 4, currency: "GBP" } },
    { domain: "https://user@example.test" },
    { domain: "example.test/path" },
  ]) {
    assert.throws(() => interview.validate(fields, { ...answers(), ...changes }));
  }
  const valid = { ...answers(), domain: "example.test", dnsProvider: "other" };
  assert.deepEqual(interview.validate(fields, valid), valid);
  assert.deepEqual(interview.validate(fields, { ...valid, domain: "" }), answers());
});
test("Answers and triggers are scoped to the app and detect changed files", async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "interview-test-"));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  await fs.mkdir(path.join(root, "opscrew/apps/web"), { recursive: true });
  const analysis = path.join(root, "opscrew/apps/web/architecture.json");
  await fs.writeFile(analysis, "{}");
  const a = await interview.snapshot(root, "web");
  assert.equal(a.requirements, null);
  await fs.writeFile(path.join(root, "opscrew/apps/web/requirements.yaml"), "local only");
  const b = await interview.snapshot(root, "web");
  assert.notDeepEqual(a, b);
  await fs.writeFile(analysis, "changed");
  assert.notDeepEqual(await interview.snapshot(root, "web"), b);
  await assert.rejects(interview.snapshot(root, "../bad"));
});
test("CLI only receives reviewed answers from a temporary file which is then removed", async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "interview-cli-"));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const file = path.join(root, "opscrew.js");
  await fs.writeFile(
    file,
    'const fs=require("node:fs"); const a=process.argv.slice(2); fs.writeFileSync("seen.json",JSON.stringify([a,JSON.parse(fs.readFileSync(a[4]))]))',
  );
  const target = { root, app: "web", node: process.execPath, file };
  assert.equal(await interview.save(target, answers(), async () => true), "success");
  const [args, contents] = JSON.parse(await fs.readFile(path.join(root, "seen.json")));
  assert.deepEqual(args.slice(0, 4), ["interview", "--app", "web", "--answers"]);
  assert.deepEqual(contents, answers());
  await assert.rejects(fs.stat(args[4]), { code: "ENOENT" });
  await assert.rejects(interview.save(target, answers(), async () => false));
});
test("Advanced settings wait for the customize step, and each target skips what it doesn't need", () => {
  const { applicable } = require("../media/fields");
  const raw = everyTarget();
  raw.encryptQuestions = [{ id: "encryptData", kind: "confirm", prompt: "Encrypt the data?", required: false, default: false }];
  const fields = interview.fields(raw);
  const ids = (answers) => applicable(fields, answers).map((q) => q.id);
  // One customize step, right before the first advanced setting.
  const at = fields.findIndex((q) => q.id === "customizeAdvanced");
  assert.equal(fields[at + 1].advanced, true);
  assert.ok(!fields.slice(0, at).some((q) => q.advanced));
  const simple = ids({ provider: "hetzner" });
  assert.ok(simple.includes("customizeAdvanced"));
  assert.ok(!simple.some((id) => ["uptime", "signImages", "deployTags", "encryptData"].includes(id)));
  assert.ok(ids({ provider: "hetzner", customizeAdvanced: true }).includes("encryptData"));
  // Encryption only on one server; the server's own address, user and key are always asked.
  assert.ok(!ids({ provider: "portainer", customizeAdvanced: true }).includes("encryptData"));
  for (const provider of ["own", "proxmox", "netcup", "ovhcloudvps"])
    assert.ok(ids({ provider, customizeAdvanced: true }).includes("encryptData"), provider);
  assert.ok(ids({ provider: "own" }).includes("server.host"));
  assert.ok(!ids({ provider: "own" }).includes("server.home"));
  // A target you already pay for has no budget or region; a serverless one has no region.
  for (const provider of ["own", "portainer", "hosting"]) {
    assert.ok(!ids({ provider }).includes("budgetMonthly"), provider);
    assert.ok(!ids({ provider }).includes("region"), provider);
  }
  // OpsCrew before 0.2.18, which has no encryption question, still requires a budget there.
  const older = applicable(interview.fields(everyTarget()), { provider: "own" }).map((q) => q.id);
  assert.ok(older.includes("budgetMonthly") && !older.includes("region"));
  assert.ok(ids({ provider: "hetzner" }).includes("budgetMonthly"));
  // Unasked required settings get OpsCrew's defaults; the customize step is never saved.
  const given = interview.validate(fields, {
    expectedMonthlyUsers: "<1k",
    provider: "own",
    domain: "",
    "keepExternalServices.postgres": true,
    "workerCommands.mailer": "node mailer.js",
    "server.host": "",
    customizeAdvanced: false,
  });
  const saved = interview.toSave(fields, given);
  assert.equal(saved.customizeAdvanced, undefined);
  assert.equal(saved.uptime, fields.find((q) => q.id === "uptime").default);
  // A server's unasked options stay out: OpsCrew decides them from its address and the domain.
  assert.ok(!Object.keys(saved).some((id) => id.startsWith("server.") && id !== "server.host"));
  assert.equal(saved.budgetMonthly, undefined);
  assert.equal(saved.encryptData, undefined);
  // A customized answer is kept as given.
  const custom = interview.toSave(fields, { ...given, customizeAdvanced: true, uptime: "high" });
  assert.equal(custom.uptime, "high");
});
test("a server's way to serve the site is asked only with a domain on Cloudflare", () => {
  const { applicable } = require("../media/fields");
  const raw = everyTarget();
  raw.serverQuestions.push({
    id: "server.serve", kind: "single-select", prompt: "How to serve it?", required: true, default: "tunnel",
    options: [{ value: "tunnel", label: "A tunnel" }, { value: "dns-only", label: "DNS only" }],
  });
  const fields = interview.fields(raw);
  const asked = (answers) =>
    applicable(fields, { provider: "own", customizeAdvanced: true, ...answers }).some((q) => q.id === "server.serve");
  // Without one OpsCrew refuses anything but DNS only, and picks that itself.
  assert.ok(!asked({ domain: "" }));
  assert.ok(!asked({ domain: "shop.example.com", dnsProvider: "other" }));
  assert.ok(asked({ domain: "shop.example.com", dnsProvider: "cloudflare" }));
  // A server the internet can't reach always uses the tunnel.
  assert.ok(!asked({ domain: "shop.example.com", dnsProvider: "cloudflare", "server.reachable": false }));
});
test("a Kubernetes cluster gets its own questions, and no budget or region", () => {
  const { applicable } = require("../media/fields");
  const raw = everyTarget();
  raw.questions.find((q) => q.id === "provider").options.push({ value: "kubernetes", label: "Your cluster" });
  raw.kubernetesQuestions = [
    { id: "kubernetes.context", kind: "text", prompt: "Which context?", required: true },
    { id: "kubernetes.namespace", kind: "text", prompt: "Which namespace?", required: true },
    { id: "kubernetes.web", kind: "single-select", prompt: "How visitors reach it?", required: false, default: "ingress", options: [{ value: "ingress", label: "Ingress" }, { value: "tunnel", label: "A tunnel" }] },
    { id: "kubernetes.ingressClassName", kind: "text", prompt: "Which class?", required: false },
    { id: "kubernetes.tlsSecretName", kind: "text", prompt: "Which TLS secret?", required: false },
  ];
  raw.encryptQuestions = [];
  const fields = interview.fields(raw);
  const ids = (answers) => applicable(fields, answers).map((q) => q.id);
  const cluster = ids({ provider: "kubernetes" });
  assert.deepEqual(cluster.filter((id) => id.startsWith("kubernetes.")), raw.kubernetesQuestions.map((q) => q.id));
  assert.ok(!cluster.includes("budgetMonthly") && !cluster.includes("region"));
  assert.ok(!ids({ provider: "hetzner" }).some((id) => id.startsWith("kubernetes.")));
  const tunnel = ids({ provider: "kubernetes", "kubernetes.web": "tunnel" });
  assert.ok(!tunnel.includes("kubernetes.ingressClassName") && !tunnel.includes("kubernetes.tlsSecretName"));
});
test("a provider whose server details OpsCrew asks for only in a terminal says so at once", () => {
  const { checkAnswer } = require("../media/fields");
  const raw = everyTarget();
  const provider = raw.questions.find((q) => q.id === "provider");
  provider.options.push(
    { value: "netcup", label: "netcup" },
    { value: "proxmox", label: "Proxmox VE" },
    { value: "ovhcloudvps", label: "OVHcloud VPS" },
  );
  const field = () => interview.fields(raw).find((q) => q.id === "provider");
  for (const value of ["netcup", "proxmox"]) assert.throws(() => checkAnswer(field(), value), /Interview in terminal/, value);
  assert.equal(checkAnswer(field(), "ovhcloudvps"), "ovhcloudvps");
  // Once saved from the terminal, its answers stay and the rest can change in the sidebar.
  provider.default = "netcup";
  assert.equal(checkAnswer(field(), "netcup"), "netcup");
  assert.throws(() => checkAnswer(field(), "proxmox"), /Interview in terminal/);
});
