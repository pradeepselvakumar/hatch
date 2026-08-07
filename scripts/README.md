# Hatch Code bootstrap scripts

These scripts install missing prerequisites (Node.js 18+, VS Code, Docker) and then configure Hatch Code. Download and extract the full Hatch Code release archive to the Desktop before starting: the scripts use the included `cli/` package and VS Code profile files. Downloading only a bootstrap file is not enough.

Windows: double-click `bootstrap.cmd`. It opens PowerShell, runs the installer, and leaves the window open so any error can be read.

macOS: double-click `bootstrap.command`. macOS opens it in Terminal. If macOS blocks it because it came from the internet, Control-click it, choose **Open**, then confirm. The release archive must preserve this file's executable bit.

Linux: double-click `bootstrap.desktop`, choose **Allow Launching** if asked, then choose **Launch**. If the desktop environment does not support launchers, run `bootstrap.sh` from a terminal instead.

Manual alternatives:

Windows (PowerShell):

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\bootstrap.ps1
```

macOS, Debian/Ubuntu, Fedora, or Arch Linux:

```bash
bash ./scripts/bootstrap.sh
```

The scripts use the OS package manager, so they may ask for an administrator password. Review them before running. Docker Desktop may require a one-time interactive setup on Windows/macOS; Linux users must log out and back in after the script adds them to the `docker` group.
After configuration finishes, the installer creates a **Hatch Code** desktop shortcut that starts the isolated Hatch profile. On Linux, you may need to right-click the shortcut and choose **Allow Launching** once.
### Platform scope

All platforms keep the Hatch Node.js runtime, Hatch CLI, desktop launcher, VS Code user-data directory, extensions, and settings under the signed-in user's `~/.hatch` directory. `hatch-code --uninstall` removes those Hatch-owned files and leaves VS Code, Docker, assignments, and Docker data in place.

Windows also installs VS Code and Docker Desktop per-user. WSL 2 itself may require a one-time administrator-approved machine setup.

macOS uses Homebrew's supported casks for VS Code and Docker Desktop. Linux uses the distribution package manager for VS Code and Docker Engine, so those prerequisites require administrator permission and are managed at the OS level; the Hatch profile remains per-user. Linux users must log out and back in before using Docker without `sudo`.