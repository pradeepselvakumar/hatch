# Developer Handoff: Hatch Code

This document describes the user-wide Hatch environment introduced in version **0.5.0**.

## Purpose

Hatch Code is a student-facing launcher for an isolated Visual Studio Code profile. It opens arbitrary user-owned folders and provides language support once per user account. It does not own assignments, inject files into workspaces, or contain the separate Hatch backend/course service.

## Repository map

| Path | Responsibility |
| --- | --- |
| `cli/bin/hatch-code.js` | Launch, profile synchronization, arbitrary-folder opening, language packs, diagnostics, and uninstall. |
| `vscode-profile/settings.json` | Managed settings copied before each launch. |
| `vscode-profile/extensions.json` | Extensions common to every Hatch installation. |
| `vscode-profile/languages.json` | Language-pack names, extensions, runtime checks, and defaults. |
| `scripts/` | Windows, macOS, and Linux bootstrap paths. |
| `release/build-release.mjs` | OS-specific student ZIP builder. |
| `telemetry/` | Consent-gated client package only; no server code. |

## Isolation and language state

Hatch always launches VS Code with:

- user data: `~/.hatch/vscode/user-data`
- extensions: `~/.hatch/vscode/extensions`
- enabled languages: `~/.hatch/config/languages.json`

The existing VS Code executable is reused, but its normal profile is not. JavaScript/TypeScript is enabled by default because the bootstrap already supplies private Node.js. The bundled Python pack pins CPython 3.14.6 build 20260728 artifacts for the six primary OS/architecture combinations. The C/C++ pack requires `g++` plus GDB or LLDB and provides GCC 16.1 with GDB via WinLibs on Windows x64; other platforms require existing compiler and debugger commands. The Java pack installs language support plus the Java debugger and provides Temurin 26.0.2 on Windows x64, both macOS architectures, and both Linux architectures; Windows ARM64 requires an existing JDK. Trusted catalogs may define platform-specific archives. Hatch verifies SHA-256 checksums, installs them under `~/.hatch/toolchains`, and activates them only for Hatch-launched VS Code.

Enabled-language state remains a sorted array of language IDs. It never contains course, workspace, or caller identifiers. `hatch-code language-status [language] --json` exposes versioned readiness for integrations. Adding and removing languages is idempotent; removal keeps managed toolchain downloads and never edits workspaces. An open Hatch Code process must be restarted after language changes.

`hatch-code install-extension <source>` installs a VSIX from a local path or HTTPS URL into Hatch's private extension directory. Remote downloads use an OS temporary directory and are deleted after installation.

## Commands

`text
hatch-code
hatch-code <folder>
hatch-code setup
hatch-code add-lang <language>
hatch-code remove-lang <language>
hatch-code list-langs
hatch-code language-status [language] --json
hatch-code catalog [url|--reset]
hatch-code doctor
hatch-code --uninstall
`

Passing a folder positionally must never write into the target folder.

## Bootstrap behavior

The bootstrap downloads a checksum-verified private Node 24 LTS runtime under `~/.hatch`, installs Git and VS Code if missing, installs the CLI, synchronizes the default profile, and creates a desktop shortcut.

Windows uses winget for per-user Git and VS Code installations. macOS uses Homebrew for Git and the VS Code cask. Linux supports apt, dnf, and pacman and may require administrator permission for Git or VS Code.

## Uninstall semantics

Uninstall removes Hatch's private runtime, profile, extensions, configuration, CLI, and shortcut. It leaves Git, VS Code, all user workspace folders, and system-installed language runtimes unchanged.

## Releases and validation

Build and test from the repository root:

`powershell
npm test
npm run release:build -- --target windows
npm run release:build -- --target macos
npm run release:build -- --target linux
`

The release builder stages only the target platform launcher and bootstrap script(s), the CLI runtime, and `vscode-profile/settings.json`, `extensions.json`, and `languages.json`. It excludes documentation, schemas, tests, telemetry source, Git metadata, and bootstrap scripts for other platforms. During installation, the bootstrap copies the runtime payload to `~/.hatch/app`, so the extracted release can be deleted afterward.

Platform installers still require validation on their real operating systems. Keep profile changes isolated, keep positional folder opening non-mutating, and update this handoff whenever bootstrap or language-pack behavior changes.
Run the manual matrix in `docs/language-run-debug-validation.md` before a release that changes a language pack, runtime, compiler, debugger, or VS Code extension.
