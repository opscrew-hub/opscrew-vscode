# Sidebar checks and plan choices 0.11.0 · spec

Continues 0.10.0 on the founder's instruction of 2026-12-18 ("go on until you implement
everything"): what the sidebar can run through OpsCrew's existing MCP tools moves out of the
terminal. Nothing here needs a change in the core.

## Why

In 0.10.0 the sidebar plans and applies, but Check status, Verify, Logs, the snapshot list and the
security check still opened a terminal, and the choices OpsCrew asks for while planning (password
logins on a server you have, a public Portainer image, tokens to resend, the IaC engine) were only
available as terminal flags.

## User stories

1. **Live checks in the sidebar.** In the Deployment card, Check status, Verify deployment, Show
   logs, Check for drift, Security check and Advice run in the sidebar. The run card shows OpsCrew's
   progress and its report, open. They change nothing in the deployment: Verify writes
   `opscrew/RUNBOOK.md` and the security check writes `opscrew/SECURITY_REPORT.md`, as in the
   terminal.
2. **Log options.** Show logs asks which service, how far back and how many lines, or the lines of
   the last version that failed its checks, with defaults that need no typing.
3. **Security check options.** Quick (the default), without the online dependency lookup, or deep
   (adds Lynis, ssh-audit and testssl.sh).
4. **Snapshots.** Recover → List snapshots shows the list in the sidebar. Rolling back, restoring
   and the restore test stay in reviewed terminals until the core's event mode (feature 096)
   ships.
5. **Plan choices.** "Plan choices…" in the Infrastructure card sets, for this app and environment,
   the IaC engine, password logins (turn off or keep), whether the Portainer image is public, the
   tokens to resend and the GitHub Pages verification value. The card lists the choices set. The
   sidebar passes them to both `opscrew_plan` and the `opscrew_apply` of that plan, as OpsCrew
   requires. Nothing is chosen for the user: an unset choice is not sent.
6. **One task at a time.** A check waits for any other OpsCrew task of the project, and blocks
   them while it runs. Stop ends a check at once; it changes nothing.

## Safety

- Same process model as 0.10.0: one OpsCrew MCP process per run, the stored credentials only in
  its environment, approvals shown as cards and never answered by the sidebar.
- The sidebar sends only the tools and arguments listed in `src/runner.js`, each value checked
  before it leaves the extension.
- Plan choices are not secrets; the Pages verification value is a public DNS or file value. They
  are kept in memory for the session only.
