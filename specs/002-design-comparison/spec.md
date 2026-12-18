# 002 · Compare deployment designs

## What the user can do

After saving requirements, open **Compare options** for a project, app and environment. Examine the options returned by OpsCrew, review included costs and limitations, choose one and save its plan. The workflow stops at plan review.

## Acceptance scenarios

- Given saved cloud requirements, opening the comparison requires consent to read the project and obtain estimates. Show all eligible options, recommendation, region, resources, budget fit, dated price source, tax treatment, itemized estimates, exclusions and trade-offs. An unavailable cost is never shown as zero.
- Given an empty result, an unsupported destination, or a build that needs server inspection, explain the terminal fallback. Never attempt to approve a host key, authenticate to a VPS or apply a plan.
- Given changed app facts, requirements, environment overrides, plan or prices, invalidate the selection before saving. A selection is scoped to one loaded comparison and must be one of its options.
- Given an existing plan, confirm replacement with the actual target and price. Save once on approval. Verify the reported choice and file. An interrupted write requires file inspection before another attempt.
- In the sample, compare illustrative options and continue to Review without running a process, sending a request or writing a file.
- At 320 px, all actions must remain keyboard accessible. Larger views can show options side by side.

## Verification

Run `npm run check` and `npm test`. Verify a fresh disposable app with OpsCrew 0.2.17 and confirm the plan in Files. Review the sample and inspect the packaged VSIX for dependencies.
