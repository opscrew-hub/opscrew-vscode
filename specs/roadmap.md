# OpsCrew for VS Code roadmap

**Goal**  
A developer can select an app, answer deployment questions, compare options, and review each change in VS Code. OpsCrew stays responsible for the questions, validation, cost calculations, policy decisions and approvals.

**Starting point · 0.1.0**  
The sidebar already switches projects, apps and environments, reads local inventory and opens reports. Scan, analysis, interview and design still run in terminals. A checkmark means a file exists. It says nothing about whether the latest command passed or whether a deployed service is healthy.

## Distribution

The 0.18.0 preview supports a [manual CLI installation](../docs/SETUP.md). Keep onboarding available before CLI selection. The first candidate for bundling is OpsCrew **0.2.18**, once released and verified. Follow the [marketplace release plan](../docs/PUBLISHING.md) for the Visual Studio Marketplace, Open VSX and GitHub Releases.

## Delivery order

| Order | User journey | What moves into the GUI | Ready to ship when |
| --- | --- | --- | --- |
| [001](001-gui-interview/spec.md) · Preview | Answer the requirements interview | Guided questions, relevant follow-ups, review, edit and save for one supported cloud app | A developer can finish without typing commands. Cancelling leaves files unchanged. Unsupported cases keep the existing terminal path. |
| [002](002-design-comparison/spec.md) · Preview | Compare deployment designs | Show eligible designs side by side with monthly estimate, currency, included resources, exclusions, data location and trade-offs | The user can explain a price difference, pick an option and reopen the saved plan. Updated requirements invalidate old choices. |
| [003](003-local-checks/spec.md) · Preview | Run and understand local checks | Show scan and analysis progress, missing scanners, findings, affected files, warnings and retry controls | Users can distinguish a failed run, an incomplete scan and a successful run with findings. A stale report never appears as a fresh result. |
| [004](004-planned-files/spec.md) · Preview 0.6.0 | Review app changes | Inspect saved paths, reasons and statuses, with native diffs for prepared files. Separate actions prepare changes and open a pull request through OpsCrew. | No edit, commit or push happens implicitly. The developer can reject a change and keep their own work. |
| [005](005-infra-review/spec.md) · Preview 0.9.0 | Review and approve infrastructure | Show the app, environment, resource changes, estimated cost, policy results, destructive operations and the exact plan awaiting approval | Only a valid, explicit approval for that exact plan can begin execution. A changed plan requires a new review. |
| [006](006-deploy-progress/spec.md) · Preview 0.9.0 | Follow deployment and recovery | Show progress, verification, logs with sensitive values removed and timestamps. Add guided rollback and restore as separately approved operations. | Users can distinguish last recorded state from fresh observations, recover after a disconnect, and see the consequences before acting. |
| [007](007-sidebar-approvals/spec.md) · Preview 0.10.0 | Plan and approve in the sidebar | Run planning and applying through OpsCrew's MCP server, with its progress and each approval as a card. Keep provider credentials in VS Code's secret storage. | Every approval is the user's own click (and typed name for deletes), bound to its run and request. Credentials reach only the run's process. |
| [008](008-sidebar-checks/spec.md) · Preview 0.11.0 | Live checks and plan choices in the sidebar | Run status, verify, logs, drift, the security check, advice and the snapshot list through OpsCrew's MCP tools. Set the choices OpsCrew asks for while planning. | Each tool gets only its own checked arguments. Choices are the user's, sent with the plan and its apply, never guessed. |
| [009](009-apps-environments/spec.md) · Preview 0.12.0 | Apps, environments and status views | Add and remove apps and environments, change how an environment deploys, promote, and show values, the recovery copy, add-ons and Portainer. | Removals and promotion wait for OpsCrew's approval card. Each tool gets only the app and environment it takes. |
| [010](010-addons-portainer/spec.md) · Preview 0.13.0 | Add-ons, Portainer and app values | Turn add-ons and Portainer on and off with only the settings each needs, and set declared plain values. | OpsCrew approves each server change in a card. Data deletion stays terminal-only. Add-on tokens come from secret storage. |
| [011](011-machines-recovery/spec.md) · Preview 0.14.0 | Runner machines, database standby, previews, domains and the recovery copy | Set up, harden and remove runner machines, switch to a database standby from its shown plan, list credentials and previews, check domains, and manage the recovery copy's folder and key. | Key files are sent as paths only and, like recovery files, stay outside the repository. The standby switch needs the shown plan's hash. |
| [012](012-interview-all-targets/spec.md) · Preview 0.15.0 | The interview for every target | Answer the interview for a server you have, your Portainer, a hosting account, serverless services and component questions in the sidebar. | Saved addresses never reach the page. Credentials go only to OpsCrew's process. The Portainer's certificate is trusted in a card. |
| [013](013-design-all-targets/spec.md) · Preview 0.16.0 | Design for every target | Show OpsCrew's option for a server you have, your Portainer, a hosting account or a serverless service, and save it. | The option saved is exactly the one shown, once. A server's host key is confirmed in a card. |
| [014](014-setup-restore/spec.md) · Preview 0.17.0 | Setup check, provider plugins, placement estimate and recovery restore | Run the preflight, list plugins, estimate a service on its own server, and restore local files from the recovery copy. | The key file stays outside the repository and is sent as a path. A conflict writes nothing until the user picks a side. |
| [015](015-cli-events/spec.md) · Preview 0.18.0 | OpsCrew's own commands in the sidebar | Run the restore test, rollback, data restore, the deployment's finish and OpsCrew's own plan and apply through the CLI's event mode (0.2.18), with every question in a picker and every approval in a card. | Passwords stay out of the page and storage. The sidebar sends only answers; OpsCrew checks each. A terminal stays the alternative. |
| [016](016-interview-essentials/spec.md) · Preview 0.18.0 | The interview's essential questions | Ask the essential questions, then offer the advanced settings; skip budget and region where the target doesn't need them. | The customize step is never saved; unasked required settings get OpsCrew's own defaults. |

