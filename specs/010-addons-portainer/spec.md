# Add-ons, Portainer and app values 0.13.0 · spec

Continues the founder's instruction of 2026-12-18 with the remaining changes OpsCrew offers as MCP
tools. Nothing here needs a change in the core.

## User stories

1. **Turn an add-on on.** Pick Beszel, Grafana Cloud, monitoring, Gitea or Headscale, then answer
   only what that add-on needs:
   - Beszel: on this server through an SSH tunnel (default), at a subdomain behind Cloudflare
     Access (its name and the emails let in), or as an agent of the user's own hub (its address
     and public key, with `OPSCREW_BESZEL_TOKEN` saved).
   - Grafana Cloud: the Prometheus and Loki addresses and users, with
     `OPSCREW_GRAFANA_CLOUD_TOKEN` saved.
   - Monitoring: on the app's server or a server of its own. OpsCrew writes the plan; it is applied
     from the Infrastructure card.
   - Gitea: an optional admin email. Headscale: OpsCrew's defaults.
   OpsCrew shows each plan with its hash in an approval card before it changes the server.
2. **Turn an add-on off**, with the same approval. Deleting Beszel's history stays terminal-only.
3. **Portainer on** through an SSH tunnel (default) or at a subdomain behind Cloudflare Access;
   **Portainer off**, which keeps its data (deleting it stays terminal-only and is never sent).
4. **Set an app value:** a declared plain variable, its value, and whether to redeploy. OpsCrew
   refuses secrets and asks for approval.
5. A token an add-on needs is asked for before the run, through Manage Credentials, never in a
   text box of the add-on's form.

## Safety

- Every setting is checked in `src/runner.js`; Portainer's `deleteData` is not accepted.
- The add-on tokens join the credential allowlist (`OPSCREW_GRAFANA_CLOUD_*`, `OPSCREW_BESZEL_*`)
  and, like the others, reach only the run's own process.
- Plain values are not secrets; OpsCrew refuses secret-shaped values on its side too.
