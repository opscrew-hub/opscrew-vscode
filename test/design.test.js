"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises"),
  path = require("node:path"),
  os = require("node:os");
const design = require("../src/design");
test("comparison carries costs, VAT, fit and trade-offs but excludes unrelated fields", () => {
  const raw = structuredClone(design.sample);
  raw.messages = [{ message: "private" }];
  raw.options[0].target.host = "private";
  raw.options[0].cost.secret = "private";
  const panel = design.present(raw, "hetzner");
  assert.equal(panel.options.length, 2);
  assert.equal(panel.options[0].recommended, true);
  assert.equal(panel.options[0].tax, "Excludes VAT");
  assert.equal(panel.options[0].lines[0].monthly, "6.00 EUR");
  assert.ok(panel.options[0].tradeoffs.length);
  assert.ok(!JSON.stringify(panel).includes("private"));
  assert.throws(() => design.present(raw, "contabo"));
  raw.options[1].id = raw.options[0].id;
  assert.throws(() => design.present(raw, "hetzner"));
});
test("unknown prices and budget states are never presented as free or in budget", () => {
  const raw = structuredClone(design.sample);
  delete raw.options[0].cost;
  delete raw.options[0].fitsBudget;
  const option = design.present(raw, "hetzner").options[0];
  assert.equal(option.monthly, "Price unavailable");
  assert.equal(option.fit, "Budget fit unknown");
  assert.equal(option.selectable, false);
  assert.throws(() => design.present({ ...raw, options: [] }, "hetzner"));
});
test("fingerprints include the environment override, base answers and current plan", async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "comparison-"));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const base = path.join(root, "opscrew"),
    env = path.join(base, "environments", "staging");
  await fs.mkdir(env, { recursive: true });
  await fs.writeFile(path.join(base, "architecture.json"), "{}");
  await fs.writeFile(path.join(base, "requirements.yaml"), "provider: hetzner");
  const first = await design.snapshot(root, ".", "staging");
  assert.equal(first.provider, "hetzner");
  assert.equal(first.plan, null);
  await fs.writeFile(path.join(env, "requirements.yaml"), "provider: contabo");
  const second = await design.snapshot(root, ".", "staging");
  assert.equal(second.provider, "contabo");
  await fs.writeFile(path.join(env, "plan.yaml"), "new");
  assert.notDeepEqual(second, await design.snapshot(root, ".", "staging"));
  for (const provider of ["own", "proxmox", "portainer", "hosting", "!bogus value"]) {
    await fs.writeFile(path.join(env, "requirements.yaml"), "provider: " + provider);
    await assert.rejects(design.snapshot(root, ".", "staging"));
  }
});
