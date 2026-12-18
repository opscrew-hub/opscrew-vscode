"use strict";
const { parseDocument, isSeq, isMap, isScalar } = require("yaml");
const { safe, paths } = require("./project");
const fs = require("node:fs/promises");
const MAX = 1024 * 1024;
const bad = "Cannot review planned changes. Open the saved plan and check its codeChanges entries.";
const statuses = new Set(["applied", "pending", "skipped"]);

function entries(text) {
  try {
    if (Buffer.byteLength(text) > MAX) throw Error();
    // Use scalar nodes and source ranges directly. Never expand aliases or
    // interpret a planned path as a filesystem, command or editor target.
    const doc = parseDocument(text, { logLevel: "silent", strict: true });
    if (doc.errors.length || doc.warnings.length || !isMap(doc.contents)) throw Error();
    const list = doc.get("codeChanges", true);
    if (!isSeq(list) || list.items.length > 500) throw Error();
    return list.items.map((node) => {
      if (!isMap(node)) throw Error();
      function field(key, limit) {
        const scalar = node.get(key, true);
        if (!isScalar(scalar) || typeof scalar.value !== "string") throw Error();
        const value = scalar.value.trim();
        if (
          !value ||
          value.length > limit ||
          /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(value)
        )
          throw Error();
        return value.replace(/\s+/g, " ").replaceAll("$(", "$ (");
      }
      const label = field("path", 512),
        kind = field("kind", 64),
        status = field("status", 16);
      if (
        !statuses.has(status) ||
        label.split("/").some((x) => !x || x === "." || x === ".." || /[\\:]/.test(x))
      )
        throw Error();
      const reason = field("reason", 8192);
      return {
        label,
        description: status + " · " + kind,
        detail: reason.length > 240 ? reason.slice(0, 239) + "…" : reason,
        start: node.range[0],
        end: node.range[1],
      };
    });
  } catch {
    throw Error(bad);
  }
}
async function read(root, app, env) {
  const file = await safe(root, paths(app, env).design);
  if (!file) throw Error("The plan is unavailable. Refresh the project.");
  const handle = await fs.open(file, "r");
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || stat.nlink !== 1 || stat.size > MAX)
      throw Error("Use Open plan for large or unavailable files.");
    const text = (await handle.readFile("utf8")).replace(/^\uFEFF/, "");
    return { file, text, items: entries(text) };
  } finally {
    await handle.close();
  }
}
module.exports = { read, entries };
