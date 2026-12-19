"use strict";
const fs = require("node:fs/promises");
const path = require("node:path");
const os = require("node:os");
const { createHash } = require("node:crypto");
const { spawn } = require("node:child_process");
const { paths, safe, argumentsFor } = require("./project");
const { childEnv } = require("./engine");
const { checkAnswer, applicable } = require("../media/fields");

const supported = new Set([
  "hetzner",
  "contabo",
  "digitalocean",
  "vultr",
  "linode",
  "scaleway",
  "upcloud",
  "ionos",
  "kamatera",
  "ovhcloud",
]);
// The kinds the sidebar's form shows. A question of another kind sends the user to the terminal.
const kinds = new Set(["single-select", "text", "confirm", "money"]);
// Fixed kinds for the questions the sidebar's own checks rely on.
const types = { budgetMonthly: "money", provider: "single-select", domain: "text", dnsProvider: "single-select" };
const required = ["expectedMonthlyUsers", "budgetMonthly", "provider", "region", "uptime"];
const unsupported =
  "Use the terminal interview for this app: OpsCrew asks a question the sidebar can't show yet.";
// Text answers checked as a domain; every other text answer is one line OpsCrew validates.
const domainIds = new Set(["domain", "hosting.hostname"]);
// The follow-ups for a hosting account: only the hostname for a panel, five answers over SFTP.
function hostingQuestions(reach) {
  const text = (id, prompt, help, extra = {}) => ({ id, kind: "text", prompt, help, required: true, ...extra });
  const out = [
    text(
      "hosting.hostname",
      "Which hostname should the app answer on?",
      reach === "panel"
        ? "A new subdomain of one of the account's domains, or a domain of yours the account doesn't serve yet."
        : "The hostname you point at the app's folder in your host's panel.",
    ),
  ];
  if (reach === "sftp")
    out.push(
      text("hosting.port", "Which port does the host take SFTP on?", "Usually 22.", { default: "22" }),
      text("hosting.folder", "Where should OpsCrew deploy?", "A folder outside the web root.", { default: "opscrew" }),
      text("hosting.phpPath", "What is that folder's full path as PHP sees it?", "For example /home/user/opscrew."),
      text(
        "hosting.hostKey",
        "What is the SHA-256 fingerprint of the host's SSH key?",
        "Read it from your host's panel or support, as SHA256:…. Never copy one from anywhere else.",
      ),
    );
  return out.map((q) => ({ ...q, when: { provider: "hosting" } }));
}
function fields(raw, reach) {
  const extra = (list) => (list === undefined ? [] : list);
  if (
    !Array.isArray(raw?.questions) ||
    !Array.isArray(raw.componentQuestions) ||
    !Array.isArray(extra(raw.serverQuestions)) ||
    !Array.isArray(extra(raw.portainerQuestions)) ||
    typeof raw.prefilled !== "boolean"
  )
    throw Error(unsupported);
  const seen = new Set();
  const normalize = (q, when) => {
    if (
      !q ||
      typeof q.id !== "string" ||
      !/^[A-Za-z][A-Za-z0-9.-]{0,79}$/.test(q.id) ||
      !kinds.has(q.kind) ||
      (Object.hasOwn(types, q.id) && types[q.id] !== q.kind) ||
      seen.has(q.id) ||
      typeof q.prompt !== "string" ||
      !q.prompt ||
      typeof q.required !== "boolean"
    )
      throw Error(unsupported);
    seen.add(q.id);
    const field = { id: q.id, kind: q.kind, prompt: q.prompt, required: q.required };
    if (q.kind === "text") field.format = domainIds.has(q.id) ? "domain" : "line";
    if (when) field.when = when;
    if (typeof q.help === "string") field.help = q.help;
    if (q.kind === "single-select") {
      if (!Array.isArray(q.options)) throw Error(unsupported);
      field.options = q.options
        // localhost is for an environment beside prod, added from the Inventory tab.
        .filter(
          (o) =>
            (q.id !== "provider" || (o.value !== "localhost" && (o.value !== "hosting" || !!reach))) &&
            (q.id !== "dnsProvider" || o.value !== "none"),
        )
        .map(({ label, value, hint }) => {
          if (typeof label !== "string" || typeof value !== "string" || !value)
            throw Error(unsupported);
          if (
            q.id === "appDir" &&
            value !== "." &&
            value
              .split("/")
              .some((part) => !part || part === "." || part === ".." || /[\\:\x00-\x1f]/.test(part))
          )
            throw Error(unsupported);
          return { label, value, ...(typeof hint === "string" ? { hint } : {}) };
        });
      if (!field.options.length) throw Error(unsupported);
    }
    // A saved server or Portainer address stays out of the sidebar's page: leaving the answer
    // empty keeps it, as OpsCrew's own interview does.
    if ((q.id === "server.host" || q.id === "portainer.url") && q.default != null) {
      field.required = false;
      field.help = "Leave it empty to keep the saved address." + (field.help ? " " + field.help : "");
      return field;
    }
    // The CLI supplies a default DNS setting even without a domain.
    if (q.default != null && !(q.id === "dnsProvider" && q.default === "none")) {
      try {
        field.default = checkAnswer(field, q.default);
      } catch {
        throw Error(unsupported);
      }
    }
    return field;
  };
  const questions = [
    ...raw.questions.map((q) => normalize(q)),
    ...raw.componentQuestions.map((q) => normalize(q)),
    ...extra(raw.serverQuestions).map((q) => normalize(q, { provider: "own" })),
    ...extra(raw.portainerQuestions).map((q) => normalize(q, { provider: "portainer" })),
  ];
  if (required.some((id) => !seen.has(id)) || seen.has("domain") !== seen.has("dnsProvider"))
    throw Error(unsupported);
  const offersHosting = questions.find((q) => q.id === "provider")?.options.some((o) => o.value === "hosting");
  if (offersHosting) questions.push(...hostingQuestions(reach).map((q) => normalize(q, q.when)));
  return questions;
}
// The providers OpsCrew saves through the CLI's answers file; the others save through OpsCrew's
// MCP tool, which can ask to trust a Portainer's certificate in the sidebar.
const savesInTerminalFlow = (answers) => supported.has(answers.provider);
function validate(questions, input) {
  if (
    !input ||
    typeof input !== "object" ||
    Array.isArray(input) ||
    Object.keys(input).some((key) => !questions.some((q) => q.id === key))
  )
    throw Error("Review the answers again.");
  return Object.fromEntries(
    applicable(questions, input).map((q) => [q.id, checkAnswer(q, input[q.id])]),
  );
}

