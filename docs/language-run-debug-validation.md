2026-10-14 C++ print/println policy: GCC 13/14 rejection and GCC 15/16 numeric version detection have automated coverage. Real Windows/macOS/Linux compile, Run, Ctrl+F5 and F5 checks with <print>, std::print and std::println remain PENDING. Use the course task flags (-std=c++23; Windows additionally -lstdc++exp). Linux must provide g++-15 and GDB. The supplied macOS folder task selects clang++ and needs g++-15 before it exercises Hatch's compiler. No new real-editor pass is claimed. Automated validation: all 38 CLI tests pass; git diff --check passes.

# Language run and debug validation

Mac Homebrew selection — simulated on Windows with stubbed native tools.
Native checks pending on Intel, Apple Silicon and Rosetta. Test an Intel
brew first on PATH on Apple Silicon, both with and without /opt/homebrew.
Confirm native installation or reuse, then check g++-15 -dumpmachine and
Run, Ctrl+F5 and F5. On Intel confirm existing /usr/local reuse and the
missing-prerequisite message without brew. Check a stale Intel GCC wrapper
is replaced when reconfiguring C++ on Apple Silicon.

Native uninstall check pending on each platform. Confirm the edition's
timestamped logs disappear from the Desktop and home folder while logs
for other editions remain.

Installer logging — native interactive checks pending. On each OS confirm
the language selection prompt appears before typing, then check that a
failed setup prints the log path and the Desktop log includes the error.
Check that clean and cancelled runs discard their own logs, and that
unresolved extension failures retain a log while shortcut creation finishes.
Watch the Desktop during setup. No log icon should appear until an error
requires retaining the log. Check the home folder fallback if the Desktop
is unavailable.
Check that the log name starts with the edition's archive prefix followed by
`-Install-`, including for failures before extraction.
On Windows also check the extension retry prompt. A Windows PowerShell
fixture verified inline prompt output and a single heading across two
extension messages. Confirm same-line typing in an interactive terminal.

macOS GCC 15 installation recovery — simulated on Windows. Tests cover
reuse from a custom formula prefix and simultaneous shallow tap and write
permission errors. Native Intel and Apple Silicon checks are pending. In a
disposable environment, verify the failed install reports both issues, retry
after Homebrew repair, then verify compiler selection, Run, Ctrl+F5 and F5.

Secondary sidebar default verified in the rebuilt Windows ZIP and both Unix
tarballs. Profile tests cover the hidden default and an explicit visibility
override. First-open layout has not been checked in a live editor.

Unix one-command installer — Git Bash on Windows verified both generated
tarballs with local curl fixtures and simulated Darwin/Linux on x86-64 and
ARM64. A stub bootstrap verified terminal input, cancellation, failure
propagation and cleanup. Native macOS permission prompts, Gatekeeper, first
launch, upgrade and Run/F5 remain untested, as do native Linux installs.

The generic release builder produced all three archives for the default
and a branded edition. Both standalone scripts passed Windows PowerShell
`-VerifyOnly`. Tests compare the embedded ZIP and digest with the build
output and exercise cross-edition refusal with a disposable home.

Branded Windows one-line preview — live package download, SHA-256,
extraction and branding checks passed in Windows PowerShell. The bootstrap
handoff passed with a stub. Interactive installation, upgrade and editor
Run/F5 through this entry point remain pending.

Windows x64 recovery passed with the packaged CLI, a disposable profile
and the actual VS Code Marketplace. With an unregistered C++ directory
locked by a test process, the initial test reproduced EBUSY and recovered
after lock release. The final preflight test backed up the incomplete
directory before invoking VS Code. The registry confirmed Prettier 12.4.0,
VCR 0.0.13 and C/C++ 1.35.6. The running-editor prompt used simulated
process listings. No change to editor Run/F5 status.

Startup diagnostics: verify the VCR Hatch Settings output on a desktop
restart with a configured HTTPS source. Live editor confirmation is pending.

2026-12-18: Disposable profile checks exercised hatch.extensions through CLI
and VCR with simulated extension operations. On each OS, verify Marketplace
installation, reload, disable/enable, uninstall and Run/F5 in a disposable
profile. Native checks remain pending.

