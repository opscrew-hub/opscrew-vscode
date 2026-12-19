# Add-ons, Portainer and app values 0.13.0 · plan

## Core facts (checked 2026-12-19)

- `opscrew_addon_enable` (`packages/mcp-server/src/tools/addons.ts`): kinds monitoring, gitea,
  headscale, beszel, grafana-cloud. Beszel and Grafana Cloud need `OPSCREW_BESZEL_TOKEN` /
  `OPSCREW_GRAFANA_CLOUD_TOKEN` in the MCP server's environment, or a kept copy. Monitoring only
  writes the plan. Beszel's rules are in `packages/agents/src/addons/settings.ts`: agent mode needs
  hub URL and key and no subdomain; a subdomain needs a name and at least one email.
- `opscrew_addon_disable`: the kind only.
- `opscrew_portainer_enable`: `subdomain`, `allowEmails`, `skipOtherAppsCheck`; takes no app or
  environment. `opscrew_portainer_disable`: `deleteData` is refused over MCP anyway.
- `opscrew_values_set`: `values` (declared `secret: false` names to values), `redeploy`.

## Design

- `src/runner.js`: rules for the five tools, scopes for Portainer, the two token prefixes.
- `src/extension.js`: `addonOptions(kind)` with one native prompt per setting; `needToken` sends
  the user to Manage Credentials when a token is missing.
- `media/view.js`: App values, Add-ons and Portainer, Recovery copy sections.

## Decisions

- Gitea's database, webhook path, Headscale's version, base domain and admins, monitoring's
  retention and Grafana's log sampling are left to OpsCrew's defaults. If OpsCrew asks for one,
  its report says which; the terminal covers it.
