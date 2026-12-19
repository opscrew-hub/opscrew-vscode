# Design for every target 0.16.0 · plan

## Core facts (checked 2026-12-19)

| Tool | Inputs | Notes |
| --- | --- | --- |
| `opscrew_design_options` | app, environment | one option for own, Portainer, hosting, localhost and serverless targets, `recommendedId`; no price for own, Portainer and hosting; may ask to confirm a server's host key (approval form) |
| `opscrew_select_design` | app, environment, `optionId` | writes the plan; no price for unpriced targets |

## Design

- `src/design.js`: `provider()` reads the saved target like the snapshot.
- `src/extension.js`: `compareDesigns` sends other targets to a `designPreview` run;
  `designOffered` keeps the offered option for its project, app and environment; `designSave`
  confirms and sends it.
- `media/view.js`: "Save this design…" in the Run card.

## Decisions

- No comparison panel for these targets: OpsCrew offers one option, and its report already says
  what the target gets.
