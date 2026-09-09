# Language catalog reference

## Base extension configuration

`extensions.json` defines extensions synchronized during every setup. The
`enabled` array accepts VS Code Marketplace IDs and direct HTTPS URLs to VSIX
files. Hatch installs Marketplace IDs and enabled language-pack extensions
first, then downloads and installs each URL into its private extension
directory. Use immutable raw-file or release-asset URLs; a GitHub `blob` page
serves HTML and will be rejected.

The `disabled` array accepts Marketplace IDs only. Remote URLs cannot identify
an installed extension reliably enough for uninstall, so they are not allowed
there. Release-only URL entries can be appended to the staged manifest with a
repeatable `npm run release:build -- --extension-url <https-url>` option.

`languages.json` is Hatch Code's bundled language catalog. It declares which
VS Code extensions a language needs, how Hatch detects an existing runtime,
and which verified archives it may install when that runtime is missing. The
catalog is data only: Hatch does not execute installer commands from it.

The catalog must satisfy
[`language-catalog.schema.json`](language-catalog.schema.json). A remote catalog
selected with `hatch-code catalog <url>` uses the same format.

## Top-level settings

### `defaults`

An array of language IDs enabled during the first Hatch setup. Each value must
match a key in `packs`. Changing this setting does not overwrite a user's saved
language choices after setup.

### `packs`

An object whose keys are language IDs accepted by commands such as
`hatch-code add-lang python`. IDs must start with a lowercase letter and may
contain lowercase letters, digits, and hyphens.

Each pack supports these settings:

- `name` (required): Human-readable name shown by the CLI.
- `extensions` (required): Unique VS Code Marketplace extension IDs installed
  into Hatch's private extension directory.
- `runExtensions` (optional): Entries from `extensions` that must be installed
  for run readiness.
- `debugExtensions` (optional): Entries from `extensions` that must be
  installed for debug readiness.
- `runtimeCommands` (required): Groups of executable names used to detect a
  usable runtime. Every group must be satisfied, while any executable within a
  group may satisfy that group. Thus `[["python3", "python"]]` accepts either
  Python command, whereas `[["java"], ["javac"]]` requires both commands.
- `runCommands` (optional): Additional command groups required to compile or
  run code. Runtime readiness is a prerequisite for run readiness.
- `debugCommands` (optional): Additional command groups required to debug code.
  Runtime and run readiness are prerequisites for debug readiness. Debugger
  command checks cover native tools such as GDB or LLDB.
- `minimumCommandVersions` (optional): Maps declared command names to minimum
  stable versions, such as `{"node": "24.0.0"}`. The command's `--version` output
  must be exactly `vMAJOR.MINOR.PATCH` or `MAJOR.MINOR.PATCH`; prereleases are
  rejected. Without this field, only successful command execution is checked.
  The JavaScript pack uses this to distinguish its student runtime from Hatch's
  own Node 18+ requirement. Node is checked on the editor's PATH, not inferred
  from the process running Hatch.
- `toolchain` (optional): A runtime/compiler Hatch can download when
  `runtimeCommands` is not satisfied by the existing `PATH`.

## `toolchain` settings

- `version` (required): Version identifier for the managed toolchain. It also
  forms part of its installation path:
  `~/.hatch/toolchains/<language-id>/<version>/<platform-architecture>`.
- `artifacts` (required): Platform-specific archives. Keys use Node.js
  platform-architecture names. Hatch currently recognizes `win32-x64`,
  `win32-arm64`, `darwin-x64`, `darwin-arm64`, `linux-x64`, and `linux-arm64`.
  A missing key means Hatch will not download a toolchain on that platform; an
  already-installed runtime can still satisfy `runtimeCommands`.

Each artifact supports these settings:

- `url` (required): URI of the archive. Published catalogs should use an HTTPS
  URL pinned to an immutable release. A `file:` URL is useful for local testing.
- `sha256` (required): The archive's 64-character hexadecimal SHA-256 digest.
  Hatch rejects a download whose digest does not match.
- `stripComponents` (optional): Non-negative number passed to archive
  extraction as `--strip-components`. It removes that many leading directories
  from every archived path. For example, with `1`, `python/bin/python3` is
  extracted as `bin/python3`. Omit it (or use `0`) when the archive already has
  the desired root layout.
- `executables` (required): Relative paths, from the extracted toolchain root,
  that must all exist before Hatch accepts the installation. These checks also
  determine whether an existing managed installation is complete.
- `binDirectories` (required): Relative directories prepended to `PATH` when
  Hatch launches VS Code. They affect Hatch only, not the user's system `PATH`.
- `environment` (optional): Environment variable names and values supplied to
  Hatch-launched VS Code. `${toolchainRoot}` in a value expands to the absolute
  managed-toolchain directory; for example,
  `"JAVA_HOME": "${toolchainRoot}"`.

## Installation behavior

When a language is added, Hatch checks `runtimeCommands` on the current
`PATH`, followed by `runCommands` and `debugCommands`. If any declared
capability is missing and an artifact exists, Hatch selects the current
platform's artifact, downloads it, verifies `sha256`, extracts it using
`stripComponents`, validates `executables`, and applies `binDirectories` and
`environment` whenever Hatch launches VS Code. The pack's extensions are
installed separately.

Omitting `runCommands` or `debugCommands` means that capability needs no
additional executable beyond the preceding capability. List required adapters
in `extensions` and the corresponding readiness field; Hatch installs them
explicitly and verifies their private extension directories for status and
doctor checks.

When adding or updating an artifact, use a versioned URL, copy the publisher's
checksum (or calculate it from the downloaded archive), inspect the archive's
directory layout, and test the listed executable paths after extraction. Add
and verify each supported platform explicitly rather than assuming archives
share the same layout.

## Compact example

```json
{
  "defaults": ["example"],
  "packs": {
    "example": {
      "name": "Example Language",
      "extensions": ["publisher.example"],
      "runtimeCommands": [["example", "example3"]],
      "toolchain": {
        "version": "3.2.1",
        "artifacts": {
          "linux-x64": {
            "url": "https://downloads.example.edu/example-3.2.1-linux-x64.tar.gz",
            "sha256": "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
            "stripComponents": 1,
            "executables": ["bin/example"],
            "binDirectories": ["bin"],
            "environment": {
              "EXAMPLE_HOME": "${toolchainRoot}"
            }
          }
        }
      }
    }
  }
}
```
