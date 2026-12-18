# Sidebar approvals 0.10.0 · spec

Approved by the founder on 2026-12-18: approval cards in the sidebar, the run's progress in the
sidebar, provider credentials kept in VS Code's secret storage and passed only to the process of
each approved action.

## Why

Planning and applying ran in a terminal: the sidebar could start them but not show what OpsCrew
asked or did. Claude Code and other MCP clients show OpsCrew's approval requests as dialogs. The
sidebar is an MCP client too, so it can do the same.

## User stories

1. **Plan in the sidebar.** "Plan infrastructure" runs OpsCrew's `opscrew_plan` with the stored
   credentials and shows each step as it happens, then the plans it made: what each creates,
   changes or deletes, the policy results and the hashes. Nothing is applied.
2. **Approve in the sidebar.** "Apply…" runs `opscrew_apply` for exactly the plans the sidebar
   made (every hash, under the names `opscrew_plan` returned), or for the newest saved plan made in
   a terminal. Each approval OpsCrew asks for appears as a card with the request's text, Approve
   and Decline. When the plan deletes or replaces something, the card has a text field for the
   name OpsCrew asks for, and Approve stays disabled until it matches. OpsCrew checks the answer
   again; the sidebar never answers for the user.
3. **Follow progress.** While the run lasts, the Workflow tab shows its steps as OpsCrew reports
   them, whether it waits for an approval, and how it ended. Other OpsCrew tasks for the project
   wait until it ends.
4. **Credentials.** "Credentials…" lists the names of the stored credentials (never their values),
   adds one (a known name or another provider variable, the value in a password box) and removes
   one. Values live in VS Code's secret storage (Windows Credential Manager on Windows).
5. **Finish in the terminal.** When OpsCrew says the deploy secrets are not stored yet, the result
   offers "Finish in terminal…", the reviewed `opscrew provision` terminal: OpsCrew asks for
   production values only there.

## Rules

- Credentials go only into the environment of the OpsCrew process started for one plan or apply
  run, and that process ends with the run. Never into the webview, logs, messages, files, the
  read-only MCP processes or terminals.
- A credential's name must be a provider, Cloudflare, GitHub or Portainer variable
  (`HCLOUD_TOKEN`, `CLOUDFLARE_API_TOKEN`, …). Names that change how Node, the shell or OpsCrew
  itself run (`PATH`, `NODE_OPTIONS`, `OPSCREW_HOME`, …) are refused.
- The sidebar never passes `--confirm` or `--yes` and never fills in an approval. A card's answer
  binds to its run and request; a stale or repeated answer is ignored. Closing the view, a refresh
  or switching projects does not answer it. "Stop" while a card is waiting declines it.
- Approval text comes from OpsCrew, which masks secrets. The sidebar strips control characters
  and caps its length; it never shows the plan's raw JSON.
- Rollback, restore, the restore drill, live checks and preparing changes stay in reviewed
  terminals: OpsCrew has no MCP tool that asks for their approval.
- Hosting accounts and the values only the user may choose (password logins, a public image,
  replaced tokens) stay in the terminal: OpsCrew's error says which command to run.
