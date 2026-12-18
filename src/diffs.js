"use strict";
// Decide which planned files have a real change to show. Git is reached only
// through a small facade over VS Code's Git extension, so this module starts no
// process and never writes.

const unavailable =
  "Diffs need VS Code's Git extension and a Git repository. Each item opens its plan entry.";

// Git extension Status values: 1 INDEX_ADDED, 3 INDEX_RENAMED, 4 INDEX_COPIED,
// 7 UNTRACKED, 9 INTENT_TO_ADD, 2 INDEX_DELETED, 6 DELETED. Everything else,
// including merge conflicts, is a modification.
function code(status) {
  if ([1, 3, 4, 7, 9].includes(status)) return "A";
  if ([2, 6].includes(status)) return "D";
  return "M";
}

// Chain two steps (base→HEAD, then HEAD→working tree) into one change.
function combine(first, second) {
  if (!first) return second;
  if (!second) return first;
  if (first === "A") return second === "D" ? undefined : "A";
  if (first === "D") return second === "A" ? "M" : "D";
  return second === "D" ? "D" : "M";
}

async function compare(git, items) {
  const none = (reason) => ({
    base: undefined,
    reason,
    items: items.map((item) => ({ ...item, change: undefined })),
  });
  if (!git?.head?.commit) return none(unavailable);
  try {
    let merge;
    for (const ref of ["origin/HEAD", "main"]) {
      merge = await git.mergeBase(ref).catch(() => undefined);
      if (merge) break;
    }
    const head = git.head.commit;
    const base =
      merge && merge !== head
        ? { ref: merge, commit: merge, label: "default branch (" + merge.slice(0, 7) + ")" }
        : { ref: "HEAD", commit: head, label: "the last commit" };
    const committed = base.ref === "HEAD" ? new Map() : await git.committed(base.commit);
    const local = await git.local();
    return {
      base,
      reason: "",
      items: items.map((item) => ({
        ...item,
        change: combine(committed.get(item.label), local.get(item.label)),
      })),
    };
  } catch {
    return none("Git could not compare these files. Each item opens its plan entry.");
  }
}

// OpsCrew's adapt branches: `appBranchNames` in core, up to the 100th name.
function prepareBranch(name, app) {
  if (typeof name !== "string") return false;
  const first = app === "." ? "opscrew/prepare-deploy" : "opscrew/prepare-deploy-" + app;
  if (name === first) return true;
  const separator = app === "." ? "-" : "_";
  if (!name.startsWith(first + separator)) return false;
  const rest = name.slice(first.length + 1);
  return /^[1-9]\d{0,2}$/.test(rest) && Number(rest) >= 2 && Number(rest) <= 100;
}

// The subject of OpsCrew's adapt commit (`ADAPT_COMMIT_SUBJECT` in core).
const commitSubject = "chore(opscrew): prepare app for deployment";

module.exports = { code, combine, compare, prepareBranch, unavailable, commitSubject };