2026-12-16: Desktop settings refresh with the updated VCR extension needs
manual verification on Windows, macOS, and Linux.

2026-12-15: The packaged CLI test checks that `--version` prints the branded
package version without creating a Hatch home.

2026-12-11 macOS/Linux direct desktop launch: automated tests check arguments
and runtime settings for both platforms. Native Finder and Linux desktop
launch plus clean-folder Run/Ctrl+F5 and F5 remain pending for JavaScript,
TypeScript, Python, C/C++, and Java. On macOS verify GCC 15 and LLDB; on Linux
verify the installed GCC 15 and GDB.

2026-12-10 direct Windows shortcut: the Windows regression test checks the
generated `.lnk` target and arguments, startup settings applied during setup,
the profile paths for all four language packs, and cleanup on language removal.
The verification profile uses terminal environment settings and the editor
extensions' own runtime or compiler settings. The clean-folder editor
Run/Ctrl+F5 and F5 checks remain pending manual validation for JavaScript,
TypeScript, Python, C/C++, and Java.

2026-12-10 Windows PowerShell shortcut: the disposable branded launcher
test confirmed that startup rereads the settings source, reapplies enforced
settings, and passes the enabled JavaScript runtime directory first on the
stub editor's PATH. A Windows window-event probe saw a console show event
when launching PowerShell with the shortcut's minimized show mode and
`-WindowStyle Hidden`. A brief console flash is possible. Explorer
double-click and real-editor Run/F5 remain unverified for this change.

2026-11-13 startup settings source: all 40 CLI tests pass, including local
updates, conditional HTTPS requests, fallback, and packaged settings source
handling with a stub editor. Windows, macOS, and Linux branded archives build.
Real-editor settings refresh and Run/F5 were not exercised for this change.

2026-10-22 base extension: `impleta.vcr` is now included in the base manifest
and rebuilt local Windows/macOS/Linux branded archives. Automated packaged
setup checks verify the install request using a stub editor. Real Marketplace
installation, extension activation, and applicable Run/F5 checks remain
PENDING on all platforms. No installed user profile was modified.

2026-09-21 settings persistence: isolated CLI regression coverage verifies
GitHub Dark selection, font and formatting preferences, extension settings,
JSONC input, and managed restrictions across repeated launches, setup,
extension installation, and language configuration. Invalid files remain
unchanged. Real-editor theme smoke check remains PENDING: in a disposable
HATCH_HOME install GitHub Theme, select a theme, close all Hatch windows,
relaunch, and confirm the selection survives. No language/runtime/extension
versions changed; no new Run/F5 result is claimed.
Automated result: all 37 CLI tests pass, all three release archives rebuild,
and `git diff --check` passes.

2026-09-21 remote CLI extension installation: isolated Windows CLI tests use
mocked HTTPS responses and a native argument recorder to verify mixed URL,
Marketplace, and local operands; equals syntax and passthrough; private
extension paths; explicit force behavior; and temporary cleanup on success,
editor failure, and subsequent download failure. HTML, HTTP, 404, and network
failure cases are covered. Real VS Code installation from a remote URL remains
PENDING on Windows/macOS/Linux. No language pack or runtime version changed.
Automated result: all 36 CLI tests and `git diff --check` pass.

2026-09-20 CLI argument forwarding: native Windows argument-recorder checks
cover `--reuse-window`, its `-r` alias, native extension install/uninstall flags,
`--` forwarding, spaced paths, unchanged workspace contents, and profile
override rejection. Existing mocked extension failure checks verify a failing
native install returns a nonzero status. Real VS Code smoke checks remain
PENDING on Windows/macOS/Linux: reuse an existing Hatch window; install/list/
uninstall a disposable extension in an isolated HATCH_HOME; verify `--goto`
and `--wait`. No language-pack/runtime/editor-extension versions changed and
no new real-editor Run/F5 result is claimed.
Automated result: all 35 CLI tests and `git diff --check` pass.

