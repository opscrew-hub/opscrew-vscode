# Runner machines, database standby, previews, domains and the recovery copy 0.14.0 · plan

## Core facts (checked 2026-12-19)

| Tool | Inputs | Notes |
| --- | --- | --- |
| `opscrew_runner_host_add` | `name`, `user`, `host`, `port`, `keyFile`, `harden` (ssh, firewall), `sshFrom` | no app or environment; host key and host plan in dialogs |
| `opscrew_runner_host_set` | `name`, `harden`, `noHarden`, `sshFrom` | dialog |
| `opscrew_runner_host_remove` | `name` | typed name |
| `opscrew_db_promote` | `db`, `planHash` | without the hash: plan only, `promotionHash` in its data |
| `opscrew_credentials`, `opscrew_preview_list` | none | read-only |
| `opscrew_domain_check` | `query`, `compare` | read-only, project only |
| `opscrew_secrets_folder` | `folder` (path or null) | this computer's setting |
| `opscrew_secrets_rotate` | `keyOut` | dialogs at each step; `backup` left as it is |

## Design

- `src/runner.js`: the rules (`isLocalPath`, `isParts`, `isAddresses`) and scopes.
- `src/extension.js`: `machineOptions(kind)`; `dbPlanned` keeps the plan's hash for its
  project, app and environment, cleared when another standby run starts.
- `media/view.js`: Runner machines, Database, Credentials, previews and domains, and Recovery copy
  sections; "Switch to the standby…" in the Run card after the plan.

## Decisions

- `opscrew_domain_check`'s `account` and `registrar` are not offered: compare covers the
  registrars set up, and an account choice is rare.
- The recovery key's `backup` stays as it is; changing it is a terminal step.
