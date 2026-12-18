# Review planned application files

A developer with a saved plan can review the changes for the selected app and environment before deciding how to proceed.

## Preview acceptance criteria

- Read only the selected plan. Show the path, status, kind and reason for each proposed change.
- Search the list and open the selected YAML entry. A proposed path must never become an editor target unless Git reports a change for it (see below).
- Report empty, invalid or stale plans and handle cancellation without writing files or starting the CLI.

## Diffs and separate actions (0.6.0)

### User stories

1. **See what OpsCrew changed.** After `opscrew adapt` prepares the app, the developer selects a planned file and sees a native VS Code diff of exactly that file. The title says what it is compared with.
2. **Know when no diff exists.** A pending change that OpsCrew has not prepared yet shows "Not prepared" and opens the plan entry instead. The list never implies that a diff exists.
3. **Prepare changes on purpose.** "Prepare changes" is its own action. It explains the branch, the possible model cost and the commit prompt before opening a terminal.
4. **Open a pull request on purpose.** "Open pull request" only appears on OpsCrew's prepared branch. It explains that OpsCrew asks again before pushing and before opening the pull request.

### Acceptance criteria

- The comparison base is the merge base of `HEAD` and the repository's default branch, following OpsCrew: `origin/HEAD`, otherwise `main`. On the default branch itself, or when no base resolves, the base is `HEAD`.
- A diff is offered only when VS Code's built-in Git extension reports a change for that path against the base: committed since the base, staged, modified or untracked. The right side opens only after the path resolves to a regular file inside the project with no link at any level.
- A new file is compared with an empty, read-only document. A removed file is not opened. The plan entry stays available from every item.
- Reading Git state starts no process from the extension and writes nothing. Without the Git extension, or outside a Git repository, every item falls back to the plan entry with a one-line explanation.
- Prepare runs `opscrew adapt --app <app> --env <env> --no-push`, with `--no-ai` unless the developer explicitly chooses the Code-change agent. Opening a pull request runs `opscrew adapt --app <app> --env <env>` and is offered only when the current branch is one of the app's OpsCrew prepare branches. Both use the existing reviewed-terminal pattern: cwd, installation, exact arguments and effects are shown before launch, and a second task for the same project is refused.
- No edit, commit or push happens from the sidebar itself. OpsCrew's own prompts in the terminal still guard commit, push and pull request.
- The sample shows the planned list with one prepared diff and one pending item, starts no process and opens no repository file.

## Out of scope

Editing patches in the sidebar, staging, discarding changes, and pull request status polling.
