# Hatch Code

Hatch Code is a pre-configured Visual Studio Code environment for coursework, lecture exercises, and general programming. It uses its own settings and extensions, so it can be managed independently from a student's normal VS Code profile.

Hatch does not own or modify project folders. Students can open any existing folder and organize their work however they choose.

## What is included

- `cli/` — the `hatch-code` launcher and profile manager.
- `vscode-profile/` — managed settings, base extensions, and the language-pack catalog.
- `scripts/` — per-user installers for Windows, macOS, and Linux.
- `telemetry/` — a consent-gated client library for a separately deployed course service.

Language tools run on the host using user-account-wide runtimes.

## Installation

The student release includes one launcher:

- Windows: `Install Hatch Code.cmd`
- macOS: `Install Hatch Code.command`
- Linux: `Install Hatch Code.desktop`

The installer provisions a private Node.js runtime for Hatch, copies its runtime files to `~/.hatch/app`, installs Git and VS Code if needed, and creates a **Hatch Code** desktop shortcut. After installation succeeds, the downloaded ZIP and extracted installer directory can be deleted.

For repository development, install Node.js 18 or later and VS Code, then run:

`bash
npm install -g ./cli
hatch-code setup
`

## Using Hatch Code

Start the editor from the desktop shortcut or run:

`bash
hatch-code
`

Open any existing folder without changing its contents:

`bash
hatch-code path/to/my-work
`

Install a VSIX into Hatch Code's private extension directory from a local file or HTTPS URL:

`bash
hatch-code install-extension ./extension.vsix
hatch-code install-extension https://github.com/owner/repository/releases/download/v1.0.0/extension.vsix
`

For files stored in a GitHub repository, use the raw file URL rather than the repository's `blob` page. The downloaded file is removed after VS Code installs it.

The folder can contain assignments, lecture exercises, experiments, or any other student work. Hatch does not require a particular directory layout.

## Language support

Language packs are enabled once per Hatch installation and apply to every folder:

`bash
hatch-code list-langs
hatch-code language-status --json
hatch-code add-lang python
hatch-code add-lang java
hatch-code remove-lang java
hatch-code doctor
`

JavaScript/TypeScript is enabled by default and uses Hatch's private Node.js runtime. Single-file TypeScript support is limited to syntax that bundled Node.js can execute directly; projects that require type checking, transformation, or bundling should provide a project build task. The bundled Python pack pins CPython 3.14.6 standalone artifacts for Windows x64/ARM64, macOS Intel/Apple Silicon, and Linux x64/ARM64. The bundled C/C++ pack requires `g++` plus GDB or LLDB and pins GCC 16.1/WinLibs with GDB for Windows x64; use `-std=c++23` for C++23 or `-std=c++26` for GCC's experimental C++26 mode. On macOS, Linux, and Windows ARM64 it uses an existing compiler and debugger because GCC publishes no equivalent portable native binary. The Java pack installs both Red Hat Java language support and the VS Code Java debugger, and pins Temurin JDK 26.0.2 for Windows x64, macOS Intel/Apple Silicon, and Linux x64/ARM64; Windows ARM64 uses an existing JDK. If a declared capability is missing and the catalog defines an artifact for the current platform, Hatch downloads it, verifies its SHA-256 checksum, and installs it under `~/.hatch/toolchains` without changing the system installation.

`language-status --json` is the stable machine-readable readiness interface. It reports only user-wide language IDs and capability state; Hatch does not record which course, folder, or application requested a language.

`add-lang` and `remove-lang` are idempotent. Removing a language stops enabling it and uninstalls extensions not shared by another enabled pack, but keeps downloaded toolchains, workspace files, extension caches, and other generated artifacts. Restart open Hatch Code windows after either command so extension and environment changes take effect.

Use an independently maintained HTTPS catalog:

`bash
hatch-code catalog https://example.edu/hatch/languages.json
hatch-code catalog
hatch-code catalog --reset
`

Remote catalogs are validated and cached for offline use. The optional `HATCH_LANGUAGE_CATALOG_URL` environment variable overrides the saved URL. See the [bundled catalog](vscode-profile/languages.json), the [catalog settings reference](vscode-profile/README.md), and the machine-readable [JSON Schema](vscode-profile/language-catalog.schema.json). Catalogs contain data only; Hatch never executes installer commands from them.

Enabled languages are stored at `~/.hatch/config/languages.json`, the catalog selection at `~/.hatch/config/catalog.json`, and managed runtimes at `~/.hatch/toolchains`.

See [the run and debug validation matrix](docs/language-run-debug-validation.md) for the release checks covering the editor Run action, Ctrl+F5, and F5.

## Isolation model

Hatch launches VS Code with private locations:

- user data: `~/.hatch/vscode/user-data`
- extensions: `~/.hatch/vscode/extensions`
- language selection: `~/.hatch/config/languages.json`

This isolates settings and extensions from normal VS Code. Hatch currently uses the installed VS Code executable; it does not bundle a separate editor binary.

## Uninstall

`bash
hatch-code uninstall
`

Uninstall removes Hatch's private profile, managed toolchains, language selection, desktop shortcut, CLI, private Node runtime, and installer-added runtime PATH entry. It leaves Git, VS Code, user workspaces, and system-installed language runtimes unchanged. The `--uninstall` alias remains available.