2026-09-10 macOS GCC 15: isolated tests cover the fixed `brew install gcc@15`
command, prefix discovery, quoted compiler launchers, reuse, enabled-only PATH,
and installation failure handling. Native macOS checks remain PENDING on this
Windows host: on Intel and Apple Silicon, select C++ with and without Homebrew
and GCC 15 already installed; confirm Hatch's g++ reports 15.x, compile/run a
C++23 program, and use LLDB F5 to stop at a breakpoint. Repeat add, remove/re-add,
launch from Finder, and uninstall; verify Homebrew GCC and workspaces survive.
Automated result: all 34 tests pass, all three release ZIPs rebuild, and
`git diff --check` passes. No native macOS result is claimed.

2026-09-10 spaced homes: native Windows CLI tests use a disposable spaced
USERPROFILE and record exact editor arguments for setup and folder launch.
Mac app and Linux shortcut/terminal launchers execute in an isolated Bash
harness with a spaced HOME. Linux desktop entry quoting was corrected for both
installation and launch. Pending on real macOS/Linux: install from a spaced
download directory into a spaced home, double-click installer and desktop
shortcut, run the terminal command, and uninstall. Windows full bootstrap and
desktop shortcut validation under a spaced user profile also remains pending.

2026-09-10 extension warnings: isolated CLI regression checks verify setup and
language configuration complete despite extension command/download failures.
Pending native installer check: cause one extension installation to fail,
confirm its error is visible and remaining extensions are attempted, and verify
setup creates the desktop shortcut and Hatch launches. Retry with `hatch-code
setup` after resolving the failure. No new editor Run/F5 validation is claimed.

2026-09-10 Homebrew bootstrap: all 31 automated tests pass, including isolated
Bash checks for installing missing Homebrew, continuing with missing Git,
reusing Homebrew, and stopping on download/install/discovery failure. The macOS
ZIP rebuild passes. No real Homebrew installation was attempted on this Windows
host. Pending on disposable macOS accounts: fresh installation with Homebrew
absent, reuse outside PATH at Intel/Apple Silicon standard prefixes, cancellation
or administrator-authentication failure, and successful Hatch setup/desktop
launch afterward. Confirm Hatch uninstall leaves Homebrew intact.

2026-09-08 Node separation validation: Windows x64 Hatch CLI ran on Node 18.20.8
in `.hatch/validation/node-separation/home`. `configure-languages none` created
no toolchains. `add-lang javascript` downloaded checksum-verified Node 24.20.0,
reported runtime/run/debug command readiness, and a second add made no download.
Removal preserved the installed runtime. Its Node executable also ran a typed
TypeScript fixture successfully (`TS_OK`). VS Code was stubbed in this check;
it does not establish actual editor Run/F5 or extension readiness. Full editor
checks with separate Hatch/student runtimes remain pending on every platform.

2026-09-08 existing macOS editor: user reported Homebrew refusing installation
because `/Applications/Visual Studio Code.app` already exists. Bootstrap now
checks bundled CLI paths before installing. Pending real check: rerun with an
existing app and no `code` on PATH, confirm setup reuses it, then verify desktop
launch. Automated Bash coverage uses an isolated user Applications fixture.

2026-09-07 desktop launch diagnosis: user reports the generated executable fails
with `Could not run 'code'` under minimal PATH, while `open` from Terminal works.
The Unix launcher now records the installer-resolved editor location. Pending:
reinstall and double-click in Finder with VS Code outside standard Applications
paths; confirm the isolated profile opens without Terminal.

2026-09-07 Unix PATH update: isolated tests cover idempotent shell registration,
quoted paths, existing Bash login configuration, and selective removal. Pending
real macOS/Linux check: install with disposable Hatch state and a disposable
user account, open a new zsh/Bash terminal, run the branded command, confirm
private Node does not appear on the parent shell PATH, then uninstall and
verify shell configuration cleanup. All 27 automated tests pass.

2026-09-07 macOS desktop app: app bundle generation without a custom icon and
legacy shortcut migration pass an isolated Bash harness on Windows. All 26 tests
pass. Pending on macOS: reinstall with and without an `.icns`, confirm branded
Finder name/icon, launch with no Terminal window into the isolated profile,
confirm legacy shortcut migration and uninstall. No real macOS UI pass claimed.

