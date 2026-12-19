"use strict";
const os = require("node:os");
const path = require("node:path");
const { spawn } = require("node:child_process");
const { childEnv } = require("./engine");
const { scope } = require("./project");

// Provider, Cloudflare, GitHub and Portainer variables only, never one that changes how Node, the
// shell, Git or OpsCrew itself run.
const credentialPrefixes = [
  "HCLOUD",
  "HETZNER",
  "DIGITALOCEAN",
  "CNTB",
  "CONTABO",
  "LINODE",
  "VULTR",
  "SCW",
  "UPCLOUD",
  "IONOS",
  "KAMATERA",
  "CLOUDCLI",
  "OVH",
  "NETCUP",
  "PROXMOX",
  "AWS",
  "AZURE",
  "ARM",
  "GOOGLE",
  "CLOUDSDK",
  "CLOUDFLARE",
  "GITHUB",
  "PORTAINER",
  "OPSCREW_CONTROLLER",
  // The add-on tokens OpsCrew reads: Grafana Cloud's access policy token and a Beszel hub's token.
  "OPSCREW_GRAFANA_CLOUD",
  "OPSCREW_BESZEL",
  // A hosting account: its panel's address, user and token, or an SFTP host, user and key file.
  "OPSCREW_HOSTING",
  "OPSCREW_SFTP",
];
const credentialPattern = new RegExp("^(" + credentialPrefixes.join("|") + ")_[A-Z0-9_]{1,60}$");
const knownCredentials = [
  ["HCLOUD_TOKEN", "Hetzner Cloud"],
  ["DIGITALOCEAN_TOKEN", "DigitalOcean"],
  ["LINODE_TOKEN", "Akamai (Linode)"],
  ["VULTR_API_KEY", "Vultr"],
  ["UPCLOUD_TOKEN", "UpCloud"],
  ["IONOS_TOKEN", "IONOS"],
  ["SCW_ACCESS_KEY", "Scaleway access key"],
  ["SCW_SECRET_KEY", "Scaleway secret key"],
  ["KAMATERA_API_CLIENT_ID", "Kamatera client ID"],
  ["KAMATERA_API_SECRET", "Kamatera secret"],
  ["OVH_CLIENT_ID", "OVHcloud client ID"],
  ["OVH_CLIENT_SECRET", "OVHcloud client secret"],
  ["NETCUP_SCP_REFRESH_TOKEN", "netcup"],
  ["PROXMOX_VE_API_TOKEN", "Proxmox VE"],
  ["AWS_ACCESS_KEY_ID", "AWS access key ID"],
  ["AWS_SECRET_ACCESS_KEY", "AWS secret access key"],
  ["AZURE_CLIENT_SECRET", "Azure client secret"],
  ["CLOUDFLARE_API_TOKEN", "Cloudflare"],
  ["GITHUB_TOKEN", "GitHub"],
  ["PORTAINER_API_KEY", "Portainer"],
  ["OPSCREW_GRAFANA_CLOUD_TOKEN", "Grafana Cloud add-on"],
  ["OPSCREW_BESZEL_TOKEN", "Beszel hub token"],
  ["OPSCREW_HOSTING_URL", "Hosting panel address (cPanel, Plesk, DirectAdmin)"],
  ["OPSCREW_HOSTING_USER", "Hosting panel user"],
  ["OPSCREW_HOSTING_TOKEN", "Hosting panel API token"],
  ["OPSCREW_SFTP_HOST", "SFTP host"],
  ["OPSCREW_SFTP_USER", "SFTP user"],
  ["OPSCREW_SFTP_KEY", "SFTP private key file path"],
].map(([name, label]) => ({ name, label }));
const validCredential = (name) => typeof name === "string" && credentialPattern.test(name);

