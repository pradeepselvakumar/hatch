# Hatch Code release builder

Run all release commands from the repository root (the folder containing the
root `package.json`), not from the `release/` directory. With no `--target`, one
command builds all three operating-system ZIPs:

```bash
npm run release:build
```

Use `--target` to build only one:

```bash
npm run release:build -- --target windows
npm run release:build -- --target macos
npm run release:build -- --target linux
```

Customize a release at build time:

```bash
npm run release:build -- --name "Campus Code" --command campus-code --readme
npm run release:build -- --name "Campus Code" --extension-url https://example.edu/course-tools.vsix
npm run release:build -- --target windows --name "Campus Code" --command campus-code --icon ./campus.ico --readme
npm run release:build -- --target macos --name "Campus Code" --icon ./campus.icns
npm run release:build -- --target linux --name "Campus Code" --icon ./campus.svg
```

- `--name` sets the product, archive, root installer, desktop shortcut, and CLI
  display name. The default is `Hatch Code`.
- `--command` sets the installed executable name. If omitted, it is derived
  from `--name` (`Campus Code` becomes `campus-code`).
- `--icon` packages a target-native shortcut icon: `.ico` on Windows, `.icns`
  on macOS, or `.png`, `.svg`, or `.xpm` on Linux. Because formats differ,
  `--icon` requires an explicit `--target`.
- `--readme` writes `<name>-README.md` beside the ZIP archives. The guide names
  all three target ZIPs and installers, explains language selection, and uses
  the configured product and command names. It is not included inside a ZIP.
- `--settings-source` sets the installed release's default startup settings
  source. Use a direct HTTPS URL or an installed file path. Relative paths
  resolve under `HATCH_HOME` on the installed machine.
- `--extension-url` appends a direct HTTPS VSIX URL to the staged
  `vscode-profile/extensions.json`. Repeat the option to add multiple
  extensions. With no `--target`, every URL is included in all three ZIPs. The
  repository manifest is unchanged. Use a raw-file or release-asset URL, not a
  GitHub `blob` page.

Use the same `--name` and `--command` values for all three target builds. The
`--readme` flag may be supplied to any one build or to all three; repeated
builds refresh the same guide. When all three ZIPs are built in one command,
the guide is generated once.

With a macOS icon, installation creates a branded `.app` launcher on the
desktop so Finder can display the `.icns`; without one it creates the existing
`.command` launcher. Branding changes presentation and the command shim but
does not change the isolated `~/.hatch` state location.

The output is written to `release/dist/`. The Node-based builder creates ZIP files without platform-specific build tools and preserves executable permissions for the macOS and Linux launchers.

Each ZIP contains the complete configured product setup plus one student-facing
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
the downloaded ZIP and its extracted directory can be deleted after a
successful installation.
