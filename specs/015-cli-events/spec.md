# OpsCrew's own commands in the sidebar 0.18.0 · spec

Uses OpsCrew CLI's event mode (core feature 096, issue #440, protocol version 1 in the core's
`specs/096-cli-events/contracts/events-protocol.md`), which ships with CLI 0.2.18. The steps that
opened a reviewed terminal can now run in the Run card instead.

## User stories

1. **Recover…**: the restore test, rolling back the release and restoring data from a snapshot
   offer **Run in the sidebar** beside **Open terminal**. OpsCrew's questions open as VS Code
   pickers and inputs; its approvals are cards, with the name typed when OpsCrew asks for it.
2. **Finish deployment…**: OpsCrew asks for the production values as masked inputs.
3. **Plan infrastructure** and **Apply in the sidebar** (a saved plan) run OpsCrew's own flow,
   with every question it asks there, such as a hosting account's. A plan made this way offers
   **Apply this plan…** in the Run card.
4. A question's picker that was closed reopens from the card (**Answer…**), and **Cancel** stops
   the command as a cancelled terminal prompt does.
5. A CLI without event mode (before 0.2.18): the Run card says so and offers **Open in terminal**
   for the same command.

## Safety

- The sidebar never passes `--yes`, `--confirm` or its own `--ui` flags in a command's arguments.
  OpsCrew checks every answer itself: the phrase, the plan's hash.
- A password answer goes only into its answer line on OpsCrew's standard input. It never reaches
  the page, a log, the Run card, the report or storage. Its card offers **Use a terminal instead**,
  which declines it, and OpsCrew stops before any change.
- Credentials saved in VS Code go only to that command's process.
