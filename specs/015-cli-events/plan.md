# OpsCrew's own commands in the sidebar 0.18.0 · plan

## Protocol facts (version 1, posted on #440 on 2026-12-19)

- Flags: `--ui events --ui-client opscrew-vscode --ui-timeout 60`.
- CLI to client (amended on #440 on 2026-12-19: a `--plan-only` result carries `plans`, one
  `{label, hash}` per plan, each applied with its own `--approve`; the result has no `text`):
  `hello` (first, `protocol: 1`), `progress`, `ask` (select, multiselect, text,
  confirm, password, approval), `invalid`, `result` (last).
- Client to CLI: `{id, value}`, `{id, cancel: true}`, `{id, decline: true}` (password only).
  Closing standard input cancels.

## Design

- `src/events.js`: `runCommand` (spawn, read lines, validate each ask, check each answer against
  its kind), `parseAsk`, `answerLine`. No `hello` before the process ends means an older CLI
  (`NO_EVENTS`).
- `src/extension.js`: `cliActions`, `startCli`, `answerCli`, `openAsk`, `cliTerminal`,
  `applyCliPlan`; `sidebarOrTerminal` for the modals that opened terminals.
- `media/view.js`: the question card; **Apply this plan…** and **Open in terminal** buttons.

## Decisions

- Questions other than approvals open in VS Code's own pickers and inputs (a password's masked),
  not in the page: a password never enters the page, and the pickers are keyboard-native.
- A running command stops only by cancelling its open question, never by killing it mid-change.
- A one-hour `--ui-timeout`, so a question left open over lunch doesn't cancel the command.
- The fake event-mode CLI in `fixtures/fake-mcp/opscrew.js` stands in until 0.2.18 ships; the
  check against the real CLI comes with that release.
