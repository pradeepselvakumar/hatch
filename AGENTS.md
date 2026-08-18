# AGENTS.md

This file is the operating guide for coding agents working in this repository.
Read `README.md` for the user-facing contract and `DEVELOPER-HANDOFF.md` for the
current implementation and validation status before making changes.

## Project scope

Hatch Code is a student-facing launcher and installer for an isolated Visual
Studio Code profile. It may manage files under the user's Hatch home
(`~/.hatch`, or `HATCH_HOME` in tests), but it must not create, edit, or delete
files in a folder merely because that folder was opened with Hatch.

The repository does not contain the separately deployed course/backend service.
`telemetry/` is only a consent-gated client library.

## Repository map

- `cli/bin/hatch-code.js`: CLI dispatch, profile synchronization, launching,
  language commands, diagnostics, extension installation, and uninstall.
- `cli/lib/`: language catalog/toolchain, VSIX download, and uninstall helpers.
- `cli/test/`: Node test suite for CLI behavior and safety invariants.
- `vscode-profile/`: managed settings, base extensions, language catalog, and
  catalog schema.
- `scripts/`: per-user bootstrap scripts and repository launcher wrappers.
- `release/`: dependency-free, target-specific ZIP builder.
- `docs/language-run-debug-validation.md`: required real-editor release matrix.
- `telemetry/`: independently tested client package; no server implementation.

## Non-negotiable invariants

- Keep Hatch state user-wide and isolated beneath `HATCH_HOME`; never encode a
  course, assignment, workspace, or caller identifier in language state.
- Opening a positional folder must validate and launch it without mutating it.
- Launch VS Code with Hatch's private `--user-data-dir` and `--extensions-dir`.
- Keep Copilot and agent/chat features disabled in the managed environment.
- Catalogs are declarative data. Never execute commands supplied by a catalog.
- Verify every managed toolchain download with its pinned SHA-256 digest before
  extraction, and expose it only to Hatch-launched processes.
- Language add/remove operations must remain idempotent. Removal preserves
  workspace files, extension caches, and downloaded toolchains, and must not
  uninstall an extension still required by another enabled pack.
- Uninstall removes only Hatch-owned files, configuration, shortcut, CLI, and
  installer-added PATH entry. It must preserve Git, VS Code, user workspaces,
  and system runtimes.
- A release archive contains runtime/installer files only. Do not accidentally
  add tests, repository docs, schemas, telemetry source, `.git`, or scripts for
  another target.

## Development workflow

Use Node.js 18 or later. From the repository root:

```powershell
npm install
npm test
npm run release:build -- --target windows
npm run release:build -- --target macos
npm run release:build -- --target linux
```

The build output is under `release/dist/` and is ignored by Git. When changing
the CLI, add or update tests in `cli/test/hatch-code.test.js`. When changing a
language pack, runtime, compiler, debugger, or editor extension, also run and
record the applicable real-OS checks in
`docs/language-run-debug-validation.md`; automated tests do not replace VS Code
Run/F5 validation.

Use a disposable `HATCH_HOME` for installation or destructive lifecycle tests.
Do not point tests at a real user installation. Platform installers may install
Git or VS Code and may alter a per-user PATH or desktop shortcut, so inspect the
script and isolate state before exercising a full bootstrap.

Before handing work off, run `npm test`, inspect `git diff --check`, update
`README.md` when the user-facing contract changed, and update
`DEVELOPER-HANDOFF.md` plus the validation matrix when implementation or release
status changed.

## Current baseline

Version `0.5.0` supports JavaScript/TypeScript, Python, C/C++, and Java. The
Windows x64 packaged bootstrap and Run/F5 matrix passed on 2026-08-18; macOS and
Linux still require real-platform validation. See `DEVELOPER-HANDOFF.md` and the
validation matrix for exact versions, limitations, and evidence.
