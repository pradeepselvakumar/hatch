# One-command installation for Hatch Code and branded editions

Windows builds produce a standalone installer alongside the ZIP. Use
the generic release options to supply branding. For example, run this
from the Hatch repository root.

```powershell
npm run release:build -- --target windows --name "Campus Code" --command campus-code
.\release\dist\Campus-Code-install.ps1 -VerifyOnly
```

The Windows script contains the entire ZIP and reads branding from it after
verification. The maintainer chooses the hosting URL outside Hatch. Build
both Unix tarballs and the shared script by omitting `--target` and adding
`--download-base-url https://install.example.org/campus-code`. The script
uses local sibling archives when no base URL is supplied. The URLs below
are placeholders. Keep the manual archive
download and double-click instructions available throughout rollout.

## Student experience

Students choose their school's link and paste one command into a terminal.
The school supplies the brand through the URL. Students need no repository
checkout, preinstalled Node, or brand flags.

For Hatch Code on macOS or Linux, use a Bash or zsh terminal.

```sh
script="$(curl -fsSL --proto '=https' --proto-redir '=https' https://install.example.org/hatch-code/install.sh)" && /bin/bash -c "$script"
```

For Campus Code on the same systems, only the URL changes.

```sh
script="$(curl -fsSL --proto '=https' --proto-redir '=https' https://install.example.org/campus-code/install.sh)" && /bin/bash -c "$script"
```

For Campus Code on Windows, use PowerShell. Generate the equivalent
`hatch-code` URL for Hatch.

```powershell
& ([scriptblock]::Create((Invoke-RestMethod -Uri 'https://install.example.org/campus-code/install.ps1' -ErrorAction Stop)))
```

Serve scripts as plain text over HTTPS without redirects at the entry URL.
Fetch the entire script successfully before execution and leave stdin
available for prompts. Offer a download-and-inspect option alongside the
command. Run as the signed-in user. Show product, command, release, target,
destination and possible changes before asking to proceed. Explain Git,
VS Code, possible Homebrew or system package prompts, PATH changes, desktop
shortcut and extension installation. Keep language selection interactive.
On success tell students to open a new terminal and run the branded
`--version` and `doctor` commands. Exit without claiming success on failure.

## Release design

| Platform | Command-line download | Manual download |
| --- | --- | --- |
| macOS | `.tar.gz` | `.tar.gz` |
| Linux | `.tar.gz` | `.tar.gz` |
| Windows | `.ps1` with embedded ZIP | `.zip` |

1. Build each edition with the existing `release/build-release.mjs` options
   for name, command, settings source, extensions and target-specific icon.
   Group outputs by command and unique release ID, including a build number
   so a branding-only rebuild can have a new ID. Build
   one tarball per Unix platform for both installation methods, preserving
   relative paths, LF endings and executable modes. Keep the new download
   scripts outside the archives.
2. Add a release step that checks each archive's target, CLI version and
   packaged `cli/branding.json` against the expected edition. Reject missing,
   mixed or duplicate target/format pairs. Compute SHA-256 separately for
   each finished archive. Generate Bash scripts from a shared template
   with fixed per-target HTTPS asset URLs and hashes. Validate identifiers and escape data for each
   shell. Never interpolate an arbitrary brand argument into executable code.
3. Publish immutable, anonymously downloadable archives and versioned scripts
   as GitHub Release assets. Use a protected static site such as GitHub
   Pages for stable per-brand script paths. Verify public downloads and
   hashes before promoting both scripts together in one site deployment.
   Keep old assets so cached scripts still work. Roll back by republishing
   the previous scripts for that brand. This affects future installs only.
4. Treat control of the script host as permission to execute code on
   student machines. Restrict publishing to reviewed releases. Embedded
   hashes detect wrong or corrupted archives. A compromised script host could
   replace both code and hashes. Confirm hosting ownership, public access
   and institutional signing requirements before publishing.

## Installer behavior

- Detect Darwin or Linux with `uname`, or Windows in PowerShell. Gate on
  tested OS and architecture combinations. Check for curl, gzip-capable tar and
  shasum or sha256sum on Unix, and Get-FileHash and Expand-Archive on
  Windows. Give actionable errors for missing tools and unsupported hosts.
