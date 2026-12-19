# Setup check, provider plugins, placement estimate and recovery restore 0.17.0 · spec

Continues the founder's instruction of 2026-12-18 with the OpsCrew MCP tools the sidebar did not
use yet. Nothing here needs a change in the core.

## User stories

1. **Setup check…**: OpsCrew's preflight (Git and a GitHub remote, OpenTofu or Terraform, ssh,
   tokens, scanners, `.gitignore`), full or offline. The saved credentials go to its process, so it
   checks the tokens the sidebar uses. Read-only.
2. **Provider plugins**: the managed-cloud plugins and whether each is installed. Read-only.
3. **A service on its own server…**: the monthly cost and per-query delay of moving one service
   to a server you have or a new cloud server (location, optional server type). Writes nothing.
4. **Restore from the copy…**: rebuild OpsCrew's local files from the encrypted recovery copy with
   a key file outside the repository, from the repository's copy or another one. When files
   changed on both sides, nothing is written and the Run card offers **Choose which side to
   keep…**; replacing this computer's files asks first.

## Safety

- The key file is sent as a path; OpsCrew reads it, the extension never does. A key inside the
  repository is refused.
- The conflict choice reruns exactly the restore the card shows, once.
