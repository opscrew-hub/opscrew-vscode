# The interview's essential questions 0.18.0 · spec

Follows OpsCrew's interview changes of 2026-12-21 (core #484 and #485, shipping in CLI 0.2.18):
the interview asks only the essential questions unless the person customizes the advanced ones,
and skips what doesn't apply to the chosen target.

## User stories

1. The sidebar asks the essential questions, then **Customize advanced settings?**. Choosing yes
   adds uptime, how bad losing data would be, image signing, deploy tags, encryption and a server's
   connection options. Otherwise OpsCrew's defaults or the saved answers apply.
2. A server you have, Proxmox, your Portainer, your Kubernetes cluster and a hosting account are
   not asked for a budget or a region; a serverless target is not asked for a region. With a CLI
   before 0.2.18, which requires a budget on every target, the budget is still asked.
3. Encryption at rest is asked only for an app on one server (a cloud server or one you have).
4. The same interview works with CLI 0.2.17 and 0.2.18.
5. A Kubernetes cluster's own questions appear when it is chosen (CLI 0.2.18). netcup and Proxmox VE
   need server details OpsCrew asks for only in its terminal interview, and the sidebar says so when
   one is chosen.

## Safety

- The customize step is never saved. Unasked required settings (uptime, data) get OpsCrew's own
  question defaults, as OpsCrew's `defaultAdvancedAnswers` does; optional ones and a server's own
  options are left out, which keeps a saved answer or lets OpsCrew decide from the server's address
  and the domain.
