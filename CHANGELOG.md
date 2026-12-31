# Changelog

## 0.18.0 · Preview

- With OpsCrew 0.2.18 or later, the steps that opened a terminal can run in the sidebar: the restore test, rolling back, restoring data, finishing the deployment, and planning or applying with OpsCrew's own questions (a hosting account's included). OpsCrew's questions open as VS Code pickers and inputs, its approvals are cards, and **Cancel** stops the command at that question; its report says what it did before. **Open terminal** stays available.
- The interview can ask about encryption at rest for every server provider, among its advanced settings.
- Your own Kubernetes cluster has its questions in the sidebar interview (OpsCrew 0.2.18 or later). OpsCrew reads your kubeconfig from its usual place, `~/.kube/config`.
- netcup and Proxmox VE start in the terminal interview, which asks for their server's details. The sidebar says so when you choose one.
- The production values are masked inputs, sent only to OpsCrew and never stored or shown.
- The interview asks the essential questions first, then **Customize advanced settings?**; otherwise OpsCrew's defaults or your saved answers apply. With OpsCrew 0.2.18 a server you have, Portainer, a Kubernetes cluster and a hosting account aren't asked for a budget or region, and serverless targets not for a region. An older OpsCrew still needs the budget.
- Applying from the sidebar passes every plan OpsCrew 0.2.18 returns, the new kinds included.
- With an older OpsCrew, or for a step OpsCrew runs only in a terminal (such as a declined password), the Run card says so and opens the same command in a terminal.

## 0.17.0 · Preview

- **Setup check…** runs OpsCrew's preflight in the sidebar, fully or offline, with your saved credentials. **Provider plugins** lists the managed-cloud plugins.
- **A service on its own server…** estimates the cost and delay of moving one service to its own server. Nothing is written.
- **Restore from the copy…** rebuilds OpsCrew's local files from the recovery copy with your key file. Files changed on both sides stop it with nothing written, and you choose which side to keep in the Run card.

## 0.16.0 · Preview

- Design for a server you have, your Portainer, a hosting account or a serverless service in the sidebar. **Compare options** shows OpsCrew's option in the Run card, with a server's SSH host key confirmed in a card, and **Save this design…** saves exactly that option. Nothing is created or deployed.

## 0.15.0 · Preview

- The interview in the sidebar covers every target OpsCrew offers: a server you have, your Portainer, a hosting account (once its credentials are saved), serverless and managed services, and apps with additional component questions. Each target's follow-up questions appear only when it is chosen.
- A saved server or Portainer address stays out of the sidebar: leave the answer empty to keep it.
- These targets save through OpsCrew in the Run card. Trusting a Portainer's certificate is a card with its fingerprint.
- **Manage Credentials** accepts hosting-account credentials (`OPSCREW_HOSTING_*`, `OPSCREW_SFTP_*`).

## 0.14.0 · Preview