2026-09-07 packaging update: normalize macOS/Linux shell and JavaScript payloads
to LF and explicitly preserve executable modes for their bootstrap and CLI.
Automated archive checks cover LF output from this Windows checkout. Real macOS
bootstrap retry and Linux installer validation remain pending; no new Run/F5
result is claimed.

2026-09-06 window behavior update: CLI folder launches use `--new-window` and
the managed profile sets `window.openFoldersInNewWindow` to `off`. Automated
coverage checks launch arguments and profile refresh. Manual UI check pending:
open a second folder through the CLI and confirm a new Hatch window opens;
use File > Open Folder and confirm the current Hatch window is reused.

2026-09-05 reinstall update: Marketplace setup no longer uses `--force`.
Automated coverage checks repeated setup without forced replacement. Pending
Windows manual check: rerun the packaged installer with C++ already installed,
confirm setup succeeds, then verify C++ Run/F5. No new real-editor result is
claimed for this change.

2026-09-05 profile update: `extensions.ignoreRecommendations` now silences
extension recommendation notifications. UI validation remains pending: with the
updated profile, open a fresh `.cpp` file and confirm no C/C++ Extension Pack
recommendation appears. Language extensions and toolchains are unchanged.

2026-09-05 installer update: existing Node 24.x with working adjacent npm is
reused before a private download. Windows selection regression tests and Bash
syntax validation pass. Run/F5 and full installer checks using a reused runtime
remain pending on Windows, macOS, and Linux; the earlier private-runtime results
below do not validate this new installation path.

Use this matrix before releasing a change to a language pack, runtime,
compiler, debugger, or editor extension. Automated CLI tests validate catalog,
installation, readiness, and state behavior; these checks cover VS Code UI and
debug-adapter behavior that requires a real editor on each operating system.

## Test environments

Run the matrix with a clean disposable `HATCH_HOME` on Windows x64, macOS
Apple Silicon, and Linux x64. Add Windows ARM64, macOS Intel, and Linux ARM64
when changing artifacts or platform detection for those targets. Record the
Hatch commit, release archive, OS, architecture, VS Code version, and extension
versions.

For every language, test both a path with spaces and a fresh folder with no
`.vscode` directory. Confirm that launching a folder positionally does not
create or modify workspace files before the student invokes a VS Code action.

## Capability matrix

| Language | Fixture | Editor Run / Ctrl+F5 | F5 and breakpoint | Expected prerequisite |
| --- | --- | --- | --- | --- |
| JavaScript | Single `hello.js` reading stdin | Runs active file with bundled Node | Stops on a source breakpoint | `node`; built-in VS Code JavaScript debugger |
| TypeScript | Single `.ts` using erasable TypeScript syntax | Runs when bundled Node supports the syntax | Stops on a source breakpoint | `node`; complex TypeScript projects require their own build task |
| Python | Single `hello.py` reading stdin | Runs active file in the integrated terminal | Stops on a source breakpoint | Python runtime; Python and Python Debugger extensions |
| C++ | Single `hello.cpp` reading stdin | Compiles with debug symbols and runs | Compiles, launches GDB/LLDB, and stops on a breakpoint | `g++`; `gdb` or `lldb`; C/C++ extension |
| Java | Single class with `public static void main` | Compiles and runs the active main class | Stops on a source breakpoint | JDK; Red Hat Java and Debugger for Java extensions |

## Common checks

For each row:

1. Enable the pack with `hatch-code add-lang <id>` and fully restart Hatch Code.
2. Confirm `hatch-code language-status <id> --json` reports `enabled`,
   `runtimeReady`, `runReady`, and `debugReady` as true, with no missing
   commands or extensions.
3. Use the editor Run action, Ctrl+F5, and F5 from the active source file.
4. Verify stdin, stdout, stderr, nonzero exits, compiler or syntax errors, and a
   breakpoint inside user code.
5. Switch directly to a different supported language in the same window and
   repeat Run and F5; confirm VS Code does not reuse an incompatible debugger.
6. Add an instructor-style `.vscode/tasks.json` and `.vscode/launch.json` and
   confirm those explicit workspace configurations take precedence.
7. Disable the pack, restart Hatch Code, and confirm its exclusive extensions
   are unavailable while source files, `.vscode` files, build output, and the
   downloaded toolchain remain untouched.

