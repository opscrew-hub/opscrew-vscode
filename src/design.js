"use strict";
const fs = require("node:fs/promises"),
  path = require("node:path");
const { createHash } = require("node:crypto");
const { parseDocument } = require("yaml");
const { paths, safe } = require("./project");
const { isCloudProvider } = require("./interview");

const fallback =
  "Use Design in terminal for this setup. The sidebar supports standard cloud servers with saved requirements.";
const invalid =
  "OpsCrew could not provide comparable cloud options. Check your requirements or use Design in terminal.";
async function snapshot(root, app, env, anyTarget = false) {
  const base = paths(app, "prod"),
    specific = paths(app, env);
  async function read(rel, optional = false) {
    const file = await safe(root, rel);
    if (!file) {
      if (optional) {
        try {
          await fs.lstat(path.join(root, rel));
        } catch (err) {
          if (err.code === "ENOENT") return null;
        }
      }
      throw Error(fallback);
    }
    if ((await fs.stat(file)).size > 8388608) throw Error(fallback);
    return fs.readFile(file, "utf8");
  }
  function mapping(text) {
    try {
      const doc = parseDocument(text);
      if (doc.errors.length || doc.warnings.length) throw Error();
      const value = doc.toJS({ maxAliasCount: 0 });
      if (typeof value !== "object" || !value || Array.isArray(value)) throw Error();
      return value;
    } catch {
      throw Error(fallback);
    }
  }
  const hash = (text) => (text === null ? null : createHash("sha256").update(text).digest("hex"));
  const shared = await read(base.interview),
    local = env === "prod" ? null : await read(specific.interview, true);
  const answers = { ...mapping(shared), ...(local === null ? {} : mapping(local)) };
  if (!anyTarget && !isCloudProvider(answers.provider)) throw Error(fallback);
  if (typeof answers.provider !== "string") throw Error(fallback);
  return {
    provider: answers.provider,
    root: await fs.realpath(root),
    shared: hash(shared),
    local: hash(local),
    analysis: hash(await read(base.analyze)),
    plan: hash(await read(specific.design, true)),
    declared: hash(
      await read(path.posix.join(path.posix.dirname(base.analyze), "declared.yaml"), true),
    ),
  };
}
// The saved target, read like the snapshot: the cloud comparison or OpsCrew's one option.
async function provider(root, app, env) {
  return (await snapshot(root, app, env, true)).provider;
}
function money(v) {
  if (!Number.isFinite(v?.amount) || v.amount < 0 || !["EUR", "USD"].includes(v.currency))
    return "Price unavailable";
  const value = v.amount === 0 ? "0.00" : v.amount < 0.01 ? String(v.amount) : v.amount.toFixed(2);
  return value + " " + v.currency;
}
function text(s) {
  if (
    typeof s !== "string" ||
    !s.trim() ||
    s.length > 2000 ||
    /[\u0000-\u001f\u007f]|https?:\/\/|[A-Za-z]:\\|(?:\d{1,3}\.){3}\d{1,3}\b|@|(?:bearer\s|password\s*[:=]|token\s*[:=]|secret\s*[:=])/i.test(
      s,
    )
  )
    return "";
  return s.trim();
}
function label(s) {
  return typeof s === "string" && /^[a-z0-9][a-z0-9._-]{0,119}$/i.test(s) ? s : "";
}
function metric(n, suffix) {
  return Number.isFinite(n) && n > 0 ? n + " " + suffix : "";
}
function present(raw, provider) {
  if (
    !isCloudProvider(provider) ||
    !Array.isArray(raw?.options) ||
    !raw.options.length ||
    raw.options.length > 12
  )
    throw Error(invalid);
  const seen = new Set();
  const options = raw.options.map((o) => {
    if (!label(o?.id) || seen.has(o.id) || o.target?.provider !== provider) throw Error(invalid);
    seen.add(o.id);
    const t = o.target,
      c = o.cost,
      monthly = money(c?.monthly);
    const known = monthly !== "Price unavailable";
    const source = c?.source || raw.priceSource;
    const date = typeof c?.asOf === "string" ? c.asOf.match(/^\d{4}-\d{2}-\d{2}/)?.[0] : "";
    const pricing =
      source === "static"
        ? "Published estimate"
        : source === "live"
          ? "Live estimate"
          : source === "sample"
            ? "Illustration"
            : "Source unavailable";
    const fit =
      known && typeof o.fitsBudget === "boolean"
        ? o.fitsBudget
          ? "Within budget"
          : "Over budget"
        : "Budget fit unknown";
    return {
      id: o.id,
      title: text(o.title) || o.id,
      location: label(t.location) || "Location unavailable",
      machine: label(t.serverType),
      summary: text(o.summary),
      recommended: raw.recommendedId ? raw.recommendedId === o.id : o.recommended === true,
      resources: [
        metric(t.vcpus, "vCPU"),
        metric(t.memoryGb, "GB RAM"),
        metric(t.diskGb, "GB disk"),
      ]
        .filter(Boolean)
        .join(" · "),
      backups:
        o.backups === true
          ? "Backups included"
          : o.backups === false
            ? "Backups off"
            : "Backup status unknown",
      monthly,
      fit,
      selectable: known,
      pricing: pricing + (date ? " · " + date : ""),
      tax:
        typeof c?.pricesIncludeVat !== "boolean"
          ? "VAT unspecified"
          : c.pricesIncludeVat
            ? "Includes VAT"
            : "Excludes VAT",
      lines: Array.isArray(c?.breakdown)
        ? c.breakdown.map((row) => ({
            item: text(row?.item) || "Cost item",
            monthly: money(row?.monthly),
          }))
        : [],
      tradeoffs: Array.isArray(o.tradeoffs) ? o.tradeoffs.map(text).filter(Boolean) : [],
      external: Array.isArray(o.externalServices)
        ? o.externalServices.map((x) => label(typeof x === "string" ? x : x?.kind)).filter(Boolean)
        : [],
    };
  });
  return {
    provider,
    options,
    budget: money(raw.budget),
    warnings: Array.isArray(raw.warnings) ? raw.warnings.map(text).filter(Boolean) : [],
  };
}

function sampleOption(id, title, amount, ram, recommended) {
  const monthly = { amount, currency: "EUR" };
  return {
    id,
    title,
    target: {
      provider: "hetzner",
      serverType: id,
      location: "nbg1",
      vcpus: ram / 2,
      memoryGb: ram,
      diskGb: ram * 10,
    },
    cost: {
      monthly,
      pricesIncludeVat: false,
      source: "sample",
      breakdown: [{ item: "Sample server", monthly }],
    },
    backups: false,
    recommended,
    fitsBudget: amount <= 10,
    tradeoffs: [
      recommended
        ? "Lower cost, less room for traffic spikes."
        : "More memory for peak traffic at a higher monthly cost.",
    ],
  };
}
const sample = {
  budget: { amount: 10, currency: "EUR" },
  options: [
    sampleOption("small", "Small server", 6, 4, true),
    sampleOption("medium", "Medium server", 12, 8, false),
  ],
  warnings: ["Illustrative prices and resources. This sample never creates a plan file."],
};
module.exports = { present, provider, snapshot, sample };
