# Hatch Code bootstrap scripts

These scripts install the prerequisites for Hatch Code and create its isolated VS Code profile. Download and extract the complete platform release before starting; the scripts use the included `cli/` and `vscode-profile/` files.

## Launchers

The release ZIP places a platform-specific `Install Hatch Code` launcher at its
root. Windows includes `bootstrap.cmd` and `bootstrap.ps1`; macOS and Linux
include only `bootstrap.sh`. The additional launcher wrappers in this directory
are repository conveniences and are not packaged.

After copying the CLI and runtime profile to `~/.hatch/app`, the installer no
longer depends on the extracted release directory. The ZIP and extracted files
can be deleted after installation succeeds.

## Installed components

All platforms install a private Node.js runtime, Hatch CLI, desktop launcher, VS Code user-data directory, extensions, settings, and language selection under the signed-in user's `~/.hatch` directory. VS Code is installed through the platform-supported installer if it is missing.

Docker is not installed or required. Language catalogs can define checksum-pinned runtime archives. When a compatible system runtime is absent, Hatch installs the configured artifact under `~/.hatch/toolchains` without administrator access.

Windows installs VS Code per-user with winget. macOS uses the Homebrew VS Code cask. Linux supports apt, dnf, and pacman; installing VS Code may require administrator permission.

`hatch-code --uninstall` removes Hatch-owned files and leaves VS Code, user workspaces, and system-installed language runtimes in place.
