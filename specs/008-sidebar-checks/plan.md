# Sidebar checks and plan choices 0.11.0 · plan

## Core facts (checked in `packages/mcp-server/src/tools`, 2026-12-19)

| Tool | Extra inputs the sidebar sends | Kind |
| --- | --- | --- |
| `opscrew_status` | none | read-only |
| `opscrew_verify` | none (`url` is for Portainer behind the user's own proxy: terminal) | writes the runbook |
| `opscrew_logs` | `service`, `since` (30s, 15m, 2h, 3d), `tail` (1–500), `failed` (not with `since`) | read-only |
| `opscrew_snapshots` | none | read-only |
| `opscrew_drift` | none | dialog tool, read-only |
| `opscrew_secure` | `offline`, `deep` | writes the security report |
| `opscrew_advise` | none | read-only |
| `opscrew_plan`, `opscrew_apply` | `engine` (auto, tofu, terraform), `passwordLogins` (off, keep), `publicImage`, `replaceTokens` (repository, registry), `pagesVerification`, `skipOtherAppsCheck` | "same for plan and apply" |

## Design

- `src/runner.js`: `toolArguments(tool, input)` validates and keeps only the arguments allowed for
  each tool; `callTool` accepts the tools above and sends only what `toolArguments` returns.
- `src/extension.js`:
  - `checks` maps a sidebar kind to its tool, title and options prompt.
  - `startRun` handles the check kinds: no credential modal (a check without credentials reports
    what it misses), the report shown open, Stop without a confirmation.
  - `choices` keeps the plan choices per project, app and environment; `planChoices()` edits them
    with QuickPicks. A plan run sends them, and the planned apply sends the same values.
  - `liveCheck` runs in the sidebar; Recover → List snapshots does too.
- `media/view.js`: the Deployment card's buttons, the report open for checks, and the plan choices
  line with its button in the Infrastructure card.

## Decisions

- Choices aren't persisted: they are answers to one plan, and an old answer applied silently to a
  later plan is worse than asking again.
- `skipOtherAppsCheck` is shown only as "Skip the other-apps check", described as approving
  nothing, following the tool's wording.
- `opscrew_verify`'s `url` stays terminal-only, since it is only for an unusual Portainer setup.
