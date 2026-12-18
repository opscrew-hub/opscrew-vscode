"use strict";
// OpsCrew's local record of which phases ran (`.opscrew/**/state.json`).
// Read-only. It is history, never a live observation.
const fs = require("node:fs/promises");
const path = require("node:path");
const { scope, safe } = require("./project");

const MAX = 1024 * 1024;
// Every phase core records (`PHASES` in contracts); an unknown one means the
// file is not what we expect.
const known = [
  "scan",
  "analyze",
  "interview",
  "design",
  "adapt",
  "provision",
  "dns",
  "secure",
  "verify",
  "retarget",
  "cloudflare-move",
  "portainer",
];
const shown = [
  ["adapt", "Prepare app"],
  ["provision", "Provision"],
  ["dns", "DNS"],
  ["secure", "Secure"],
  ["verify", "Verify"],
];

function statePath(app, env) {
  scope(app, env);
  const base = app === "." ? ".opscrew" : ".opscrew/apps/" + app;
  return (env === "prod" ? base : base + "/environments/" + env) + "/state.json";
}

function clean(value) {
  if (value === undefined) return "";
  if (typeof value !== "string") throw Error();
  const text = value
    .replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, " ")
    .replace(/\[[0-9;]*m/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return text.length > 240 ? text.slice(0, 239) + "…" : text;
}

async function read(root, app, env) {
  const rel = statePath(app, env);
  const empty = { phases: [], invalid: false, failed: undefined };
  const invalid = { phases: [], invalid: true, failed: undefined };
  const file = await safe(root, rel);
  if (!file) {
    // Present but refused (a link, or not a plain file) is damaged, not missing.
    const exists = await fs.lstat(path.join(root, ...rel.split("/"))).then(
      () => true,
      () => false,
    );
    return exists ? invalid : empty;
  }
  try {
    const handle = await fs.open(file, "r");
    let raw;
    try {
      const stat = await handle.stat();
      if (stat.size > MAX) throw Error();
      raw = JSON.parse((await handle.readFile("utf8")).replace(/^\uFEFF/, ""));
    } finally {
      await handle.close();
    }
    if (raw?.schemaVersion !== 1 || !raw.phases || typeof raw.phases !== "object") throw Error();
    for (const [id, record] of Object.entries(raw.phases)) {
      if (!known.includes(id)) throw Error();
      if (!["ok", "failed", "skipped"].includes(record?.status)) throw Error();
      if (typeof record.at !== "string" || Number.isNaN(Date.parse(record.at))) throw Error();
    }
    const phases = shown
      .filter(([id]) => raw.phases[id])
      .map(([id, title]) => ({
        id,
        title,
        status: raw.phases[id].status,
        at: new Date(raw.phases[id].at).toISOString(),
        summary: clean(raw.phases[id].summary),
      }));
    const failed = phases
      .filter((p) => p.status === "failed")
      .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))[0]?.id;
    return { phases, invalid: false, failed };
  } catch {
    return invalid;
  }
}

module.exports = { statePath, read };
