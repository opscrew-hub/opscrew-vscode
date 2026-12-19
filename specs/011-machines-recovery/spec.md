# Runner machines, database standby, previews, domains and the recovery copy 0.14.0 · spec

Continues the founder's instruction of 2026-12-18 with the last OpsCrew MCP tools the sidebar did
not use yet. Nothing here needs a change in the core.

## User stories

1. **Set up a runner machine:** its name, address, SSH user and port, the SSH agent or a key
   file's path (OpsCrew reads the key; the extension never does), and optional SSH hardening and
   firewall with the addresses that may reach SSH. OpsCrew asks to confirm the machine's host key
   and approve its setup plan in cards.
2. **Change a runner machine's hardening** (each part on or off) and **remove one** (typed name in
   the card).
3. **Database standby:** "Switch to the standby…" first runs `opscrew_db_promote` without a hash,
   which only shows the plan. The Run card then offers the switch for that plan's hash; OpsCrew
   asks for the server name typed in a card. A plan is used once.
4. **Read-only views:** the credentials and their age (never a value), the pull-request previews,
   and a domain's availability with prices, at Cloudflare or every registrar set up. Buying and
   connecting a domain stay in the terminal.
5. **Recovery copy:** a folder outside the repository that also gets the copy, or stop it; and a
   new recovery key written once to a file outside the repository, with OpsCrew approving each
   step in a card.

## Safety

- A key file is sent as a path only. Folders and key files must be outside the repository.
- The machine's address goes only to the local OpsCrew process; OpsCrew's own reports call it
  "your server".
- The standby switch needs the plan's exact hash, from a plan shown in the sidebar.
