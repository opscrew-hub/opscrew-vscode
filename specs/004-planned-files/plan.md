# Planned files: diffs and separate actions · implementation plan

## What OpsCrew does today (checked against core `main`)

- `plan.yaml` lists `codeChanges` with `id`, `kind`, `path` (repository-relative), `reason` and `status` (`pending`, `applied`, `skipped`). No patch or base commit is stored in the plan.
- `opscrew adapt` requires a clean tree and creates `opscrew/prepare-deploy` for the first app or `opscrew/prepare-deploy-<app>` for another, with `-<n>` or `_<n>` when the name is taken. It writes the files, updates the statuses and then asks before committing. A declined commit leaves the changes uncommitted on that branch, including untracked new files.
- Run again on the branch with OpsCrew's unpushed commit (`chore(opscrew): prepare app for deployment`), `adapt` pushes it and opens the pull request, each after its own prompt. With `--no-push` it refuses and prints the push command.
- The default branch is `origin/HEAD` or `main` (`GitClient.defaultBranch`).

## Decisions

1. **Git through VS Code.** Use the built-in Git extension API (`vscode.git`, API 1) for the repository, refs, merge base and changes. The extension spawns no Git process of its own and needs no new dependency. Missing API means no diffs, not an error.
2. **One pure module.** `src/diffs.js` takes a small Git facade and returns, for each planned item, either a comparison (`base`, `label`, `added`) or a reason why none exists. The controller only wires VS Code. Tests use a fake facade.
3. **Base selection.** Merge base of `HEAD` with `origin/HEAD`, else `main`. When `HEAD` is that base, compare with `HEAD`, which still shows uncommitted preparation. The diff title names the base and short commit.
4. **Empty left side.** A read-only `opscrew-preview:` content provider supplies an empty left side for new files and the sample's content, so no Git lookup of a missing path is needed and the sample reads no disk.
5. **Branch check.** Recognise the app's prepare branches exactly as core names them (`appBranchNames`), up to `_100`/`-100`. Only then is "Open pull request" offered.
6. **Model choice.** Prepare defaults to `--no-ai`. The Code-change agent needs the developer's model setup and can cost up to the CLI's default limit, so it is a second, explicitly labelled choice.

## Verification

- Unit tests for base selection, change detection, added files, links, missing Git and branch matching.
- Controller tests for the reviewed arguments, refusal off the prepare branch, sample behaviour and the plan-entry fallback.
- Windows `local-check check` on the exact commit, then a VSIX installed in desktop VS Code and checked by hand against a disposable repository.