- Set up a runner machine over SSH (the SSH agent or a key file's path, optional hardening and firewall), change its hardening or remove it. OpsCrew asks you to confirm the host key and approve each plan in the sidebar.
- Switch the app to its database's standby: OpsCrew's plan first, then the switch for exactly that plan, with the server name typed.
- See the credentials and their age, the pull-request previews and a domain's availability with prices. All read-only.
- Set a folder outside the repository for the recovery copy, and make a new recovery key saved outside the repository.

## 0.13.0 · Preview

- Turn add-ons on and off in the Inventory tab: Beszel (on this server, at a subdomain behind Cloudflare Access or as an agent of your hub), Grafana Cloud, monitoring, Gitea and Headscale. Each asks only what it needs, and OpsCrew asks for your approval before it changes the server.
- Turn Portainer on (through an SSH tunnel or at a subdomain) and off. Its data stays; deleting it remains terminal-only.
- Set a declared plain app value, optionally redeploying.
- Save the Grafana Cloud and Beszel tokens with **Manage Credentials**. The sidebar asks for a missing token before the run.

## 0.12.0 · Preview

- Manage apps and environments in the Inventory tab: add an app from a folder of the repository, remove a further app, add an environment designed like prod with its cost, change how an environment deploys, promote to an environment and remove one. OpsCrew asks for your approval in the sidebar before it removes or promotes anything.
- Status views in the sidebar: the app's values (plain values only), the recovery copy, add-ons and Portainer. All read-only.
- After a change, the Run card offers **Reload inventory**.

## 0.11.0 · Preview

- Live checks run in the sidebar: **Check status**, **Verify deployment**, **Show logs…**, **Check for drift**, **Security check…** and **Advice**. The Run card shows OpsCrew's progress and its report; none changes the deployment, and **Stop** ends one at once.
- Show logs offers a time range, the failed version's lines or another service. The security check offers a quick, offline or deep check.
- **Recover… → List snapshots** shows the snapshots in the sidebar. Rolling back, restoring and the restore test stay in reviewed terminals until OpsCrew's CLI can show them in the sidebar.
- **Plan choices…** sets the answers OpsCrew asks for while planning: the IaC engine, password logins, a public Portainer image, tokens to resend, the GitHub Pages verification value and skipping the other-apps check. They go with the plan and again with its apply. Nothing is chosen for you.

## 0.10.0 · Preview

- Plan and apply in the sidebar. OpsCrew's progress appears step by step in a Run card, and each approval it asks for appears there as a card with Approve and Decline. A plan that deletes or replaces something needs the name OpsCrew asks for typed before Approve is enabled. OpsCrew checks every answer again.
- Apply uses every plan the sidebar made, under the names OpsCrew returned, or the newest saved plan made in a terminal. A changed plan is refused.
- Save provider, Cloudflare, GitHub and Portainer credentials with **OpsCrew: Manage Credentials** or the Infrastructure card. Values stay in VS Code's secret storage (Windows Credential Manager on Windows), are never shown again and go only to the OpsCrew process of a plan or apply run.
- When the deploy secrets still need production values, **Finish in terminal…** opens the reviewed `opscrew provision` terminal, where OpsCrew asks for them.
- **Use a terminal…** keeps planning and applying in a terminal for choices OpsCrew asks only there. Rollback, restore and live checks stay in reviewed terminals.

## 0.9.0 · Preview

- Apply the reviewed infrastructure plan. OpsCrew runs for exactly that hash, shows the plan again in the terminal and asks you to approve it. Deletes and replaces still need the app's name typed.
- Recover from the Deployment card: list snapshots, test a restore in a throwaway copy, roll back the release or restore data from a snapshot. Each states its consequences first and OpsCrew asks again in the terminal.
- A plan that changes, is applied or is superseded while you review it is refused.

## 0.8.0 · Preview

- Follow the deployment in the Workflow tab: the last recorded result, time and summary of preparing, provisioning, DNS, securing and verifying.
- Check status, verify the deployment and show logs with secrets masked, each in a reviewed terminal for the selected app and environment.
- Recorded history is labelled as such and never presented as a live check. A failed phase points to the logs and to the terminal's rollback and restore.

## 0.7.0 · Preview

- Plan the infrastructure from the sidebar. OpsCrew runs `provision --plan-only` in a reviewed terminal and changes nothing.
- See the newest saved plan in the Workflow tab: resources to create, update, replace and delete, failed policy checks and a short hash.
- Review every resource change and failed policy in a searchable, read-only list. Applied, superseded and outdated plans are labelled.
- Applying stays in OpsCrew's terminal flow.

## 0.6.0 · Preview

- See a native VS Code diff for each planned file OpsCrew has prepared, compared with the default branch or the last commit. Files with no change open their plan entry.
- Prepare changes with OpsCrew from the sidebar. Templates only is the default. The Code-change agent is a separate, labelled choice.
- Open the pull request for OpsCrew's prepared commit. OpsCrew still asks before committing, pushing and opening it.
- Try the planned-file diff in the sample.

## 0.5.0 · Preview

- Review paths, reasons and status in the saved plan. Select an item to jump to its YAML entry.

## 0.4.1 · Preview

- Find common npm installations and open manual setup instructions from the CLI picker. The CLI stays a separate install.
- Keep the sample on the welcome screen and in the Command Palette. Change an existing CLI selection from the palette.

## 0.4.0 · Preview

- Run the offline repository scan and model-free app analysis directly from the sidebar.
- See severity counts, skipped scanners, analysis totals and when a fresh result cannot be verified.
- Open the report, retry manually or choose a terminal when more diagnostics are needed.

## 0.3.0 · Preview

- Compare cloud designs with monthly costs, resources, budget fit and trade-offs.
- Recheck the choices, app, environment and existing files before saving a plan.
- Try the sample designs with no network calls or writes.

## 0.2.0 · Preview

- Complete a cloud requirements interview in the sidebar or try it with a sample app.
- Edit answers from the review, skip DNS when there is no domain, and confirm the shared requirements file before saving.
- Stop when project files or choices change. Keep unsupported setups in the terminal.

## 0.1.0

- Add a standalone OpsCrew sidebar with local project switching, app and environment selection and a guided sample.
- Discover local workflow reports and plans, including shared app requirements.
- Read inventory through the local OpsCrew MCP server.
- Launch reviewed scan, analysis, requirements and design commands in VS Code terminals.
- Surface high and critical findings from the local scan report.