If an official extension cannot reliably select the active language or managed
toolchain, record the exact prompt or failure and implement the separately
scoped Hatch active-file dispatch extension. Do not add arbitrary executable
templates to the language catalog as a workaround.

## Test record

```text
Hatch commit/archive:
Tester and date:
OS and architecture:
VS Code version:
Extension versions:

JavaScript: PASS / FAIL
TypeScript: PASS / FAIL
Python:     PASS / FAIL
C++:        PASS / FAIL
Java:       PASS / FAIL

Language switching:             PASS / FAIL
Explicit workspace config:      PASS / FAIL
Removal preserves workspace:    PASS / FAIL
Failures, prompts, or deviations:
```

## Windows x64 record: 2026-08-18

This run exercised the packaged payload from
`release/dist/Hatch-Code-Windows.zip` at Hatch commit
`1e981b733c7a663aff41ab484fc4f154992824c9`. Editor checks used an extracted
archive and disposable `HATCH_HOME`. The final bootstrap check ran the packaged
`bootstrap.ps1` entry point with a second clean home; its user PATH, global npm
package, and Desktop shortcut changes were captured and restored after the
test.

- OS: Microsoft Windows 10.0.26200.9168, x64
- VS Code: 1.133.0, commit `a5b500951314efd502d07465bd138dfbd714a960`
- Node used by the packaged CLI and fixtures: 24.19.0
- Extensions: Prettier 12.4.0, Python 2026.4.0, Python Debugger 2026.6.0,
  Pylance 2026.3.1, Python Environments 1.36.0, C/C++ 1.33.8, Language
  Support for Java 1.55.0, Debugger for Java 0.59.0

| Check | Result | Evidence and deviations |
| --- | --- | --- |
| Packaged setup and language provisioning | PASS | `setup`, `add-lang python`, `add-lang cpp`, and `add-lang java` completed against the extracted package and disposable home. |
| Full Windows bootstrap | PASS | The rebuilt archive downloaded and checksum-verified Node 24.19.0, installed the packaged application and global launcher, provisioned the isolated profile, and created the Desktop shortcut. The test then restored the original user PATH and shortcut byte-for-byte and removed the temporary global npm package. |
| JavaScript Run / F5 | PASS | Ctrl+F5 printed `JS_OK:run-debug`; F5 stopped in `hello.js` inside `message`. The first action required selecting the suggested Node.js debugger. |
| TypeScript Run / F5 | PASS | Bundled Node ran the erasable-syntax fixture and F5 stopped in `hello.ts` with the expected local value. Node emitted `MODULE_TYPELESS_PACKAGE_JSON` because the single-file fixture had no package metadata. The first action required selecting the suggested Node.js debugger. |
| Python Run / F5 | PASS | The active file ran with Python 3.14 and F5 stopped in `hello.py` with `value = "run-debug"`. VS Code invoked debugpy from the installed Python Debugger extension; debugpy did not need to be installed into the system Python. The first action required selecting Python Debugger. |
| C++ Run / F5 | PASS | The active file compiled with `-std=c++23 -g`, ran, and stopped in `message`. First use required selecting C++ (GDB/LLDB), then the `g++.exe` configuration, and created a workspace `.vscode/tasks.json`. |
| Managed WinLibs fallback | PASS | With the system compiler removed from PATH, Hatch downloaded `16.1.0-winlibs-r3`; status reported managed/run/debug readiness. Its own GCC 16.1.0 and GDB 17.2 compiled and ran the fixture, stopped at `hello.cpp:5`, and returned a valid `message`/`main` backtrace. |
| Java Run / F5, clean Java workspace | PASS | Initial Java activation took about 55 seconds. The editor `Run Java` action launched the class, and F5 stopped at `Hello.java:3` with `value = "run-debug"`. |
| Active-language switching | PASS with delay | JavaScript to Python to TypeScript to C++ selected or suggested a compatible debugger for the active file. Java initially logged linked-resource/working-copy errors while changing language-server modes, then reached `Java: Ready`; Run and F5 subsequently worked in the same mixed workspace. No Hatch configuration fault was found. |
| Java debugger extension | PASS | `vscjava.vscode-java-debug` activated on the Java file and supplied the successful Run and breakpoint sessions. |
| Explicit workspace configuration | PASS | A workspace `launch.json` caused F5 to select `Instructor explicit JavaScript (workspace)` and stop on entry. Ctrl+Shift+B ran the default `Instructor C++ Build` task and produced its configured executable. |
| Errors, stderr, and nonzero exits | PASS | JavaScript, TypeScript, Python, C++, and Java fixtures wrote their expected stderr markers and exited 7. JavaScript/TypeScript/Python syntax checks and C++/Java compilation failures exited 1 with source diagnostics. |
| Language removal and restart | PASS | Removing all packs left enabled state empty and only Prettier installed. SHA-256 hashes for source files, both `.vscode` files, and managed GDB were unchanged. After restarting the editor, Java Run/Debug integration was absent. |