async function snapshot(root, app) {
  const { analyze, interview } = paths(app, "prod");
  const changed = "Project files changed or are unavailable. Refresh and reopen the interview.";
  async function hash(rel, optional = false) {
    const file = await safe(root, rel);
    if (!file) {
      if (optional) {
        try {
          await fs.lstat(path.join(root, rel));
        } catch (e) {
          if (e.code === "ENOENT") return null;
        }
      }
      throw Error(changed);
    }
    const stat = await fs.stat(file);
    if (stat.size > 8 * 1024 * 1024) throw Error(unsupported);
    return createHash("sha256")
      .update(await fs.readFile(file))
      .digest("hex");
  }
  return {
    root: await fs.realpath(root),
    analysis: await hash(analyze),
    requirements: await hash(interview, true),
  };
}

// OpsCrew owns validation and file format. Keep answers out of argv, logs and the project.
async function save({ file, node, root, app }, answers, current) {
  const args = argumentsFor("interview", app, "prod");
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "opscrew-answers-"));
  const input = path.join(dir, "answers.json");
  try {
    await fs.writeFile(input, JSON.stringify(answers), { mode: 0o600, flag: "wx" });
    if (!(await current()))
      throw Error("Project or answers changed. Cancel and reopen the interview.");
    return await new Promise((resolve) => {
      const child = spawn(node, [file, ...args, "--answers", input], {
        cwd: root,
        windowsHide: true,
        env: childEnv(process.env),
        stdio: "ignore",
      });
      let expired = false;
      const timer = setTimeout(() => {
        expired = true;
        child.kill();
      }, 60000);
      child.once("error", () => {
        clearTimeout(timer);
        resolve("unknown");
      });
      child.once("close", (code, signal) => {
        clearTimeout(timer);
        resolve(expired || signal || code == null ? "unknown" : code === 0 ? "success" : "failed");
      });
    });
  } finally {
    await fs.rm(input, { force: true });
    await fs.rmdir(dir);
  }
}
function choice(id, prompt, pairs, value, required = true) {
  return {
    id,
    prompt,
    kind: "single-select",
    options: pairs.map(([value, label]) => ({ value, label })),
    default: value,
    required,
  };
}
const sample = {
  prefilled: false,
  componentQuestions: [],
  questions: [
    choice(
      "expectedMonthlyUsers",
      "How many people will use the app each month?",
      [
        ["<1k", "Fewer than 1,000"],
        ["1k-10k", "1,000 to 10,000"],
        ["10k-100k", "10,000 to 100,000"],
        [">100k", "More than 100,000"],
      ],
      "<1k",
    ),
    {
      id: "budgetMonthly",
      kind: "money",
      prompt: "What is your monthly budget for hosting?",
      help: "Use a monthly limit for this sample app.",
      required: true,
    },
    choice(
      "provider",
      "Where should OpsCrew run your app?",
      [
        ["hetzner", "Hetzner Cloud"],
        ["contabo", "Contabo"],
        ["digitalocean", "DigitalOcean"],
      ],
      "hetzner",
    ),
    choice(
      "region",
      "Where are most of your users?",
      [
        ["eu-central", "Central Europe"],
        ["eu-north", "Northern Europe"],
        ["us-east", "US East"],
      ],
      "eu-central",
    ),
    choice(
      "uptime",
      "How much downtime is acceptable?",
      [
        ["best-effort", "Some downtime is fine"],
        ["standard", "Short outages are acceptable"],
        ["high", "It must stay up"],
      ],
      "standard",
    ),
    {
      id: "domain",
      kind: "text",
      prompt: "Which domain should the app use?",
      help: "Leave blank to decide later.",
      required: false,
    },
    choice(
      "dnsProvider",
      "Where is the domain’s DNS managed?",
      [
        ["cloudflare", "Cloudflare"],
        ["other", "Another provider"],
      ],
      "cloudflare",
      false,
    ),
    {
      id: "signImages",
      kind: "confirm",
      prompt: "Sign each container image?",
      default: false,
      required: false,
    },
    choice(
      "deployTags",
      "Tag each successful deployment?",
      [
        ["off", "No tags"],
        ["tag", "A Git tag"],
        ["tag-and-release", "A Git tag and release"],
      ],
      "off",
      false,
    ),
  ],
};
module.exports = {
  isCloudProvider: (value) => supported.has(value),
  cloudProviders: [...supported],
  fields,
  validate,
  snapshot,
  save,
  savesInTerminalFlow,
  sample,
};
