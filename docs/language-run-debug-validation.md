# Language run and debug validation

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