Additional observations:

- The first pass found that an absolute `HATCH_CODE_BIN` containing spaces was
  split at `C:\Users\deepsprof\AppData\Local\Programs\Microsoft`. Commit
  `f7b1907` fixed and regression-tested absolute command paths.
- The first full bootstrap exposed a related bare `code.cmd` PATH-resolution
  problem and showed that `bootstrap.ps1` did not propagate a failed `setup`.
  Commit `1e981b7` resolves a Windows command script before launching it and
  makes bootstrap fail on a nonzero setup exit. The rebuilt archive passed.
- The first removal pass found that uninstalling `ms-python.python` also
  removed `ms-python.debugpy`, causing its subsequent uninstall to abort.
  Commit `5a558f2` removes a pack's dependent extensions first; the repeated
  all-language removal passed.
- VS Code recommended the C/C++ Extension Pack and Extension Pack for Java even
  though the individual extensions required by Hatch were installed and
  functional.
- The parent-repository prompt appeared because the disposable workspaces were
  under the Hatch checkout; it did not affect Run or Debug.
- Fixture stdin behavior was also verified from the packaged environment for
  JavaScript, TypeScript, Python, C++, and Java. Automated folder-opening tests
  cover a workspace path containing spaces; a real-editor pass from a path
  containing spaces was not repeated in this run.

## Packaging-only record: 2026-09-01

The branding and installer language-selection changes do not alter a language
pack, runtime, compiler, debugger, or editor extension, so the real-editor
language matrix above was not repeated. Automated tests built and extracted an
icon-bearing `Campus Code Test` Linux archive, verified its renamed
`campus-code` executable, branding metadata, installer name, icon payload,
three-platform generated installation guide, and CLI help, and passed branded
shortcut cleanup coverage. Automated coverage also verifies the default
JavaScript/TypeScript selection, numbered and named parsing, exact-set
synchronization, and deselected-extension cleanup. Default Windows, macOS, and
Linux archives also built successfully, including the no-target all-platform
build path. Real desktop shortcut/icon validation
for branded Windows, macOS, and Linux installers remains to be performed on
those platforms.

The subsequent extension-manifest release change was also packaging-only and
did not require repeating the real-editor language matrix. Automated coverage
verified that `extensions.json` accepts Marketplace IDs together with HTTPS
VSIX URLs, rejects insecure or disabled-list URLs, and that repeated
`--extension-url` arguments are de-duplicated in the staged archive manifest.
The source manifest remains unchanged. The no-target build path produced all
three OS archives with both requested URLs present in each staged manifest.
## macOS GCC task lookup from Finder

Automated checks on Windows passed for both Homebrew prefixes and a generated
desktop launcher with a minimal PATH, including C++ removal. Native Intel and
Apple Silicon checks are **pending**. On each Mac, quit the isolated editor,
install the updated package with all languages, launch from Finder, and run
an existing process task using `g++-15 -std=c++23 -g` without editing the
workspace. Verify compilation, Run, Ctrl+F5 and F5 at a breakpoint. Repeat
from the CLI after quitting the editor and record the compiler version.

## macOS uninstall with an active editor

Native check pending. Use a disposable installation and a separate Terminal.
Try uninstall while the private editor is open. Verify that the command
remains installed and the profile is intact. Quit with Command+Q and retry.
Confirm removal of the private profile, shortcut and command, preserving
unrelated files, workspaces and the system VS Code installation.
