# The interview for every target 0.15.0 · spec

Continues the founder's instruction of 2026-12-18: the sidebar's interview covers every target
OpsCrew's own interview offers, so no target needs the terminal to set requirements.

## User stories

1. **A server you have:** choosing it shows OpsCrew's follow-ups (its address, SSH user and port,
   whether it is at home and reachable). A saved address is never shown: leaving the answer empty
   keeps it.
2. **Your Portainer:** its address and how visitors reach the app; the port only behind your own
   proxy. Saving asks to trust the Portainer's certificate in a card, with its fingerprint.
3. **A hosting account:** offered once its credentials are saved (`OPSCREW_HOSTING_*` for a panel,
   `OPSCREW_SFTP_*` over SFTP). A panel asks for the hostname; SFTP also asks for the port, the
   folder, its path as PHP sees it and the host key's fingerprint.
4. **Serverless and managed services** OpsCrew offers, and **additional component questions**, are answered like any other
   question.
5. Standard cloud servers save as before. Every other target saves through OpsCrew's
   `opscrew_save_requirements` in the Run card, which reports OpsCrew's checks.

## Safety

- The confirmation modal says when OpsCrew may contact the server, the Portainer or the hosting
  account with the saved credentials.
- Only the answers that apply to the chosen target are sent, empty ones left out. Each is a plain
  value OpsCrew validates again; free text is one line of at most 500 characters.
- Saved credentials go only to the OpsCrew process that loads the questions or saves them.
- Trusting a certificate is the user's answer in a card. The sidebar never answers one itself.
