2026-10-14: C++ catalog now requires GCC 15+, using -dumpfullversion rather than parsing GCC's banner. Windows x64 replaces insufficient compiler capability with its private pinned GCC 16.1 toolchain. Linux readiness additionally checks g++-15 for course task compatibility; automatic Linux compiler installation remains unsupported. Course macOS folder tasks selecting clang++ must be changed to g++-15 by the workspace owner. Existing workspace files and system compilers are preserved. Real print/println Run/F5 validation remains pending. Automated validation: all 38 CLI tests pass; git diff --check passes.

# Developer Handoff: Hatch Code

The Mac prerequisite bootstrap and C++ installer share cli/lib/macos-homebrew.js.
Apple Silicon uses /opt/homebrew through arch -arm64, including translated
Node processes. Intel uses existing /usr/local Homebrew. The upstream macOS
install script now rejects Intel. GCC 15 probes also check -dumpmachine to
exclude stale wrappers targeting another architecture. Existing Homebrew
permissions and repositories are left untouched.

Uninstall removes timestamped regular log files matching the current release
prefix in the default and resolved Desktop directories and home folder.
Legacy Hatch-Install logs lack edition information and are preserved.

Successful Windows, macOS and Linux bootstraps direct students to the
branded desktop shortcut. Only retained logs get instructor email guidance.
The standalone installers no longer suggest running doctor after setup.

Installer logs use the release filename prefix (e.g. BHCC-Code-Install-*.log)
even before package verification. Active transcripts stay in system temp
storage. Failures and partial setups move the log to the Desktop or home
folder without overwriting an existing file. If both moves fail, the
installer prints the temporary path. Windows pre-bootstrap errors write
a diagnostic only after failure. Unix releases embed scripts/install-log.sh in
the download script and include it for manual setup. Windows uses a setup
transcript and a separate error log for failures before bootstrap. Verify-only
does not start logging. HATCH_INSTALL_TERMINAL preserves interactive CLI
prompts with logged output and still requires TTY input.
Clean runs and cancellations discard only the current log. During
configure-languages, HATCH_INSTALL_REPORT=1 requests exit 2 for unresolved
extension errors or missing language capabilities. Both bootstraps continue
setup and retain the log in that case. The Unix downloader receives this
status via descriptor 5. Ordinary CLI exit codes are unchanged.
The Windows bootstrap uses the powershell value to mark prompt lines
for Write-Host -NoNewline. It displays the VS Code install heading once
per configuration while retaining per-extension output and retries.

macOS C++ probes the Homebrew formula prefix before installing GCC 15 and
again after installation. The install streams both output channels and
detects shallow taps and permission errors for recovery guidance. Failure
still stops language configuration before saving the selection. No automated
ownership changes or Git repairs. Native macOS validation remains pending.

Packaged macOS uninstall checks for the private user-data directory in
running editor arguments and retries busy profile removal before removing
the shortcut, PATH entry or CLI. The private npm prefix is removed by the
existing owned-path cleanup. Native macOS lifecycle validation is pending.

The macOS desktop app now checks the enabled language list at launch and
prepends the private GCC wrapper directory to the editor process PATH for
C++ tasks. Reinstall to regenerate existing app bundles. Discovery also
checks linked Homebrew binaries under both standard prefixes. All 48 CLI
tests passed on Windows. Native macOS task and Run/F5 checks remain pending.

The bundled profile defaults `workbench.secondarySideBar.defaultVisibility`
to `hidden`. Explicit preferences and saved workspace layouts are preserved.

Unix targets produce only tarballs for both installation methods. Windows retains its ZIP. An all-target build
uses `release/unix-release.mjs` and `release/install-unix.sh.template` to
generate one Bash installer. Supply `--download-base-url` for HTTPS delivery
or leave it out for adjacent local archives. The script verifies the selected
tarball before extracting it, preserves terminal input and cleans its
temporary directory on exit. The Unix bootstrap checks installed branding
before replacing an app. Native macOS and Linux validation remains pending.

Every Windows build, including an all-target build, writes
`release/dist/<Product>-install.ps1` beside its ZIP. The release builder
embeds the archive and its digest in `release/install-windows.ps1.template`.
The script reads branding from the verified package. Edition-specific
arguments and hosting are maintained outside Hatch.
Test with `-VerifyOnly` and `node --test cli/test/windows-installer.test.js`.
The bootstrap runs in a child process with the same process-scoped policy
as bootstrap.cmd. Full interactive setup via this entry point is pending.

