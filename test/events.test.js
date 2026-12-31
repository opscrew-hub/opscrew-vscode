"use strict";
const test = require("node:test"),
  assert = require("node:assert/strict");
const path = require("node:path"),
  os = require("node:os"),
  fs = require("node:fs");
const events = require("../src/events");
const fake = path.join(__dirname, "..", "fixtures", "fake-mcp", "opscrew.js");
const target = { file: fake, node: process.execPath, root: os.tmpdir() };

test("asks are read as protocol 1 defines them, and anything else is refused", () => {
  const select = events.parseAsk({ type: "ask", id: 1, kind: "select", message: "Which?\x1b[31m", options: [{ value: "a", label: "A", hint: "first" }, { value: "b", label: "B" }], initial: "b" });
  assert.deepEqual(select, { id: 1, kind: "select", message: "Which?", options: [{ value: "a", label: "A", hint: "first" }, { value: "b", label: "B" }], initial: "b" });
  const approval = events.parseAsk({ id: 6, kind: "approval", title: "Roll back", lines: ["one", "two"], planHash: "sha256:" + "e".repeat(64), phrase: "shop" });
  assert.equal(approval.message, "Roll back\none\ntwo");
  assert.equal(approval.phrase, "shop");
  assert.equal(events.parseAsk({ id: 2, kind: "approval", title: "Apply" }).phrase, null);
  assert.equal(events.parseAsk({ id: 3, kind: "password", message: "The panel's password" }).kind, "password");
  for (const bad of [
    { id: 0, kind: "text", message: "x" },
    { id: 1, kind: "shell", message: "x" },
    { id: 1, kind: "select", message: "x", options: [] },
    { id: 1, kind: "select", message: "x", options: [{ value: "a" }, { value: "a" }] },
    { id: 1, kind: "approval", title: "x", phrase: "a\nb" },
    { id: 1, kind: "text" },
  ])
    assert.equal(events.parseAsk(bad), undefined, JSON.stringify(bad));
});

test("an approval too long to show whole says so", () => {
  const lines = Array.from({ length: 205 }, (_, i) => "line " + i);
  const shown = events.parseAsk({ id: 1, kind: "approval", title: "Apply", lines }).message;
  assert.match(shown, /line 199\n… 5 more lines\. Decline and use a terminal to read them all\.$/);
  assert.doesNotMatch(events.parseAsk({ id: 1, kind: "approval", title: "Apply", lines: lines.slice(0, 200) }).message, /more lines/);
});

test("answers fit their ask's kind before they are sent", () => {
  const ask = (m) => events.parseAsk({ id: 1, message: "q", ...m });
  const select = ask({ kind: "select", options: [{ value: "a", label: "A" }] });
  assert.deepEqual(events.answerLine(select, { value: "a" }), { id: 1, value: "a" });
  assert.equal(events.answerLine(select, { value: "z" }), undefined);
  const many = ask({ kind: "multiselect", options: [{ value: "a", label: "A" }], required: true });
  assert.equal(events.answerLine(many, { value: [] }), undefined);
  assert.deepEqual(events.answerLine(many, { value: ["a"] }), { id: 1, value: ["a"] });
  assert.equal(events.answerLine(ask({ kind: "confirm" }), { value: "yes" }), undefined);
  assert.equal(events.answerLine(ask({ kind: "text" }), { value: "two\nlines" }), undefined);
  const typed = events.parseAsk({ id: 4, kind: "approval", title: "Delete", phrase: "shop" });
  assert.equal(events.answerLine(typed, { value: "shap" }), undefined);
  assert.deepEqual(events.answerLine(typed, { value: "shop" }), { id: 4, value: "shop" });
  assert.equal(events.answerLine(ask({ kind: "text" }), { decline: true }), undefined);
  assert.deepEqual(events.answerLine(ask({ kind: "password" }), { decline: true }), { id: 1, decline: true });
  assert.deepEqual(events.answerLine(select, { cancel: true }), { id: 1, cancel: true });
});

test("a command runs in event mode: progress, a select and a typed approval, then its result", async () => {
  const asks = [];
  const steps = [];
  const run = events.runCommand({
    ...target,
    args: ["restore", "20261218T090000Z", "--app", ".", "--env", "prod"],
    onProgress: (s) => steps.push(s),
    onAsk: async (ask) => {
      asks.push(ask);
      return ask.kind === "select" ? { value: "jobs" } : { value: ask.phrase };
    },
  });
  const result = await run.done;
  assert.equal(result.ok, true);
  assert.deepEqual(asks.map((a) => a.kind), ["select", "approval"]);
  assert.equal(asks[1].phrase, "shop");
  assert.equal(steps[0], "Running opscrew restore 20261218T090000Z --app . --env prod");
  assert.match(result.text, /Database jobs/);
});

