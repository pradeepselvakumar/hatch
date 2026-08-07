# Hatch

Hatch is a cross-platform starter kit for running course assignments in an
isolated VS Code + Dev Container environment. It keeps the Hatch editor setup
separate from a student's normal VS Code profile, provides the beginnings of a
course CLI and API, and includes a consent-gated telemetry client.

## What is included

- `cli/` — `hatch-code`, which creates a dedicated VS Code user-data and
  extension directory, installs the approved extensions, and checks local
  prerequisites.
- `vscode-profile/` — the version-controlled policy for global Hatch VS Code
  settings and extensions. `enabled` extensions are installed into the
  dedicated profile; entries in `disabled` are removed from it.
- `devcontainer/` — the repeatable Linux development container used by
  assignments. It declares the in-container extensions separately from the
  host profile.
- `telemetry/` — a small, consent-gated client library that batches events for a separately deployed course service.
## Prerequisites

Install Node.js 18 or later, Docker Desktop (or Docker Engine on Linux), and
VS Code. Install the **Dev Containers** extension once, or let the Hatch setup
install it. VS Code's `code` command must be on `PATH`; on macOS, run
“Shell Command: Install 'code' command in PATH” from VS Code. On Windows, the
installer normally adds `code.cmd`.

## Student installation

Build and distribute the ZIP for each student platform; see [`release/README.md`](release/README.md). Students extract the ZIP to their Desktop, then double-click the one launcher at the top level:

- Windows: `Install Hatch Code.cmd`
- macOS: `Install Hatch Code.command`
- Linux: `Install Hatch Code.desktop` (choose **Allow Launching** if prompted)

The launcher opens a terminal window, installs missing prerequisites, then creates the isolated Hatch Code VS Code profile.

## Build and deploy the Hatch VS Code setup

From this repository, run:

```bash
npm install -g ./cli
hatch-code
```

`setup` makes an isolated profile at `~/.hatch/vscode` (or the location set in
`HATCH_HOME`). It copies the global settings from
[`vscode-profile/settings.json`](vscode-profile/settings.json) and installs
only the extension IDs in [`vscode-profile/extensions.json`](vscode-profile/extensions.json).
Because it passes both `--user-data-dir` and `--extensions-dir` to VS Code,
This does not alter the user's personal VS Code extensions or settings. The
same Node-based command works on Windows, macOS, and Linux.

After the bootstrap launcher has completed, students start their customized editor simply by running:

```bash
hatch-code
```

On its first run, this command initializes the Hatch profile; later runs launch it immediately. `hatch-code setup` remains available when an instructor changes the profile configuration and wants to reinstall the approved extensions.

To customize the deployment, edit those two profile files and run
`hatch-code setup` again. Add an extension ID to `enabled` to install it; add
one to `disabled` to uninstall it from the Hatch extension directory. This is
an allow-list-style profile: normal VS Code extensions are not inherited.

## Creating and opening an assignment

Place an assignment under `assignments/<assignment-name>/`, copy the shared
`devcontainer/` folder into `assignments/<assignment-name>/.devcontainer/`,
then open the folder with the Hatch profile:

```bash
hatch-code open <assignment-name>
```

When VS Code asks, select **Reopen in Container**. Docker builds the container
from `devcontainer/Dockerfile`, mounts the assignment as `/workspace`, and
installs the in-container extensions declared in `devcontainer.json`.

The MVP currently reserves `login`, `list`, `clone`, `test`, and `submit` for
the course service; they are not implemented yet.

## MVP validation

The original MVP brief was a sound outline, with these adjustments reflected
in this implementation:

- Dev Container extension configuration now uses the current
  `customizations.vscode` form.
- A Dev Container controls the container editor only; a separate VS Code
  profile is needed to guarantee host-level settings and extensions.
- “Disabled” extensions can be guaranteed only inside Hatch's isolated
  extension directory, not inside the student's unrelated VS Code profile.
- Authentication, assignment retrieval, submissions, and any telemetry
  collection policy remain product decisions, rather than being falsely
  presented as complete in the MVP.
## Uninstall Hatch Code

Run the following command to remove Hatch Code's isolated VS Code profile, desktop shortcut, and globally installed CLI:

```bash
hatch-code --uninstall
```

It intentionally leaves VS Code, Node.js, Docker, assignments, and Docker data unchanged.