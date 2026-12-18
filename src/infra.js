"use strict";
// Saved infrastructure plans written by `opscrew provision --plan-only`.
// Read-only. Only validated summary fields are copied; the embedded plan JSON,
// engine paths and anything else in the file are dropped.
const fs = require("node:fs/promises");
const { scope, safe, paths } = require("./project");

const MAX = 32 * 1024 * 1024,
  LIMIT = 20,
  CHANGES = 500;
const kinds = [
  ["-removal", "Removal"],
  ["-rotation", "Key rotation"],
  ["-move", "Move"],
  ["-storage", "Storage bucket"],
  ["-backups", "Backup bucket"],
  [".aws", "AWS"],
  [".azure", "Azure"],
  [".gcp", "Google Cloud"],
  ["", "Infrastructure"],
];
const name = /^(\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z)(-removal|-rotation|-move|-storage|-backups|\.aws|\.azure|\.gcp)?\.tfplan\.json$/;
const actions = new Set(["create", "update", "delete", "replace"]);
const severities = ["critical", "high", "medium", "low", "info"];

function plansDir(app, env) {
  scope(app, env);
  const base = app === "." ? ".opscrew" : ".opscrew/apps/" + app;
  return (env === "prod" ? base : base + "/environments/" + env) + "/plans";
}

function text(value, limit) {
  if (typeof value !== "string") throw Error();
  const clean = value
    .replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replaceAll("$(", "$ (");
  if (!clean) throw Error();
  return clean.length > limit ? clean.slice(0, limit - 1) + "…" : clean;
}
function time(value) {
  if (typeof value !== "string" || Number.isNaN(Date.parse(value))) throw Error();
  return new Date(value).toISOString();
}
const count = (n) => {
  if (!Number.isInteger(n) || n < 0) throw Error();
  return n;
};

// Throws on anything that does not look like an OpsCrew sidecar.
function summary(raw, kind) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw Error();
  if (typeof raw.planHash !== "string" || !/^[a-f0-9]{64}$/i.test(raw.planHash)) throw Error();
  if (typeof raw.hasDestroy !== "boolean") throw Error();
  if (!Array.isArray(raw.changes) || !Array.isArray(raw.policy)) throw Error();
  const counts = raw.counts || {};
  const changes = [];
  for (const change of raw.changes) {
    const action = change?.action;
    if (!["create", "update", "delete", "replace", "read", "no-op"].includes(action)) throw Error();
    if (!actions.has(action)) continue;
    if (changes.length < CHANGES)
      changes.push({ address: text(change.address, 300), type: text(change.type, 120), action });
  }
  const failed = [];
  let passed = 0;
  for (const rule of raw.policy) {
    if (typeof rule?.passed !== "boolean" || !severities.includes(rule.severity)) throw Error();
    if (rule.passed) passed++;
    else
      failed.push({
        title: text(rule.title, 200),
        severity: rule.severity,
        message: text(rule.message, 600),
      });
  }
  failed.sort((a, b) => severities.indexOf(a.severity) - severities.indexOf(b.severity));
  return {
    kind,
    hash: raw.planHash.toLowerCase(),
    created: time(raw.createdAt),
    applied: raw.appliedAt === undefined ? undefined : time(raw.appliedAt),
    counts: {
      create: count(counts.create),
      update: count(counts.update),
      delete: count(counts.delete),
      replace: count(counts.replace),
    },
    destroy: raw.hasDestroy,
    changes,
    more: Math.max(0, raw.changes.filter((c) => actions.has(c.action)).length - changes.length),
    failed,
    passed,
  };
}

function status(plan, changedAt) {
  if (plan.applied) return "applied";
  if (plan.superseded) return "superseded";
  if (changedAt && changedAt.getTime() > Date.parse(plan.created)) return "outdated";
  return "ready";
}

async function read(root, app, env) {
  const rel = plansDir(app, env);
  const dir = await safe(root, rel, "dir");
  if (!dir) return { plans: [], invalid: 0 };
  const names = (await fs.readdir(dir))
    .filter((n) => name.test(n))
    .sort()
    .reverse()
    .slice(0, LIMIT);
  const design = await safe(root, paths(app, env).design);
  const changedAt = design ? (await fs.stat(design)).mtime : undefined;
  const plans = [];
  const seen = new Set();
  let invalid = 0;
  for (const file of names) {
    const suffix = name.exec(file)[2] || "";
    const kind = kinds.find(([s]) => s === suffix)[1];
    try {
      const full = await safe(root, rel + "/" + file);
      if (!full) throw Error();
      const handle = await fs.open(full, "r");
      let raw;
      try {
        const stat = await handle.stat();
        if (!stat.isFile() || stat.size > MAX) throw Error();
        raw = JSON.parse(await handle.readFile("utf8"));
      } finally {
        await handle.close();
      }
      const plan = summary(raw, kind);
      plan.superseded = seen.has(kind);
      seen.add(kind);
      plan.status = status(plan, changedAt);
      delete plan.superseded;
      plans.push(plan);
    } catch {
      invalid++;
    }
  }
  return { plans, invalid };
}

module.exports = { plansDir, read, status, summary };
