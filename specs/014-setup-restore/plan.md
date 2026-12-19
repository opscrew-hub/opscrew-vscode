# Setup check, provider plugins, placement estimate and recovery restore 0.17.0 · plan

## Core facts (checked 2026-12-19)

| Tool | Inputs | Notes |
| --- | --- | --- |
| `opscrew_init_check` | `offline` | no app or environment; read-only |
| `opscrew_plugins` | none | no app or environment; read-only |
| `opscrew_placement_estimate` | `service`, `provider` (cloud id or `own`), `location` (cloud), `serverType` | reads the plan; writes nothing |
| `opscrew_secrets_restore` | `keyFile`, `from`, `onConflict` (`use-copy`, `keep-local`) | not a dialog tool; conflicts come back in `data.conflicts` with nothing written |

## Design

- `src/runner.js`: rules and scopes; `src/interview.js` exports the cloud provider ids.
- `src/extension.js`: the four actions; `restoreConflict` keeps a stopped restore for its project,
  app and environment.
- `media/view.js`: buttons in the Setup and Recovery copy sections; the conflict button in the Run
  card.

## Decisions

- Placement's provider list is the cloud providers the interview supports, plus `own`; the
  location is typed, since OpsCrew's catalogue decides what exists.
