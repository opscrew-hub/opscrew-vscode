"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const path = require("node:path");
const os = require("node:os");
const { read, entries } = require("../src/changes");
const plan =
  "codeChanges:\r\n  - id: one\r\n    path: src/api.ts\r\n    kind: health-endpoint\r\n    status: pending\r\n    reason: Add a route.\r\n";
test("saved change points to the plan entry with CRLF preserved", () => {
  const [item] = entries(plan);
  assert.equal(item.label, "src/api.ts");
  assert.equal(item.description, "pending · health-endpoint");
  assert.equal(item.detail, "Add a route.");
  assert.match(plan.slice(item.start, item.end), /^id: one[\s\S]*Add a route\./);
  assert.deepEqual(entries("codeChanges: []"), []);
  for (const status of ["applied", "skipped"])
    assert.match(entries(plan.replace("pending", status))[0].description, new RegExp(status));
});
test("malformed plans do not echo raw data or expand aliases", () => {
  for (const text of [
    "codeChanges: [sensitive",
    "codeChanges: true",
    "other: 1",
    plan.replace("pending", "unknown"),
    plan.replace("src/api.ts", "../sensitive"),
    plan.replace("src/api.ts", "C:/danger"),
    "a: &item {path: x}\ncodeChanges: [*item]",
    plan + "x".repeat(1048576),
  ])
    assert.throws(
      () => entries(text),
      (e) => e.message.includes("codeChanges") && !e.message.includes("sensitive"),
    );
});
test("look up only the selected app and environment, even when a proposed file is missing", async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "opscrew-preview-"));
  t.after(() => fs.rm(dir, { force: true, recursive: true }));
  const folder = path.join(dir, "opscrew/apps/web/environments/demo");
  await fs.mkdir(folder, { recursive: true });
  const file = path.join(folder, "plan.yaml");
  await fs.writeFile(file, plan);
  assert.equal((await read(dir, "web", "demo")).file, file);
  await assert.rejects(read(dir, "web", "prod"));
  await assert.rejects(read(dir, ".", "demo"));
  assert.equal(await fs.readFile(file, "utf8"), plan);
  await fs.link(file, path.join(dir, "linked"));
  await assert.rejects(read(dir, "web", "demo"));
});