Windows bootstrap checks private editor arguments before updating.
Setup retries failed installs once and backs up versioned, unregistered
extension folders under `vscode/extension-backup-*`. Missing or truncated
manifests trigger early recovery. A matching complete manifest requires
a failed install. Registry entries, directory links and other extensions
are preserved. Readiness uses the registry when present. The Windows batch
launcher avoids Node's shell argument deprecation. The VS Code CLI's
DEP0169 warning is filtered on extension install only.

2026-10-22 missing base extension: added `impleta.vcr` to the managed base
manifest after confirming the October 14 branded ZIP omitted it. Rebuilt all
three branded target ZIPs locally; no release was published. Existing installs
can run their branded command with `--install-extension impleta.vcr`, or update application files
and run setup. Packaged setup regression coverage checks inclusion and the
editor install invocation. Real Marketplace installation and editor activation
remain pending; no real-editor Run/F5 result is claimed.

2026-09-21 settings persistence: profile synchronization now merges bundled
defaults with existing user settings instead of copying over the entire file.
Theme, font, formatting, language-specific, and extension preferences survive
launch, setup, extension operations, and language configuration. Explicit
managed policy keys are reapplied; macOS's managed compiler path is still
selected for enabled C++ and removed when disabled only if it matches Hatch's
path. The dependency-free profile-settings helper accepts JSONC; invalid files
are preserved with an actionable error. Unchanged settings are not rewritten;
updates serialize as formatted JSON (comments are not retained on rewrite).
The release file list includes the new helper. Automated CLI regression checks
use disposable homes and a stub editor; real-editor theme restart validation
remains pending. No installed user profile was modified.
Validation: all 37 CLI tests pass, all three target release archives rebuild,
and `git diff --check` passes.

2026-09-21 remote extension flags: `--install-extension` now also accepts direct
HTTPS VSIX URLs, including equals syntax, repeated mixed-source flags, and flags
after `--`. `withDownloadedExtensions` in the extension installer resolves URL
operands before invoking VS Code and cleans every completed download in a
`finally` block, including after a later download or editor command fails.
Marketplace IDs and local paths (including Windows drive-letter paths) pass
through unchanged. No automatic `--force` is added. Existing HTTPS and HTML
response validation is reused. CLI tests use mocked fetch responses and a
native argument recorder, without installing extensions in a real user profile.
Validation: all 36 CLI tests and `git diff --check` pass. Native remote-install
editor smoke checks remain pending; no release was published.

2026-09-20 CLI argument support: `--reuse-window` (alias `-r`)
works before or after a positional folder. Native
`--install-extension` and `--uninstall-extension` flags accept VS Code operands
and repeated operations. The old `install-extension` command now reports
migration guidance; installs do not force updates. HTTPS URL support was added
on 2026-09-21 as described above.
Release-manifest URL downloads remain supported. `--` forwards remaining editor
arguments, including `--force`, `--wait`, `--goto`, and extension queries.
Extension operations synchronize settings without running setup, avoiding
unrelated extension installations. Positional folders retain validation and
default new-window behavior unless a window flag is provided. Private directory,
profile, and extension-enablement overrides, chat/agent/server subcommands, and
nested separators are rejected. Managed toolchain environment and Copilot
disable flags remain in every forwarded invocation.
Native Windows argument-recorder tests cover forwarding, spaced paths, window
selection, extension operations, failures, and rejected overrides. Real-editor
window and extension smoke checks remain pending; see the validation matrix.
Validation: `npm test` passes all 35 CLI tests (including release archive
coverage); `git diff --check` passes. No new release artifacts were published.

This is the resume point for Hatch Code version **0.5.0**, current as of
2026-08-18. At the start of this documentation refresh, `main` was clean at
`b05bee1` (`Record Windows language validation results`). There is no known
partially implemented code change. Read `AGENTS.md` before modifying the
repository.

## Product contract

Hatch Code is a student-facing launcher for an isolated Visual Studio Code
profile. It opens arbitrary user-owned folders and provides language support
once per user account. It does not own assignments, inject files into
workspaces, or contain the separate Hatch backend/course service.

