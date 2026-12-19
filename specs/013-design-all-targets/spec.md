# Design for every target 0.16.0 · spec

Continues the founder's instruction of 2026-12-18: after 0.15.0's interview, the design step also
covers a server you have, your Portainer, a hosting account and serverless services.

## User stories

1. **Compare options** with saved requirements for a cloud server shows the comparison as before.
2. For any other target it runs OpsCrew's `opscrew_design_options` in the Run card. OpsCrew offers
   one option (or says why the target doesn't fit). Confirming a server's SSH host key, when
   OpsCrew asks, is a card.
3. **Save this design…** in that Run card asks first, then runs `opscrew_select_design` for exactly
   the option shown. OpsCrew writes the plan with the code changes the app needs. Nothing is
   created or deployed.

## Safety

- The option id comes only from the run the card shows, for the same project, app and
  environment, and is used once.
- Saved credentials go only to OpsCrew's process for that run.
