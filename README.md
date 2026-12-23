# Hatch Code

Hatch Code is a preconfigured Visual Studio Code environment for coursework,
lecture exercises, and general programming. It uses private settings and
extensions, so it can be managed independently from a student's normal VS Code
profile.

The secondary sidebar starts hidden in new workspaces. Toggle it with
`Ctrl+Alt+B` on Windows and Linux or `Command+Option+B` on macOS.

Hatch does not own or modify project folders. Students can open any existing
folder and organize their work however they choose.

## What is included

- `cli/` — the `hatch-code` launcher and profile manager.
- `vscode-profile/` — managed settings, base extensions, and language catalog.
- `scripts/` — per-user installers for Windows, macOS, and Linux.
- `telemetry/` — a consent-gated client library for a separately deployed
  course service.

Language tools run on the host using system runtimes or checksum-verified
toolchains managed under the user's Hatch installation.

## Installation

Setup writes its log in the system temporary folder and deletes it after
a clean installation or cancellation. If setup fails or leaves unresolved
extension or language problems, it moves the log to your Desktop and shows
its location. **Email that log to your instructor.**
The filename matches your edition, such as
`Hatch-Code-Install-*.log` or `BHCC-Code-Install-*.log`.
If the Desktop is unavailable, setup tries your home folder. If neither
location works, use the temporary path shown by the installer.
Review the file before attaching it. It can include your username, local
paths and download URLs. Hatch does not send the log automatically.

### Standalone Windows installer

