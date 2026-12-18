"use strict";
const test = require("node:test"),
  assert = require("node:assert/strict");
const path = require("node:path"),
  fs = require("node:fs/promises"),
  os = require("node:os");
const checks = require("../src/checks");
const report = [
  "| Critical | 1 |",
  "| High | 2 |",
  "| Medium | 0 |",
  "| Low | 0 |",
  "| Info | 4 |",
  "## Scanners",
  "| gitleaks | skipped | private |",
  "| trivy | failed | private |",
  "| opscrew-config | ran | 5 ms |",
].join("\n");
test("counts findings and incomplete coverage without disclosing notes", () => {
  const result = checks.summary("scan", report, 1);
  assert.equal(result.status, "findings");
  assert.match(result.detail, /Critical 1/);
  assert.match(result.detail, /gitleaks/);
  assert.match(result.detail, /trivy/);
  assert.doesNotMatch(JSON.stringify(result), /private/);
  assert.throws(() => checks.summary("scan", "broken", 0));
});
test("analysis summarizes structured counts without environment or project values", () => {
  const raw = {
    facts: {
      languages: ["private"],
      frameworks: [],
      services: [{ name: "private" }],
      envVars: ["private"],
    },
    risks: ["private"],
  };
  const result = checks.summary("analyze", JSON.stringify(raw), 0);
  assert.equal(result.status, "complete");
  assert.doesNotMatch(JSON.stringify(result), /private/);
  assert.match(result.detail, /1 service/);
});
test("an old report never counts as success when a run fails or writes nothing", async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "ops-check-"));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const file = path.join(root, "opscrew.js");
  const target = { root, file, app: ".", node: process.execPath };
  await fs.mkdir(path.join(root, "opscrew"));
  await fs.writeFile(path.join(root, "opscrew", "SECURITY_SCAN.md"), report);
  await fs.writeFile(file, "process.exit(0)");
  assert.equal((await checks.run(target, "scan", () => true)).status, "unconfirmed");
  await fs.writeFile(file, "process.exit(2)");
  assert.equal((await checks.run(target, "scan", () => true)).status, "failed");
  await fs.writeFile(
    file,
    'require("node:fs").writeFileSync("opscrew/SECURITY_SCAN.md",' +
      JSON.stringify(report + "\\n") +
      ");process.exit(1)",
  );
  assert.equal((await checks.run(target, "scan", () => true)).status, "findings");
  await assert.rejects(checks.run(target, "apply", () => true));
  await assert.rejects(checks.run(target, "analyze", () => false));
});
