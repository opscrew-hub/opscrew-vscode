"use strict";
// OpsCrew's CLI in event mode (protocol 1, CLI 0.2.18 and later): one JSON object per line each
// way. The CLI asks; the sidebar shows each question and sends back only the person's answer.
// A password answer goes only into its answer line: never into a log, the page or a report.
const os = require("node:os");
const path = require("node:path");
const { spawn } = require("node:child_process");
const { childEnv } = require("./engine");
const { clean, validCredential } = require("./runner");

const client = "opscrew-vscode";
const limit = 2 * 60 * 60 * 1000;
const kinds = new Set(["select", "multiselect", "text", "confirm", "password", "approval"]);
const noEvents =
  "This OpsCrew CLI can't run here yet: the sidebar needs OpsCrew 0.2.18 or later. Open it in a terminal instead, or select a newer OpsCrew build.";

const planEntry = (p) => !!p && typeof p.hash === "string" && /^(sha256:)?[0-9a-f]{64}$/i.test(p.hash);
const str = (v, max) => (typeof v === "string" ? clean(v, max) : "");
function options(list) {
  if (!Array.isArray(list) || !list.length || list.length > 200) return;
  const out = list.map((o) =>
    o && typeof o.value === "string" && o.value.length <= 500
      ? { value: o.value, label: str(o.label, 200) || clean(o.value, 200), ...(typeof o.hint === "string" ? { hint: str(o.hint, 300) } : {}) }
      : undefined,
  );
  return out.every(Boolean) && new Set(out.map((o) => o.value)).size === out.length ? out : undefined;
}
// One ask as the protocol defines it, or undefined for anything else (the client cancels it).
function parseAsk(m) {
  if (!m || !Number.isInteger(m.id) || m.id < 1 || !kinds.has(m.kind)) return;
  const ask = { id: m.id, kind: m.kind, message: str(m.message, 4000) };
  if (m.kind === "approval") {
    const lines = Array.isArray(m.lines) ? m.lines.filter((l) => typeof l === "string").map((l) => clean(l, 1000)) : [];
    ask.title = str(m.title, 300) || "OpsCrew asks for your approval";
    const more = lines.length - 200;
    ask.message = [
      ask.title,
      ...lines.slice(0, 200),
      ...(more > 0 ? ["… " + more + " more line" + (more === 1 ? "" : "s") + ". Decline and use a terminal to read them all."] : []),
    ].join("\n");
    ask.phrase = null;
    if (m.phrase !== undefined) {
      if (typeof m.phrase !== "string" || !m.phrase || m.phrase.length > 120 || /[\x00-\x1f\x7f]/.test(m.phrase) || clean(m.phrase, 120) !== m.phrase) return;
      ask.phrase = m.phrase;
    }
    if (typeof m.planHash === "string" && /^(sha256:)?[0-9a-f]{64}$/i.test(m.planHash)) ask.planHash = m.planHash;
    return ask;
  }
  if (!ask.message) return;
  if (m.kind === "select" || m.kind === "multiselect") {
    ask.options = options(m.options);
    if (!ask.options) return;
    const values = new Set(ask.options.map((o) => o.value));
    if (m.kind === "select" && typeof m.initial === "string" && values.has(m.initial)) ask.initial = m.initial;
    if (m.kind === "multiselect") {
      ask.initial = Array.isArray(m.initial) ? m.initial.filter((v) => values.has(v)) : [];
      ask.required = m.required === true;
    }
  }
  if (m.kind === "text") {
    if (typeof m.placeholder === "string") ask.placeholder = str(m.placeholder, 200);
    if (typeof m.initial === "string") ask.initial = clean(m.initial, 2000);
  }
  if (m.kind === "confirm") ask.initial = m.initial === true;
  return ask;
}
// The answer line for an ask, checked against its kind; undefined when it doesn't fit.
function answerLine(ask, answer) {
  if (answer?.cancel === true) return { id: ask.id, cancel: true };
  if (answer?.decline === true) return ask.kind === "password" ? { id: ask.id, decline: true } : undefined;
  const v = answer?.value;
  const one = (x) => typeof x === "string" && x.length <= 4000 && !/[\x00-\x08\x0a-\x1f\x7f]/.test(x);
  const ok =
    ask.kind === "select"
      ? ask.options.some((o) => o.value === v)
      : ask.kind === "multiselect"
        ? Array.isArray(v) && v.every((x) => ask.options.some((o) => o.value === x)) && (!ask.required || v.length > 0)
        : ask.kind === "confirm"
          ? typeof v === "boolean"
          : ask.kind === "approval"
            ? ask.phrase === null
              ? typeof v === "boolean"
              : typeof v === "string" && v === ask.phrase
            : one(v);
  return ok ? { id: ask.id, value: v } : undefined;
}

