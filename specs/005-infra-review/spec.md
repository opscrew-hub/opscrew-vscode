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

## Later (needs a product and security decision)

Applying a reviewed plan from the sidebar: `opscrew provision --approve <hash>` for exactly the reviewed hash, refusing stale and applied plans, with typed confirmation for destroys left to OpsCrew's own prompt. Until decided, the developer applies in their own terminal.
