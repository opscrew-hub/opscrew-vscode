# 003 · Run and understand local checks

## User stories and acceptance criteria

1. From a trusted local checkout, confirm an offline repository scan or a model-free analysis of the selected app. Show the exact project and arguments before launch and a running status until the process exits. Keep an explicit terminal alternative.
2. For a fresh scan, show severity totals and which scanners skipped or failed. Distinguish a findings exit from an execution error. Only display counts from recognized report sections. Do not display source snippets, keys, arbitrary scanner diagnostics or command output.
3. For a fresh analysis, show a summary and a route to the report. Clearly distinguish absent, unchanged and unreadable reports from success, regardless of earlier workflow checkmarks.
4. Offer manual retry. Block duplicate launches while a check is running. Scope its result to the selected project and app. Never start a later step automatically.

## Scope

Run through the selected trusted Node CLI without a shell. Use fixed arguments and the same restricted environment as discovery. No provider credentials, network inventory, adaptation or deployment. The terminal path remains available for builds requiring additional interaction.
