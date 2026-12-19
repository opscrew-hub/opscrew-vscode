# Apps, environments and status views 0.12.0 · spec

Continues the founder's instruction of 2026-12-18 ("go on until you implement everything") with
the parts OpsCrew already offers as MCP tools. Nothing here needs a change in the core.

## User stories

1. **Add an app.** In the Inventory tab, "Add an app…" asks for a key (lower-case letters, digits,
   -) and a folder inside the repository, states what OpsCrew writes, then runs `opscrew_app_add`.
2. **Remove an app.** For a further app (never the first), "Remove app…" states that OpsCrew
   removes its OpsCrew files and local data, keeps its folder, and refuses while it is deployed.
   OpsCrew then asks for the app's key in an approval card.
3. **Add an environment.** "Add an environment…" asks for its name and runs `opscrew_env_add`,
   which designs it like prod with the recommended option and shows its cost. Nothing is deployed.
4. **How an environment deploys.** "How <env> deploys…" changes one setting at a time: deploy from
   main or another environment, the branch, the runner (GitHub Actions, the app's server, this
   computer or a registered runner machine) or where the image builds.
5. **Promote.** For an environment other than prod, "Promote to <env>…" runs `opscrew_promote`.
   OpsCrew shows what it deploys, with its hash, in an approval card.
6. **Remove an environment.** For an environment other than prod, OpsCrew asks for its name in an
   approval card, and refuses while it is deployed or another environment is promoted from it.
7. **Status views.** App values (plain values only, never secrets), the recovery copy, add-ons and
   Portainer, each read-only in the Run card.
8. After a change, the Run card offers "Reload inventory".

## Safety

- Every value is checked in `src/runner.js` before it is sent; each tool gets only the app and
  environment it takes.
- A change is stopped only by declining its approval. Read-only views stop at once.
- Promotion's optional inputs (a digest, a version, old secrets, overriding failing checks) are
  not offered: they are the user's to name, in a terminal or a later version.
