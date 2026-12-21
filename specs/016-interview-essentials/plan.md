# The interview's essential questions 0.18.0 · plan

## Core facts (checked 2026-12-21 on core `main`)

- `opscrew_interview_questions` takes `provider` and `advanced`. Without `advanced: true` it leaves
  out `ADVANCED_QUESTION_IDS` (uptime, dataCriticality, signImages, deployTags, encryptData) and
  every `server.*` question but host, user and key (`ESSENTIAL_SERVER_IDS`).
- `encryptData` moved to `encryptQuestions`.
- `skippedQuestionIdsForProvider`: no region for own, proxmox, portainer, hosting, localhost and
  serverless targets; no budget for own, proxmox, portainer, hosting and localhost; no domain for
  localhost.
- First-run defaults are gone for expected users, region and DNS.

## Design

- `src/engine.js` asks with `advanced: true` (an older CLI ignores it and sends everything).
- `src/interview.js`: `advanced`, `skipFor` and `providers` on fields; the customize step before
  the first advanced field; `toSave()` drops the step and adds the required defaults.
- `media/fields.js`: `applicable()` reads the three.

## Decisions

- The skip lists mirror core's in the sidebar, since `provider` isn't known when the questions load.
