# The interview for every target 0.15.0 · plan

## Core facts (checked 2026-12-19)

| Source | Notes |
| --- | --- |
| `opscrew_interview_questions` | `questions`, `componentQuestions`, `serverQuestions` (provider `own`), `portainerQuestions` (provider `portainer`), `prefilled`; `hosting` is offered when hosting credentials are in the environment |
| `opscrew_save_requirements` | `answers` by id; runs OpsCrew's checks for the chosen target and asks to trust a Portainer's certificate in a `trust` form |
| Hosting follow-ups | asked by the CLI's interview itself, not returned as questions: the hostname, and for SFTP the port, folder, PHP path and host-key fingerprint |

## Design

- `src/interview.js`: `fields(raw, reach)` accepts every question of a shown kind, attaches
  `when` to target follow-ups, adds the hosting questions for the saved reach and keeps saved
  addresses out of the page. `savesInTerminalFlow(answers)` picks the save path.
- `media/fields.js`: `applicable()` hides follow-ups of other targets; "line" text checks.
- `src/runner.js`: `isAnswers`, the `trust` form, the hosting credential names.
- `src/extension.js`: credentials passed to the question load and recheck; other targets save as a
  `saveRequirements` run.

## Decisions

- `localhost` stays out of the provider choice: it is an environment beside prod, added from the
  Inventory tab.
- The hosting follow-ups mirror the CLI's prompts, since OpsCrew does not return them as questions.