Every Windows build includes a self-contained PowerShell installer. For
the default edition, run this command from the directory where you saved
the script.

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\Hatch-Code-install.ps1
```

Append `-VerifyOnly` to verify and inspect the package without installing.
The script includes the Windows ZIP and its SHA-256 digest. The installer
asks before setup. It stops if the installed app belongs to another edition.
The execution policy option applies only to the launched process. After
setup, double-click the Hatch Code shortcut on your Desktop to get started.

### One-command installation on macOS and Linux

Use the HTTPS installer URL from your release provider in Terminal. For example,

```sh
script="$(curl -qfsSL --proto '=https' --proto-redir '=https' https://example.edu/install.sh)" && /bin/bash -c "$script"
```

The script downloads the matching macOS or Linux tarball, checks its
SHA-256 digest, then runs the interactive installer. It supports x86-64
and ARM64. Setup may ask for administrator access to install prerequisites.

### Manual installation

Extract the Windows ZIP or the macOS or Linux tarball into an empty folder. Open the launcher for your platform.

- Windows: `Install Hatch Code.cmd`
- macOS: `Install Hatch Code.command`
- Linux: `Install Hatch Code.desktop`

If an older macOS release reports `set: pipefail: invalid option name`, its
bootstrap script may contain Windows line endings. Rebuild the release with
the current builder, which normalizes macOS/Linux scripts to Unix line endings.

The installer reuses stable Node.js 18 or newer from PATH when its accompanying npm works;
otherwise it provisions a checksum-verified private Node.js 24 runtime. An
existing private runtime is retained on reinstall. It copies Hatch's
runtime files to `~/.hatch/app`, installs Git and VS Code if needed, and creates
a **Hatch Code** desktop shortcut. On macOS, the desktop shortcut is an app bundle that launches
the isolated editor without a Terminal window. It uses the supplied custom
icon, or the VS Code icon when available in `/Applications` or `~/Applications`.
The installer itself still runs in Terminal. The Unix launcher remembers the VS Code command found during
installation so desktop launches do not depend on your terminal's PATH.
Rerun the installer if you move that VS Code installation. It installs the extensions configured
in the release. During an interactive installation it asks which language
packs to enable; pressing Enter accepts the default JavaScript/TypeScript
support. After installation succeeds, the downloaded archive and extracted
installer directory can be deleted.

The desktop shortcut starts VS Code with Hatch's private settings and
extensions. The installer and `hatch-code setup` refresh the profile and set
paths to installed private language tools. Rerun the installer for your
platform to update an existing desktop shortcut.

On macOS/Linux, setup adds `~/.hatch/bin` (or `HATCH_HOME/bin`) to the current
user's zsh or Bash startup files. Open a new terminal window after installing.
This directory exposes the branded Hatch command; the selected Node runtime
is added only inside Hatch's launcher. Uninstall removes the installer-added
shell entry. Other shells require adding this directory to PATH manually.

On macOS, setup reuses VS Code from `/Applications` or `~/Applications` even
when `code` is not on PATH. Homebrew is required when Git, VS Code, or the
selected C++ pack's GCC 15 needs installation. Hatch checks the Mac's hardware
even when running under Rosetta. Apple Silicon Macs use `/opt/homebrew`.
If it is missing, setup runs the native Homebrew installer, which may ask
for confirmation and an administrator password. An Intel copy under
`/usr/local` is left alone.

Intel Macs reuse Homebrew under `/usr/local`. The [official installer](https://github.com/Homebrew/install/blob/HEAD/install.sh)
currently requires Apple Silicon. If an Intel Mac lacks Homebrew, ask your
instructor or IT to provide the missing tools. Hatch accepts an existing
GCC 15 targeting the native Mac architecture. Uninstall preserves Homebrew.

Windows setup asks you to save your work and close matching editor windows
before updating. Setup retries failed extension installs once and reports
completed, recovered and failed operations. It keeps going after a failure
so you can use the remaining features.

If an interrupted Windows Marketplace installation leaves an unregistered
extension folder, setup can move it to a backup under `HATCH_HOME/vscode`
before retrying. You don't need to delete files. If a lock persists, close
the editor and stop debugging, then run `campus-code.cmd setup` for Campus Code
or `hatch-code.cmd setup` for Hatch Code. If necessary, restart Windows
and run setup before reopening the editor.

### Building a branded release

Release builders can brand the installed command and desktop shortcut without
editing source files. Run release commands from the repository root (the folder
containing the root `package.json`). Omitting `--target` builds Windows, macOS,
and Linux archives together:

```bash
npm run release:build -- --name "Campus Code" --command campus-code --download-base-url https://example.edu/releases --readme
```

This produces one Windows ZIP, two Unix tarballs, two installers and an installation
guide under `release/dist/`. Host `Campus-Code-macOS.tar.gz` and
`Campus-Code-Linux.tar.gz` at the supplied base URL. Serve
`Campus-Code-install.sh` as `install.sh` and keep it in sync with both
tarballs. Without a base URL, the Bash script uses adjacent local tarballs.

The Windows installer `Campus-Code-install.ps1` contains the
same files as the Windows ZIP. For a one-command installation, serve the
generated script alone as `install.ps1` over HTTPS. Substitute your own
trusted script URL in the PowerShell example below.

```powershell
& ([scriptblock]::Create((Invoke-RestMethod -UseBasicParsing -Uri 'https://example.edu/install.ps1' -ErrorAction Stop)))
```

Keep your edition's build command, icons and settings in your own project.
Rebuild the script when you update the ZIP. The embedded checksum detects
archive corruption, so the script itself still needs a trusted source.

Use `--target` for a single operating system or when supplying its native icon:

```bash
npm run release:build -- --target windows --name "Campus Code" --icon ./campus.ico --readme
```

This produces `Campus-Code-Windows.zip`, installs the derived `campus-code`
command, and creates a **Campus Code** desktop shortcut. Use `--command` to
override the derived command name. Icons must be `.ico` for Windows, `.icns`
for macOS, or `.png`, `.svg`, or `.xpm` for Linux. Omitting the branding options
preserves all existing Hatch Code names. `--readme` also writes
`Campus-Code-README.md` beside the archives with branded installation instructions
for Windows, macOS, and Linux.

To give a branded release a default settings source, pass `--settings-source`:

```bash
npm run release:build -- --name "Campus Code" --command campus-code --settings-source https://raw.githubusercontent.com/OWNER/REPO/main/settings.json
```

Use a direct HTTPS URL or a path on the installed machine. Relative paths in
a release are resolved under `HATCH_HOME`. The build stores the source location
in the release and does not include a copy of the source file.

Base extensions include Prettier (`esbenp.prettier-vscode`) and `impleta.vcr`
and are configured in `vscode-profile/extensions.json`. Existing installations
can add the latter with `hatch-code --install-extension impleta.vcr` (use
`campus-code` for Campus Code), or rerun setup after updating the application files.
Entries in
`enabled` may be VS Code Marketplace IDs or direct HTTPS URLs to VSIX files;
URL extensions are downloaded and installed at the end of setup. Entries in
`disabled` must be Marketplace IDs. To add release-specific URLs without
editing the source manifest, repeat `--extension-url` during the build:

```bash
npm run release:build -- --name "Campus Code" --extension-url https://github.com/owner/repository/releases/download/v1.0.0/first.vsix --extension-url https://example.edu/second.vsix
```

With no `--target`, each URL is included in all three archives. The option changes
only the staged `extensions.json`; it does not rewrite the repository copy.
Use a direct raw-file or release-asset URL, not a GitHub `blob` page.

For repository development, install Node.js 18 or later and VS Code, then run:

```bash
npm install
npm install -g ./cli
hatch-code setup
```

## Using Hatch Code

Run `hatch-code --version` (or `campus-code --version` for Campus Code) to print
the installed launcher version. Use `hatch-code -- --version` for VS Code's version.

Start the editor from the desktop shortcut or run:

```bash
hatch-code
```

Open any existing folder without changing its contents:

```bash
hatch-code path/to/my-work
```

Opening a folder from the CLI creates a new Hatch Code window. Use
`hatch-code --reuse-window path/to/my-work` to reuse the last active Hatch
window instead. The flag also works after the folder; `-r` is an accepted
alias. Within the editor, **File > Open Folder**
reuses the current window by default.

Install or uninstall extensions in Hatch Code's private extension directory
using extension flags that accept Marketplace IDs, local VSIX files, and direct
HTTPS VSIX URLs:

```bash
hatch-code --install-extension publisher.extension
hatch-code --install-extension ./extension.vsix
hatch-code --install-extension "https://example.edu/extension.vsix"
hatch-code --uninstall-extension publisher.extension
```

These replace the old `install-extension` command. Hatch downloads HTTPS VSIX
URLs, installs the temporary files into its private extension directory, and
cleans them up after success or failure. Use direct raw-file or release-asset
URLs; HTML download pages and non-HTTPS URLs are rejected.
Installation does not add `--force` automatically.
Extension flags may be repeated. Setup can reinstall extensions required by
the configured base extensions or enabled language packs.

Pass additional VS Code arguments after `--`:

```bash
hatch-code path/to/my-work -- --reuse-window --wait
hatch-code -- --goto "src/main.js:12:3"
hatch-code -- --list-extensions --show-versions
hatch-code --install-extension publisher.extension -- --force
```

Arguments after `--` go to VS Code, including file paths and extension flags;
HTTPS `--install-extension` operands are downloaded first. Both
`--install-extension URL` and `--install-extension=URL` are supported.
The separator is for editor launches and extension operations, not Hatch
management commands such as `setup`. Hatch retains its private directories,
managed settings, language environment, and disabled Copilot extensions.
Overrides for user data, extensions, profiles, and extension enablement,
chat/agent/server subcommands, and a second `--` separator are rejected.
Other VS Code flags must follow the separator; unsupported flags before it
produce an error instead of being silently ignored.

## Startup settings source

Use the installed command to show, change, disable, or reset the source:

```bash
campus-code --settings-source
campus-code --settings-source https://raw.githubusercontent.com/OWNER/REPO/main/settings.json
campus-code --settings-source "./managed settings.json"
campus-code --settings-source --disable
campus-code --settings-source --reset
```

Use `hatch-code` for the standard release. Relative paths set from the command
line are resolved from the current directory when saved. Reset restores the
release default, if one was configured.

Hatch reads the source during setup and on launches through the Hatch CLI.
The source can use JSON or JSON with comments and trailing commas. The direct
desktop shortcut opens with the last applied settings. VCR builds with Hatch
settings support refresh them in the background on activation. With VCR
disabled, absent, or on an older build, run `campus-code setup`
(or `hatch-code setup` for the standard release) to refresh them.
The source's top-level keys override matching
preferences in Hatch's private settings, with Hatch's enforced settings applied
last. Use a source you trust. If the source is unavailable or invalid, Hatch
uses its last valid copy when available and continues launching. Removing a key
from the source or disabling it leaves previously applied values in the profile,
where they can be edited again.

### Manage extensions from settings

For desktop refresh diagnostics, open **View > Output** and select
**VCR Hatch Settings** in an updated VCR build. Background checks allow
15 seconds for HTTPS. CLI launches allow two seconds.

Add a top-level section to the configured settings source or the bundled
`vscode-profile/settings.json`. The configured section takes precedence.

```json
{
  "hatch.extensions": {
    "install": ["esbenp.prettier-vscode"],
    "uninstall": ["example.old-tool"],
    "disable": ["example.restricted-tool"],
    "enable": ["example.restored-tool"]
  }
}
```

Use Marketplace IDs from trusted publishers. Anyone who can change the source
can request installation of executable extensions. Omit unused lists. Avoid
conflicting actions for one ID. Hatch checks installed extensions during setup
and CLI launch. Updated VCR builds also check in the background on desktop
startup. VS Code may request publisher trust or a reload.

Disable and enable set per-ID rules in `extensions.allowed` (VS Code 1.96+).
Disable keeps the extension installed and blocks installation while restricted.
Enable permits it again. Manual disablement and administrative policies can
still apply. Removing an entry leaves its last effect in place. Use an explicit
opposite action to reverse it. Hatch protects VCR from removal and disabling,
keeps Copilot restrictions, and skips removal of enabled language dependencies.

## Language support

Language packs are enabled once per Hatch installation and apply to every
folder:

```bash
hatch-code list-langs
hatch-code configure-languages javascript,python
hatch-code language-status --json
hatch-code add-lang python
hatch-code add-lang cpp
hatch-code add-lang java
hatch-code remove-lang java
hatch-code doctor
```

Running `hatch-code configure-languages` without a selection opens the same
terminal prompt used by the installer. Use `none` to select no packs or `all`
to select every pack. For unattended installation, pass a comma-separated
selection or set `HATCH_LANGUAGES`, for example
`HATCH_LANGUAGES=javascript,python`.

JavaScript/TypeScript is enabled by default. Selecting this pack checks for
Node.js 24 or newer separately from the runtime used to install and run Hatch.
If needed, it installs checksum-verified Node.js 24.20.0 under
`~/.hatch/toolchains/javascript` and uses it only for Hatch-launched processes.
Selecting other languages or `none` does not install this language runtime.
A compatible Hatch runtime can serve both purposes without a second download.
Keep a reused Node installation available at its original location.
Single-file TypeScript is limited to syntax that Node.js can
execute directly; projects needing type checking, transformation, or bundling
should provide their own build task.

The bundled packs currently provide:

- Python: CPython 3.14.6 standalone artifacts on Windows x64/ARM64, macOS
  Intel/Apple Silicon, and Linux x64/ARM64.
- C/C++: `g++` plus GDB or LLDB. Windows x64 can use managed GCC 16.1 and GDB
  from WinLibs. macOS reuses `g++-15` or installs Homebrew's `gcc@15` formula
  when C++ is selected. Private compiler launchers and the editor compiler
  setting select GCC 15. The macOS desktop app adds the private compiler
  directory to VS Code's PATH when C++ is enabled, so process tasks can use
  `g++-15` on Intel and Apple Silicon. To update an older shortcut, quit
  the isolated editor completely, rerun the updated installer with C++
  selected, and reopen the desktop app. LLDB is required for debugging; install Apple's
  Command Line Tools if needed. Linux and Windows ARM64 require existing tools. Use
  `-std=c++23` for C++23 or `-std=c++26` for GCC's experimental C++26 mode.
- Java: Red Hat Java language support, the VS Code Java debugger, and managed
  Temurin JDK 26.0.2 on Windows x64, macOS Intel/Apple Silicon, and Linux
  x64/ARM64. Windows ARM64 requires an existing JDK.

If a declared capability is missing and the catalog has an artifact for the
current platform, Hatch downloads it, verifies its SHA-256 checksum, installs
it under `~/.hatch/toolchains`, and exposes it only to Hatch-launched VS Code.

`language-status [language] --json` is the stable, versioned machine-readable
readiness interface. It reports only user-wide language IDs and capability
state; Hatch does not record which course, folder, or application requested a
language.

Adding and removing languages is idempotent. Removal uninstalls extensions not
shared by another enabled pack but keeps downloaded toolchains, workspace
files, and extension caches. Restart open Hatch Code windows after either
operation.

Use an independently maintained HTTPS catalog:

```bash
hatch-code catalog https://example.edu/hatch/languages.json
hatch-code catalog
hatch-code catalog --reset
```

Remote catalogs are validated and cached for offline use. The optional
`HATCH_LANGUAGE_CATALOG_URL` environment variable overrides the saved URL.
Catalogs contain data only; Hatch never executes commands from them. See the
[bundled catalog](vscode-profile/languages.json), [catalog reference](vscode-profile/README.md),
and [JSON Schema](vscode-profile/language-catalog.schema.json).

Enabled languages are stored at `~/.hatch/config/languages.json`, catalog
selection at `~/.hatch/config/catalog.json`, and managed runtimes at
`~/.hatch/toolchains`.

On macOS, removing C++ or uninstalling Hatch preserves Homebrew GCC. Update
an existing installation with the new release and select C++, or run
`hatch-code add-lang cpp` after updating the application files.

If macOS C++ setup fails, Hatch checks for an existing GCC 15 in Homebrew's
formula directory before attempting another install. If Homebrew reports
unwritable directories, run `brew doctor` and ask the installation owner or
IT to review permissions. For a shallow tap, have the owner fetch its full
history using Homebrew's instructions and run `brew update` once writable.
Hatch does not perform these repairs. To use other languages in the meantime,
rerun setup through the installer without C++ and add it after repair.

See the [run and debug validation matrix](docs/language-run-debug-validation.md)
for release checks covering the editor Run action, Ctrl+F5, and F5. Windows x64
passed the packaged matrix on 2026-08-18; macOS and Linux validation remains to
be recorded.

## Isolation model

Home folders and `HATCH_HOME` paths may contain spaces. Hatch preserves these
paths when launching VS Code and generating desktop shortcuts.

Hatch launches the installed VS Code executable with private locations:

- user data: `~/.hatch/vscode/user-data`
- extensions: `~/.hatch/vscode/extensions`
- language selection: `~/.hatch/config/languages.json`

The managed profile silences extension recommendation notifications; enable
language support through Hatch's language commands instead.
User preferences, including the selected color theme, font size, formatting,
and extension settings, persist across launches and setup. Bundled preferences
provide defaults for missing settings. Hatch still enforces telemetry/update
policy, Copilot/chat restrictions, recommendation suppression, and Open Folder
window behavior. Settings accept comments and trailing commas; when a managed
setting needs updating, Hatch rewrites the file as formatted JSON. Invalid
settings stop synchronization with an error and are left untouched.
The managed profile disables telemetry, automatic VS Code updates, Copilot,
and agent/chat features. Hatch does not bundle a separate editor binary. On
Windows, launching while the per-user VS Code installation is updating reports
an actionable error instead of failing silently.

## Uninstall

On macOS, save your work and quit the private editor with Command+Q.
Run uninstall from a separate Terminal window. If the packaged command
reports that the profile is busy, wait for the editor to exit and retry.

```bash
hatch-code uninstall
```

Uninstall removes Hatch's private profile, managed toolchains, language
selection, desktop shortcut, CLI, private Node runtime, and installer-added
runtime PATH entry. It also removes this edition's timestamped installation
logs from the Desktop and home folder. Save a copy elsewhere first if you
need it for support. It leaves Git, VS Code, user workspaces, and system-installed
language runtimes unchanged. The `--uninstall` alias remains available.

## Contributing and handoff

Coding agents and contributors should start with [AGENTS.md](AGENTS.md). The
current architecture, release status, known limitations, and resume checklist
are in [DEVELOPER-HANDOFF.md](DEVELOPER-HANDOFF.md).

C++ readiness requires GCC 15 or newer. Windows x64 installs private GCC 16.1 when an older compiler is found. Linux requires g++-15 plus GDB for the supplied course tasks; install GCC 15 using your distribution before enabling C++. Hatch does not currently provision Linux GCC. Tasks must use -std=c++23 and, on Windows, -lstdc++exp. On macOS both single-file and folder tasks must select g++-15; a task explicitly selecting clang++ bypasses Hatch's GCC selection.
