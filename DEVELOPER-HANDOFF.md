# Developer Handoff: Hatch Code

This document is a working-state handoff for future development. It describes the project as of version **0.3.0** and should be updated whenever bootstrap, profile, or release behavior changes.

## Purpose

Hatch Code is a student-facing, cross-platform launcher for an isolated Visual Studio Code profile. It does **not** contain the Hatch backend/course service. The separate backend repository is expected to provide any future `login`, `list`, `clone`, `test`, or `submit` functionality.

The intended student workflow is:

1. Extract the OS-specific Hatch Code ZIP.
2. Run the installer launcher.
3. Use the **Hatch Code** desktop shortcut or run `hatch-code`.
4. VS Code opens with Hatch-specific settings and extensions, separate from the user's normal VS Code profile.

## Repository map

| Path | Responsibility |
| --- | --- |
| `cli/bin/hatch-code.js` | `hatch-code` command: launch, setup, open assignment, doctor, uninstall. |
| `vscode-profile/settings.json` | Managed settings copied into Hatch VS Code user data before each launch. |
| `vscode-profile/extensions.json` | Enabled/disabled extension lists. |
| `scripts/bootstrap.ps1` / `.cmd` | Windows installer. |
| `scripts/bootstrap.sh` / `.command` / `.desktop` | macOS and Linux installer paths. |
| `devcontainer/` | Dev Container files copied into an assignment by `hatch-code open <assignment>`. |
| `release/build-release.mjs` | Builds OS-specific student ZIPs without including root development files. |
| `telemetry/` | Small client-side telemetry package only; no server code. |

## Isolation model

The Hatch VS Code profile uses:

- user data: `~/.hatch/vscode/user-data`
- extensions: `~/.hatch/vscode/extensions`
- managed settings: copied from `vscode-profile/settings.json`

`hatch-code` always starts VS Code with `--user-data-dir` and `--extensions-dir`. It also disables the built-in `github.copilot` and `github.copilot-chat` extensions at launch. The Hatch settings disable Copilot and chat features as a second layer.

Do not put Hatch settings in the user's normal VS Code user-data directory.

## Bootstrap behavior

### Windows

`bootstrap.ps1` is designed for the signed-in user:

- Downloads a private Node 24 LTS ZIP to `~\.hatch\runtime\node`.
- Gets the version/checksum from Node's `latest-v24.x/SHASUMS256.txt` manifest.
- Uses `-UseBasicParsing` to avoid the Windows PowerShell web-content prompt.
- Installs VS Code with winget `--scope user`.
- Installs Docker Desktop in Docker's per-user mode with `install --user --quiet`.
- Does not use an existing all-user Docker Desktop installation.
- Creates a hidden VBS-backed Hatch Code desktop shortcut so launching Hatch does not show a Command Prompt.
- Removes a Docker desktop shortcut only if it did **not** exist before this bootstrap started.

Known Windows limits: WSL 2 can require one-time administrator/system setup. Docker licensing/first-run requirements are not auto-accepted by the bootstrap.

### macOS and Linux

`scripts/bootstrap.sh` now installs a private Node 24 LTS runtime and private npm prefix under `~/.hatch`, then uses it to install the Hatch CLI. Its generated desktop launcher restores that private Node/npm PATH.

- macOS requires Homebrew and uses Homebrew casks for VS Code and Docker Desktop.
- Linux supports apt, dnf, and pacman; VS Code and Docker Engine are OS-managed packages and usually require `sudo`.
- Linux adds the user to the `docker` group; the user must log out/in before running Docker without `sudo`.

These OS prerequisites cannot be perfectly as isolated as Windows. The Hatch VS Code profile and CLI remain per-user on all platforms.

## Uninstall semantics

`hatch-code --uninstall` is intentionally a **clean** Hatch uninstall:

- removes `~/.hatch` (including Hatch's private Node runtime)
- removes Hatch VS Code data/extensions and Hatch desktop launcher
- removes the Hatch CLI
- leaves VS Code, Docker, assignments, Docker images/containers, and any independently installed system Node unchanged

A subsequent bootstrap download of Node is therefore expected after uninstall.

## Releases

Build all packages from the repository root:

```powershell
npm test
npm run release:build -- --target windows
npm run release:build -- --target macos
npm run release:build -- --target linux
```

Current outputs:

- `release/dist/Hatch-Code-Windows.zip`
- `release/dist/Hatch-Code-macOS.zip`
- `release/dist/Hatch-Code-Linux.zip`

The release builder stages only: `assignments`, `cli`, `devcontainer`, `scripts`, `telemetry`, `vscode-profile`, `.gitignore`, and `README.md`. It deliberately excludes root `package.json`, `node_modules`, and backend code.

## Validation status and follow-up work

Completed locally:

- `node --check cli/bin/hatch-code.js`
- Windows PowerShell parse checks for `scripts/bootstrap.ps1`
- `bash -n scripts/bootstrap.sh` using Git Bash
- `npm test` (the current workspaces report zero tests and pass)
- all three release ZIP builds and archive-content checks

Not yet validated on real macOS/Linux machines:

- Homebrew/Docker Desktop installation and first-run experience on macOS
- each apt/dnf/pacman installer path
- Linux desktop launcher behavior across desktop environments
- actual private Node download/install on macOS and Linux

Also unresolved by design: VS Code may still display first-run/onboarding UI in some versions despite the Hatch settings. Earlier investigation was intentionally deferred; revisit this separately if it remains a requirement.

## Development guidelines

- Keep the Hatch profile isolated; never modify global VS Code settings/extensions.
- Keep all user-facing package contents free of backend code and root development artifacts.
- When changing installers, update `scripts/README.md` and rebuild every OS ZIP.
- Version root `package.json` and `cli/package.json` together when releasing a new behavior.
- Test platform-specific changes on their real target OS before claiming full parity.