The central safety boundary is simple: Hatch may manage its own user-level
state, but opening a folder must not mutate that folder. Keep that invariant
covered by tests.

## Repository map and control flow

| Path | Responsibility |
| --- | --- |
| `cli/bin/hatch-code.js` | CLI dispatch, branding-aware help/messages, settings sync, VS Code launch, language commands, readiness, VSIX install, doctor, and uninstall. |
| `cli/branding.json` | Default product, installed-command, and optional packaged-icon metadata; rewritten in branded releases. |
| `cli/lib/language-manager.js` | Catalog validation/cache, capability detection, verified toolchain installation, and launch environment. |
| `cli/lib/extension-installer.js` | Local/HTTPS VSIX handling, download validation, and temporary-file cleanup. |
| `cli/lib/uninstall.js` | Hatch-owned path removal, Windows PATH cleanup, desktop shortcut cleanup, and deferred Windows deletion. |
| `cli/test/hatch-code.test.js` | Automated CLI, isolation, lifecycle, extension, catalog, and toolchain coverage. |
| `vscode-profile/` | Managed settings, base extensions, catalog, schema, and catalog documentation. |
| `scripts/` | Windows, macOS, and Linux bootstrap paths. |
| `release/build-release.mjs` | Dependency-free OS-specific student archive builder. |
| `docs/language-run-debug-validation.md` | Manual editor Run/F5 matrix and recorded platform evidence. |
| `telemetry/` | Consent-gated client package only; no server code. |

Launch/setup flow:

1. The bootstrap reads packaged branding, retains an existing private runtime or
   reuses stable Node 18+ from PATH with working adjacent npm, falling back to
   a checksum-verified private Node 24 runtime,
   copies the packaged CLI/profile to `~/.hatch/app`, installs the CLI, ensures
   Git and VS Code exist, prompts for language support, and creates a desktop
   shortcut. A noninteractive install uses catalog defaults; `HATCH_LANGUAGES`
   supplies an unattended selection.
2. `hatch-code configure-languages` installs selected managed toolchains,
   writes the exact language set, synchronizes extensions once, and removes
   extensions no longer required. `hatch-code setup` copies managed settings
   and synchronizes base plus enabled-language extensions into the private
   profile.
3. A normal launch refreshes settings, builds an environment from enabled
   managed toolchains, and starts the installed VS Code executable with private
   user-data and extension directories.
4. Positional folder launch first verifies that the target is an existing
   directory, then launches it without writing into it.

## Persistent state and isolation

Default state is under `~/.hatch` and can be redirected with `HATCH_HOME`:

- application payload: `~/.hatch/app`
- private Node runtime: `~/.hatch/runtime`
- user data: `~/.hatch/vscode/user-data`
- extensions: `~/.hatch/vscode/extensions`
- enabled languages: `~/.hatch/config/languages.json`
- selected remote catalog: `~/.hatch/config/catalog.json`
- cached catalog: `~/.hatch/cache/languages.json`
- managed toolchains: `~/.hatch/toolchains`

Enabled-language state is a sorted array of language IDs. It never contains
course, workspace, or caller identifiers. `HATCH_CODE_BIN` overrides the VS
Code CLI for development/testing, and `HATCH_LANGUAGE_CATALOG_URL` overrides
the saved catalog URL.

VS Code uses the managed `settings.json`, which disables telemetry, automatic
updates, Copilot, and agent/chat features. The launcher additionally disables
the built-in Copilot extension IDs at process launch. Hatch reuses the installed
VS Code executable; it does not ship a private editor binary.

## Languages and readiness

2026-09-10 macOS C++: language selection and `add-lang cpp` reuse GNU
`g++-15` or install Homebrew `gcc@15`, bootstrapping Homebrew if absent.
Fixed application code in `cli/lib/macos-cpp.js` owns this policy, never
catalog commands. Homebrew manages package verification and its installation.
Quoted launchers under `HATCH_HOME/toolchains/cpp/macos-gcc15/bin` are exposed
only for enabled C++, and the private editor compilerPath selects that compiler.
Readiness requires GCC 15, not Apple's g++ alias. LLDB remains a prerequisite.
Removal preserves Homebrew GCC; uninstall removes the private launchers.
Native macOS installation and Run/F5 remain pending on this Windows host.
All 34 automated tests pass, all three release ZIPs rebuild, and
`git diff --check` passes.

