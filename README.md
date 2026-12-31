# OpsCrew for VS Code

Open the OpsCrew sidebar to see what a project already has, which step comes next, and where its plans and reports live. Switch between projects without replacing the editor window.

[Download the VSIX](https://github.com/opscrew-hub/opscrew-vscode/releases/latest) · [Installation and usage](docs/SETUP.md) · [OpsCrew](https://opscrew.dev/) · [Deployment guides](https://docs.opscrew.dev/) · [CLI source](https://github.com/opscrew-hub/opscrew)

<p>
  <img width="245" src="docs/workflow.png" alt="OpsCrew sample project with the current requirements step expanded">
  <img width="245" src="docs/interview.png" alt="Guided interview with keyboard-accessible traffic estimates">
  <img width="245" src="docs/comparison.png" alt="Deployment options with monthly estimates and budget fit">
</p>

## Try it

1. In desktop VS Code 1.96 or later, run **Extensions: Install from VSIX...** and choose the downloaded file.
2. Open **OpsCrew** in the Activity Bar, or run **OpsCrew: Open Project Dashboard**.
3. Choose **Explore a sample project** in an empty window, or **OpsCrew: Explore Sample Project** in the Command Palette from an open project. Choose **Try interview** to practice selecting a provider, setting a budget and editing your answers before review. No CLI or credentials are needed for the sample.
4. Choose **Exit sample** and select a trusted local repository. Pick an app and environment if the project has several.

## What the sidebar does

Under **Project files**, choose **Review planned files** below a saved deployment plan. Search by path, reason or status. A file that OpsCrew has prepared opens in VS Code's diff editor. Other files open their entry in the plan. **Prepare changes** and **Open pull request** are separate actions, and OpsCrew asks again before each commit, push and pull request.

| View | What you can do |
| --- | --- |
| Workflow | Run an offline scan, see which checks were skipped, analyze the app without a model, answer the interview, compare designs, review the plan, plan the infrastructure without changing it, and follow the recorded deployment with live status, verify and log checks. |
| Inventory | Browse apps and environments. Load local OpsCrew records for deployment targets, sources, runners and recorded deployment state. |
| Files | Open reports and plans in the editor. Review planned file diffs, prepare changes and open the pull request. Repeat completed steps after reviewing the proposed command. |

The sidebar focuses on planning. A checkmark means a file is present. A recorded deployment can be partial or stale. Neither is a live health check. The sidebar can plan infrastructure and apply exactly the reviewed plan. OpsCrew reports each step in the sidebar and asks for each approval there, with Approve and Decline, and a typed name before anything is deleted or replaced. Provider tokens stay in VS Code's secret storage and go only to OpsCrew while it plans or applies. Recovery runs through OpsCrew, in the sidebar (OpsCrew 0.2.18 or later) or in a terminal, and OpsCrew shows the consequences and asks you to confirm. The sidebar never answers an approval for you, never passes `--confirm` or `--yes`, and has no destroy action. It never commits or pushes by itself. The regular OpsCrew approval flow remains responsible for infrastructure changes.

## Local integration

You can inspect files and explore the sample immediately. For live inventory and workflow steps, install Node.js 22.9 or newer in a standard location, then run `npm install -g opscrew` and `opscrew --version` in a terminal. In a trusted local window, run **OpsCrew: Select CLI Installation** and choose **OpsCrew (npm)** or a trusted local installation. If the list is empty, [locate the entry point manually](docs/SETUP.md). The extension includes no CLI and never installs one at startup.

Inventory runs the selected OpsCrew MCP server over local stdio and requests only the app, environment and runner lists. The sidebar can also request questions for the selected app. Review and save shared requirements in the sidebar; netcup and Proxmox VE start in the terminal interview. Terminal actions show the working directory, installation, arguments and expected effects before launching. Interactive steps can use external services depending on your choices. See the [setup guide](docs/SETUP.md) for the boundaries.

## Roadmap

The [CLI-to-GUI roadmap](specs/roadmap.md) is covered from the [requirements interview](specs/001-gui-interview/spec.md) through [design comparison](specs/002-design-comparison/spec.md), [local checks](specs/003-local-checks/spec.md), [planned file review](specs/004-planned-files/spec.md), [infrastructure review and apply](specs/005-infra-review/spec.md), [deployment progress and recovery](specs/006-deploy-progress/spec.md), [approvals in the sidebar](specs/007-sidebar-approvals/spec.md), [live checks and plan choices](specs/008-sidebar-checks/spec.md), [apps and environments](specs/009-apps-environments/spec.md), [add-ons, Portainer and app values](specs/010-addons-portainer/spec.md), [runner machines, the database standby and the recovery copy](specs/011-machines-recovery/spec.md), [the interview for every target](specs/012-interview-all-targets/spec.md), [design for every target](specs/013-design-all-targets/spec.md), [the setup check and recovery restore](specs/014-setup-restore/spec.md), [OpsCrew's own commands in the sidebar](specs/015-cli-events/spec.md) and [the interview's essential questions](specs/016-interview-essentials/spec.md).

See the [marketplace release plan](docs/PUBLISHING.md) for release channels and verification.

## Development

Use a current Node.js LTS. Install locked dependencies with `npm ci`. The YAML parser checks the effective provider before any design request. Open this repository in VS Code and press F5 to start an Extension Development Host.

```sh
npm run check
npm test
npx --yes @vscode/vsce@3.9.2 package
```

The tests use disposable directories, synthetic inventory and a mocked editor. They require no provider credentials or running servers.

## License

OpsCrew for VS Code is licensed under the [Apache License, Version 2.0](LICENSE). See [NOTICE](NOTICE) for attribution.
