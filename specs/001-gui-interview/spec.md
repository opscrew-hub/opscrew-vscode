# Feature specification for the requirements interview

**Feature directory** `specs/001-gui-interview`  
**Created** 2026-12-18  
**Status** Cloud interview implemented on the feature branch. User acceptance testing remains open.

**User need** Complete OpsCrew’s deployment questionnaire in the editor, understand what will change and save the answers for the intended app.

## User Scenarios & Testing

### User Story 1 — Complete a first interview (Priority P1)

A developer preparing one web app for a cloud provider wants to explain traffic, budget and hosting preferences without changing tools.

**Why this priority**  
The current interview interrupts the guided workflow at its first extended series of questions.

**Independent test**  
Start with an analyzed sample app, one supported cloud destination and no saved requirements. Complete the interview using only the keyboard.

**Acceptance scenarios**

1. **Given** a trusted project and a selected app, **when** the developer starts the interview, **then** the app, scope, any necessary network access and the first question are clear before proceeding.
2. **Given** several possible app folders, **when** OpsCrew asks which one to use, **then** the developer chooses explicitly before answering questions for that app.
3. **Given** a question with choices, guidance and a suggested value, **when** the developer reviews it, **then** the suggestion is distinguishable from an answer they chose.
4. **Given** a missing required answer or invalid budget, **when** the developer continues, **then** the problem is explained beside the question and other answers remain intact.
5. **Given** complete answers, **when** the developer reviews and saves them, **then** OpsCrew validates and records the requirements once, identifies the saved result and offers design as the next step. No design or deployment starts.

### User Story 2 — Revise answers safely (Priority P2)

A maintainer wants to revise previous answers and know which environments could be affected.

**Why this priority**  
An incorrect scope or obsolete follow-up can produce an unsuitable design.

**Independent test**  
Use an app with existing requirements and two environments. Change a choice that has dependent questions, then review the proposed changes.

**Acceptance scenarios**

1. **Given** saved answers, **when** the interview opens, **then** prior answers and new suggestions have distinct labels and the user can see which values are shared across environments.
2. **Given** a completed follow-up, **when** an earlier choice makes it irrelevant, **then** the follow-up disappears from both review and saved answers. Unrelated answers remain.
3. **Given** a revised interview, **when** the user selects an answer on the review screen, **then** they can edit it and return to the corrected summary.
4. **Given** unsaved changes, **when** the user switches app or project, **then** they can stay or discard. No answer crosses into a different app.
5. **Given** changed requirements on disk, **when** the user requests a save, **then** saving stops and the user can reload the newer answers before continuing.

### User Story 3 — Cancel or recover (Priority P3)

A developer needs a predictable way out if the interview stops, requires an unsupported interaction or cannot save.

**Why this priority**  
A partial answer set must never be mistaken for a successful deployment decision.

**Independent test**  
Use a cancelled interview, an unsupported question and a rejected save in separate attempts. Inspect the prior requirements and next action after each.

**Acceptance scenarios**

1. **Given** a partially completed form, **when** the user cancels and confirms discarding it, **then** the previous requirements remain unchanged.
2. **Given** a destination that needs private credentials or a certificate decision, **when** it falls outside the supported flow, **then** the sidebar explains the limitation and offers a deliberate handoff to the existing interview. No sensitive value is requested in the form or copied into that handoff.
3. **Given** rejected answers, **when** saving fails, **then** the user sees what to correct and can retry without losing valid answers.
4. **Given** a connection loss during save, **when** completion is unknown, **then** the user sees that uncertainty and can refresh before retrying. The extension never resubmits automatically.

### Edge Cases

- A previously available provider disappears while the form is open. Require another explicit selection.
- An installation returns a question the form cannot represent. Preserve the original file and explain the supported alternative.
- The project becomes untrusted or disappears. Stop the interaction without writing or starting another process.
- Repeated activation of Save while a request is pending produces only one save attempt.
- A narrow or high-contrast sidebar must still expose complete labels, errors and the current app.

## Requirements

### Functional Requirements

- **FR-001** Show the selected project, app and affected scope at the start and at review. Disclose any required external lookup before it starts.
- **FR-002** Present OpsCrew's current required and optional questions, help, defaults and choices. Mark inferred, saved and user-edited values distinctly.
- **FR-003** Support back, next, skip where optional, review and edit entirely by keyboard. Retain applicable answers within the current interview.
- **FR-004** Recompute relevant follow-ups when a parent answer changes. Exclude obsolete answers from every subsequent review and save.
- **FR-005** Show validation feedback near the affected field and move focus to the first unresolved question. Keep other valid answers.
- **FR-006** Show a final summary of changes and the affected app. Require a separate explicit save and prevent duplicate submissions.
- **FR-007** Stop on lost trust, changed requirements or a different target. Never apply a draft to another app.
- **FR-008** Discard an unsaved draft only on explicit cancellation or closing the session. Ask before a normal project switch would discard work.
- **FR-009** Keep sensitive values out of the interview, previews, diagnostics and saved drafts. Offer the existing guided handoff for unsupported cases only on request.
- **FR-010** Show success only after OpsCrew confirms the save. Show validation failure and unknown completion as separate outcomes. Never automatically retry a write.
- **FR-011** End at the saved requirements. Never create resources, change a server, publish a branch or authorize a deployment during the interview.

### Key Entities

- **App scope** identifies the repository and app receiving requirements, including any shared effect across environments.
- **Question** carries its prompt, choices, help, applicability, requirement status and suggestion.
- **Draft** contains applicable answers and their origins for one active interview.
- **Review** compares the proposed answers with the previously saved requirements and identifies their destination.
- **Save outcome** states whether the requirements were saved, rejected or require a fresh check.

## Success Criteria

### Measurable Outcomes

- **SC-001** At least four of five first-time users complete the supported sample interview within five minutes without typing a command or asking for help.
- **SC-002** In all acceptance scenarios involving cancellation, changed scope or invalid input, the previous requirements remain unchanged until an authorized save succeeds.
- **SC-003** In ten repeated submissions during a pending save, only one write is requested. No hidden follow-up is present in the resulting answers.
- **SC-004** All supported questions, errors, navigation and review actions are accessible by keyboard at a 320-pixel sidebar width.
- **SC-005** Across the acceptance scenarios, no private values appear in displayed feedback or diagnostics and no infrastructure change occurs.
- **SC-006** After review, at least four of five participants correctly identify the app that will change and whether deployment has begun.

## Assumptions

- The first release covers a trusted local repository, one selected app and an ordinary cloud-hosted web application. The user has a compatible OpsCrew installation.
- Existing-server, Portainer, hosting-account, complex component and other unsupported paths retain the existing interactive handoff. The user may need to re-enter non-sensitive answers there.
- The interview uses the app's existing requirements scope. Selecting an environment in the sidebar does not imply a new environment-specific requirements file.
- Drafts last for the current interview. Cross-device synchronization, provider credentials, live status, design selection and deployment are outside this feature.