JavaScript/TypeScript is enabled by default. Its Node requirement is checked
independently when selected; Hatch itself needs only Node 18+.
The current managed-toolchain coverage is:

| Pack | Managed coverage | Required editor/runtime capability |
| --- | --- | --- |
| JavaScript / TypeScript | Existing Node 24+ or managed Node 24.20.0 on all six primary OS/architecture pairs | Built-in JavaScript debugger; single-file TypeScript must be directly executable by Node. |
| Python | CPython 3.14.6+20260728 on all six primary OS/architecture pairs | `ms-python.python` and `ms-python.debugpy`. |
| C / C++ | GCC 16.1 / WinLibs r3 with GDB on Windows x64; Homebrew GCC 15 on macOS | `g++`, GDB or LLDB, and `ms-vscode.cpptools`; Linux/Windows ARM64 use existing tools. |
| Java | Temurin 26.0.2+10 on Windows x64, macOS x64/ARM64, and Linux x64/ARM64 | `java`, `javac`, `redhat.java`, and `vscjava.vscode-java-debug`; Windows ARM64 uses an existing JDK. |

Catalog artifacts are immutable HTTPS or test-only `file:` archives with pinned
SHA-256 hashes. Hatch validates the catalog, verifies the archive before
extraction, checks expected executables, and prepends only declared directories
to the Hatch launch environment. It never executes catalog-provided installer
commands.

`hatch-code language-status [language] --json` is the versioned integration
surface (`schemaVersion: 1`). Readiness includes runtime/run/debug command checks
and the required private extensions. Errors requested in JSON mode are also
machine-readable. `add-lang` and `remove-lang` are idempotent; removal processes
dependent extensions first, preserves shared extensions, and keeps managed
toolchains and workspace artifacts. Open Hatch windows must be restarted after
language changes.

`hatch-code configure-languages [selection]` is the installer-facing terminal
selection flow. With a TTY it prints a numbered menu and Enter accepts catalog
defaults (currently JavaScript/TypeScript). Explicit selections accept IDs,
numbers, `all`, or `none`. Without a TTY it uses defaults unless
`HATCH_LANGUAGES` is set. It performs one profile synchronization after
installing any selected managed toolchains.

`hatch-code --install-extension <id|path|https-url>` and
`--uninstall-extension <id>` use VS Code's extension handling in Hatch's private
directory. HTTPS operands are downloaded first. CLI and manifest URL downloads
reject HTML pages and remove temporary files after success or failure.

The base `vscode-profile/extensions.json` manifest accepts Marketplace IDs and
direct HTTPS VSIX URLs in `enabled`; URL entries are downloaded and installed
after Marketplace and language-pack extensions during setup. `disabled`
accepts Marketplace IDs only. The release builder's repeatable
`--extension-url` option appends URLs to the staged manifest without modifying
the repository copy.

## Command surface

```text
hatch-code
hatch-code <folder> [--reuse-window]
hatch-code [folder] -- <VS Code arguments>
hatch-code setup
hatch-code configure-languages [comma-separated-selection]
hatch-code --install-extension <extension-id-or-local-vsix-path-or-https-url>
hatch-code --uninstall-extension <extension-id>
hatch-code add-lang <language>
hatch-code remove-lang <language>
hatch-code list-langs
hatch-code language-status [language] --json
hatch-code catalog [url|--reset]
hatch-code doctor
hatch-code uninstall
hatch-code --uninstall
```

Legacy flag aliases for language add/remove/list and catalog selection remain
accepted by the dispatcher even though help favors the command forms.

In branded releases, every `hatch-code` spelling in the command surface is
replaced by the generated command name and CLI product messages use the
configured display name.

## Bootstrap, release, and uninstall

2026-09-10 macOS Homebrew bootstrap: when Git or VS Code is missing, reuse
Homebrew from PATH or its standard Apple Silicon/Intel prefix, otherwise run
the official Homebrew installer with its normal interactive prompts. Activate
its environment for the current setup process and stop on download, installer,
or post-install discovery failure. Hatch uninstall preserves Homebrew.
All 31 tests pass, including isolated success/reuse/failure checks; the macOS
ZIP rebuild and git diff --check pass. A separate Bash syntax invocation was
blocked by a Windows process-launch error; the Bash test harnesses passed.
Real macOS installation remains pending (see the validation matrix).

