# Review planned application files

A developer with a saved plan can review the changes for the selected app and environment before deciding how to proceed.

## Preview acceptance criteria

- Read only the selected plan. Show the path, status, kind and reason for each proposed change.
- Search the list and open the selected YAML entry. A proposed path must never become an editor target.
- Report empty, invalid or stale plans and handle cancellation without writing files or starting the CLI.

## Later

Only show a diff when a reviewed patch exists. Preparing edits and opening a pull request each require an explicit action.