test("a refused answer is asked again with the reason, and a wrong approval refuses", async () => {
  const seen = [];
  const answers = { confirm: [{ value: false }], text: [{ value: "shap" }, { value: "shop" }], multiselect: [{ value: ["app", "db"] }] };
  const result = await events.runCommand({
    ...target,
    args: ["provision", "--app", ".", "--env", "prod", "--plan-only"],
    onAsk: async (ask) => {
      seen.push([ask.kind, ask.error]);
      return answers[ask.kind].shift();
    },
  }).done;
  assert.deepEqual(seen, [["confirm", undefined], ["text", undefined], ["text", 'Type exactly "shop".'], ["multiselect", undefined]]);
  assert.deepEqual(result.data.plans, [{ label: "infrastructure", hash: "d".repeat(64) }, { label: "host plan for your server", hash: "c".repeat(64) }]);
  assert.equal(result.data.approve, undefined);
  assert.match(result.text, /Parts app,db; account false/);
  const refused = await events.runCommand({ ...target, args: ["rollback", "--app", ".", "--env", "prod"], onAsk: async () => ({ cancel: true }) }).done;
  assert.equal(refused.ok, false);
  assert.equal(refused.data.code, "APPROVAL_REFUSED");
  assert.match(refused.text, /Run opscrew rollback/);
});

test("a password goes only into its answer line, and declining stops before any change", async () => {
  const value = "pw-" + Math.random().toString(36).slice(2);
  const result = await events.runCommand({ ...target, args: ["provision", "--app", ".", "--env", "prod"], onAsk: async () => ({ value }) }).done;
  assert.equal(result.ok, true);
  assert.match(result.text, new RegExp("Stored a value of " + value.length + " characters"));
  assert.ok(!JSON.stringify(result).includes(value));
  const declined = await events.runCommand({ ...target, args: ["provision", "--app", ".", "--env", "prod"], onAsk: async () => ({ decline: true }) }).done;
  assert.equal(declined.data.code, "INTERACTIVE_REQUIRED");
  assert.match(declined.data.hint, /in a terminal/);
});

test("a long run keeps its end: the reason it stopped and every plan", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "opscrew-long-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, "opscrew.js");
  const plans = Array.from({ length: 12 }, (_, i) => ({ label: "runner machine " + i, hash: i.toString(16).padStart(64, "0") }));
  fs.writeFileSync(
    file,
    `const out = (m) => process.stdout.write(JSON.stringify(m) + "\\n");
out({ type: "hello", protocol: 1, version: "0.2.18", client: "opscrew-vscode" });
for (let i = 0; i < 100; i++) out({ type: "progress", stream: "stdout", text: "step " + i + " " + "x".repeat(200) });
if (process.argv.includes("rollback")) out({ type: "result", ok: false, exitCode: 1, code: "COMMAND_FAILED", message: "The server refused.", hint: "Try again." });
else out({ type: "result", ok: true, exitCode: 0, plans: ${JSON.stringify(plans)} });
`,
  );
  const failed = await events.runCommand({ ...target, file, args: ["rollback"], onAsk: async () => ({ cancel: true }) }).done;
  assert.match(failed.text, /The server refused\.\nTry again\.$/);
  assert.match(failed.text, /^…/);
  assert.ok(failed.text.length <= 8000);
  const planned = await events.runCommand({ ...target, file, args: ["provision"], onAsk: async () => ({ cancel: true }) }).done;
  assert.equal(planned.data.plans.length, 12);
  assert.equal(require("../src/project").argumentsFor("apply", ".", "prod", planned.data.plans.map((p) => p.hash)).length, 5 + 24);
});

test("a CLI without event mode, unsafe flags and a broken stream are refused plainly", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "opscrew-old-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const old = path.join(dir, "opscrew.js");
  fs.writeFileSync(old, 'process.stderr.write("error: unknown option \'--ui\'\\n"); process.exit(1);\n');
  await assert.rejects(
    events.runCommand({ ...target, file: old, args: ["rollback"], onAsk: async () => ({ cancel: true }) }).done,
    (e) => e.code === "NO_EVENTS" && /0\.2\.18/.test(e.message) && /unknown option/.test(e.message),
  );
  for (const args of [["provision", "--yes"], ["destroy", "--confirm"], ["rollback", "--ui", "terminal"], []])
    assert.throws(() => events.runCommand({ ...target, args, onAsk: async () => ({}) }), /cannot run that/);
  const noise = path.join(dir, "noise", "opscrew.js");
  fs.mkdirSync(path.dirname(noise));
  fs.writeFileSync(noise, 'process.stdout.write("Planning...\\n"); setTimeout(() => {}, 100);\n');
  await assert.rejects(events.runCommand({ ...target, file: noise, args: ["rollback"], onAsk: async () => ({}) }).done, /stopped before it finished/);
});
