"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const path = require("node:path");
const os = require("node:os");
const infra = require("../src/infra");

const hash = (c) => c.repeat(64);
function sidecar(extra = {}) {
  return {
    planHash: hash("a"),
    planFile: "/private/home/.opscrew/plans/x.tfplan",
    dir: "/private/infra",
    engine: { name: "tofu", version: "1.9.0", binary: "/private/bin/tofu" },
    createdAt: "2026-12-18T10:00:00.000Z",
    changes: [
      { address: "hcloud_server.app", type: "hcloud_server", name: "app", provider: "hcloud", action: "create" },
      { address: "hcloud_firewall.app", type: "hcloud_firewall", name: "app", provider: "hcloud", action: "replace" },
      { address: "data.x", type: "x", name: "x", provider: "x", action: "read" },
    ],
    counts: { create: 1, update: 0, delete: 0, replace: 1 },
    hasDestroy: true,
    policy: [
      { policyId: "ssh", title: "SSH closed", severity: "high", passed: false, message: "Port 22 is open." },
      { policyId: "tls", title: "TLS", severity: "medium", passed: true, message: "ok" },
    ],
    planJson: { variables: { token: { value: "(sensitive value)" } }, secretish: "never-forward" },
    ...extra,
  };
}
async function project(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "opscrew-infra-"));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const put = async (rel, value) => {
    const file = path.join(root, ...rel.split("/"));
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, typeof value === "string" ? value : JSON.stringify(value));
    return file;
  };
  return { root, put };
}

test("plans folders follow OpsCrew's state layout", () => {
  assert.equal(infra.plansDir(".", "prod"), ".opscrew/plans");
  assert.equal(infra.plansDir(".", "staging"), ".opscrew/environments/staging/plans");
  assert.equal(infra.plansDir("web", "prod"), ".opscrew/apps/web/plans");
  assert.equal(infra.plansDir("web", "uat"), ".opscrew/apps/web/environments/uat/plans");
  assert.throws(() => infra.plansDir("../x", "prod"));
});

test("only summary fields survive and the newest plan comes first", async (t) => {
  const { root, put } = await project(t);
  await put(".opscrew/plans/2026-12-17T09-00-00-000Z.tfplan.json", sidecar({ planHash: hash("b"), createdAt: "2026-12-17T09:00:00.000Z" }));
  await put(".opscrew/plans/2026-12-18T10-00-00-000Z.tfplan.json", sidecar());
  await put(".opscrew/plans/2026-12-18T11-00-00-000Z-storage.tfplan.json", sidecar({ planHash: hash("c"), createdAt: "2026-12-18T11:00:00.000Z" }));
  await put(".opscrew/plans/notes.json", "{}");
  const result = await infra.read(root, ".", "prod");
  assert.equal(result.invalid, 0);
  assert.deepEqual(
    result.plans.map((p) => [p.kind, p.status]),
    [
      ["Storage bucket", "ready"],
      ["Infrastructure", "ready"],
      ["Infrastructure", "superseded"],
    ],
  );
  const plan = result.plans[1];
  assert.equal(plan.hash, hash("a"));
  assert.deepEqual(plan.counts, { create: 1, update: 0, delete: 0, replace: 1 });
  assert.equal(plan.destroy, true);
  assert.deepEqual(
    plan.changes.map((c) => c.action),
    ["create", "replace"],
  );
  assert.deepEqual(plan.failed, [{ title: "SSH closed", severity: "high", message: "Port 22 is open." }]);
  assert.equal(plan.passed, 1);
  const text = JSON.stringify(result);
  for (const leak of ["private", "never-forward", "sensitive", "tofu"]) assert.ok(!text.includes(leak), leak);
});

test("applied and outdated plans are labelled, damaged files only counted", async (t) => {
  const { root, put } = await project(t);
  await put(".opscrew/apps/web/environments/uat/plans/2026-12-18T10-00-00-000Z.tfplan.json", sidecar({ appliedAt: "2026-12-18T10:05:00.000Z" }));
  await put(".opscrew/apps/web/environments/uat/plans/2026-12-18T10-00-00-000Z-removal.tfplan.json", sidecar({ planHash: "short" }));
  await put(".opscrew/apps/web/environments/uat/plans/2026-12-18T10-00-00-000Z-move.tfplan.json", "{not json");
  await put(".opscrew/apps/web/environments/uat/plans/2026-12-18T10-00-00-000Z-rotation.tfplan.json", sidecar({ changes: [{ address: "a", type: "t", action: "explode" }] }));
  const result = await infra.read(root, "web", "uat");
  assert.equal(result.invalid, 3);
  assert.equal(result.plans.length, 1);
  assert.equal(result.plans[0].status, "applied");
  const later = new Date("2026-12-18T12:00:00.000Z");
  assert.equal(infra.status(sidecarSummary(), later), "outdated");
  assert.equal(infra.status(sidecarSummary(), new Date("2026-12-18T09:00:00.000Z")), "ready");
  assert.deepEqual(await infra.read(root, ".", "prod"), { plans: [], invalid: 0 });
});
function sidecarSummary() {
  return { created: "2026-12-18T10:00:00.000Z", applied: undefined, superseded: false };
}

test("links and oversized folders are refused", async (t) => {
  const { root, put } = await project(t);
  const outside = await project(t);
  await outside.put("plans/2026-12-18T10-00-00-000Z.tfplan.json", sidecar());
  await fs.mkdir(path.join(root, ".opscrew"), { recursive: true });
  await fs.symlink(
    path.join(outside.root, "plans"),
    path.join(root, ".opscrew", "plans"),
    process.platform === "win32" ? "junction" : "dir",
  );
  assert.deepEqual(await infra.read(root, ".", "prod"), { plans: [], invalid: 0 });
  for (let i = 0; i < 25; i++)
    await put(`.opscrew/environments/qa/plans/2026-12-18T10-00-${String(i).padStart(2, "0")}-000Z.tfplan.json`, sidecar());
  const many = await infra.read(root, ".", "qa");
  assert.equal(many.plans.length, 20);
  assert.equal(many.plans.filter((p) => p.status === "ready").length, 1);
});