// Runs `opscrew <args>` in event mode. `onAsk(ask)` resolves to {value}, {cancel} or {decline}.
// Resolves {ok, text, data}; a CLI without event mode rejects with code NO_EVENTS.
function runCommand({ file, node, root, args, credentials = {}, onProgress, onAsk }, launch = spawn) {
  if (!path.isAbsolute(file) || path.basename(file) !== "opscrew.js" || !path.isAbsolute(root))
    throw Error("Select a trusted OpsCrew dist/opscrew.js and a local repository.");
  if (!Array.isArray(args) || !args.length || !args.every((a) => typeof a === "string" && !/^--(yes|confirm|ui)/.test(a)))
    throw Error("The sidebar cannot run that.");
  const extra = {};
  for (const [name, value] of Object.entries(credentials))
    if (validCredential(name) && typeof value === "string" && value) extra[name] = value;
  // The event flags go first, as OpsCrew's own tests run them.
  const proc = launch(node, [file, "--ui", "events", "--ui-client", client, "--ui-timeout", "60", ...args], {
    env: {
      ...childEnv(process.env),
      ...(process.env.SSH_AUTH_SOCK ? { SSH_AUTH_SOCK: process.env.SSH_AUTH_SOCK } : {}),
      ...extra,
    },
    cwd: root,
    windowsHide: true,
    stdio: ["pipe", "pipe", "pipe"],
  });
  let settle;
  const done = new Promise((resolve, reject) => (settle = { resolve, reject }));
  let finished = false,
    hello = false,
    buffer = "",
    stderr = "",
    open,
    refused;
  const lines = [];
  const lost = Error("OpsCrew stopped before it finished. Check the OpsCrew build, then try again.");
  function end(error, value) {
    if (finished) return;
    finished = true;
    clearTimeout(timer);
    try {
      proc.stdin.end();
    } catch {}
    if (proc.exitCode === null) setTimeout(() => proc.exitCode === null && proc.kill(), 5000).unref?.();
    error ? settle.reject(error) : settle.resolve(value);
  }
  const timer = setTimeout(() => {
    end(Error("OpsCrew ran for over two hours and was stopped."));
    proc.kill();
  }, limit);
  const write = (m) => !finished && proc.stdin.write(JSON.stringify(m) + "\n");
  async function ask(m) {
    const parsed = parseAsk(m);
    if (!parsed) return write({ id: m?.id, cancel: true });
    if (refused?.id === parsed.id) parsed.error = refused.message;
    refused = undefined;
    open = parsed.id;
    let line;
    try {
      line = answerLine(parsed, await onAsk(parsed));
    } catch {}
    if (open !== parsed.id) return;
    open = undefined;
    write(line ?? { id: parsed.id, cancel: true });
  }
  function receive(text) {
    let m;
    try {
      m = JSON.parse(text);
    } catch {
      return end(lost);
    }
    if (!m || typeof m !== "object") return end(lost);
    if (!hello) {
      if (m.type !== "hello") return end(lost);
      if (m.protocol !== 1) return end(Object.assign(Error(noEvents), { code: "NO_EVENTS" }));
      hello = true;
      return;
    }
    if (m.type === "progress") {
      const line = str(m.text, 2000);
      if (line) {
        lines.push(line);
        if (lines.length > 400) lines.shift();
        onProgress?.(clean(line, 500));
      }
    } else if (m.type === "ask") void ask(m);
    else if (m.type === "invalid") refused = { id: m.id, message: str(m.message, 500) };
    else if (m.type === "result") {
      const data = {
        exitCode: Number.isInteger(m.exitCode) ? m.exitCode : undefined,
        ...(typeof m.code === "string" ? { code: clean(m.code, 80) } : {}),
        ...(typeof m.hint === "string" ? { hint: str(m.hint, 1000) } : {}),
        // Every plan a --plan-only run stopped before, each needing its own approval.
        ...(Array.isArray(m.plans) && m.plans.length && m.plans.length <= 60 && m.plans.every(planEntry)
          ? { plans: m.plans.map((p) => ({ label: str(p.label, 120) || "plan", hash: p.hash.replace(/^sha256:/i, "").toLowerCase() })) }
          : {}),
      };
      const tail = [str(m.message, 2000), data.hint].filter(Boolean);
      // A long report loses its start, never its end: why it stopped and what to do next.
      const report = [...lines.slice(-120), ...tail].join("\n");
      end(undefined, { ok: m.ok === true, text: report.length > 8000 ? "…" + report.slice(-7999) : report, data });
    }
  }
  proc.on("error", () => end(Error("OpsCrew could not start. Check Node.js and the OpsCrew build.")));
  proc.once("close", () =>
    end(hello ? lost : Object.assign(Error(noEvents + (stderr ? "\n\n" + clean(stderr, 800) : "")), { code: "NO_EVENTS" })),
  );
  proc.stdin.on("error", () => {});
  proc.stderr?.setEncoding("utf8");
  // Before event mode starts (an older CLI or a bad command line) its error comes here.
  proc.stderr?.on("data", (c) => {
    if (!hello && stderr.length < 4000) stderr += c;
  });
  proc.stdout.setEncoding("utf8");
  proc.stdout.on("data", (chunk) => {
    buffer += chunk;
    if (buffer.length > 1024 * 1024) return end(lost);
    const parts = buffer.split("\n");
    buffer = parts.pop();
    for (const part of parts) if (part.trim()) receive(part);
  });
  return {
    done,
    // Closing standard input cancels the open ask and any later one, as the protocol says.
    cancel: () => {
      open = undefined;
      try {
        proc.stdin.end();
      } catch {}
    },
  };
}

module.exports = { answerLine, parseAsk, runCommand, noEvents };