2026-09-08 macOS prerequisite fix: inspect standard system/user VS Code app
bundles before attempting a Homebrew install and export the bundled CLI as
HATCH_CODE_BIN for setup and the saved launcher. Skip Homebrew entirely when
both Git and VS Code exist. Isolated Bash regression checks cover an existing
app with no code/Homebrew on PATH and installing only missing Git. Real macOS
reinstallation against an existing system app remains pending.

2026-09-07 desktop PATH fix: the Unix launcher saves the VS Code executable
found by the installer as a default HATCH_CODE_BIN, preserving a caller's
explicit override. This supports nonstandard editor locations with Finder's
minimal PATH. The app harness exercises the generated launcher under a minimal
PATH with a spaced editor path, argument forwarding, and an explicit override.
Real Finder double-click confirmation remains pending.

2026-09-07 terminal command fix: Unix bootstrap now writes a branded wrapper
under `HATCH_HOME/bin` and registers that directory in zsh/Bash startup files
through `cli/lib/shell-path.js`. Registration is idempotent, quotes paths, honors
ZDOTDIR, and preserves the existing Bash login-file choice. Uninstall removes
the exact managed PATH line and owned bin directory. It does not expose private
Node globally. New terminal windows are required. All 27 tests pass, including
shell registration/removal; all target releases build. Real macOS terminal and
uninstall validation remains pending.

2026-09-07 macOS shortcut update: create a desktop `.app` for every install,
including releases without custom icons. Use the standard VS Code icon when
available, set the branded display name and LSUIElement, and migrate a legacy
`.command` only when its content exactly matches Hatch's generated shortcut.
The Bash harness verifies app generation, escaped names, and selective migration;
all 26 tests pass. All target ZIPs build. Finder launch and icon appearance still
require real macOS verification.

2026-09-07 packaging fix: macOS/Linux staged shell and JavaScript files use LF
even when built from a Windows CRLF checkout. Git attributes also request LF
for Unix scripts and JavaScript. Both Unix ZIPs explicitly mark the bootstrap
and CLI entry point executable. Archive tests check packaged scripts for CR.
Real macOS installation remains pending; this fixes the reported `pipefail`
invalid-option error, not signing/notarization or quarantine handling.

Windows uses winget for per-user Git and VS Code installations. macOS uses
Homebrew for Git and the VS Code cask. Linux supports apt, dnf, and pacman and
may require administrator permission for Git or VS Code.

The release builder accepts `--target`, `--name`, `--command`, `--icon`,
`--settings-source`, `--readme`, and repeatable `--extension-url` values. Omitting `--target` runs
all three target builds; each supplied extension URL is included in every
archive. `--icon` requires one target because the accepted formats are
OS-specific. The builder
rewrites the staged npm bin entry and branding metadata, renames the staged CLI
executable, and generates branded archive, installer, and desktop-launcher
names. Icons are target-native: Windows `.ico`, macOS `.icns`, and Linux
`.png`/`.svg`/`.xpm`. `--readme` creates a branded Markdown installation guide
beside the archives that covers all three operating systems; the guide is not
staged into an archive.

Defaults remain `Hatch Code` and `hatch-code`. The builder stages only the
target launcher/bootstrap, CLI runtime, and `vscode-profile/settings.json`,
`extensions.json`, and `languages.json`. It
excludes documentation, schemas, tests, telemetry source, Git metadata, and
other-platform bootstrap scripts. Output goes to the ignored `release/dist/`
directory. The bootstrap copies its payload into `~/.hatch/app`, so a successful
installation no longer depends on the extracted archive.

Uninstall first removes the global `@hatch/code` CLI, then removes Hatch-owned
shortcuts and files. Windows removes the installer-added runtime PATH entry and
uses deferred cleanup for in-use files. Git, VS Code, workspaces, and system
language runtimes are explicitly preserved.

## Validation status

VCR startup diagnostics use the optional SettingsSource.read logger and
15-second background timeout. Manual redirect handling rejects 3xx responses
except cache validation with 304. Verify desktop results in VCR Hatch Settings.

2026-12-18: The CLI and companion VCR use cli/lib/managed-extensions.js
for hatch.extensions. Both read private extensions.json inventory. CLI invokes
the isolated editor CLI and VCR uses workbench commands. Enable/disable use
extensions.allowed. Distribute both updated builds for desktop synchronization.

