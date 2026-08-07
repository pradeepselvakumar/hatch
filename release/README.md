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
