"use strict";
const fs = require("node:fs/promises");
const path = require("node:path");
const { spawn } = require("node:child_process");
const { childEnv } = require("./engine");
const { paths, safe, argumentsFor } = require("./project");

function summary(kind, body, code) {
  if (kind === "analyze") {
    const { facts, risks } = JSON.parse(body);
    if (![facts?.languages, facts?.frameworks, facts?.services, risks].every(Array.isArray))
      throw Error("Unknown analysis");
    const count = (n, what) => n + " " + what + (n === 1 ? "" : "s");
    return {
      status: "complete",
      title: "Analysis complete",
      detail: [
        count(facts.languages.length, "language"),
        count(facts.frameworks.length, "framework"),
        count(facts.services.length, "service"),
        count(risks.length, "risk"),
      ].join(" · "),
    };
  }
  const rows = [...body.matchAll(/^\| (Critical|High|Medium|Low|Info) \| (\d{1,9}) \|\s*$/gm)];
  if (rows.length !== 5 || new Set(rows.map((r) => r[1])).size !== 5) throw Error("Unknown scan");
  const totals = rows.map((r) => r[1] + " " + r[2]).join(" · ");
  const scanners = body.split(/^## Scanners\s*$/m)[1]?.split(/^## /m)[0] || "";
  const skipped = [],
    failed = [];
  let ran = 0;
  for (const [, name, status] of scanners.matchAll(/^\| ([\w-]+) \| ([\w-]+) \|/gm)) {
    if (name === "Scanner") continue;
    if (status === "ran") ran++;
    else {
      const known =
        /^(?:opscrew-(secrets|config|firebase|supabase)|osv|gitleaks|osv-scanner|trivy|conftest)$/.test(
          name,
        );
      (status === "skipped" ? skipped : failed).push(known ? name : "other scanner");
    }
  }
  const coverage = [
    ran + " scanners ran",
    skipped.length ? "Skipped · " + skipped.join(", ") : "",
    failed.length ? "Incomplete · " + failed.join(", ") : "",
  ]
    .filter(Boolean)
    .join(". ");
  const hasFindings = rows.some((r) => Number(r[2]) > 0);
  if (code === 1 && !hasFindings) throw Error("Ambiguous exit");
  return {
    status: hasFindings
      ? "findings"
      : !ran || failed.length || skipped.length
        ? "partial"
        : "complete",
    title:
      code === 1
        ? "Scan stopped on findings"
        : hasFindings
          ? "Scan found issues"
          : !ran
            ? "Check scan coverage"
            : "No findings in completed checks",
    detail: totals + ". " + coverage,
  };
}
async function stamp(root, rel) {
  const file = await safe(root, rel);
  if (!file) {
    let allowMissing = false;
    try {
      await fs.lstat(path.join(root, rel));
    } catch (err) {
      allowMissing = err.code === "ENOENT";
    }
    if (!allowMissing) throw Error("Check the report path before running.");
    let dir = root;
    for (const part of rel.split("/").slice(0, -1)) {
      dir = path.join(dir, part);
      try {
        const s = await fs.lstat(dir);
        if (s.isSymbolicLink() || !s.isDirectory()) throw Error("Unexpected report directory.");
      } catch (e) {
        if (e.code !== "ENOENT") throw e;
      }
    }
    return null;
  }
  const stat = await fs.stat(file, { bigint: true });
  return {
    file,
    version: [stat.ino, stat.size, stat.mtimeNs, stat.ctimeNs].join("/"),
    size: stat.size,
  };
}
function invoke(node, args, cwd) {
  return new Promise((resolve) => {
    const child = spawn(node, args, {
      cwd,
      env: childEnv(process.env),
      stdio: "ignore",
      windowsHide: true,
      timeout: 180000,
    });
    child.once("error", () => resolve(null));
    child.once("close", (code) => resolve(code));
  });
}
async function run({ root, file, app, node }, kind, current) {
  if (
    !["scan", "analyze"].includes(kind) ||
    !path.isAbsolute(file) ||
    path.basename(file) !== "opscrew.js" ||
    !path.isAbsolute(root)
  )
    throw Error("Unsupported check.");
  const rel = paths(app, "prod")[kind];
  const before = await stamp(root, rel);
  if (!current()) throw Error("Project changed.");
  const code = await invoke(node, [file, ...argumentsFor(kind, app, "prod")], root);
  if (code !== 0 && !(kind === "scan" && code === 1))
    return {
      status: "failed",
      title: "Check failed",
      detail:
        code === null
          ? "The process stopped or timed out. Inspect Files before retrying."
          : "Exit " +
            code +
            ". Any existing report may be outdated. Open the terminal for details.",
    };
  if (current())
    try {
      const after = await stamp(root, rel);
      if (after && before?.version !== after.version && after.size <= 8388608n)
        return summary(kind, await fs.readFile(after.file, "utf8"), code);
    } catch {
      /* Keep report contents and raw parser errors out of the webview. */
    }
  return {
    status: "unconfirmed",
    title: "Result unconfirmed",
    detail: "Could not verify a fresh report. Inspect Files before continuing.",
  };
}
module.exports = { summary, run };
