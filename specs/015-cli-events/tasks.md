# OpsCrew's own commands in the sidebar 0.18.0 · tasks

- [x] T001 `src/events.js`: the protocol 1 client. Tests first (`test/events.test.js`).
- [x] T002 `src/extension.js`: the event runs, questions, answers, cancel and the terminal fallback.
- [x] T003 `media/view.js`: the question card and buttons.
- [x] T004 Controller tests: rollback, CLI plan and apply, cancel, masked production values, an
  older CLI.
- [x] T005 Docs, changelog, roadmap, version 0.18.0.
- [ ] T006 Windows check.
- [x] T007 Against the real CLI 0.2.18, what runs without a deployment: on Windows, with the staged
  0.2.18, every question kind but the multiple choice, a refused answer asked again, an approval
  declined and approved, cancel, a closed input, a declined password, clean refusals of rollback,
  restore, the restore test, plan and apply, and the terminal fallback with 0.2.17.
- [ ] T008 Against a real deployment: a plan applied from its hashes, finishing with production
  values, a rollback, a restore and a restore test, each approved in its card.