- Resolve the same `HATCH_HOME` as the bootstrap, defaulting to `~/.hatch`.
  Before changing anything, inspect `app/cli/branding.json`. Allow a fresh
  home or a matching command. Stop on a different command or an existing
  installation with ambiguous metadata. Preserve it and explain the
  conflict. Use the same guard in packaged installers for consistent
  behavior. Defer side-by-side installs until launchers, PATH entries and
  uninstall ownership can be isolated per edition.
- Download into a unique private temporary directory outside the caller's
  project. Require HTTPS throughout, check HTTP errors and compare SHA-256
  before extraction. Extract the verified Unix tarball with
  `tar -xzf "$archive" -C "$destination"` or the Windows ZIP with
  `Expand-Archive`. Validate expected archive paths at build time and
  check the extracted bootstrap and branding files exist before launch.
  Clean up only this run's temporary directory on success, error or cancel.
- Run `/bin/bash scripts/bootstrap.sh` or invoke `scripts/bootstrap.ps1`
  in a child PowerShell process from the extracted root. Skip the Windows
  double-click wrapper's pause. Preserve terminal input, platform policy
  and failure status. Keep prerequisite installation, runtime verification,
  settings, language selection and shortcuts in the existing bootstraps.
- A failed download or verification must leave an existing install intact.
  Once bootstrap starts, it can replace app files and install prerequisites.
  Report the failing stage and safe retry instructions. Do not promise
  transactional rollback or automatically uninstall on failure.

## Delivery and acceptance

1. **Prototype on macOS.** Generate a local Bash installer for each edition
   and test against the macOS tarballs with stubbed prerequisites. Confirm
   Bash 3.2 compatibility, interactive input and correct brand selection.
2. **Complete platform support.** Add Linux selection and exercise
   multiple editions in automated tests with disposable
   homes. Verify archive selection and matching digests, check Unix
   tarball contents and executable modes, and test
   extraction failures. Use stub downloaders to cover interrupted downloads,
   HTTP errors,
   bad hashes, mixed releases, paths with spaces, cancellation, bootstrap
   failures, cleanup, reinstall and cross-brand refusal. Assert the caller's
   folder stays unchanged and failed verification never invokes bootstrap.
3. **Pilot from staging.** Run npm test, build all three targets per edition
   and run git diff --check. On disposable native systems test clean install,
   existing prerequisites, same-brand upgrade, new-shell command discovery,
   shortcut, isolated editor, settings, extensions, language prompts and
   uninstall. Record results by OS, architecture and brand. Prior Windows
   ZIP testing does not cover this delivery path. Require the macOS
   warning checks below before promoting a macOS release.
4. **Publish by validated target.** Verify the exact copy-paste commands
   from an unauthenticated student account and rehearse rollback for one
   brand without affecting the other. Generate instructions from the same
   release inputs. Update README, generated branded guides and developer
   handoff only when the corresponding URLs work.

## macOS permission and security warning checks

Changing archive formats alone cannot guarantee a warning-free install.
Test Hatch Code and Campus Code separately on clean macOS accounts with
default security settings for each supported macOS version and architecture.

1. Run the exact HTTPS staging command in Terminal with Git and VS Code
   already installed. Repeat from a clean snapshot with prerequisites
   missing to distinguish their prompts from Hatch's.
2. Watch for dialogs and Terminal errors during download, extraction,
   bootstrap, Desktop shortcut creation and first launch. Test the branded
   command in a new terminal and double-click the generated Desktop app.
   Use separate clean runs so each is tested as the first launch. Repeat
   after a same-brand upgrade.
3. Record the build, OS, architecture, brand, launch path, step, exact
   warning text, affected file or app and action required. Track Desktop
   access requests and prerequisite administrator prompts separately from
   Gatekeeper, unidentified-developer or executable permission errors.
4. Pass when setup and both launch paths succeed without Hatch security
   warnings, permission errors or manual overrides. Document any expected
   consent prompts in student instructions. Investigate unexpected prompts
   before release. Never disable Gatekeeper, clear quarantine attributes
   or require students to override a block.
