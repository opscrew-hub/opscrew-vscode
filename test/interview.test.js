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
  assert.ok(ids({ provider: "own", "server.home": false }).includes("server.reachable"));
  assert.ok(!ids({ provider: "own", "server.home": true }).includes("server.reachable"));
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
