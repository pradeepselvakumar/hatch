# Hatch Code release builder

Build the installer ZIP for a target operating system:

```bash
npm run release:build -- --target windows
npm run release:build -- --target macos
npm run release:build -- --target linux
```

The output is written to `release/dist/`. The Node-based builder creates ZIP files without platform-specific build tools and preserves executable permissions for the macOS and Linux launchers.

Each ZIP contains the complete Hatch Code setup plus one student-facing launcher at its root:

| Target | Student double-clicks |
| --- | --- |
| Windows | `Install Hatch Code.cmd` |
| macOS | `Install Hatch Code.command` |
| Linux | `Install Hatch Code.desktop` |

The archives intentionally contain only installation/runtime artifacts:

- the platform's root installer launcher;
- the bootstrap script or scripts used by that launcher;
- the Hatch CLI runtime (`cli/bin`, `cli/lib`, and `cli/package.json`); and
- the runtime profile files (`settings.json`, `extensions.json`, and `languages.json`).

Repository documentation, schemas, tests, telemetry source, Git metadata, and
bootstrap scripts for other platforms are not included. The bootstrap copies
the CLI and runtime profile to `~/.hatch/app` before installing the command, so
the downloaded ZIP and its extracted directory can be deleted after a
successful installation.
