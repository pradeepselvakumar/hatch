# Hatch Code bootstrap scripts

These scripts install the prerequisites for Hatch Code and create its isolated VS Code profile. Download and extract the complete platform release before starting; the scripts use the included `cli/` and `vscode-profile/` files.

## Launchers

The release ZIP places a platform-specific `Install Hatch Code` launcher at its
root. Windows includes `bootstrap.cmd` and `bootstrap.ps1`; macOS and Linux
include only `bootstrap.sh`. The additional launcher wrappers in this directory
are repository conveniences and are not packaged.

Branded release builds include `cli/branding.json`. The bootstrap uses it for
the installed npm command, desktop shortcut name, messages, and optional icon.
On macOS an icon-bearing build creates a desktop `.app`; otherwise it retains
the `.command` shortcut. Do not hard-code a branded name in these scripts.

After installing the CLI, each bootstrap invokes `configure-languages`. An
interactive terminal shows a numbered language menu; Enter accepts the catalog
defaults. A noninteractive install also uses those defaults. Set
`HATCH_LANGUAGES` to a comma-separated list (or `none`) for unattended control.

After copying the CLI and runtime profile to `~/.hatch/app`, the installer no
longer depends on the extracted release directory. The ZIP and extracted files
can be deleted after installation succeeds.

## Installed components

All platforms install a private Node.js runtime, Hatch CLI, desktop launcher, VS Code user-data directory, extensions, settings, and language selection under the signed-in user's `~/.hatch` directory. Git and VS Code are installed through the platform-supported installer if either is missing.

Language catalogs can define checksum-pinned runtime archives. When a compatible system runtime is absent, Hatch installs the configured artifact under `~/.hatch/toolchains` without administrator access.

Windows installs Git and VS Code per-user with winget. macOS uses Homebrew for missing Git and the VS Code cask, installing Homebrew through its official installer if necessary. Its normal confirmation and administrator-password prompts remain enabled. Setup reuses Homebrew at standard locations even outside PATH; Hatch uninstall preserves it. Linux supports apt, dnf, and pacman; installing Git or VS Code may require administrator permission.

`hatch-code uninstall` removes Hatch-owned files and its desktop shortcut, then removes the installer-added private runtime PATH entry on Windows. It leaves Git, VS Code, user workspaces, and system-installed language runtimes in place. The `--uninstall` alias remains available.
