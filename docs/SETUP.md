# Using OpsCrew in VS Code

## Install the extension

Download the VSIX from [GitHub Releases](https://github.com/opscrew-hub/opscrew-vscode/releases/latest). In a local desktop VS Code window, press Ctrl+Shift+P on Windows or Linux, or Cmd+Shift+P on macOS. Choose **Extensions: Install from VSIX...** and select the file. Reload the window if prompted.

Select the cube icon in the Activity Bar. You can also run **OpsCrew: Open Project Dashboard**. The sidebar is intended for a trusted, local checkout. WSL, SSH, VPN software and a server desktop are unnecessary.

## Install the CLI manually

Skip this step if you only want to inspect files or try the sample. This preview ships separately from the OpsCrew CLI. Opening the sidebar never installs software.

1. Install [Node.js](https://nodejs.org/) 22.9 or newer with npm. Use the standard installer location. On Windows, open a fresh terminal after installation.
2. If you already have OpsCrew, check its version first. Otherwise run the install command below. Use npm.cmd instead of npm in PowerShell if script execution is restricted.

    ```sh
    node --version
    npm install -g opscrew
    opscrew --version
    ```

3. In a trusted local project, click **Select installed CLI** or run **OpsCrew: Select CLI Installation** in the Command Palette. Review the full path and choose **OpsCrew (npm)**. The extension remembers this selection on your computer. Use the same command to switch installations later.
4. If you use a custom npm prefix, run `npm root -g`. Select **Browse for a trusted dist/opscrew.js file…** and open `opscrew/dist/opscrew.js` under that directory. On Windows a common path is `%APPDATA%\npm\node_modules\opscrew\dist\opscrew.js`. Select the JavaScript entry point, not the command wrapper.
5. Run **OpsCrew: Load OpsCrew Inventory**. An undeployed project may have no saved environments or plans. You can still start with an offline scan.

Developers can select a trusted plugin snapshot or a built CLI under `packages/cli/dist/opscrew.js`. Never select a script from an unfamiliar checkout. A chat client, model API key and cloud credentials are unnecessary for offline scans, deterministic analysis and local inventory.

## Try the sample safely

From the empty view, choose **Explore a sample project**. An existing project shows the same walkthrough under **OpsCrew: Explore Sample Project** in the Command Palette. The sample contains two environments and a runner. Select **Inventory**, then **Workflow → Try interview**. Enter a budget, choose a provider, and finish the sample. Select any row in the review to edit it. No files are written, commands run or credentials requested. Choose **Exit sample** to return.

## Select a local project

The project picker includes local folders open in VS Code. Use the plus icon to add a different repository without changing your editor. The extension remembers up to 30 selected folder paths in this VS Code profile. Removing a recent project leaves its files intact. An open workspace folder remains listed until you close it.

Select the repository root that contains `opscrew/`. For an uninitialized project, start with its root folder. The app picker distinguishes the main app from entries under `opscrew/apps/`. The environment selector follows production files and the corresponding `environments/<name>/` directories. A project with no plans can still start at the first step.

## Work through a project

1. **Scan repository** runs `opscrew scan --offline`. It writes `opscrew/SECURITY_SCAN.md` and local scan state. The offline scan skips online dependency checks. Missing external scanners can also reduce coverage. Check the report, including any high or critical findings, before relying on it.
2. **Analyze app** runs `opscrew analyze --no-ai` for the selected app. Inspect the generated architecture files and correct any assumptions about the start command or services.
3. **Set requirements → Start interview** opens a sidebar questionnaire for every target OpsCrew offers: a cloud server, a server you have, your Portainer, a hosting account or a serverless service. Check the installation, folder and app before allowing OpsCrew to load questions. **Interview in terminal** remains available.
4. **Design deployment → Compare options** shows monthly cost, source, budget fit and server resources for each cloud option. Expand **Cost and trade-offs** for the breakdown. Choose **Review and save** and confirm the selected app, environment and destination. OpsCrew writes a plan and stops. For a server you have, your Portainer, a hosting account or a serverless service, **Compare options** runs OpsCrew's design in the Run card instead: it offers one option, or says why the target doesn't fit, and asks you to confirm a server's SSH host key in a card when it connects for the first time. **Save this design…** in the Run card asks first, then saves exactly that option. **Design in terminal** remains available.
5. **Review plan** opens the existing plan in VS Code. Check service configuration, storage, security, estimated cost and the requested changes. Use **Review planned files** to check the app changes, then **Prepare changes** when you are ready. Infrastructure approval stays in the OpsCrew terminal flow.

For the first two steps the sidebar shows the running action. A scan with skipped scanners has limited coverage. Use **Open report** for the detail or **Run again** for a fresh check. A checkmark means the report exists. A failed run or an unchanged file cannot confirm a new result. For raw diagnostics use **Run in terminal** or the matching entry in **Files**. The built-in checks pass no model keys or provider credentials from your shell.

When you choose a terminal, it stays visible so you can inspect its output. Close it or refresh the sidebar after the command exits. Workflow progress comes from the presence of files. A command that reports findings can still create a report. Files can predate the most recent code changes. Use **Files** to reopen reports and rerun steps.

## Review and save requirements

Use **Next** and **Back** to move between questions. After the essential questions, **Customize advanced settings?** adds uptime, how bad losing data would be, image signing, deploy tags, encryption and a server's connection options; otherwise OpsCrew uses its defaults, or your saved answers. A target you already pay for isn't asked for a budget or region. Pick a folder when OpsCrew finds several. Enter a positive monthly budget in EUR or USD. A domain is optional. **Decide later** also clears the DNS selection. Use the keyboard with Tab, arrow keys and Enter. Choose a row under **Review requirements** to edit its answer.

Check the app and destination above the questions. The file is shared across environments for this app. Selecting staging does not create a staging override. Use **Save requirements** and confirm the separate VS Code prompt. OpsCrew may check repository visibility with GitHub at load and save. It may update analysis when choosing an app folder. No infrastructure changes run. Close any completed workflow terminal before starting the interview.

Choosing a server you have, your Portainer or a hosting account shows its follow-up questions. A saved server or Portainer address is never shown: leave the answer empty to keep it. A hosting account is offered once its credentials are saved with **Manage Credentials** (`OPSCREW_HOSTING_URL`, `OPSCREW_HOSTING_USER` and `OPSCREW_HOSTING_TOKEN` for a panel, `OPSCREW_SFTP_HOST`, `OPSCREW_SFTP_USER` and `OPSCREW_SFTP_KEY` over SFTP). These targets save through OpsCrew in the Run card, which shows OpsCrew's checks. Saving a Portainer's answers asks you to trust its certificate in a card with its fingerprint: compare it with your Portainer's before choosing **Trust this certificate**. Saved credentials go only to the OpsCrew process that loads or saves the answers.

Use **Files → Edit shared requirements** to revisit supported saved answers. When the installed build omits the encryption question, use **Interview in terminal** to change that preference. The sidebar leaves it out of the answers. Regenerate an existing design after changing requirements.

The draft stays in memory until you close the interview. The extension rechecks questions, choices, project scope, analysis and shared requirements before submitting. On a conflict, cancel and start again. If the outcome is unknown, inspect **Files** before retrying. The extension passes reviewed answers to the local CLI in a temporary JSON file outside the repository and removes it after the command finishes.

## Compare and save a design

Use **Workflow → Compare options** after saving requirements, or **Files → Compare options** to revisit an existing plan. The sidebar checks the app’s shared requirements and selected environment overrides before loading a quote. It supports standard cloud servers. Existing servers and other setups that need host inspection or extra approvals stay in the terminal.

Published estimates can be out of date. The sidebar does not pass provider tokens from the shell to OpsCrew. Check the date and VAT display. Missing prices disable selection. Review third-party costs separately. A recommendation does not select a plan.

The confirmation identifies the file to create or update. If the quote, requirements or plan changes before the final check, reload the comparison. If a save cannot be confirmed, inspect Files before retrying. Use **Review plan** to open the resulting YAML. No infrastructure is applied.

## Review and prepare app changes

Under **Files**, choose **Review planned files** below the deployment plan. The list shows each file the plan names, with its status, kind and reason, and whether Git has a change for it.

- **New file** or **changed** opens VS Code's diff editor. On a branch, the comparison is with the merge base of the default branch (`origin/HEAD`, otherwise `main`). On the default branch it is with the last commit, so uncommitted preparation still shows.
- **No diff** means OpsCrew has not prepared that file yet, or it already matches. Selecting it opens its entry in the plan. The file button on every item opens the plan entry too.
- Diffs use VS Code's built-in Git extension. If it is disabled or the project is not a Git repository, every item opens its plan entry.

**Prepare changes** runs `opscrew adapt --no-push` in a terminal after you review the command. Your working tree must be clean. OpsCrew creates a branch such as `opscrew/prepare-deploy`, writes the files and asks before committing. **Templates only** adds `--no-ai` and calls no model. **Templates and Code-change agent** uses your configured model for the remaining changes. It can edit other files and costs up to USD 3 by default.

**Open pull request** appears only on OpsCrew's prepared branch while its commit is not yet pushed. It runs `opscrew adapt --no-ai`, which pushes the commit and opens the pull request, asking before each step. To reject a change, decline the commit in the terminal or discard it in Source Control. The sidebar never commits, pushes or discards anything itself.

## Plan and review infrastructure

Once a deployment plan exists, the **Workflow** tab shows an **Infrastructure** card.

### Save your credentials

OpsCrew needs your cloud provider's token (for example `HCLOUD_TOKEN`), or `PORTAINER_API_KEY` for your Portainer, to plan and apply. Choose **Add credentials…** on the card, or run **OpsCrew: Manage Credentials**, pick the variable OpsCrew's guide names and paste its value. The value is stored in VS Code's secret storage (Windows Credential Manager on Windows) and never shown again. The sidebar passes it only to the OpsCrew process of one plan or apply run, which ends with the run. It never reaches the sidebar's page, a terminal or a file. Only provider, Cloudflare, GitHub and Portainer variables are accepted. GitHub can also use the GitHub CLI's login. Pick a saved name to replace or remove it.

### Plan

**Plan infrastructure** runs OpsCrew's planner. A **Run** card shows each step as OpsCrew reports it. OpsCrew writes the generated infrastructure files and saved plans under `.opscrew` and changes nothing. When it finishes, **OpsCrew's report** shows each plan with its changes, cost, policy results and hash.

The card then shows the newest saved plan for the selected app and environment: how many resources it creates, updates, replaces and deletes, whether it deletes or replaces anything, failed policy checks and the first characters of its hash. **Review changes** lists failed policies first, then each resource change. The list is read-only and searchable.

- **Already applied** means OpsCrew recorded applying this plan.
- **Superseded** means a newer plan of the same kind exists.
- **Plan again** means the deployment plan changed after this plan was made.

### Apply and approve

**Apply this plan** (after a sidebar plan) or **Apply** (for the newest saved plan) runs OpsCrew for exactly those plans. Before it changes anything, OpsCrew asks for your approval, and the Run card shows the request: what it changes and the plan's hash. Choose **Approve** or **Decline**. When a plan deletes or replaces something, type the name OpsCrew asks for; **Approve** stays disabled until it matches, and OpsCrew checks it again. A notification tells you when OpsCrew is waiting. **Decline** stops the run there; plans you approved before it in the same run stay applied. Keep VS Code open until the run finishes.

Applying changes real infrastructure and can cost money. When the deploy secrets still need your production values, the card says so: **Finish deployment…** runs `opscrew provision`, which finds no infrastructure change, then asks for the values and stores them in GitHub. With OpsCrew 0.2.18 or later choose **Run in the sidebar**: each value is a masked input, sent only to OpsCrew and never stored or shown. **Use a terminal instead** on its card stops before any change. **Open terminal** runs it in a terminal.

### Plan choices

When OpsCrew's report asks you to choose something, set it with **Plan choices…** and plan again:

- **IaC engine:** automatic, OpenTofu or Terraform.
- **Password logins:** on a server you have, turn them off or keep them.
- **Portainer image:** whether the app's image is public.
- **Resend tokens:** after you rotated the repository or registry token your Portainer uses.
- **GitHub Pages verification:** the value OpsCrew asked for.
- **Skip the other-apps check:** approves nothing; OpsCrew still asks before each change.

The card lists the choices set. They apply to the selected app and environment, are sent with the next plan and again with its apply, as OpsCrew requires, and last until VS Code closes. Changing a choice drops a sidebar plan made with the old ones; plan again. Nothing is chosen for you.

**Use a terminal…** plans or applies with OpsCrew's own flow, which asks every question OpsCrew has, for example on a hosting account. With OpsCrew 0.2.18 or later choose **Run in the sidebar** (or **Apply in the sidebar**): each question opens a VS Code picker or input, each approval is a card, and a plan made this way offers **Apply this plan…** in the Run card. **Open terminal** uses your terminal and its environment instead.

## Follow the deployment

The **Deployment** card in the **Workflow** tab shows OpsCrew's local record for the selected app and environment: the last result of **Prepare app**, **Provision**, **DNS**, **Secure** and **Verify**, when it was recorded and OpsCrew's summary. It is history from this computer, not a live check. A run that stopped, for example after a disconnect, keeps its last recorded result until OpsCrew runs that step again.

For a fresh observation, use the live checks. Each runs in the sidebar with your saved credentials, shows OpsCrew's progress and its report in the Run card, and changes nothing in the deployment. **Stop** ends a check at once.

- **Check status** shows each component and where a move stands.
- **Verify deployment** checks DNS, HTTPS, health, headers and the last deploy from outside, and writes `opscrew/RUNBOOK.md`.
- **Show logs…** reads the latest lines with secrets masked. Choose a time range, the lines a new version printed before it failed its checks, or another service such as a worker, cron or edge.
- **Check for drift** compares the deployment with the plan: cloud and Cloudflare resources, unapplied changes, generated files and the server or Portainer setup. To undo drift, plan and apply again.
- **Security check…** re-runs the scan and policies, checks the server's hardening and probes its ports from outside, and writes `opscrew/SECURITY_REPORT.md`. **Deep check** adds Lynis, ssh-audit and testssl.sh and takes longer.
- **Advice** lists what OpsCrew suggests changing (size, backups, updates, expiring tokens) with figures. Applying a proposal stays in the terminal: `npx opscrew advise --apply <id>`.

When a phase failed, start with the logs. After provisioning, **Recover…** offers the steps below. Each that changes something offers **Run in the sidebar** (OpsCrew 0.2.18 or later) or **Open terminal**. In the sidebar OpsCrew's questions open as VS Code pickers; a closed one reopens with **Answer…** on the Run card, and **Cancel** stops the command at that question; its report says what it did before. Its approvals are cards. With an older OpsCrew the Run card says so and offers **Open in terminal**.

- **List snapshots** shows each snapshot's ID in the Run card. Read-only.
- **Test a restore** (`opscrew restore --drill`) restores the latest snapshot into a throwaway copy with no internet, checks the app and removes the copy. Type `<app>-drill` to confirm.
- **Roll back the release** (`opscrew rollback`) returns to the previous version. OpsCrew shows the version and how it treats the database before you confirm.
- **Restore data from a snapshot…** (`opscrew restore <id>`) asks for the snapshot ID. Everything written since the snapshot is lost. OpsCrew copies the current data first and asks you to type the app's name.

## Understand the inventory

Choose **Inventory → Load inventory**. The dialog identifies the local project and the selected OpsCrew installation. Accept only if you trust both. The extension starts the local MCP process and allows three read-only requests.

- `opscrew_app_list` lists the project’s apps.
- `opscrew_env_list` identifies environments, deployment targets, sources, runner selection and locally recorded deployment state.
- `opscrew_runner_host_list` lists known runner names, architecture and Docker information.

No server addresses, keys or tokens are sent to the sidebar. Inventory does not call a live status tool. A deployment marked **Recorded** may be incomplete. A runner can exist without being online. **Refresh project files** returns to local file discovery. Choose **Load inventory** again for a fresh OpsCrew snapshot.

## Manage apps and environments

The **Inventory** tab's **Apps and environments** section works on the selected app and environment. Each action runs OpsCrew in the sidebar and shows its report in the Run card. After a change, choose **Reload inventory**.

- **Add an app…** asks for a short key and the app's folder inside the repository. OpsCrew checks the folder and that the names are free, and writes `opscrew/apps/<key>/app.yaml`. Then answer its interview and design it with the new app selected.
- **Remove app…** (not the first app) removes the app's OpsCrew files and local data. Its folder and code stay. OpsCrew refuses while the app is deployed: remove its deployment first with `opscrew destroy --app <key>` in a terminal. Type the app's key in the approval card.
- **Add an environment…** designs a new environment like prod, with OpsCrew's recommended option and its cost. Nothing is deployed: plan and apply it with the environment selected. For different interview answers, add it in a terminal (`opscrew env add`).
- **How <env> deploys…** changes one setting: deploy from main or another environment, the branch it follows, where its deploy runs (GitHub Actions, the app's server, this computer or a registered runner machine) or where its image builds.
- **Promote to <env>…** (not prod) deploys the image or build of the environment it is promoted from. OpsCrew checks the source and shows what it deploys, with its hash, in the approval card.
- **Remove <env>…** (not prod) removes the environment's files and local data. OpsCrew refuses while it is deployed or another environment is promoted from it. Type its name in the approval card.

## App values, add-ons and Portainer

The same tab has these sections. Every change runs OpsCrew in the sidebar, and OpsCrew asks for your approval in the Run card before it changes anything.

- **Show app values** lists the app's declared variables, with plain values only and never secrets. **Set an app value…** sets one declared plain variable (`secret: false`), optionally redeploying. OpsCrew refuses secrets and secret-shaped values: set those in a terminal with `opscrew values set`.
- **Turn an add-on on…** asks only what the add-on needs:
  - **Beszel:** on this server through an SSH tunnel, at a subdomain behind Cloudflare Access (its name and the emails let in), or as an agent of your own hub (its address and public key). The agent needs `OPSCREW_BESZEL_TOKEN` saved under credentials.
  - **Grafana Cloud:** your stack's Prometheus and Loki addresses and users. Save `OPSCREW_GRAFANA_CLOUD_TOKEN` first.
  - **Monitoring:** on the app's server (4 GB of memory or more) or a server of its own. OpsCrew writes the plan; apply it from the Infrastructure card.
  - **Gitea:** an optional admin email. **Headscale:** OpsCrew's defaults.

  Other settings keep OpsCrew's defaults. To change one, use `opscrew addon enable` in a terminal.
- **Turn an add-on off…** removes it from the server. Deleting Beszel's history is terminal-only.
- **Turn Portainer on…** through an SSH tunnel, or at a subdomain behind Cloudflare Access. Its admin password stays on this computer. **Turn Portainer off…** keeps its data; deleting it is terminal-only (`opscrew portainer disable --delete-data`).
- **Add-on status**, **Portainer status** and **Recovery copy status** (the encrypted copy of OpsCrew's local files) are read-only.

When a token is missing, the sidebar asks you to save it with **Manage Credentials** first.

## Runner machines, the database standby and the recovery copy

- **Set up a runner machine…** asks for its name, address, SSH user and port, and how OpsCrew logs in: the SSH agent or a key file. OpsCrew reads the key file; the sidebar sends only its path. Optionally harden SSH and turn on a firewall, with the addresses that may reach SSH. OpsCrew asks you to confirm the machine's host key and approve its setup plan in the Run card. Then choose the machine under **How <env> deploys…**.
- **Change hardening…** turns SSH hardening or the firewall on or off. **Remove a runner machine…** undoes OpsCrew's setup and forgets the login; type its name to approve.
- **Switch to the standby…** first shows OpsCrew's plan for switching the app to its database's standby. Nothing changes. After reading it, choose **Switch to the standby…** in the Run card: OpsCrew promotes the standby for exactly that plan and asks you to type the server name. The old primary stops for good.
- **Credentials and their age** lists the environment's credentials and your tokens with their dates, never a value. Rotate one in a terminal: `npx opscrew rotate <name>`.
- **Previews** lists the pull-request previews of a preview environment. **Check a domain…** shows whether a domain can be bought, with prices, at Cloudflare or every registrar set up. Buying or connecting one stays in a terminal.
- **Recovery copy folder…** sets a folder outside the repository, such as a synced drive, that also gets the recovery copy, or stops it. **New recovery key…** writes a new key once to a file you choose outside the repository, re-encrypts the copy and proposes it in a pull request. OpsCrew asks for your approval at each step.
- **Restore from the copy…** rebuilds OpsCrew's local files on this computer from the encrypted recovery copy, with your key file (kept outside the repository; OpsCrew reads it, the sidebar never does), from the repository's copy or another one. When a file changed on both sides, nothing is written: choose **Choose which side to keep…** in the Run card. Replacing this computer's files asks first.
- **Setup check…** runs OpsCrew's preflight (Git, OpenTofu or Terraform, ssh, tokens, scanners), fully or offline, with the credentials you saved. **Provider plugins** lists the managed-cloud plugins. **A service on its own server…** estimates the monthly cost and delay of moving one service, such as the database, to a server you have or a new cloud server. All three are read-only.

## Troubleshooting

| Symptom | What to check |
| --- | --- |
| Sidebar unavailable | Use a trusted local desktop window and enable the extension in the active profile. |
| No apps or plans appear | Pick the repository root. Check whether the artifacts exist and refresh. Symlinked reports are deliberately skipped. |
| Node.js cannot be found | Use a standard Node.js installation under Program Files on Windows or a supported system bin directory on Linux or macOS. |
| Inventory fails | Check the selected build, project location and MCP compatibility. No provider API token is required to enumerate local records. |
| Step still appears after a command | Inspect the terminal output, then refresh. Confirm the app and environment selections. |
| Actions do not run in the sample | Exit the sample and select your local repository. |

## Privacy and removal

The sidebar stores recent paths and the selected CLI installation in VS Code's local extension storage. Its webview loads packaged assets only. Project file discovery checks known paths and reads the beginning of the scan report for severity totals. It does not print raw tool responses in the webview. A selected CLI is executable code with your local user privileges. Workflow terminals inherit your normal VS Code environment. Review prompts before proceeding and never paste credentials into issue reports.

Uninstalling the extension does not remove project files, delete infrastructure or stop externally managed deployments.
