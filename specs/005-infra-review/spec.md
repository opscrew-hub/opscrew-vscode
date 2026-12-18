# Review infrastructure plans

A developer with a saved deployment plan can create an infrastructure plan without changing anything, then read exactly what it would create, change or delete, and how it fared against OpsCrew's policies, in the sidebar.

## 0.7.0 preview: plan and review

### User stories

1. **Plan without changing anything.** "Plan infrastructure" explains that it uses the credentials in the developer's terminal, writes generated files and a saved plan, and changes no infrastructure. It opens a reviewed terminal running `opscrew provision --plan-only`.
2. **See the latest plan at a glance.** The Workflow tab shows the newest saved plan for the selected app and environment: when it was made, how many resources it creates, updates, replaces and deletes, failed policy checks by severity, and a short hash.
3. **Read every change.** "Review changes" lists failed policies first, then each resource change, searchable by address, type or action. It is read-only.
4. **Never mistake an old plan for a fresh one.** A plan already applied, superseded by a newer plan of the same kind, or older than the deployment plan it came from is labelled so. Unreadable plan files are counted and never shown as plans.

### Acceptance criteria

- Read only `.opscrew[/apps/<app>][/environments/<env>]/plans/*.tfplan.json` for the selected scope, through the same link-refusing file checks as other reports. At most the 20 newest files, each up to 32 MB.
- Validate the summary fields (`planHash`, `createdAt`, `appliedAt`, `counts`, `hasDestroy`, `changes`, `policy`). Discard everything else, including the embedded plan JSON. Nothing from the files reaches logs. Only the summary reaches the webview.
- Deletes and replaces are shown as destructive and in words, not only by colour.
- Planning is the only action, through the reviewed terminal pattern. The sidebar never passes `--approve`, `--confirm` or `--yes`.
- The sample shows a plan with one replace and one failed policy, and runs nothing.

## 0.9.0: apply the reviewed plan

Approved by the founder on 2026-12-18.

- "Apply in terminal" appears only for the newest provision plan (infrastructure or a managed cloud) that is not applied, superseded or outdated. The webview sends the short hash it showed; the host acts only when it matches the newest plan.
- The confirmation shows the full hash, the counts, whether anything is deleted or replaced, failed policies, the exact command and the cost and data risk.
- The saved plan is read again before and after the confirmation. Any change refuses with "The saved plan changed".
- The terminal runs `opscrew provision --app <app> --env <env> --approve <hash>`. `--approve` makes OpsCrew apply only the saved plan with that hash and refuse one whose bytes changed. In an interactive terminal OpsCrew still shows the plan and asks, and deletes and replaces need the app's name typed. The sidebar never passes `--confirm` or `--yes`.