2026-12-16: The companion VCR checkout now calls the installed settings-source
and profile-settings modules on activation in Hatch's private profile. Desktop
refresh requires distribution of the updated VCR build.

2026-12-15: `--version` reads the installed CLI package version and exits
before profile synchronization or editor launch, including in branded builds.

2026-12-11 macOS/Linux desktop shortcuts: the macOS app bundle invokes the
saved VS Code command with the private profile arguments. The Linux desktop
entry invokes that command through its Exec field. Installers and language
setup save runtime paths to the private profile, including the macOS GCC 15
wrapper directory for integrated terminals. The terminal command still runs
the Hatch CLI. See the validation matrix for pending native checks.

2026-12-10 direct Windows shortcut: bootstrap now points the branded shortcut
at `Code.exe` with the private user-data and extension directories and the
Copilot disable flags. Installer setup writes managed toolchain paths to the
private VS Code settings. Setup and language changes refresh the paths. The
CLI launch still provides its inherited toolchain environment. Legacy
PowerShell and VBScript shortcuts are migrated on reinstall. See the Windows
direct-shortcut entry in the validation matrix for editor results.

2026-12-10 Windows shortcut: bootstrap now generates a PowerShell launcher and
removes the legacy VBScript after saving the replacement shortcut. The launcher
uses the selected Node runtime and the installed branded CLI, which refreshes
settings and prepares the editor's runtime PATH. The Windows regression test
exercises the generated launcher with a disposable branded install and stub
editor. See the validation matrix for the console-window probe.

2026-11-13 startup settings source: branded releases can set
`--settings-source`; the installed CLI can override, disable, or reset it.
Profile sync uses the source's top-level keys as managed settings, then
reapplies the bundled enforced keys and existing macOS compiler handling.
The user override and per-source last valid snapshots live under Hatch's
`config` directory. HTTPS refresh uses a two-second timeout and conditional
requests when the server provides an ETag.
All 40 CLI tests pass and all three branded release targets build.

2026-09-10 spaced-home audit: fixed Windows VS Code batch invocation, where
Node's shell argument joining split private profile/workspace paths at spaces.
A native Windows argument-recorder test now verifies complete arguments with
USERPROFILE pointing to a disposable spaced home and no HATCH_HOME override.
Fixed Linux installed and packaged installer Desktop Entry quoting to follow
the specification rather than shell-style escaping. The Bash shortcut harness
now uses a spaced home and executes both Mac and Linux generated launchers,
including the shared terminal wrapper. Native Mac/Linux desktop validation
remains pending; these Bash checks run on Windows. All 33 tests pass, all three
release ZIPs rebuild, and git diff --check passes.

2026-09-10 extension failure handling: setup catches individual Marketplace,
remote VSIX download/install, and configured extension removal errors, prints
the error and retry guidance, and continues. Language reconfiguration also
continues after deselected-extension removal errors so platform bootstraps can
finish creating shortcuts. Settings/catalog/toolchain failures remain fatal;
explicit install-extension commands still report failure through their exit code.
Regression coverage uses failing VS Code commands and unreachable local VSIX
URLs to verify remaining attempts, saved settings, and successful setup and
configure-languages completion. All 32 tests and git diff --check pass; all
three release ZIPs rebuild successfully. Native installer validation remains pending.

2026-09-08 Node separation: installer reuse now accepts stable Node 18+ with
working npm. The JavaScript/TypeScript pack independently requires Node 24+
through the declarative `minimumCommandVersions` field, with pinned Node
24.20.0 artifacts from the official Node checksum manifest for all six primary
targets. Version checks probe the editor PATH rather than assuming the Node
running Hatch satisfies a language requirement. Managed runtimes are exposed
only for enabled packs, and removal preserves downloads.

All 30 automated tests pass, including Windows/Unix installer version boundaries,
language version checks, no-selection download avoidance, repeat installation,
and enabled-only toolchain PATH handling. All three release ZIPs build and Bash
syntax validation passes. An isolated Windows x64 check using real Node 18.20.8
ran `configure-languages none` without creating toolchains, then downloaded and
verified Node 24.20.0 through `add-lang javascript`; repeated add reused it and
remove preserved it. VS Code was stubbed for this lifecycle check. Native editor
Run/F5 and macOS/Linux runtime validation still need to be performed.

