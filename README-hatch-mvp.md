# Hatch Code product requirements

Hatch Code is a pre-configured Visual Studio Code environment that students can start, manage, and configure independently from their normal VS Code profile.

## Core requirements

- Cross-platform operation on Windows, macOS, and Linux.
- A private Hatch VS Code user-data and extension directory.
- User-account-wide language support shared by every workspace.
- The ability to open arbitrary user-owned folders without modifying them.
- Optional, consent-gated telemetry for a separately deployed course service.
- Clean removal of Hatch-owned state without deleting student work.

Hatch does not manage an assignment directory or require assignments to be registered with it. Students may use any folder structure for assignments, lecture exercises, or other development.

## Language packs

Hatch can provide languages out of the box or enable them later with commands such as:

```text
hatch-code add-lang java
hatch-code remove-lang java
hatch-code list-langs
```

A language pack may install Hatch-private editor extensions and a checksum-verified, versioned runtime or compiler under the user's Hatch directory. Catalogs can be bundled with Hatch or maintained independently at a configured HTTPS URL. Language support applies to all folders opened with Hatch and does not need assignment-level isolation.

Language selection is a user-wide list of language IDs. Hatch does not retain course or workspace identifiers. Removing a language is best-effort and may leave cached toolchains, extension data, generated build output, and workspace-owned configuration in place.

## Environment model

The default environment runs directly on the host with Hatch-private configuration.

## Student workflow

1. Install Hatch Code.
2. Start it from the desktop shortcut.
3. Add any required language support.
4. Create or select folders anywhere in the user's account.
5. Open, edit, run, and debug code with the Hatch profile.