**First release boundary**  
Start with 001 alone. It removes the first extended question-and-answer session and gives us a pattern to reuse for design choices. Keep the current terminal actions available until each replacement handles cancellation, errors and unsupported installations. Do not bundle deployment permissions into the interview release.

## How the sidebar should work

- Keep the repository, app and relevant environment visible. Show when a choice affects all environments for an app.
- Show one useful next action. Explain what it will read, write or contact. Keep the terminal fallback visible when the GUI cannot handle a step.
- Preserve answers when moving back. Remove answers that no longer apply. Ask before discarding a draft or overwriting changes made elsewhere.
- Use labels and keyboard focus alongside color. Support a narrow sidebar, light and dark themes, high contrast and keyboard-only navigation.
- Keep private values out of the webview, logs, saved drafts and error reports. Hand sensitive confirmations to the trusted OpsCrew flow.
- Make sample mode safe to explore without any process, credentials or network access.

## Integration sequence

| Current entry point | OpsCrew capability to use | Boundary |
| --- | --- | --- |
| Project inventory | `opscrew_app_list`, `opscrew_env_list`, `opscrew_runner_host_list` | Retain the three existing list calls. Label them as recorded state. |
| `interview` | `opscrew_interview_questions`, `opscrew_save_requirements` | Add a separate interaction flow that supports user dialogs. A read-only request can still involve network lookups. Saving is a distinct explicit action. |
| `design` | `opscrew_design_options`, `opscrew_select_design` | Display exactly the eligible options and cost details supplied by OpsCrew. Never infer a missing cost is zero. |
| `scan --offline` and `analyze --no-ai` | Existing local commands and their reports | Show progress and results for the selected run. Preserve offline and model-free defaults. |
| `adapt` | Reviewed terminal: `--no-push --no-ai` to prepare, `--no-ai` on the prepared branch to open the pull request. Diffs come from VS Code's Git extension. | The plan stores no patch or base commit, so a diff exists only after adapt runs. OpsCrew's own prompts guard commit, push and pull request. |
| `provision --plan-only` | Reviewed terminal, then the saved `.opscrew/**/plans/*.tfplan.json` summaries | Planning uses the developer's terminal credentials and changes nothing. The sidebar reads only validated summary fields. |
| Planning and applying | `opscrew_plan` and `opscrew_apply` over MCP, with progress notifications and elicitation forms shown as approval cards; `provision --plan-only` and `provision --approve <hash>` in a reviewed terminal remain available | Apply passes exactly the hashes `opscrew_plan` returned, or the newest unapplied saved plan. OpsCrew asks for each approval; deletes need the name typed. Credentials from VS Code's secret storage reach only that run's process. Production values are entered in the terminal (`opscrew provision`). Never `--confirm` or `--yes`. |
| Live checks | `opscrew_status`, `opscrew_verify`, `opscrew_logs`, `opscrew_drift`, `opscrew_secure`, `opscrew_advise` over MCP | Each tool gets only its own checked arguments. None changes the deployment; verify and the security check write their report into the repository. |
| Plan choices | `engine`, `passwordLogins`, `publicImage`, `replaceTokens`, `pagesVerification`, `skipOtherAppsCheck` on `opscrew_plan` and `opscrew_apply` | Set only by the user, kept in memory per app and environment, sent with the plan and again with its apply. |
| Recovery | `opscrew_snapshots` in the sidebar; `restore --drill`, `rollback`, `restore <id>` in reviewed terminals | Each confirmation states the consequences. OpsCrew asks again with its own typed confirmation. |

## What we defer

Live polling, provider-specific setup, rollback, restore and hosting accounts in the sidebar (they wait for OpsCrew's CLI event mode and its rollback and restore MCP tools, core feature 096, planned for CLI 0.2.18), multi-server operations and destructive actions need separate specifications. A general-purpose chat assistant is outside this roadmap. The first three previews cover the interview, design comparison and local checks.

## Spec Kit handoff

Each feature gets a sequential directory under `specs/` when work starts. Begin with the [interview spec](001-gui-interview/spec.md) and its [requirements review](001-gui-interview/checklists/requirements.md). The next Spec Kit step is `/speckit-plan` for `specs/001-gui-interview`, followed by `/speckit-tasks`. Keep the extension's feature directory separate from the OpsCrew core repository.

When scoping each later feature, compare its behavior with the installed OpsCrew build. Record supported versions, interactions that remain in the terminal, failure cases and any changes required in core. Release the GUI work only when its acceptance scenarios pass.
