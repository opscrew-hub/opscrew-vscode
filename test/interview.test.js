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
test("Only supported questions and non-sensitive options reach the panel", () => {
  const raw = fixture();
  raw.serverQuestions = [{ default: "private" }];
  raw.portainerQuestions = [{ default: "private" }];
  raw.questions.find((q) => q.id === "provider").options.push({ value: "own", label: "private" });
  raw.questions[0].extra = "private";
  const fields = interview.fields(raw);
  assert.ok(!JSON.stringify(fields).includes("private"));
  assert.throws(() => interview.fields({ ...raw, componentQuestions: [{}] }));
  assert.throws(() =>
    interview.fields({ ...raw, questions: [...raw.questions, { id: "password", kind: "text" }] }),
  );
  assert.throws(() => interview.fields({ ...raw, questions: raw.questions.slice(2) }));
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