2026-09-06: CLI folder launches now pass `--new-window`, and managed settings set
`window.openFoldersInNewWindow` to `off` for editor Open Folder actions.
Regression coverage checks isolated launch arguments and setting refresh on an
existing profile. Existing installations need the updated application payload
and a Hatch relaunch. All 25 CLI tests pass and `git diff --check` passes.
Real-editor window behavior confirmation remains pending.

2026-09-05: Setup no longer forces Marketplace extension updates on reinstall,
avoiding unnecessary replacement of extensions that may be in use. Extension
installation failures include close-and-retry guidance. Explicit VSIX installs
retain force behavior. Regression coverage checks repeated setup arguments;
real Windows locked-C++-extension reinstall validation remains pending. The
Node deprecation warnings from VS Code and shell-based launch remain separate
outstanding issues.

2026-09-05: Managed settings now set `extensions.ignoreRecommendations` to
silence optional extension-pack recommendations when opening source files.
The C++ pack still installs `ms-vscode.cpptools`. Existing installations need
the updated application payload and a Hatch relaunch to receive this setting.
Visual confirmation of notification suppression remains pending.

2026-09-05: Bootstraps now reuse Node 24.x with adjacent working npm before
downloading. Desktop launchers retain the selected runtime directory. Windows
now installs the CLI beneath `HATCH_HOME/npm`, matching Unix; uninstall handles
that private npm prefix independently of Node ownership and removes its Windows
PATH entry. Existing system Node installations are preserved. Automated Windows
selection tests cover reuse, older/newer majors, prereleases, and failing npm.
All 24 CLI tests pass; Bash syntax validation passes. Real-editor validation of
the reused-runtime path remains pending on all platforms.

Run from the repository root:

```powershell
npm test
npm run release:build -- --target windows
npm run release:build -- --target macos
npm run release:build -- --target linux
git diff --check
```

The automated suite covers branding metadata, renamed commands, packaged icons,
no-target three-archive builds, staged HTTPS extension URLs and de-duplication,
mixed Marketplace-ID/URL manifest validation, the three-platform generated installation guide,
branded shortcut removal, Windows command resolution and update detection,
PATH/shortcut/uninstall isolation, arbitrary non-mutating folder opening,
versioned readiness, shared and dependent extensions, local and remote VSIX
installation, HTML rejection, remote catalog/toolchain verification, and
catalog state. On 2026-09-01, `npm test` passed all 23 CLI tests (the telemetry
package currently has no tests), and default Windows, macOS, and Linux release
targets plus a branded icon-bearing archive built successfully. Real installer
validation for branded shortcuts remains platform-dependent; the prior default
Windows installer result is unchanged.

The packaged Windows x64 bootstrap and the JavaScript, TypeScript, Python, C++,
and Java Run/F5 matrix passed on 2026-08-18. The detailed environment, evidence,
first-use prompts, fixed regressions, and cleanup record are in
`docs/language-run-debug-validation.md`.

Known validation gaps and expected behavior:

- Real-platform installer and editor validation is still required on macOS and
  Linux. Add ARM64/Intel variants when changing artifact/platform detection.
- The Windows real-editor pass used a workspace without spaces; automated tests
  cover positional folder opening with a path containing spaces.
- First Run/F5 can prompt for a debugger. C++ first use can create
  `.vscode/tasks.json` as an explicit student/editor action; Hatch itself does
  not create it during folder opening.
- Java language activation can take roughly a minute in a clean workspace and
  briefly logs language-server mode-switch errors before becoming ready.
- Earlier validation observed broader C++ or Java extension-pack recommendations;
  the individual extensions installed by Hatch were sufficient. Managed settings
  now silence recommendation notifications; visual confirmation remains pending.

## Resume checklist

1. Run `git status -sb` and inspect recent commits; do not overwrite unrelated
   user changes.
2. Run `npm test` to establish the local baseline.
3. Read the relevant implementation, its tests, and the catalog/schema before
   changing behavior.
4. Preserve the isolation and non-mutation invariants in `AGENTS.md`.
5. Build all three release targets for packaging changes.
6. Run the applicable real-editor matrix for language/runtime/editor changes.
7. Update `README.md`, this handoff, and the validation record when behavior or
   evidence changes.
