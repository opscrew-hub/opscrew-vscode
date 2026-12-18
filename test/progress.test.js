"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const path = require("node:path");
const os = require("node:os");
const progress = require("../src/progress");

async function project(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "opscrew-progress-"));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const put = async (rel, value) => {
    const file = path.join(root, ...rel.split("/"));
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, typeof value === "string" ? value : JSON.stringify(value));
  };
  return { root, put };
}

test("state files follow OpsCrew's layout", () => {
  assert.equal(progress.statePath(".", "prod"), ".opscrew/state.json");
  assert.equal(progress.statePath("web", "uat"), ".opscrew/apps/web/environments/uat/state.json");
  assert.throws(() => progress.statePath(".", "../x"));
});

test("only deployment phases are shown, in order, with cleaned summaries", async (t) => {
  const { root, put } = await project(t);
  await put(".opscrew/environments/staging/state.json", {
    schemaVersion: 1,
    updatedAt: "2026-12-18T10:00:00.000Z",
    phases: {
      verify: { status: "failed", at: "2026-12-18T10:00:00.000Z", summary: "health\u001b[31m check\nfailed " + "x".repeat(400) },
      scan: { status: "ok", at: "2026-12-18T08:00:00.000Z" },
      provision: { status: "ok", at: "2026-12-18T09:00:00.000Z", summary: "created 3 resources" },
      adapt: { status: "skipped", at: "2026-12-18T08:30:00.000Z" },
    },
  });
  const result = await progress.read(root, ".", "staging");
  assert.equal(result.invalid, false);
  assert.deepEqual(
    result.phases.map((p) => [p.id, p.status]),
    [
      ["adapt", "skipped"],
      ["provision", "ok"],
      ["verify", "failed"],
    ],
  );
  const verify = result.phases[2];
  assert.equal(verify.title, "Verify");
  assert.doesNotMatch(verify.summary, /[\u0000-\u001f]/);
  assert.ok(verify.summary.length <= 240);
  assert.equal(result.failed, "verify");
});

test("missing, damaged and linked state files never show partial data", async (t) => {
  const { root, put } = await project(t);
  assert.deepEqual(await progress.read(root, ".", "prod"), { phases: [], invalid: false, failed: undefined });
  for (const bad of [
    "{",
    { schemaVersion: 2, phases: {} },
    { schemaVersion: 1, phases: { provision: { status: "maybe", at: "2026-12-18T09:00:00.000Z" } } },
    { schemaVersion: 1, phases: { provision: { status: "ok", at: "yesterday" } } },
    { schemaVersion: 1, phases: { deploy: { status: "ok", at: "2026-12-18T09:00:00.000Z" } } },
  ]) {
    await put(".opscrew/state.json", bad);
    assert.deepEqual(await progress.read(root, ".", "prod"), { phases: [], invalid: true, failed: undefined });
  }
  await fs.rm(path.join(root, ".opscrew", "state.json"));
  await put("elsewhere.json", { schemaVersion: 1, phases: {} });
  await fs.link(path.join(root, "elsewhere.json"), path.join(root, ".opscrew", "state.json"));
  assert.equal((await progress.read(root, ".", "prod")).invalid, true);
});
