# Hatch Code release builder

Run all release commands from the repository root (the folder containing the
root `package.json`), not from the `release/` directory. With no `--target`, one
command builds a Windows ZIP and macOS and Linux tarballs:

```bash
npm run release:build
```

Every build that includes Windows also writes a standalone
`<name>-install.ps1` alongside the Windows ZIP. It embeds the exact Windows
archive and its SHA-256 digest. The installer uses the packaged branding
for prompts, edition checks and the command shown after setup. No hosting
URL or separate installer build is required.

Each Unix target produces one `.tar.gz` for both manual and scripted setup.
An all-target build generates one `<name>-install.sh` with checksums for
both platforms. The builder writes tar headers and executable modes using
Node.js, so packaging works on Windows too.

```sh
npm run release:build -- --name "Campus Code" --download-base-url https://example.edu/releases/v1
```

Serve both tarballs with their generated filenames in that HTTPS directory.
The script may be renamed to `install.sh` and hosted separately. Prefer
versioned directories so cached scripts can still fetch matching packages.
Without `--download-base-url`, run the script from disk with both archives
beside it. On a supported host, run `bash Campus-Code-install.sh --verify-only`
to check the current platform's archive without starting the bootstrap.

Use `--target` to build only one:

```bash
npm run release:build -- --target windows
npm run release:build -- --target macos
npm run release:build -- --target linux
```

Customize a release at build time:

```bash
npm run release:build -- --name "Campus Code" --command campus-code --readme
npm run release:build -- --name "Campus Code" --command campus-code --settings-source https://example.edu/settings.json
npm run release:build -- --name "Campus Code" --extension-url https://example.edu/course-tools.vsix
npm run release:build -- --target windows --name "Campus Code" --command campus-code --icon ./campus.ico --readme
npm run release:build -- --target macos --name "Campus Code" --icon ./campus.icns
npm run release:build -- --target linux --name "Campus Code" --icon ./campus.svg
```

- `--name` sets the product, archive, root installer, desktop shortcut, and CLI
  display name. The default is `Hatch Code`.
- `--command` sets the installed executable name. If omitted, it is derived
  from `--name` (`Campus Code` becomes `campus-code`).
- `--download-base-url` sets the HTTPS directory for the shared Unix
  installer. Omit credentials, query strings and fragments.
- `--icon` packages a target-native shortcut icon: `.ico` on Windows, `.icns`
  on macOS, or `.png`, `.svg`, or `.xpm` on Linux. Because formats differ,
  `--icon` requires an explicit `--target`.
- `--readme` writes `<name>-README.md` beside the archives. The guide names
  all three target archives and installers, explains language selection, and uses
  the configured product and command names. It is not included inside an archive.
- `--settings-source` sets the installed release's default startup settings
  source. Use a direct HTTPS URL or an installed file path. Relative paths
  resolve under `HATCH_HOME` on the installed machine.
- `--extension-url` appends a direct HTTPS VSIX URL to the staged
  `vscode-profile/extensions.json`. Repeat the option to add multiple
  extensions. With no `--target`, every URL is included in all three archives. The
  repository manifest is unchanged. Use a raw-file or release-asset URL, not a
  GitHub `blob` page.

Use the same `--name` and `--command` values for all three target builds. The
`--readme` flag may be supplied to any one build or to all three; repeated
builds refresh the same guide. When all three archives are built in one command,
the guide is generated once. For separate target builds, use `--readme`
on the Windows build to include standalone installer instructions.

Verify a generated installer in PowerShell without running setup.

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\release\dist\Campus-Code-install.ps1 -VerifyOnly
```

For one-command distribution, serve the generated script at a trusted
HTTPS URL. It can be renamed to `install.ps1`. Keep your build arguments
and hosting instructions in your own project. See the [installation
guide](../README.md#building-a-branded-release) for the student command.

With a macOS icon, installation creates a branded `.app` launcher on the
desktop so Finder can display the `.icns`; without one it creates the existing
`.command` launcher. Branding changes presentation and the command shim but
does not change the isolated `~/.hatch` state location.

The output is written to `release/dist/`. The Node-based builder creates archives without platform-specific build tools and preserves executable permissions for the macOS and Linux launchers.

Each archive contains the complete configured product setup plus one student-facing
launcher at its root:

| Target | Student double-clicks |
| --- | --- |
| Windows | `Install <name>.cmd` |
| macOS | `Install <name>.command` |
| Linux | `Install <name>.desktop` |

The archives intentionally contain only installation/runtime artifacts:

- the platform's root installer launcher;
- the bootstrap script or scripts used by that launcher;
- the Hatch CLI runtime and generated branding metadata (`cli/bin`, `cli/lib`,
  `cli/package.json`, `cli/branding.json`, and an optional icon); and
- the runtime profile files (`settings.json`, `extensions.json`, and `languages.json`).

Within `extensions.json`, `enabled` accepts both Marketplace extension IDs and
direct HTTPS VSIX URLs. Setup installs the URL entries after Marketplace and
language-pack extensions. `disabled` accepts Marketplace IDs only.

Repository documentation, schemas, tests, telemetry source, Git metadata, and
bootstrap scripts for other platforms are not included. The bootstrap copies
the CLI and runtime profile to `~/.hatch/app` before installing the command, so
the downloaded archive and its extracted directory can be deleted after a
successful installation.
