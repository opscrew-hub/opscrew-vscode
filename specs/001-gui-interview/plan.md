# Guided interview implementation plan

## Supported path

The first milestone covers a trusted local project, a selected app and standard cloud server choices exposed by its installed OpsCrew build. Apps that need component follow-ups and destination-specific credentials stay in the interactive terminal. The sidebar can create or revise the shared requirements file. Environment overrides stay outside this flow.

## Integration decisions

1. Request the questions over the same local stdio transport as inventory, with a dedicated method and separate user consent. Only expose known fields to the sidebar. Discard server, Portainer and component details.
2. Share field validation and DNS visibility between the webview and host. Keep drafts in memory. A host-owned identifier, project selection, file snapshot and revision bind a submission to its interview.
3. Check the answers against the original choices, ask for confirmation in VS Code and recheck the current questions and file fingerprints. Run the installed CLI with a temporary answers file. OpsCrew validates the result and owns serialization. Keep all infrastructure actions outside this flow.
4. Distinguish failed attempts from unknown outcomes. Require a fresh check after the latter. File checks detect changes through the final preflight. The CLI does not offer an atomic compare-and-swap for a concurrent edit after launch.
5. Keep the extension dependency-free. Package the local scripts with the existing nonce policy. No custom server or account is necessary.

## Verification and follow-up

- [x] Validate budget, supported choices, domain clearing, withheld sensitive fields and app scope.
- [x] Exercise cancellation, changed files, changed choices, duplicate requests, unknown completion and trust loss.
- [x] Use a disposable app to create and revise requirements through the local CLI and verify the workflow stops before design.
- [x] Check the sample at 320 px with keyboard controls and review edits.
- [ ] Verify the revised interface in an interactive VS Code window and run the participant trials described in [the specification](spec.md).
- [ ] Revisit conditional encryption fields once [the MCP question gap](https://github.com/opscrew-hub/opscrew/issues/436) is addressed. The terminal remains available.

Run `npm run check` and `npm test` from the extension repository. For a manual walkthrough, follow [the setup guide](../../docs/SETUP.md).
