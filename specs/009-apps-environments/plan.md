# Apps, environments and status views 0.12.0 · plan

## Core facts (checked in `packages/mcp-server/src/tools`, 2026-12-19)

| Tool | Inputs the sidebar sends | Kind |
| --- | --- | --- |
| `opscrew_app_add` | `key`, `dir` (no app, no environment) | writes `opscrew/apps/<key>/app.yaml` |
| `opscrew_app_remove` | `key` | dialog, typed key; refused while deployed and for the first app |
| `opscrew_env_add` | app, `name` | designs with cost, writes files |
| `opscrew_env_set` | app, `name`, one of `from`, `branch`, `runner` (+`runnerHost`), `build` | writes files |
| `opscrew_env_remove` | app, `name` | dialog, typed name; refused for prod, while deployed or promoted from |
| `opscrew_promote` | app, `to` | dialog with the promotion's hash |
| `opscrew_secrets_status`, `opscrew_values_list`, `opscrew_addon_status` | app, environment | read-only |
| `opscrew_portainer_status` | none | read-only |

## Design

- `src/runner.js`: rules for the new tools, and `toolScopes`, which says whether a tool takes the
  app, the environment, both or neither.
- `src/extension.js`: `manageActions` (tool, title, whether it changes something), `manage(kind)`
  with its native prompts, and `startRun` taking these kinds without requiring a design.
- `media/view.js`: an "Apps and environments" and a "Status" section under the inventory.

## Decisions

- `opscrew_env_add` gets only the name: different answers per environment need the interview,
  which the terminal still covers for this case.
- Add-on enabling and disabling, Portainer on and off, and setting plain values come in 0.13.0.
