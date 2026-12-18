# Follow deployment and recovery

A developer can see how far OpsCrew got for the selected app and environment, tell recorded history from a fresh check, and start a live check without leaving VS Code.

## 0.8.0 preview: recorded progress and live checks

### User stories

1. **See the last recorded run of each deployment phase.** Prepare, provision, DNS, secure and verify show their result, when it was recorded and OpsCrew's one-line summary. The card says plainly that this is OpsCrew's local record, not a live check.
2. **Ask for a fresh observation.** "Check status", "Verify" and "Show logs" open reviewed terminals for `opscrew status`, `opscrew verify` and `opscrew logs` for the selected app and environment. The confirmation says what each reads and that it changes nothing in the deployment.
3. **Recover after a disconnect.** Closing a terminal or reopening VS Code refreshes the card from the record, so the developer sees where a run stopped. A failed phase is labelled in words and shows its summary.

### Acceptance criteria

- Read only `.opscrew[/apps/<app>][/environments/<env>]/state.json` for the selected scope, through the link-refusing file checks, up to 1 MB. Validate `schemaVersion`, phase names, statuses and times. Summaries are cleaned of control characters and shortened. A damaged file shows one line and the terminal actions, never partial data.
- Timestamps come from the file and are shown in the user's locale. Nothing claims a service is up.
- The three actions use the reviewed terminal pattern and add no flags beyond `--app` and `--env`.
- The sample shows a recorded failure and recovery without running anything.

## 0.9.0: guided recovery

Approved by the founder on 2026-12-18. "Recover…" appears once provisioning is recorded and offers, each with its own confirmation that states the consequences:

- **List snapshots** · `opscrew snapshot list`, read-only.
- **Test a restore** · `opscrew restore --drill`, a throwaway copy with no internet. OpsCrew asks for `<app>-drill` typed.
- **Roll back the release** · `opscrew rollback`. OpsCrew shows the version and the database choice and asks.
- **Restore data from a snapshot** · `opscrew restore <id>`. The ID is checked against OpsCrew's rule (letters and digits). OpsCrew copies the current data first and asks for the app's name typed.

None passes `--confirm`, `--yes` or `--approve`.
