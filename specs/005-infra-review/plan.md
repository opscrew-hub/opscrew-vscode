# Review infrastructure plans · implementation plan

## What OpsCrew does today (checked against core `main`)

- `opscrew provision --plan-only` plans, runs the policy checks, writes a sidecar `<stamp><suffix>.json` beside each saved plan in the scope's `plansDir`, prints the hash and changes nothing. `--approve <hash>` later applies exactly that plan.
- Suffixes: `.tfplan` (infrastructure), `-removal`, `-rotation`, `-move`, `-storage`, `-backups`, and `.aws`, `.azure`, `.gcp` for managed clouds.
- Sidecars mask sensitive values and drop prior state before saving (`maskSensitivePlanJson`). `appliedAt` is added after a successful apply.
- Applying through MCP (`opscrew_apply`) needs elicitation dialogs and provider credentials in the server's environment. The extension strips credentials from its MCP child on purpose, so the terminal is the right place for planning.

## Decisions

1. **Files, not MCP.** Read sidecars directly. No credentials, no process, works offline.
2. **Summary only.** `src/infra.js` validates and copies the summary fields into new objects. The plan JSON is parsed but never kept.
3. **Status per plan.** `applied` when `appliedAt` is set. `superseded` when a newer plan of the same kind exists. `outdated` when the deployment plan file changed after `createdAt`. Otherwise `ready`.
4. **Native review.** A QuickPick with separators, icons and words for each action. Narrow-sidebar friendly and keyboard searchable.
5. **No apply yet.** See the spec's "Later" section.

## Verification

Unit tests for scope paths, validation, discard of extra fields, statuses, kinds, limits and links. Controller tests for the reviewed terminal arguments and the sample. Windows `local-check check`, then the installed VSIX against fixture sidecars.