const hash = (v) => typeof v === "string" && /^[0-9a-f]{64}$/i.test(v);
// opscrew_plan's data → opscrew_apply's hash arguments, as core maps them: planHash is the IaC
// plan, else the host or stack plan, else the local plan; host and stack hashes ride beside an
// IaC hash only. Returns undefined when there is nothing to apply or a value is not a hash.
function applyArguments(data) {
  if (!data || typeof data !== "object" || data.upToDate === true) return;
  const out = {};
  const second = data.hostPlanHash ?? data.stackPlanHash;
  const secondName = data.hostPlanHash !== undefined ? "hostPlanHash" : "stackPlanHash";
  const primary = data.planHash ?? second ?? data.localPlanHash;
  if (primary !== undefined) out.planHash = primary;
  if (data.planHash !== undefined && second !== undefined) out[secondName] = second;
  for (const name of [
    "cloudflarePlanHash",
    "storagePlanHash",
    "backupsPlanHash",
    "pagesPlanHash",
    "pagesVerificationPlanHash",
  ])
    if (data[name] !== undefined) out[name] = data[name];
  if (data.runnerHostPlanHashes !== undefined) {
    if (!Array.isArray(data.runnerHostPlanHashes) || data.runnerHostPlanHashes.length > 50) return;
    if (data.runnerHostPlanHashes.length) out.runnerHostPlanHashes = data.runnerHostPlanHashes;
  }
  const values = Object.values(out).flat();
  if (!values.length || !values.every(hash)) return;
  return out;
}

