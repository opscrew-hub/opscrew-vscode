# Sidebar approvals 0.10.0 · plan

## Core facts (checked in opscrew-hub/opscrew)

- `opscrew_apply` is a dialog tool: every approval is an MCP `elicitation/create` form request with
  one field, `approve` (boolean) or `confirmation` (string, titled `Type "<phrase>" to approve`).
  A client that declares no `elicitation` capability is refused before anything runs. Wrong
  phrases, declines and cancels refuse. The server's dialog timeout is 30 minutes.
- `runTool` sends each step as `notifications/progress` (redacted, names hidden) when the call
  carries `_meta.progressToken`.
- `opscrew_plan` writes the generated files and saved plans and returns `planHash` (the saved IaC
  plan), `hostPlanHash`, `stackPlanHash`, `localPlanHash`, `cloudflarePlanHash`,
  `storagePlanHash`, `backupsPlanHash`, `pagesPlanHash`, `pagesVerificationPlanHash` and
  `runnerHostPlanHashes`; `upToDate` when nothing needs applying. Its apply arguments: `planHash`
  is the IaC hash, else the host or stack hash, else the local hash; `hostPlanHash` or
  `stackPlanHash` only beside an IaC hash.
- `opscrew_apply` finds each plan by hash under the environment's `plans/`, so a plan made by
  `opscrew provision --plan-only` in a terminal applies too. Without `OPSCREW_APP_ENV_FILE` it
  stores no deploy secrets and returns `nextStep: "opscrew provision …"`.
- Both need the provider's credentials in the MCP server's environment. The read-only MCP calls of
  the extension keep stripping them (`childEnv`).

## Design

- `src/runner.js` (no VS Code API): credential name rules and known names; `applyArguments(data)`
  (the mapping above, every hash validated); `parseAsk(params)` (exactly one field of the two
  shapes, or nothing); `clean(text, max)`; `callTool({…})`, one stdio MCP process per run with the
  `elicitation.form` capability, protocol `2025-11-25`, a progress token, answers to
  `elicitation/create` through `onAsk`, `ping` answered, other requests refused, 1 MB line cap, a
  two-hour cap, `stop()` that kills the process. The result keeps `isError`, the text (cleaned,
  capped) and `structuredContent`.
- `src/extension.js`: `job` (one at a time, per project), `planned` (the hashes of the last
  sidebar plan for root/app/env), `credentials` via `context.secrets` with the name list in
  `globalState`. The job runs outside `handle`'s busy flag; answers come as `answer` messages with
  the job and request IDs, checked against the waiting card. `targetAvailable()` also waits for a
  running job.
- `media/view.js`: a Run card on the Workflow tab (title, state, steps, approval card, result,
  Apply… / Finish in terminal… / Dismiss), "Credentials…" on the Infrastructure card, "Apply…" in
  place of "Apply in terminal…" (the terminal stays as a secondary action).
