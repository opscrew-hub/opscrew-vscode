"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { combine, code, compare, prepareBranch } = require("../src/diffs");

function git({ name = "opscrew/prepare-deploy", head = "h".repeat(40), bases = {}, committed = {}, local = {} } = {}) {
  const calls = [];
  return {
    calls,
    head: { name, commit: head },
    async mergeBase(ref) {
      calls.push("mergeBase " + ref);
      if (!(ref in bases)) throw Error("unknown ref");
      return bases[ref];
    },
    async committed(base) {
      calls.push("committed " + base);
      return new Map(Object.entries(committed));
    },
    async local() {
      return new Map(Object.entries(local));
    },
  };
}
const items = [{ label: "Dockerfile" }, { label: "src/api.ts" }, { label: ".env.example" }];

test("changes combine from base to HEAD to working tree", () => {
  assert.equal(combine(undefined, "M"), "M");
  assert.equal(combine("A", undefined), "A");
  assert.equal(combine("A", "M"), "A");
  assert.equal(combine("A", "D"), undefined);
  assert.equal(combine("M", "D"), "D");
  assert.equal(combine("D", "A"), "M");
  assert.equal(code(1), "A");
  assert.equal(code(7), "A");
  assert.equal(code(6), "D");
  assert.equal(code(5), "M");
  assert.equal(code(16), "M");
});

test("a prepared branch compares with the merge base of the default branch", async () => {
  const fake = git({
    bases: { "origin/HEAD": "b".repeat(40) },
    committed: { Dockerfile: "A", "src/api.ts": "M" },
    local: { "src/api.ts": "M", "notes.txt": "A" },
  });
  const result = await compare(fake, items);
  assert.equal(result.base.commit, "b".repeat(40));
  assert.equal(result.base.label, "default branch (bbbbbbb)");
  assert.deepEqual(
    result.items.map((i) => i.change),
    ["A", "M", undefined],
  );
  assert.deepEqual(fake.calls, ["mergeBase origin/HEAD", "committed " + "b".repeat(40)]);
});

test("without origin the base falls back to main, then to HEAD", async () => {
  const main = await compare(git({ bases: { main: "c".repeat(40) } }), items);
  assert.equal(main.base.commit, "c".repeat(40));
  const none = await compare(git({ local: { Dockerfile: "A" } }), items);
  assert.equal(none.base.ref, "HEAD");
  assert.equal(none.base.label, "the last commit");
  assert.equal(none.items[0].change, "A");
});

test("on the default branch only uncommitted preparation counts", async () => {
  const head = "d".repeat(40);
  const fake = git({ head, bases: { "origin/HEAD": head }, committed: { Dockerfile: "A" }, local: { "src/api.ts": "M" } });
  const result = await compare(fake, items);
  assert.equal(result.base.ref, "HEAD");
  assert.deepEqual(
    result.items.map((i) => i.change),
    [undefined, "M", undefined],
  );
  assert.ok(!fake.calls.some((c) => c.startsWith("committed")));
});

test("a missing repository or failing Git falls back to the plan entry", async () => {
  const missing = await compare(undefined, items);
  assert.equal(missing.base, undefined);
  assert.match(missing.reason, /Git/);
  assert.ok(missing.items.every((i) => i.change === undefined));
  const broken = git();
  broken.local = async () => {
    throw Error("/private/path");
  };
  const failed = await compare(broken, items);
  assert.equal(failed.base, undefined);
  assert.doesNotMatch(failed.reason, /private/);
});

test("prepare branches follow OpsCrew's names for each app", () => {
  for (const name of ["opscrew/prepare-deploy", "opscrew/prepare-deploy-2", "opscrew/prepare-deploy-100"])
    assert.ok(prepareBranch(name, "."), name);
  for (const name of [
    "opscrew/prepare-deploy-1",
    "opscrew/prepare-deploy-101",
    "opscrew/prepare-deploy-web",
    "opscrew/prepare-deploy-02",
    "main",
    undefined,
  ])
    assert.ok(!prepareBranch(name, "."), String(name));
  assert.ok(prepareBranch("opscrew/prepare-deploy-web", "web"));
  assert.ok(prepareBranch("opscrew/prepare-deploy-web_3", "web"));
  assert.ok(!prepareBranch("opscrew/prepare-deploy-web-3", "web"));
  assert.ok(!prepareBranch("opscrew/prepare-deploy", "web"));
});