// eslint-disable-next-line no-control-regex
const control = /\x1b\[[0-9;?]*[ -/]*[@-~]|[\x00-\x08\x0b-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g;
function clean(text, max = 4000) {
  if (typeof text !== "string") return "";
  const value = text.replace(/\r\n?/g, "\n").replace(control, "").trim();
  return value.length > max ? value.slice(0, max - 1) + "…" : value;
}

// OpsCrew's approval form: exactly one field, a yes/no `approve` or a typed `confirmation` whose
// title names the phrase. Anything else is not an approval the sidebar can show.
function parseAsk(params) {
  if (!params || typeof params !== "object" || typeof params.message !== "string") return;
  if (params.mode !== undefined && params.mode !== "form") return;
  const props = params.requestedSchema?.properties;
  if (!props || typeof props !== "object") return;
  const keys = Object.keys(props);
  if (keys.length !== 1) return;
  const message = clean(params.message, 8000);
  if (keys[0] === "approve" && props.approve?.type === "boolean") return { message, phrase: null };
  // Portainer's certificate: trusting it is the user's answer, shown like an approval.
  if (keys[0] === "trust" && props.trust?.type === "boolean") return { message, phrase: null, field: "trust" };
  if (keys[0] === "confirmation" && props.confirmation?.type === "string") {
    const phrase = /^Type "(.{1,120})" to approve$/.exec(props.confirmation.title ?? "")?.[1];
    if (phrase !== undefined && clean(phrase, 120) === phrase) return { message, phrase };
  }
}

// What the sidebar may send each tool, as core's input schemas define it. A value that fails its
// check or a name not listed refuses the whole call: nothing is sent for the user by default.
const isBool = (v) => typeof v === "boolean";
// An app key or environment name as OpsCrew accepts them: lower-case letters, digits and -.
const isName = (v) => typeof v === "string" && /^[a-z0-9][a-z0-9-]{0,39}$/.test(v);
// A folder inside the repository, relative, with / separators and no . or .. segment.
const isFolder = (v) =>
  typeof v === "string" &&
  /^[A-Za-z0-9_][A-Za-z0-9._-]*(\/[A-Za-z0-9_][A-Za-z0-9._-]*){0,15}$/.test(v) &&
  v.length <= 200;
const addons = ["monitoring", "gitea", "headscale", "beszel", "grafana-cloud"];
const isAddon = (v) => addons.includes(v);
// A subdomain label or a full host name in the app's zone.
const isHost = (v) =>
  typeof v === "string" && v.length <= 253 && /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)*$/.test(v);
const isEmail = (v) => typeof v === "string" && v.length <= 254 && /^[^\s@]{1,64}@[a-z0-9.-]{1,189}\.[a-z]{2,24}$/i.test(v);
const isEmails = (v) => Array.isArray(v) && v.length >= 1 && v.length <= 20 && v.every(isEmail);
const isUrl = (v) => typeof v === "string" && /^https:\/\/[A-Za-z0-9.-]{1,253}(:[0-9]{1,5})?(\/[^\s]{0,300})?$/.test(v);
const isAccount = (v) => typeof v === "string" && /^[A-Za-z0-9._@-]{1,100}$/.test(v);
// Interview answers by answer id, as the sidebar's form gives them; OpsCrew validates each again.
const answerValue = (v) =>
  (typeof v === "string" && v.length <= 500 && !/[\x00-\x1f\x7f]/.test(v)) ||
  typeof v === "boolean" ||
  (typeof v === "number" && Number.isFinite(v)) ||
  (Array.isArray(v) && v.length <= 32 && v.every((s) => typeof s === "string" && s.length <= 200)) ||
  (!!v &&
    typeof v === "object" &&
    Object.keys(v).length === 2 &&
    Number.isFinite(v.amount) &&
    (v.currency === "EUR" || v.currency === "USD"));
const isAnswers = (v) =>
  !!v &&
  typeof v === "object" &&
  !Array.isArray(v) &&
  Object.keys(v).length >= 1 &&
  Object.keys(v).length <= 100 &&
  Object.entries(v).every(([id, value]) => /^[A-Za-z][A-Za-z0-9.-]{0,79}$/.test(id) && answerValue(value));
const isLocalPath = (v) =>
  typeof v === "string" && v.length <= 1024 && path.isAbsolute(v) && !/[\x00-\x1f\x7f]/.test(v);
const isParts = (v) =>
  Array.isArray(v) && v.length >= 1 && v.length <= 2 && new Set(v).size === v.length && v.every((p) => p === "ssh" || p === "firewall");
// Addresses or ranges that may reach SSH, such as 203.0.113.7 or 2001:db8::/32.
const isAddresses = (v) =>
  Array.isArray(v) && v.length >= 1 && v.length <= 20 && v.every((a) => typeof a === "string" && /^[0-9A-Fa-f.:]{2,45}(\/[0-9]{1,3})?$/.test(a));
const choiceRules = {
  engine: (v) => ["auto", "tofu", "terraform"].includes(v),
  passwordLogins: (v) => v === "off" || v === "keep",
  publicImage: isBool,
  replaceTokens: (v) =>
    Array.isArray(v) &&
    v.length >= 1 &&
    v.length <= 2 &&
    new Set(v).size === v.length &&
    v.every((t) => t === "repository" || t === "registry"),
  // A DNS TXT or file value: printable, no spaces.
  pagesVerification: (v) => typeof v === "string" && /^[\x21-\x7e]{1,256}$/.test(v),
  skipOtherAppsCheck: isBool,
};
const hashRules = Object.fromEntries(
  [
    "planHash",
    "hostPlanHash",
    "stackPlanHash",
    "cloudflarePlanHash",
    "storagePlanHash",
    "backupsPlanHash",
    "pagesPlanHash",
    "pagesVerificationPlanHash",
  ].map((n) => [n, hash]),
);
hashRules.runnerHostPlanHashes = (v) => Array.isArray(v) && v.length >= 1 && v.length <= 50 && v.every(hash);
const toolRules = {
  opscrew_plan: choiceRules,
  opscrew_apply: { ...choiceRules, ...hashRules },
  opscrew_status: {},
  opscrew_verify: {},
  opscrew_snapshots: {},
  opscrew_drift: {},
  opscrew_advise: {},
  opscrew_secure: { offline: isBool, deep: isBool },
  opscrew_logs: {
    service: (v) => typeof v === "string" && /^[A-Za-z0-9][A-Za-z0-9_.-]{0,62}$/.test(v),
    since: (v) => typeof v === "string" && /^[1-9][0-9]{0,3}[smhd]$/.test(v),
    tail: (v) => Number.isInteger(v) && v >= 1 && v <= 500,
    failed: isBool,
  },
  opscrew_secrets_status: {},
  opscrew_values_list: {},
  opscrew_addon_status: {},
  opscrew_portainer_status: {},
  opscrew_app_add: { key: isName, dir: isFolder },
  opscrew_app_remove: { key: isName },
  opscrew_env_add: { name: isName },
  opscrew_env_remove: { name: isName },
  opscrew_env_set: {
    name: isName,
    from: (v) => v === "main" || isName(v),
    branch: (v) => typeof v === "string" && /^(?!-)(?!.*\.\.)[A-Za-z0-9._/-]{1,100}$/.test(v),
    runner: (v) => ["github", "server", "local", "host"].includes(v),
    runnerHost: (v) => typeof v === "string" && /^[A-Za-z0-9][A-Za-z0-9._-]{0,62}$/.test(v),
    build: (v) => v === "github" || v === "runner",
  },
  opscrew_promote: { to: isName },
  opscrew_addon_enable: {
    addon: isAddon,
    mode: (v) => v === "hub" || v === "agent",
    access: (v) => v === "local" || v === "subdomain",
    hostname: isHost,
    allowEmails: isEmails,
    hubUrl: isUrl,
    hubKey: (v) => typeof v === "string" && /^ssh-ed25519 [A-Za-z0-9+/=]{20,200}$/.test(v),
    metricsUrl: isUrl,
    metricsUser: isAccount,
    logsUrl: isUrl,
    logsUser: isAccount,
    logSampling: (v) => Number.isInteger(v) && v >= 1 && v <= 100,
    on: (v) => v === "app" || v === "server",
    adminEmail: isEmail,
    skipOtherAppsCheck: isBool,
  },
  opscrew_addon_disable: { addon: isAddon },
  // Deleting Portainer's data is terminal-only: deleteData is never sent.
  opscrew_portainer_enable: { subdomain: isHost, allowEmails: isEmails, skipOtherAppsCheck: isBool },
  opscrew_portainer_disable: {},
  opscrew_runner_host_add: {
    name: isName,
    user: (v) => typeof v === "string" && /^[a-z_][a-z0-9_-]{0,31}$/.test(v),
    host: (v) => typeof v === "string" && /^[A-Za-z0-9][A-Za-z0-9.:-]{0,252}$/.test(v),
    port: (v) => Number.isInteger(v) && v >= 1 && v <= 65535,
    // A key file's path only: OpsCrew reads the key, the sidebar never does.
    keyFile: isLocalPath,
    harden: isParts,
    sshFrom: isAddresses,
  },
  opscrew_runner_host_set: { name: isName, harden: isParts, noHarden: isParts, sshFrom: isAddresses },
  opscrew_runner_host_remove: { name: isName },
  opscrew_credentials: {},
  opscrew_preview_list: {},
  opscrew_domain_check: {
    query: (v) => typeof v === "string" && /^[a-z0-9][a-z0-9.-]{0,252}$/i.test(v),
    compare: isBool,
  },
  opscrew_db_promote: { db: (v) => typeof v === "string" && /^[A-Za-z0-9_-]{1,63}$/.test(v), planHash: hash },
  opscrew_secrets_folder: { folder: (v) => v === null || isLocalPath(v) },
  opscrew_secrets_rotate: { keyOut: isLocalPath },
  opscrew_save_requirements: { answers: isAnswers },
  opscrew_design_options: {},
  opscrew_init_check: { offline: isBool },
  opscrew_plugins: {},
  opscrew_placement_estimate: {
    service: (v) => typeof v === "string" && /^[a-z0-9][a-z0-9_-]{0,62}$/i.test(v),
    provider: (v) => v === "own" || require("./interview").isCloudProvider(v),
    location: (v) => typeof v === "string" && /^[a-z0-9][a-z0-9-]{0,40}$/i.test(v),
    serverType: (v) => typeof v === "string" && /^[a-z0-9][a-z0-9._-]{0,60}$/i.test(v),
  },
  opscrew_secrets_restore: {
    keyFile: isLocalPath,
    from: isLocalPath,
    onConflict: (v) => v === "use-copy" || v === "keep-local",
  },
  opscrew_select_design: { optionId: (v) => typeof v === "string" && /^[a-z0-9][a-z0-9._-]{0,119}$/i.test(v) },
  opscrew_values_set: {
    values: (v) =>
      !!v &&
      typeof v === "object" &&
      !Array.isArray(v) &&
      Object.keys(v).length >= 1 &&
      Object.keys(v).length <= 20 &&
      Object.entries(v).every(
        ([name, value]) =>
          /^[A-Z_][A-Z0-9_]{0,63}$/.test(name) &&
          typeof value === "string" &&
          value.length >= 1 &&
          value.length <= 2000 &&
          !/[\x00-\x1f\x7f]/.test(value),
      ),
    redeploy: isBool,
  },
};
// Which of the selected app and environment each tool takes; the rest take both.
const toolScopes = {
  opscrew_init_check: [],
  opscrew_plugins: [],
  opscrew_app_add: [],
  opscrew_app_remove: [],
  opscrew_portainer_status: [],
  opscrew_env_add: ["app"],
  opscrew_env_remove: ["app"],
  opscrew_env_set: ["app"],
  opscrew_promote: ["app"],
  opscrew_portainer_enable: [],
  opscrew_portainer_disable: [],
  opscrew_runner_host_add: [],
  opscrew_runner_host_set: [],
  opscrew_runner_host_remove: [],
  opscrew_domain_check: [],
  opscrew_save_requirements: ["app"],
};
function toolArguments(tool, input = {}) {
  const rules = Object.hasOwn(toolRules, tool) ? toolRules[tool] : undefined;
  if (!rules || !input || typeof input !== "object") throw Error("The sidebar cannot run that.");
  const out = {};
  for (const [name, value] of Object.entries(input)) {
    if (value === undefined) continue;
    if (!Object.hasOwn(rules, name) || !rules[name](value)) throw Error("Invalid value for " + name + ".");
    out[name] = value;
  }
  if (tool === "opscrew_logs" && out.failed === true && out.since !== undefined)
    throw Error("Choose recent lines or the failed version's lines, not both.");
  return out;
}

const limit = 2 * 60 * 60 * 1000;
// One MCP process per run, with the run's credentials in its environment only. Answers OpsCrew's
// approval forms through onAsk and reports its progress lines through onProgress. Never logs.
function callTool({ file, node, root, app, env, tool, args = {}, credentials = {}, onProgress, onAsk }, launch = spawn) {
  if (
    !path.isAbsolute(file) ||
    path.basename(file) !== "opscrew.js" ||
    !path.isAbsolute(root)
  )
    throw Error("Select a trusted OpsCrew dist/opscrew.js and a local repository.");
  scope(app, env);
  const sent = toolArguments(tool, args);
  const takes = toolScopes[tool] ?? ["app", "environment"];
  const where = {
    ...(takes.includes("app") ? { app } : {}),
    ...(takes.includes("environment") ? { environment: env } : {}),
  };
  const extra = {};
  for (const [name, value] of Object.entries(credentials))
    if (validCredential(name) && typeof value === "string" && value) extra[name] = value;
  const proc = launch(node, [file, "mcp"], {
    // The SSH agent's socket path (not a key) lets OpsCrew reach a server the user has.
    env: {
      ...childEnv(process.env),
      ...(process.env.SSH_AUTH_SOCK ? { SSH_AUTH_SOCK: process.env.SSH_AUTH_SOCK } : {}),
      ...extra,
    },
    cwd: os.homedir(),
    windowsHide: true,
    stdio: ["pipe", "pipe", "ignore"],
  });
  let settle;
  const done = new Promise((resolve, reject) => (settle = { resolve, reject }));
  let finished = false;
  let buffer = "";
  let serial = 0;
  const waiting = new Map();
  const token = "opscrew-vscode-" + Date.now();
  const lost = Error("OpsCrew stopped before it answered. Check the OpsCrew build, then try again.");
  function end(error, value) {
    if (finished) return;
    finished = true;
    clearTimeout(timer);
    for (const w of waiting.values()) w.reject(error || lost);
    waiting.clear();
    try {
      proc.stdin.end();
    } catch {}
    if (proc.exitCode === null) proc.kill();
    error ? settle.reject(error) : settle.resolve(value);
  }
  const timer = setTimeout(() => end(Error("OpsCrew ran for over two hours and was stopped.")), limit);
  function write(message) {
    if (finished) return;
    proc.stdin.write(JSON.stringify({ jsonrpc: "2.0", ...message }) + "\n");
  }
  function request(method, params) {
    const id = ++serial;
    return new Promise((resolve, reject) => {
      waiting.set(id, { resolve, reject });
      write({ id, method, params });
    });
  }
  async function serve(message) {
    const { id, method, params } = message;
    if (method === "ping") return write({ id, result: {} });
    if (method !== "elicitation/create")
      return write({ id, error: { code: -32601, message: "Not supported" } });
    const ask = parseAsk(params);
    let result = { action: "decline" };
    if (ask) {
      try {
        const answer = await onAsk(ask);
        if (answer?.approve === true)
          result = ask.phrase === null
            ? { action: "accept", content: { [ask.field === "trust" ? "trust" : "approve"]: true } }
            : { action: "accept", content: { confirmation: String(answer.typed ?? "").trim() } };
      } catch {
        result = { action: "cancel" };
      }
    }
    write({ id, result });
  }
  function receive(line) {
    let message;
    try {
      message = JSON.parse(line);
    } catch {
      return end(lost);
    }
    if (!message || typeof message !== "object") return end(lost);
    if (typeof message.method === "string") {
      if (message.id !== undefined && message.id !== null) return void serve(message);
      if (
        message.method === "notifications/progress" &&
        message.params?.progressToken === token &&
        typeof message.params.message === "string"
      ) {
        const text = clean(message.params.message, 500);
        if (text) onProgress?.(text);
      }
      return;
    }
    const w = waiting.get(message.id);
    if (!w) return;
    waiting.delete(message.id);
    if (message.error || !message.result)
      w.reject(Error("OpsCrew refused the request. Check that the selected OpsCrew build is current."));
    else w.resolve(message.result);
  }
  proc.on("error", () => end(Error("OpsCrew could not start. Check Node.js and the OpsCrew build.")));
  proc.once("close", () => end(lost));
  proc.stdin.on("error", () => end(lost));
  proc.stdout.setEncoding("utf8");
  proc.stdout.on("error", () => end(lost)).on("data", (chunk) => {
    buffer += chunk;
    if (buffer.length > 1024 * 1024) return end(lost);
    const lines = buffer.split("\n");
    buffer = lines.pop();
    for (const line of lines) if (line.trim()) receive(line);
  });
  (async () => {
    const init = await request("initialize", {
      protocolVersion: "2025-11-25",
      capabilities: { elicitation: { form: {} } },
      clientInfo: { name: "opscrew-vscode", version: require("../package.json").version },
    });
    if (init.serverInfo?.name !== "opscrew") throw lost;
    write({ method: "notifications/initialized" });
    const result = await request("tools/call", {
      name: tool,
      arguments: { projectDir: root, ...where, ...sent },
      _meta: { progressToken: token },
    });
    const text = Array.isArray(result.content)
      ? result.content.filter((c) => c?.type === "text" && typeof c.text === "string").map((c) => c.text).join("\n")
      : "";
    const data = result.structuredContent && typeof result.structuredContent === "object" ? result.structuredContent : {};
    end(undefined, { ok: result.isError !== true, text: clean(text, 6000), data });
  })().catch((error) => end(error instanceof Error ? error : lost));
  return { done, stop: () => end(Error("Stopped. OpsCrew may have finished part of the run; refresh and check the plan.")) };
}

module.exports = { applyArguments, callTool, clean, knownCredentials, parseAsk, toolArguments, validCredential };
