# Publishing OpsCrew for VS Code

## Release channels

Use the extension ID `opscrew-hub.opscrew-vscode` in each registry. Keep a single VSIX for each version. A GitHub organization name alone does not establish marketplace ownership.

| Channel | First release | Subsequent releases |
| --- | --- | --- |
| [Visual Studio Marketplace](https://code.visualstudio.com/api/working-with-extensions/publishing-extension) | Confirm that OpsCrew controls the publisher and that a maintainer can upload a VSIX. Upload the reviewed package in the publisher portal. | Configure trusted publishing for the protected GitHub release workflow if available. Otherwise use the publisher portal. |
| [Open VSX](https://github.com/eclipse-openvsx/openvsx/wiki/Publishing-Extensions) | The account owner links the Eclipse account, accepts the publisher agreement and obtains the opscrew-hub namespace. Confirm publishing access. | Publish the same package with ovsx from a protected release job using OVSX_PAT. |
| [GitHub Releases](https://github.com/opscrew-hub/opscrew-vscode/releases) | Publish the reviewed Git tag, changelog, VSIX and SHA-256 checksum for manual installation. | Keep the artifact available for troubleshooting and rollback. |

## Before the first public upload

- Merge the reviewed preview changes into the release branch. Verify the publisher name, support links, license, PNG listing icon, screenshots and rendered README on both registries. Explain that this preview works in trusted local desktop windows.
- Keep the CLI a manual install for the current preview. Verify that the sample and file view work without Node or OpsCrew. Test manual setup, inventory, offline scan, analysis and the guided review in a fresh profile on Windows, macOS and Linux. Confirm that cancellation performs no writes and that remote and untrusted windows stay disabled.
- Check that package.json, the lockfile, changelog and intended tag agree. Confirm the version is unused on each registry. From a clean checkout run `npm ci --ignore-scripts`, `npm run check`, `npm test` and `npx --yes @vscode/vsce@3.9.2 package`. Inspect the archive for unexpected files, credentials and missing runtime assets. Install the actual VSIX for the final smoke test.
- Publish only after the release owner approves the version and target channels. Keep registry credentials out of the repository, logs, command arguments and VSIX. Never publish from a pull request.

## Verify and recover

Check each public listing for the intended publisher, version and screenshots. Install by extension ID into a fresh profile on each supported registry, repeat the sample and inventory checks, then test an upgrade with an existing CLI selection. Record links and checksums in the release notes. If a channel fails, retry just that channel with the same reviewed file. For a regression, advise affected users to install the last working VSIX and publish a fixed higher version.

## Future CLI packaging

Wait for npm to publish OpsCrew 0.2.18. Verify the package origin, integrity, license, notices and runtime requirements before adding an exact locked dependency. Test the packaged CLI without a global installation and verify platform compatibility, size and offline startup. Preserve an explicit user selection and keep a way to return to the bundled default. Do not resolve latest at activation. Ship CLI updates through tested extension releases.
